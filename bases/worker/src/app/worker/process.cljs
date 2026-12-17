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
  process-id are not yet serialized."
  (:require ["cloudflare:workers" :refer [DurableObject]]
            [integrant.core :as ig]
            [app.worker.durable-objects :as do]
            [app.worker.cf :refer [defclass]]
            [app.storage.interface :as storage-iface]))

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

(defmethod handle-effect! "billing/ready-for-letter"
  [storage {:keys [property-id]}]
  ;; Minimal Phase 2 effect, deliberately not wired into real letter
  ;; generation yet (see the plan's open items) — this proves the
  ;; observe! -> outbox -> dispatch -> new observation loop closes, without
  ;; touching production Nebenkosten billing behaviour. Writing this fact
  ;; back onto the property entity (not the process entity) is what makes it
  ;; visible to the rest of the app (e.g. a future Pending Tasks check).
  (if (nil? property-id)
    (js/Promise.resolve nil)
    ((:transact! storage)
     [[:db/add property-id :billing/ready-for-letter-at (.toISOString (js/Date.))]]
     {:effect "billing/ready-for-letter"})))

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
  (-> (handle-effect! storage (:payload row))
      (.then (fn [_] ((:mark-outbox-status! storage) (:id row) "done")))
      (.catch (fn [e]
                (js/console.error "fire: effect dispatch failed for outbox row" (:id row) e)
                {:failed true}))))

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

            (clj->js {:error (str "Unknown action: " (.-action payload))}))
          (catch :default e
            (clj->js {:error (or (.-message e) (str e))}))))

  ;; Cloudflare Alarm API — fires when storage.setAlarm's deadline is
  ;; reached (scheduled by drain-outbox! on failure, for retry).
  (alarm [this]
         (-> (do/storage-get+ ctx "process-id")
             (.then (fn [pid]
                      (when pid
                        (drain-outbox! (d1-storage env) ctx pid)))))))
