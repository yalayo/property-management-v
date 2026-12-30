(ns app.worker.process
  "Cloudflare Durable Object — the FIRE architecture's effect dispatcher.

  One instance per process-id (see app.worker.handler/kick-process-outbox!,
  which names the instance by process-id the same way app.worker.email names
  EmailInboxDurableObject instances by mailbox-id). Its job is narrow: drain
  that process's pending `outbox` rows (written by
  app.fire-engine.interface/observe! — see components/fire-engine), dispatch
  each effect, and mark it done. A Durable Object instance also gives each
  process its own serialized execution context for free (Cloudflare never
  runs two requests against the same instance concurrently), which is this
  project's Cloudflare-native replacement for the Postgres advisory lock a
  JVM/Postgres FIRE implementation would use.

  Deliberately NOT wired yet (flagged in the implementation plan's open
  items, not silently skipped): routing the original synchronous :observe
  command through this DO for per-process serialization of the *evaluation*
  itself. Today only the async effect-drain loop goes through here; the
  :observe command still calls app.fire-engine.interface/observe! directly
  from app.controller.core, so two concurrent :observe calls for the same
  process-id are not yet serialized.

  Also doubles (Phase 4) as the live-update WebSocket endpoint: a browser
  can open a WS connection scoped to this process-id (via
  app.worker.handler/process-stream, which authenticates + feature-gates
  before forwarding the upgrade here — this DO itself trusts whatever
  reaches `fetch`), and gets every subsequent evaluation pushed to it as an
  EDN string, broadcast by app.worker.handler/notify-process! right after a
  successful :observe. Uses the Hibernatable WebSocket API
  (ctx.acceptWebSocket/ctx.getWebSockets) instead of a plain JS field for
  the socket list, so this needs no extra defclass field."
  (:require ["cloudflare:workers" :refer [DurableObject]]
            [integrant.core :as ig]
            [app.worker.durable-objects :as do]
            [app.worker.cf :refer [defclass]]
            [app.storage.interface :as storage-iface]
            [app.billing-graph.interface :as billing-graph]
            [app.weg-graph.interface :as weg-graph]))

;; Registers the FIRE pilot graph for this isolate. The worker is the only
;; place in production that needs to know this graph exists at all — the
;; generic app.controller.core/app.fire-engine.interface code only ever deals
;; in graph-ids, never specific graphs — so this is the one place it's wired
;; in for real traffic (test namespaces call this themselves against their
;; own in-memory storage; without this line here, every real :observe,
;; :get-graph-definitions, etc. call would see no graphs registered at all).
(billing-graph/register!)
(weg-graph/register!)

;; ---------------------------------------------------------------------------
;; Effect handlers — dispatch on the decoded outbox payload's :type.
;; storage/eav.cljs's encode/decode roundtrip drops keyword namespaces (a
;; repo-wide clj->js limitation — see [[project-architecture]] memory's
;; clj->js gotcha), so effect payloads use plain non-namespaced keys by
;; design (:type, :property-id, ...), not :effect/type.
;; ---------------------------------------------------------------------------

(defmulti handle-effect!
  "storage = raw storage impl map (as returned by ig/init-key, same shape
  app.controller.core's handlers use). Returns a Promise. An unregistered
  :type is logged and resolved (not rejected), so one bad effect can't wedge
  the whole outbox."
  (fn [_storage effect] (get effect :type)))

