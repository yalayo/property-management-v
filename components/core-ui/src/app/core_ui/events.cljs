(ns app.core-ui.events
  (:require [re-frame.core :as re-frame]
            [cljs.reader]
            [day8.re-frame.http-fx]
            [ajax.edn :as ajax-edn]
            [app.core-ui.db :as db]
            [app.core-ui.interceptors :refer [->local-store]]
            [app.core-ui.rules :as rules]
            [app.core-ui.analytics :as analytics]))

(def interceptors [->local-store])

(defn- api-url []
  (if goog.DEBUG "http://localhost:8787" "https://immo-api.busqandote.com"))

;; ── Cofx ─────────────────────────────────────────────────────────────────────

(re-frame/reg-cofx
 :local-store-db
 (fn [cofx _]
   (assoc cofx :local-store-db
          (try
            (some->> (.getItem js/localStorage db/ls-key)
                     (cljs.reader/read-string))
            (catch :default _
              (.removeItem js/localStorage db/ls-key)
              nil)))))

;; ── Effects ──────────────────────────────────────────────────────────────────

(re-frame/reg-fx :analytics/form-submit
  (fn [{:keys [form-id cmd-type]}]
    (analytics/form-submit! form-id cmd-type)))

(re-frame/reg-fx :analytics/form-success
  (fn [{:keys [form-id cmd-type]}]
    (analytics/form-success! form-id cmd-type)))

(re-frame/reg-fx :analytics/form-error
  (fn [form-id]
    (analytics/form-error! form-id)))

(re-frame/reg-fx :rules/navigate
  (fn [intent] (rules/navigate-to! intent)))

(re-frame/reg-fx :rules/logout
  (fn [_] (rules/logout!)))

(re-frame/reg-fx :rules/set-submitting
  (fn [v] (rules/set-submitting! v)))

(re-frame/reg-fx :rules/set-landing-enabled
  (fn [v] (rules/set-landing-enabled! v)))

(re-frame/reg-fx :rules/on-success
  (fn [{:keys [form-id response]}] (rules/on-success! form-id response)))

(re-frame/reg-fx :rules/on-failure
  (fn [{:keys [form-id error]}] (rules/on-failure! form-id error)))

;; ── Events ───────────────────────────────────────────────────────────────────

(re-frame/reg-event-fx
 ::initialize-db
 (into [(re-frame/inject-cofx :local-store-db)] interceptors)
 (fn [{:keys [local-store-db]} _]
   {:db (merge db/default-db local-store-db)}))

(re-frame/reg-event-fx ::navigate
  [->local-store]
  (fn [{:keys [db]} [_ intent]]
    {:db             (assoc db :current-section intent)
     :rules/navigate intent}))

;; ── Public feature flags (pre-auth) ──────────────────────────────────────────
;; Decides e.g. whether unauthenticated visitors get the landing page or the
;; login form first. On failure we keep the optimistic default (landing on).

(re-frame/reg-event-fx ::load-public-features
  (fn [_ _]
    {:http-xhrio {:method          :get
                  :uri             (str (api-url) "/api/public-features")
                  :response-format (ajax-edn/edn-response-format)
                  :timeout         8000
                  :on-success      [::public-features-loaded]
                  :on-failure      [::public-features-error]}}))

