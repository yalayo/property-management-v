(ns app.business-ui.events
  (:require [clojure.string :as str]
            [re-frame.core :as re-frame :refer [after]]
            [cljs.reader]
            [day8.re-frame.http-fx]
            [ajax.edn :as ajax-edn]
            [app.business-ui.db :as db]
            [app.business-ui.inspector :as inspector]))

(def ->local-store (after db/db->local-store))

(defn- api-url []
  (if goog.DEBUG "http://localhost:8787" "https://immo-api.busqandote.com"))

(defn- stream-url [process-id token]
  (str (str/replace (api-url) #"^http" "ws")
       "/api/process/" (js/encodeURIComponent process-id) "/stream"
       "?token=" (js/encodeURIComponent token)))

;; ── Live updates (Phase 4) ───────────────────────────────────────────────────
;; One WebSocket at a time, scoped to whatever process-id is currently loaded
;; — see app.worker.handler/process-stream and app.worker.process/broadcast!.
;; Kept as a plain atom (not re-frame db) since a live socket isn't data to
;; render, the same way app.core-ui.rules keeps its odoyle session in an atom.

(defonce ^:private stream (atom nil))

(defn- close-stream! []
  (when-let [^js ws @stream]
    (set! (.-onclose ws) nil) ;; avoid firing ::stream-closed on our own close
    (.close ws))
  (reset! stream nil))

(re-frame/reg-fx ::open-process-stream
  (fn [{:keys [process-id token]}]
    (close-stream!)
    (let [^js ws (js/WebSocket. (stream-url process-id token))]
      (reset! stream ws)
      (set! (.-onopen ws)    (fn [_] (re-frame/dispatch [::stream-status :open])))
      (set! (.-onclose ws)   (fn [_] (re-frame/dispatch [::stream-status :closed])))
      (set! (.-onerror ws)   (fn [_] (re-frame/dispatch [::stream-status :error])))
      (set! (.-onmessage ws)
            (fn [^js event]
              (try
                (re-frame/dispatch [::evaluation-pushed (cljs.reader/read-string (.-data event))])
                (catch :default e (js/console.warn "process-stream: bad message" e))))))))

(re-frame/reg-fx ::close-process-stream (fn [_] (close-stream!)))

;; The inspector sidebar's DOM container unmounts along with console-view on
;; sign-out — reset its "already open" flag too, or the next open! (into a
;; freshly-mounted container after signing back in) would be a no-op.
(re-frame/reg-fx ::close-inspector (fn [_] (inspector/close!)))

(re-frame/reg-event-db ::stream-status
  (fn [db [_ status]] (assoc db :stream-status status)))

(re-frame/reg-event-db ::evaluation-pushed
  (fn [db [_ evaluation]]
    (-> db
        (update :evaluations #(into [evaluation] %))
        (assoc :selected-node nil :selected-generation nil))))

;; ── Cofx ─────────────────────────────────────────────────────────────────────

(re-frame/reg-cofx
 :business-ui/local-store-db
 (fn [cofx _]
   (assoc cofx :local-store-db
          (try
            (some->> (.getItem js/localStorage db/ls-key)
                     (cljs.reader/read-string))
            (catch :default _
              (.removeItem js/localStorage db/ls-key)
              nil)))))

;; ── Generic command dispatch ─────────────────────────────────────────────────
;; Every backend call this app makes — auth included — goes through the same
;; existing /api/command endpoint on the cloudflare worker that the main app
;; already uses. There is no separate backend for business-ui.

(re-frame/reg-event-fx ::command
  (fn [{:keys [db]} [_ cmd-type data on-success on-failure]]
    (let [token (get-in db [:auth :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/command")
                    :params          {:command cmd-type :data data}
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         8000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::api-failure
  (fn [{:keys [db]} [_ on-failure error]]
    (let [status    (:status error)
          response  (:response error)
          auth-err? (or (= 401 status)
                        (= :unauthenticated (:error response))
                        (= :unauthorized    (:error response)))]
      (if auth-err?
        {:db (assoc db :auth db/default-db)}
        (when on-failure
          {:dispatch (conj (if (vector? on-failure) on-failure [on-failure]) error)})))))

;; ── Boot ─────────────────────────────────────────────────────────────────────

(re-frame/reg-event-fx ::init
  (into [(re-frame/inject-cofx :business-ui/local-store-db)] [->local-store])
  (fn [{:keys [local-store-db]} _]
    (let [db (merge db/default-db local-store-db)]
      (if (get-in db [:auth :logged-in?])
        {:db db :dispatch [::load-my-features]}
        {:db db}))))

;; ── Login form ───────────────────────────────────────────────────────────────

(re-frame/reg-event-db ::set-login-field
  (fn [db [_ field value]]
    (assoc-in db [:login-form field] value)))

(re-frame/reg-event-fx ::sign-in
  (fn [{:keys [db]} _]
    (let [{:keys [user password]} (:login-form db)]
      {:db       (assoc-in db [:login-form :loading?] true)
       :dispatch [::command :user-sign-in {:user user :password password}
                  [::sign-in-success] [::sign-in-failure]]})))

(re-frame/reg-event-fx ::sign-in-success
  [->local-store]
  (fn [{:keys [db]} [_ {:keys [token user]}]]
    {:db       (-> db
                   (assoc :auth {:token token :user user :logged-in? true})
                   (assoc :login-form (:login-form db/default-db)))
     :dispatch [::load-my-features]}))

(re-frame/reg-event-db ::sign-in-failure
  (fn [db [_ error]]
    (-> db
        (assoc-in [:login-form :loading?] false)
        (assoc-in [:login-form :error] (or (:error (:response error)) :sign-in-failed)))))

(re-frame/reg-event-fx ::sign-out
  [->local-store]
  (fn [_ _]
    {:db db/default-db
     ::close-process-stream nil
     ::close-inspector      nil}))

;; ── Feature flag ─────────────────────────────────────────────────────────────

(re-frame/reg-event-fx ::load-my-features
  (fn [_ _]
    {:dispatch [::command :get-my-features {} [::my-features-loaded] [::my-features-failed]]}))

(re-frame/reg-event-fx ::my-features-loaded
  (fn [{:keys [db]} [_ {:keys [features]}]]
    (let [features' (set features)
          db'       (-> db
                        (assoc-in [:features :loaded?] true)
                        (assoc-in [:features :set] features'))]
      (cond-> {:db db'}
        (contains? features' "fire-architecture")
        (assoc :dispatch-n [[::load-graphs] [::load-processes]])))))

(re-frame/reg-event-db ::my-features-failed
  (fn [db [_ error]]
    (js/console.warn "Loading my-features failed:" (clj->js error))
    (assoc-in db [:features :loaded?] true)))

;; ── Graph definitions ────────────────────────────────────────────────────────

(re-frame/reg-event-fx ::load-graphs
  (fn [_ _]
    {:dispatch [::command :get-graph-definitions {} [::graphs-loaded] [::graphs-failed]]}))

(re-frame/reg-event-db ::graphs-loaded
  (fn [db [_ {:keys [graphs]}]]
    (-> db
        (assoc-in [:graphs :loaded?] true)
        (assoc-in [:graphs :list] graphs))))

(re-frame/reg-event-db ::graphs-failed
  (fn [db [_ error]]
    (js/console.warn "Loading graph definitions failed:" (clj->js error))
    (assoc-in db [:graphs :loaded?] true)))

;; ── Known process-ids ────────────────────────────────────────────────────────
;; Lets the console offer a pick list instead of requiring a process-id to
;; already be known — see app.controller.core/handle-list-processes!.

(re-frame/reg-event-fx ::load-processes
  (fn [_ _]
    {:dispatch [::command :list-processes {} [::processes-loaded] [::processes-failed]]}))

(re-frame/reg-event-db ::processes-loaded
  (fn [db [_ {:keys [processes]}]]
    (-> db
        (assoc-in [:processes :loaded?] true)
        (assoc-in [:processes :list] processes))))

(re-frame/reg-event-db ::processes-failed
  (fn [db [_ error]]
    (js/console.warn "Loading processes failed:" (clj->js error))
    (assoc-in db [:processes :loaded?] true)))

(re-frame/reg-event-db ::set-processes-panel-open
  (fn [db [_ open?]]
    (assoc db :processes-panel-open? open?)))

(re-frame/reg-event-db ::set-history-panel-open
  (fn [db [_ open?]]
    (assoc db :history-panel-open? open?)))

;; ── Start a process (manual :observe, for debugging) ────────────────────────
;; The console's own way to kick off a new process-id without first needing
;; a real tenant/cost/payment/property write elsewhere in the app — posts
;; the generic :observe command (app.controller.core/handle-observe!) with a
;; caller-chosen process-id, graph-id and initial leaf facts.

(re-frame/reg-event-db ::open-new-process-form
  (fn [db _]
    (assoc db :new-process-form
           {:open?      true
            :process-id ""
            :graph-id   (get-in db [:graphs :list 0 :graph/id])
            :facts      {}
            :error      nil})))

(re-frame/reg-event-db ::close-new-process-form
  (fn [db _] (assoc-in db [:new-process-form :open?] false)))

(re-frame/reg-event-db ::set-new-process-field
  (fn [db [_ field value]] (assoc-in db [:new-process-form field] value)))

(re-frame/reg-event-db ::set-new-process-fact
  (fn [db [_ leaf-key value]] (assoc-in db [:new-process-form :facts leaf-key] value)))

(re-frame/reg-event-fx ::start-process
  (fn [{:keys [db]} _]
    (let [{:keys [process-id graph-id facts]} (:new-process-form db)]
      (if (and (seq process-id) graph-id)
        {:dispatch [::command :observe
                    {:process-id process-id
                     :graph-id   graph-id
                     :facts      (mapv (fn [[k v]] [:db/add process-id k v]) facts)}
                    [::process-started process-id] [::start-process-failed]]}
        {:db (assoc-in db [:new-process-form :error] :process-id-and-graph-required)}))))

(re-frame/reg-event-fx ::process-started
  (fn [{:keys [db]} [_ process-id _result]]
    {:db         (-> db
                      (assoc :process-id process-id)
                      (assoc-in [:new-process-form :open?] false))
     :dispatch-n [[::load-process-evaluations] [::load-processes]]}))

(re-frame/reg-event-db ::start-process-failed
  (fn [db [_ error]]
    (js/console.warn "Starting process failed:" (clj->js error))
    (assoc-in db [:new-process-form :error] (or (:error (:response error)) :start-failed))))

;; ── Process evaluations ──────────────────────────────────────────────────────

(re-frame/reg-event-db ::set-process-id
  (fn [db [_ process-id]]
    (assoc db :process-id process-id)))

(re-frame/reg-event-fx ::select-process
  (fn [{:keys [db]} [_ process-id]]
    {:db       (assoc db :process-id process-id)
     :dispatch [::load-process-evaluations]}))

(re-frame/reg-event-fx ::load-process-evaluations
  (fn [{:keys [db]} _]
    (let [process-id (:process-id db)
          token      (get-in db [:auth :token])]
      (when (seq process-id)
        {:dispatch-n [[::command :get-process-evaluations {:process-id process-id :limit 20}
                       [::process-evaluations-loaded] [::process-evaluations-failed]]
                      [::command :get-process-history {:process-id process-id}
                       [::process-history-loaded] [::process-history-failed]]]
         ::open-process-stream {:process-id process-id :token token}}))))

(re-frame/reg-event-db ::process-evaluations-loaded
  (fn [db [_ {:keys [evaluations outbox]}]]
    (-> db
        (assoc :evaluations evaluations)
        (assoc :outbox outbox)
        (assoc :selected-node nil :selected-generation nil))))

(re-frame/reg-event-db ::process-evaluations-failed
  (fn [db [_ error]]
    (js/console.warn "Loading process evaluations failed:" (clj->js error))
    db))

(re-frame/reg-event-db ::process-history-loaded
  (fn [db [_ {:keys [history]}]]
    (assoc db :history history)))

(re-frame/reg-event-db ::process-history-failed
  (fn [db [_ error]]
    (js/console.warn "Loading process history failed:" (clj->js error))
    (assoc db :history [])))

(re-frame/reg-event-db ::select-node
  (fn [db [_ node-key]]
    (assoc db :selected-node node-key)))

(re-frame/reg-event-db ::select-generation
  (fn [db [_ tx-id]]
    (-> db
        (assoc :selected-generation tx-id)
        (assoc :selected-node nil))))