(def ^:private nk-process-id-re
  "Matches app.controller.core/nk-process-id's \"nk-readiness:<apt>:<year>\"."
  #"^nk-readiness:(.+):(\d+)$")

(defmethod handle-effect! "billing/readiness-changed"
  [storage {:keys [property-id process-id ready? missing]}]
  ;; Deliberately NOT wired into real letter generation — that's a manual,
  ;; human-reviewed action in NebenkostenAbrechnung.tsx, and should stay one.
  ;; This effect's job ends at recording the apartment/year's *current*
  ;; readiness — it fires on every evaluation (see
  ;; app.billing_graph.interface's :effects node), not only when ready?
  ;; flips true, so a later regression (tenant moves out, a cost line gets
  ;; removed) overwrites this fact back to ready? false instead of leaving a
  ;; stale "ready" stamp from whenever it last happened to be true.
  ;; Parses the apartment-id/year back out of process-id (passed through by
  ;; app.worker.process/dispatch-row+ from the outbox row, since the graph
  ;; itself has no concept of its own process-id) so the fact is recorded
  ;; per (apartment, year), matching how readiness itself is scoped — not as
  ;; a single property-wide flag. Written onto the apartment entity so it
  ;; comes back for free in every existing :get-apartments response (e.g.
  ;; for PendingTasksWidget to read), with no new read command needed. The
  ;; year is keyed as a keyword, not the raw regex-captured string — storage's
  ;; JSON roundtrip always keywordizes map keys on decode (see
  ;; app.storage.core/decode-value), so merging against an already-persisted
  ;; map needs the same key type or every write would silently stack up a
  ;; second, never-matching entry instead of overwriting the first. `missing`
  ;; is coerced through `(mapv name ...)`, not just `vec` — it's a set of
  ;; keywords coming straight out of the graph's pure evaluation, but a
  ;; keyword *value* written as a fact never survives storage's JSON
  ;; encode/decode round trip as a keyword (only map *keys* get
  ;; :keywordize-keys back — see app.storage.core/decode-value; any
  ;; keyword-as-plain-array-element comes back a bare string) on either
  ;; backend, D1 or ::storage-iface/memory alike (both route facts through
  ;; the same encode-value/decode-value). Converting explicitly up front
  ;; means a reader always gets plain strings, not "keywords sometimes,
  ;; strings other times depending whether this is a fresh write or a
  ;; round-tripped read."
  (let [[_ apartment-id year] (when process-id (re-find nk-process-id-re process-id))]
    (if (nil? apartment-id)
      (js/Promise.resolve nil)
      (-> ((:pull storage) apartment-id '*)
          (.then (fn [apartment]
                   (let [status-by-year (merge (:apartment/nk-readiness apartment)
                                               {(keyword year) {:ready?  (boolean ready?)
                                                                :missing (mapv name missing)
                                                                :at      (.toISOString (js/Date.))}})]
                     ((:transact! storage)
                      [{:db/id apartment-id :apartment/nk-readiness status-by-year}]
                      {:effect "billing/readiness-changed" :property-id property-id
                       :org-id (:apartment/organization-id apartment)}))))))))

(def ^:private weg-wirtschaftsplan-process-id-re
  "Matches app.controller.core/weg-wirtschaftsplan-process-id's
  \"weg-wirtschaftsplan:<property-id>:<year>\"."
  #"^weg-wirtschaftsplan:(.+):(\d+)$")

(defmethod handle-effect! "weg/wirtschaftsplan-readiness-changed"
  [storage {:keys [property-id process-id ready? missing]}]
  ;; Same "always carries current truth" reasoning as billing/readiness-changed
  ;; above: fires on every evaluation, so a later regression (an owner moves
  ;; out, the budget Beschluss gets reopened) overwrites this fact back to
  ;; ready? false instead of leaving a stale "ready" stamp. Written onto the
  ;; property entity, keyed by year, mirroring how apartment/nk-readiness is
  ;; keyed — see that effect's docstring for why the year is a keyword key
  ;; and why `missing` goes through (mapv name ...) rather than `vec`.
  (let [[_ prop-id year] (when process-id (re-find weg-wirtschaftsplan-process-id-re process-id))]
    (if (nil? prop-id)
      (js/Promise.resolve nil)
      (-> ((:pull storage) prop-id '*)
          (.then (fn [property]
                   (let [status-by-year (merge (:property/weg-wirtschaftsplan-readiness property)
                                               {(keyword year) {:ready?  (boolean ready?)
                                                                :missing (mapv name missing)
                                                                :at      (.toISOString (js/Date.))}})]
                     ((:transact! storage)
                      [{:db/id prop-id :property/weg-wirtschaftsplan-readiness status-by-year}]
                      {:effect "weg/wirtschaftsplan-readiness-changed" :property-id property-id
                       :org-id (:property/organization-id property)}))))))))

(defmethod handle-effect! "weg/beschluss-ergebnis-changed"
  [storage {:keys [process-id status]}]
  ;; process-id convention here is "weg-beschluss:<beschluss-id>" (unlike the
  ;; two effects above, this one targets the Beschluss entity named in the
  ;; process-id directly, not a derived property/apartment fact).
  (let [beschluss-id (when process-id (second (re-find #"^weg-beschluss:(.+)$" process-id)))]
    (if (nil? beschluss-id)
      (js/Promise.resolve nil)
      (-> ((:pull storage) beschluss-id '*)
          (.then (fn [beschluss]
                   ((:transact! storage)
                    [{:db/id beschluss-id :beschluss/status status}]
                    {:effect "weg/beschluss-ergebnis-changed"
                     :org-id (:beschluss/organization-id beschluss)})))))))

(defmethod handle-effect! :default
  [_storage effect]
  (js/console.warn "fire: no handle-effect! registered for" (pr-str (get effect :type)))
  (js/Promise.resolve nil))

;; ---------------------------------------------------------------------------
;; Draining
;; ---------------------------------------------------------------------------

(defn- d1-storage [^js env]
  (ig/init-key ::storage-iface/d1
               {:db     (aget env "DB")
                :prefix (or (aget env "TABLE_PREFIX") "")}))

(def ^:private retry-delay-ms 30000)

(defn- dispatch-row+ [storage ^js ctx row]
  (-> (handle-effect! storage (assoc (:payload row) :process-id (:process-id row)))
      (.then (fn [_] ((:mark-outbox-status! storage) (:id row) "done")))
      (.catch (fn [e]
                (js/console.error "fire: effect dispatch failed for outbox row" (:id row) e)
                {:failed true}))))

(defn broadcast!
  "Sends `payload` (an already-EDN-encoded string — see
  app.worker.handler/notify-process!) to every WebSocket currently accepted
  by this DO instance. There's exactly one instance per process-id, so every
  such socket already belongs to this process; no extra bookkeeping needed.
  Public so tests can drive it with a fake ctx."
  [^js ctx payload]
  (doseq [^js sock (.getWebSockets ctx)]
    (try (.send sock payload) (catch :default _ nil))))

(defn drain-outbox!
  "Persists `process-id` onto this DO instance's own storage (so a later
  alarm — which gets no payload — knows which process it's for), then drains
  every pending outbox row for it against the given `storage` impl map.
  Schedules a retry alarm if anything failed. Returns a Promise<js-object>
  summary. `storage` is injected (rather than built from `env` here) so this
  orchestration can be unit-tested against ::storage-iface/memory without a
  fake D1 binding — see app.worker.process/d1-storage for the real caller.
  Public (not the DO's own concern alone) so tests can drive it directly."
  [storage ^js ctx process-id]
  (-> (do/storage-put+ ctx "process-id" process-id)
      (.then (fn [_] ((:recent-outbox storage) process-id {:status "pending"})))
      (.then (fn [rows]
               (-> (js/Promise.all (into-array (map #(dispatch-row+ storage ctx %) rows)))
                   (.then (fn [outcomes]
                            (let [failures (count (filter :failed outcomes))]
                              (when (pos? failures)
                                (.setAlarm (.-storage ctx) (+ (.now js/Date) retry-delay-ms)))
                              (clj->js {:drained (count rows) :failed failures})))))))
      (.catch (fn [e]
                (js/console.error "fire: drain-outbox! threw for" process-id e)
                (.setAlarm (.-storage ctx) (+ (.now js/Date) retry-delay-ms))
                (clj->js {:error (str e)})))))

(defclass ^{:extends DurableObject} ProcessDurableObject [ctx env]
  Object
  (constructor [this ctx env]
               (super ctx env))

  ;; Single RPC entry point, mirroring app.worker.email/EmailInboxDurableObject
  ;; and app.worker.fints/FintsDurableObject.
  (step [this ^js payload]
        (try
          (case (.-action payload)
            "drain-outbox"
            (drain-outbox! (d1-storage env) ctx (aget payload "process-id"))

            "broadcast"
            (do (broadcast! ctx (aget payload "payload"))
                (clj->js {:ok true}))

            (clj->js {:error (str "Unknown action: " (.-action payload))}))
          (catch :default e
            (clj->js {:error (or (.-message e) (str e))}))))

  ;; Cloudflare Alarm API — fires when storage.setAlarm's deadline is
  ;; reached (scheduled by drain-outbox! on failure, for retry).
  (alarm [this]
         (-> (do/storage-get+ ctx "process-id")
             (.then (fn [pid]
                      (when pid
                        (drain-outbox! (d1-storage env) ctx pid))))))

  ;; ── Live updates (Phase 4) ─────────────────────────────────────────────
  ;; Standard Workers fetch handler — invoked when app.worker.handler/
  ;; process-stream forwards an already-authenticated+feature-gated upgrade
  ;; request via `(.fetch stub request)`. Everything below is unauthenticated
  ;; *within* the DO on purpose: auth/feature-gating happens once, in the
  ;; Worker, before the request ever reaches here (components/bases
  ;; boundary — this DO has no concept of users or feature flags).
  (fetch [this ^js request]
         (if (not= "websocket" (.get (.-headers request) "Upgrade"))
           (js/Response. "Expected Upgrade: websocket" #js {:status 426})
           (let [^js pair   (js/WebSocketPair.)
                 ^js client (aget pair 0)
                 ^js server (aget pair 1)
                 ^js state  ctx]
             (.acceptWebSocket state server)
             (js/Response. nil #js {:status 101 :webSocket client}))))

  ;; Required by the Hibernatable WebSocket API once acceptWebSocket is used.
  ;; Clients only ever receive broadcasts here, never send anything the
  ;; server needs to act on, so this is a no-op.
  (webSocketMessage [this ^js _ws _message] nil)

  (webSocketClose [this ^js ws code reason _wasClean]
                  (try (.close ws code reason) (catch :default _ nil))))
