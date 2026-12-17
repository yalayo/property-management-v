(ns app.business-ui.events
  (:require [re-frame.core :as re-frame :refer [after]]
            [cljs.reader]
            [day8.re-frame.http-fx]
            [ajax.edn :as ajax-edn]
            [app.business-ui.db :as db]))

(def ->local-store (after db/db->local-store))

(defn- api-url []
  (if goog.DEBUG "http://localhost:8787" "https://immo-api.busqandote.com"))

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
    {:db db/default-db}))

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
        (contains? features' "fire-architecture") (assoc :dispatch [::load-graphs])))))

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

;; ── Process evaluations ──────────────────────────────────────────────────────

(re-frame/reg-event-db ::set-process-id
  (fn [db [_ process-id]]
    (assoc db :process-id process-id)))

(re-frame/reg-event-fx ::load-process-evaluations
  (fn [{:keys [db]} _]
    (let [process-id (:process-id db)]
      (when (seq process-id)
        {:dispatch [::command :get-process-evaluations {:process-id process-id :limit 20}
                    [::process-evaluations-loaded] [::process-evaluations-failed]]}))))

(re-frame/reg-event-db ::process-evaluations-loaded
  (fn [db [_ {:keys [evaluations outbox]}]]
    (-> db
        (assoc :evaluations evaluations)
        (assoc :outbox outbox)
        (assoc :selected-node nil))))

(re-frame/reg-event-db ::process-evaluations-failed
  (fn [db [_ error]]
    (js/console.warn "Loading process evaluations failed:" (clj->js error))
    db))

(re-frame/reg-event-db ::select-node
  (fn [db [_ node-key]]
    (assoc db :selected-node node-key)))