(re-frame/reg-event-fx ::public-features-loaded
  (fn [_ [_ response]]
    {:rules/set-landing-enabled
     (boolean (some #(= "landing-page" %) (:features response)))}))

(re-frame/reg-event-fx ::public-features-error
  (fn [_ [_ error]]
    (js/console.warn "Loading public features failed:" (clj->js error))
    {}))

(re-frame/reg-event-fx ::restore-nav
  (fn [{:keys [db]} _]
    {:rules/navigate (get db :current-section :none)}))

(re-frame/reg-event-fx ::submit
  (fn [{:keys [db]} [_ form-id data]]
    (let [{:keys [data-path cmd-type]} (rules/form-command form-id)
          token                        (get-in db [:user :token] "")]
      {:db                    (assoc-in db data-path data)
       :rules/set-submitting  true
       :analytics/form-submit {:form-id form-id :cmd-type cmd-type}
       :http-xhrio            {:method          :post
                               :uri             (str (api-url) "/api/command")
                               :params          {:command cmd-type :data data}
                               :headers         {"Authorization" (str "Bearer " token)}
                               :format          (ajax-edn/edn-request-format)
                               :response-format (ajax-edn/edn-response-format)
                               :timeout         8000
                               :on-success      [::on-success form-id]
                               :on-failure      [::on-failure form-id]}})))

(defn- auth-error?
  [error]
  (let [status   (:status error)
        response (:response error)]
    (or (= 401 status)
        (= :unauthenticated (:error response))
        (= :unauthorized    (:error response)))))

(re-frame/reg-event-fx ::api-failure
  interceptors
  (fn [_ [_ on-failure error]]
    (if (auth-error? error)
      ;; Full reset — see ::logout above.
      {:db           {}
       :rules/logout nil}
      (when on-failure
        {:dispatch (conj (if (vector? on-failure) on-failure [on-failure]) error)}))))

(re-frame/reg-event-fx ::command
  (fn [{:keys [db]} [_ cmd-type data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/command")
                    :params          {:command cmd-type :data data}
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         8000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

;; ── Generic promise bridge ───────────────────────────────────────────────────
;; Lets a plain JS/React callback prop (which must return a value, not dispatch
;; an event) drive one of the http-xhrio-backed events above and get back a
;; real Promise instead of further re-frame dispatches.

(re-frame/reg-fx ::invoke-promise-fn
  (fn [{:keys [f value]}] (f value)))

(re-frame/reg-event-fx ::promise-settled
  (fn [_ [_ f value]]
    {::invoke-promise-fn {:f f :value value}}))

(defn request+
  "Dispatches the http event `event-id` (e.g. ::fints-connect) with `data`,
  returning a JS Promise that resolves/rejects with the response as a plain
  JS object (via clj->js) — for use as a React request/response prop."
  [event-id data]
  (js/Promise.
   (fn [resolve reject]
     (re-frame/dispatch
      [event-id data
       [::promise-settled (fn [v] (resolve (clj->js v)))]
       [::promise-settled (fn [v] (reject  (clj->js v)))]]))))

;; ── Live bank connection (FinTS) ─────────────────────────────────────────────
;; Credentials only ever travel in the one /fints/connect request body; they
;; are never kept in the re-frame db or local storage.

(re-frame/reg-event-fx ::fints-connect
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/fints/connect")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         90000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::fints-tan
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/fints/tan")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         90000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::fints-select-account
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/fints/select-account")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         90000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(defn fints-connect+
  "data: JS object {blz, bankUrl, userId, pin, fromDate, toDate}."
  [data]
  (request+ ::fints-connect
            {:blz       (aget data "blz")
             :bank-url  (aget data "bankUrl")
             :user-id   (aget data "userId")
             :pin       (aget data "pin")
             :from-date (aget data "fromDate")
             :to-date   (aget data "toDate")}))

(defn fints-submit-tan+
  "data: JS object {sessionId, tan}."
  [data]
  (request+ ::fints-tan {:session-id (aget data "sessionId") :tan (aget data "tan")}))

(defn fints-select-account+
  "data: JS object {sessionId, iban}."
  [data]
  (request+ ::fints-select-account {:session-id (aget data "sessionId") :iban (aget data "iban")}))

;; ── UK HMRC Making Tax Digital (sandbox groundwork) ─────────────────────────
;; /hmrc/connect returns an authorize-url the caller should navigate the
;; browser to; HMRC later redirects back to /hmrc/callback directly (no XHR
;; involved in that half), which is why there's no "hmrc-callback" event here.

(re-frame/reg-event-fx ::hmrc-connect
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/hmrc/connect")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         30000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::hmrc-disconnect
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/hmrc/disconnect")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         30000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::hmrc-submit-quarterly
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/hmrc/submit-quarterly")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         60000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::hmrc-submit-final
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/hmrc/submit-final")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         60000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::hmrc-refresh-obligations
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :post
                    :uri             (str (api-url) "/api/hmrc/obligations/refresh")
                    :params          data
                    :headers         {"Authorization" (str "Bearer " token)}
                    :format          (ajax-edn/edn-request-format)
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         30000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(defn hmrc-connect+
  []
  (request+ ::hmrc-connect {}))

(defn hmrc-disconnect+
  []
  (request+ ::hmrc-disconnect {}))

(defn hmrc-submit-quarterly+
  "data: JS object {businessId, taxYear, periodPayload, clientData}."
  [data]
  (request+ ::hmrc-submit-quarterly
            {:business-id    (aget data "businessId")
             :tax-year       (aget data "taxYear")
             :period-payload (aget data "periodPayload")
             :client-data    (aget data "clientData")}))

(defn hmrc-submit-final+
  "data: JS object {businessId, taxYear, clientData}."
  [data]
  (request+ ::hmrc-submit-final
            {:business-id (aget data "businessId")
             :tax-year    (aget data "taxYear")
             :client-data (aget data "clientData")}))

(defn hmrc-refresh-obligations+
  "data: JS object {businessId, fromDate, toDate}."
  [data]
  (request+ ::hmrc-refresh-obligations
            {:business-id (aget data "businessId")
             :from-date   (aget data "fromDate")
             :to-date     (aget data "toDate")}))

;; ── Query batching ───────────────────────────────────────────────────────────
;; Dozens of call sites (every domain's ::load-X event) dispatch ::query
;; independently — e.g. the dashboard's onLoadData fires ~20 of them
;; back-to-back on mount. Rather than touch every call site, ::query itself
;; just buffers its request; whichever buffered request is first to run
;; schedules one microtask-deferred flush, so every ::query dispatched
;; synchronously in the same burst (the common case — anything dispatched
;; from a plain function body, as onLoadData's dispatches are) rides along
;; in a single POST /api/query-batch instead of each firing its own
;; /api/query round trip. Call sites keep the exact same
;; (params on-success on-failure) signature and the exact same response
;; shape their on-success/on-failure handlers already expect.

(defonce ^:private query-batch-buffer (atom []))
(defonce ^:private query-batch-scheduled? (atom false))

(re-frame/reg-fx ::enqueue-query
  (fn [{:keys [query on-success on-failure]}]
    (swap! query-batch-buffer conj {:query query :on-success on-success :on-failure on-failure})
    (when (compare-and-set! query-batch-scheduled? false true)
      (.then (js/Promise.resolve nil)
             (fn [_] (re-frame/dispatch [::flush-query-batch]))))))

(re-frame/reg-event-fx ::query
  (fn [_ [_ params on-success on-failure]]
    {::enqueue-query {:query params :on-success on-success :on-failure on-failure}}))

(re-frame/reg-event-fx ::flush-query-batch
  (fn [{:keys [db]} _]
    (let [items (vec @query-batch-buffer)]
      (reset! query-batch-buffer [])
      (reset! query-batch-scheduled? false)
      (when (seq items)
        (let [token (get-in db [:user :token] "")]
          {:http-xhrio {:method          :post
                        :uri             (str (api-url) "/api/query-batch")
                        :params          {:queries (mapv :query items)}
                        :headers         {"Authorization" (str "Bearer " token)}
                        :format          (ajax-edn/edn-request-format)
                        :response-format (ajax-edn/edn-response-format)
                        :timeout         20000
                        :on-success      [::query-batch-success items]
                        :on-failure      [::query-batch-http-failure items]}})))))

(re-frame/reg-event-fx ::query-batch-success
  ;; Each item's own result is routed to its on-success, UNLESS that one
  ;; entity's read errored (e.g. feature-gated) — then its on-failure runs
  ;; instead, matching what a standalone /api/query call would have done
  ;; (a per-query {:error ...} there comes back as an HTTP 400, which fires
  ;; on-failure, not on-success).
  (fn [_ [_ items response]]
    {:fx (->> (map vector items (:results response))
              (keep (fn [[{:keys [on-success on-failure]} result]]
                      (if (:error result)
                        (when on-failure [:dispatch (conj (vec on-failure) {:response result})])
                        (when on-success [:dispatch (conj (vec on-success) result)]))))
              vec)}))

(re-frame/reg-event-fx ::query-batch-http-failure
  (fn [_ [_ items error]]
    (if (auth-error? error)
      {:db           {}
       :rules/logout nil}
      {:fx (->> items
                (keep (fn [{:keys [on-failure]}]
                        (when on-failure [:dispatch (conj (vec on-failure) error)])))
                vec)})))

;; ── Email inbox ──────────────────────────────────────────────────────────────
;; The email list/detail live in a Durable Object, not the EAV store, so they
;; are plain GETs rather than the generic /api/query entity dispatch.

(re-frame/reg-event-fx ::load-inbox
  (fn [{:keys [db]} [_ on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :get
                    :uri             (str (api-url) "/api/inbox")
                    :headers         {"Authorization" (str "Bearer " token)}
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         10000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::load-inbox-email
  (fn [{:keys [db]} [_ id on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :get
                    :uri             (str (api-url) "/api/inbox/" id)
                    :headers         {"Authorization" (str "Bearer " token)}
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         10000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

;; ── Super-admin: lead inbox (same rationale — content lives in a Durable
;; Object + R2, not the EAV store) ───────────────────────────────────────────

(re-frame/reg-event-fx ::load-lead-inbox
  (fn [{:keys [db]} [_ lead-id on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :get
                    :uri             (str (api-url) "/api/admin/leads/" lead-id "/inbox")
                    :headers         {"Authorization" (str "Bearer " token)}
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         10000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-event-fx ::load-lead-inbox-email
  (fn [{:keys [db]} [_ lead-id email-id on-success on-failure]]
    (let [token (get-in db [:user :token] "")]
      {:http-xhrio {:method          :get
                    :uri             (str (api-url) "/api/admin/leads/" lead-id "/inbox/" email-id)
                    :headers         {"Authorization" (str "Bearer " token)}
                    :response-format (ajax-edn/edn-response-format)
                    :timeout         10000
                    :on-success      on-success
                    :on-failure      [::api-failure on-failure]}})))

(re-frame/reg-sub ::attachment-download-url
  (fn [db [_ r2-key]]
    (str (api-url) "/api/admin/leads/attachments/" r2-key "?token=" (get-in db [:user :token] ""))))

(re-frame/reg-event-fx ::on-success
  [->local-store]
  (fn [{:keys [db]} [_ form-id response]]
    (let [{:keys [data-path cmd-type]} (rules/form-command form-id)
          db-update                    (rules/success-db-update form-id)]
      {:db                    (-> (db-update db response)
                                  (assoc-in data-path nil))
       :rules/on-success      {:form-id form-id :response response}
       :analytics/form-success {:form-id form-id :cmd-type cmd-type}})))

(re-frame/reg-event-fx ::on-failure
  (fn [{:keys [db]} [_ form-id error]]
    (let [db-update (rules/failure-db-update form-id)]
      {:db                  (db-update db error)
       :rules/on-failure    {:form-id form-id :error error}
       :analytics/form-error form-id})))

(re-frame/reg-event-fx ::logout
  [->local-store]
  (fn [_ _]
    ;; Full reset — see app.main-ui.events/sign-out for why a partial
    ;; (dissoc db :user) leaks stale cross-account state through the shared
    ;; "props-state" localStorage blob.
    {:db           {}
     :rules/logout nil}))

;; ── Admin dashboard events ────────────────────────────────────────────────────

(re-frame/reg-event-fx ::load-service-requests
  (fn [{:keys [db]} _]
    {:db       (assoc-in db [:admin :loading?] true)
     :http-xhrio {:method          :get
                  :uri             (str (api-url) "/api/admin/service-requests")
                  :headers         {"Authorization" (str "Bearer " (get-in db [:user :token]))}
                  :response-format (ajax-edn/edn-response-format)
                  :timeout         10000
                  :on-success      [::load-service-requests-success]
                  :on-failure      [::load-service-requests-failure]}}))

(re-frame/reg-event-db ::load-service-requests-success
  (fn [db [_ response]]
    (-> db
        (assoc-in [:admin :service-requests] (:data response))
        (assoc-in [:admin :loading?] false)
        (assoc-in [:admin :error] nil))))

(re-frame/reg-event-db ::load-service-requests-failure
  (fn [db _]
    (-> db
        (assoc-in [:admin :loading?] false)
        (assoc-in [:admin :error] "Failed to load service requests"))))

(re-frame/reg-event-fx ::contact-service-request
  (fn [{:keys [db]} [_ id price]]
    {:http-xhrio {:method          :post
                  :uri             (str (api-url) "/api/admin/contact")
                  :headers         {"Authorization" (str "Bearer " (get-in db [:user :token]))}
                  :params          {:id id :price price}
                  :format          (ajax-edn/edn-request-format)
                  :response-format (ajax-edn/edn-response-format)
                  :timeout         8000
                  :on-success      [::contact-service-request-success id price]
                  :on-failure      [::contact-service-request-failure]}}))

(re-frame/reg-event-db ::contact-service-request-success
  (fn [db [_ id price _response]]
    (update-in db [:admin :service-requests]
               (fn [reqs]
                 (mapv (fn [req]
                         (if (= (:db/id req) id)
                           (assoc req
                                  :service-request/status           "contacted"
                                  :service-request/negotiated-price price)
                           req))
                       reqs)))))

(re-frame/reg-event-db ::contact-service-request-failure
  (fn [db _]
    (assoc-in db [:admin :error] "Failed to update request")))

;; ── Admin tab navigation ──────────────────────────────────────────────────────

(re-frame/reg-event-fx ::admin-show-users
  (fn [{:keys [db]} _]
    {:db (assoc-in db [:admin :users-tab?] true)
     :dispatch [::load-users]}))

(re-frame/reg-event-db ::admin-show-requests
  (fn [db _]
    (-> db
        (assoc-in [:admin :users-tab?] false)
        (assoc-in [:admin :user-create-success?] false)
        (assoc-in [:admin :user-create-error] nil))))

;; ── User management events ────────────────────────────────────────────────────

(re-frame/reg-event-fx ::load-users
  (fn [{:keys [db]} _]
    {:db (assoc-in db [:admin :users-loading?] true)
     :http-xhrio {:method          :get
                  :uri             (str (api-url) "/api/admin/users")
                  :headers         {"Authorization" (str "Bearer " (get-in db [:user :token]))}
                  :response-format (ajax-edn/edn-response-format)
                  :timeout         10000
                  :on-success      [::load-users-success]
                  :on-failure      [::load-users-failure]}}))

(re-frame/reg-event-db ::load-users-success
  (fn [db [_ response]]
    (-> db
        (assoc-in [:admin :users] (:data response))
        (assoc-in [:admin :users-loading?] false)
        (assoc-in [:admin :users-error] nil))))

(re-frame/reg-event-db ::load-users-failure
  (fn [db _]
    (-> db
        (assoc-in [:admin :users-loading?] false)
        (assoc-in [:admin :users-error] "Failed to load users"))))

(re-frame/reg-event-fx ::create-user
  (fn [{:keys [db]} [_ user-data]]
    {:db (assoc-in db [:admin :user-create-loading?] true)
     :http-xhrio {:method          :post
                  :uri             (str (api-url) "/api/admin/users")
                  :headers         {"Authorization" (str "Bearer " (get-in db [:user :token]))}
                  :params          user-data
                  :format          (ajax-edn/edn-request-format)
                  :response-format (ajax-edn/edn-response-format)
                  :timeout         10000
                  :on-success      [::create-user-success]
                  :on-failure      [::create-user-failure]}}))

(re-frame/reg-event-fx ::create-user-success
  (fn [{:keys [db]} [_ _response]]
    {:db       (-> db
                   (assoc-in [:admin :user-create-loading?] false)
                   (assoc-in [:admin :user-create-success?] true)
                   (assoc-in [:admin :user-create-error] nil))
     :dispatch [::load-users]}))

(re-frame/reg-event-db ::create-user-failure
  (fn [db [_ error]]
    (-> db
        (assoc-in [:admin :user-create-loading?] false)
        (assoc-in [:admin :user-create-success?] false)
        (assoc-in [:admin :user-create-error]
                  (or (get-in error [:response :error])
                      "Failed to create user")))))
