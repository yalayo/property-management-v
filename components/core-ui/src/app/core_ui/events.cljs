(ns app.core-ui.events
  (:require [clojure.string :as str]
            [re-frame.core :as re-frame]
            [day8.re-frame.http-fx]
            [ajax.edn :as ajax-edn]
            [ajax.protocols :as ajax-protocols]
            [app.core-ui.db :as db]
            [app.core-ui.session-store :as session-store]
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
   (assoc cofx :local-store-db (session-store/restore))))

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

(re-frame/reg-fx ::clear-user-data
  (fn [{:keys [keep-session?]}] (session-store/clear! keep-session?)))

(def end-session
  "Effects that sign the user out and leave nothing about them behind, neither
  in memory nor in the browser."
  {:db               {}
   ::clear-user-data {}
   :rules/logout     nil})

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
      end-session
      (when on-failure
        {:dispatch (conj (if (vector? on-failure) on-failure [on-failure]) error)}))))

;; ── Requests ─────────────────────────────────────────────────────────────────

(declare schedule-flush! dispatches)

(re-frame/reg-fx ::write-started
  (fn [_] (.writeStarted session-store/query-cache)))

(re-frame/reg-fx ::write-finished
  (fn [changes]
    (let [cache      session-store/query-cache
          deliveries (.writeFinished cache changes)]
      (run! re-frame/dispatch (dispatches deliveries))
      (when (.hasWork cache) (schedule-flush!)))))

(re-frame/reg-event-fx ::answered
  (fn [_ [_ {:keys [generation write? handler]} response]]
    (when (= generation (session-store/current-generation))
      {:fx [(when write? [::write-finished (:changes response)])
            (when handler [:dispatch (conj (vec handler) response)])]})))

(defn- api-request
  "Effects for an authenticated request. `write?` marks one that may change
  the user's data: the kept lists take over the :changes in its answer or, if
  there are none, are checked afterwards."
  [db {:keys [method path params timeout write? on-success on-failure response-format]
       :or   {method :post response-format (ajax-edn/edn-response-format)}}]
  (let [answered (fn [handler]
                   [::answered {:generation (session-store/current-generation)
                                :write?     write?
                                :handler    handler}])]
    (cond-> {:http-xhrio (cond-> {:method          method
                                  :uri             (str (api-url) path)
                                  :headers         {"Authorization" (str "Bearer " (get-in db [:user :token] ""))}
                                  :response-format response-format
                                  :timeout         timeout
                                  :on-success      (answered on-success)
                                  :on-failure      (answered [::api-failure on-failure])}
                           (= method :post) (assoc :params params
                                                   :format (ajax-edn/edn-request-format)))}
      write? (assoc ::write-started nil))))

(defn- read-command? [cmd-type]
  (boolean (re-find #"^(admin-)?(get|list)-" (name cmd-type))))

(re-frame/reg-event-fx ::command
  (fn [{:keys [db]} [_ cmd-type data on-success on-failure]]
    (api-request db {:path       "/api/command"
                     :params     {:command cmd-type :data data}
                     :timeout    8000
                     :write?     (not (read-command? cmd-type))
                     :on-success on-success
                     :on-failure on-failure})))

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
    (api-request db {:path "/api/fints/connect" :params data :timeout 90000
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::fints-tan
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (api-request db {:path "/api/fints/tan" :params data :timeout 90000
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::fints-select-account
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (api-request db {:path "/api/fints/select-account" :params data :timeout 90000
                     :on-success on-success :on-failure on-failure})))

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
    (api-request db {:path "/api/hmrc/connect" :params data :timeout 30000 :write? true
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::hmrc-disconnect
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (api-request db {:path "/api/hmrc/disconnect" :params data :timeout 30000 :write? true
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::hmrc-submit-quarterly
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (api-request db {:path "/api/hmrc/submit-quarterly" :params data :timeout 60000 :write? true
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::hmrc-submit-final
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (api-request db {:path "/api/hmrc/submit-final" :params data :timeout 60000 :write? true
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::hmrc-refresh-obligations
  (fn [{:keys [db]} [_ data on-success on-failure]]
    (api-request db {:path "/api/hmrc/obligations/refresh" :params data :timeout 30000 :write? true
                     :on-success on-success :on-failure on-failure})))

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

;; ── Queries ──────────────────────────────────────────────────────────────────
;; Every list is read through ::query. It answers from the query cache where it
;; can (see /lib/queryCache.ts) and collects whatever has to go to the server
;; into one POST /api/query-batch, so callers can simply ask for what they need
;; as often as they like. A list that turns out to have changed later is handed
;; to the same on-success again.

(def ^:private answered-from-whole-list
  "Queries for one apartment or property that the organization-wide list
  already answers: [entity param] -> [result key, attribute to compare]."
  {[:cost :property-id]                     [:costs :cost/property-id]
   [:apartment-cost :apartment-id]          [:costs :apartment-cost/apartment-id]
   [:rent-payment :apartment-id]            [:rent-payments :rent-payment/apartment-id]
   [:mandatory-expense-config :property-id] [:mandatory-expense-configs :mandatory-expense-config/property-id]})

(defn- widen
  "[query to run, fn from its result to the one asked for]"
  [params]
  (or (some (fn [[[entity param] [result-key attr]]]
              (when (and (= entity (:entity params)) (some? (get params param)))
                (let [id (str (get params param))]
                  [(dissoc params param)
                   (fn [result]
                     (update result result-key (fn [xs] (filterv #(= id (str (get % attr))) xs))))])))
            answered-from-whole-list)
      [params identity]))

(defn- cache-owner [db]
  (let [{:keys [email org-id market]} (get-in db [:user :info])]
    (pr-str [email org-id market (boolean (get-in db [:impersonation :active?]))])))

(defonce ^:private flush-timer (atom nil))

(defn- schedule-flush! []
  (when-not @flush-timer
    (reset! flush-timer (js/setTimeout (fn []
                                         (reset! flush-timer nil)
                                         (re-frame/dispatch [::flush-queries]))
                                       20))))

(defn recheck-queries!
  "Asks the server whether the lists in use are still current, unless that
  happened within the last minute."
  []
  (.recheck session-store/query-cache 60000)
  (when (.hasWork session-store/query-cache) (schedule-flush!)))

(re-frame/reg-fx ::ask
  (fn [{:keys [owner params on-success on-failure]}]
    (let [cache          session-store/query-cache
          [query narrow] (widen params)]
      (.open cache owner)
      (when-let [kept (.ask cache (pr-str (into (sorted-map) query)) query
                            #js {:id        (pr-str on-success)
                                 :narrow    narrow
                                 :onSuccess on-success
                                 :onFailure on-failure})]
        (re-frame/dispatch (conj (vec on-success) (narrow (.-result kept)))))
      (when (.hasWork cache) (schedule-flush!)))))

(re-frame/reg-event-fx ::query
  (fn [{:keys [db]} [_ params on-success on-failure]]
    {::ask {:owner (cache-owner db) :params params :on-success on-success :on-failure on-failure}}))

(re-frame/reg-event-fx ::flush-queries
  (fn [{:keys [db]} _]
    (let [requests   (.take session-store/query-cache)
          generation (session-store/current-generation)]
      (when (pos? (alength requests))
        {:http-xhrio {:method          :post
                      :uri             (str (api-url) "/api/query-batch")
                      :params          {:deltas? true
                                         :queries (mapv (fn [^js r]
                                                         (cond-> (.-query r)
                                                           (.-version r) (assoc :if-changed-since (.-version r))))
                                                       requests)}
                      :headers         {"Authorization" (str "Bearer " (get-in db [:user :token] ""))}
                      :format          (ajax-edn/edn-request-format)
                      :response-format (ajax-edn/edn-response-format)
                      :timeout         20000
                      :on-success      [::query-batch-success generation requests]
                      :on-failure      [::query-batch-failure generation requests]}}))))

(defn- dispatches [deliveries]
  (keep (fn [^js d]
          (let [^js to (.-subscriber d)]
            (if-let [error (.-error d)]
              (when-let [on-failure (.-onFailure to)]
                (conj (vec on-failure) error))
              (conj (vec (.-onSuccess to)) ((.-narrow to) (.-result d))))))
        deliveries))

(defn- deliver [deliveries]
  {:fx (mapv (fn [event] [:dispatch event]) (dispatches deliveries))})

(re-frame/reg-event-fx ::query-batch-success
  ;; An entity's own error (e.g. feature-gated) reaches its on-failure in the
  ;; shape a failed HTTP call has.
  (fn [_ [_ generation requests {:keys [results versions]}]]
    (when (= generation (session-store/current-generation))
      (let [cache      session-store/query-cache
            deliveries (.receive cache requests (into-array results) (into-array versions))]
        (when (.hasWork cache) (schedule-flush!))
        (deliver (map (fn [^js d]
                        (if-let [error (.-error d)]
                          #js {:subscriber (.-subscriber d) :error {:response error}}
                          d))
                      deliveries))))))

(re-frame/reg-event-fx ::query-batch-failure
  interceptors
  (fn [_ [_ generation requests error]]
    (when (= generation (session-store/current-generation))
      (if (auth-error? error)
        end-session
        (deliver (.fail session-store/query-cache requests error))))))

;; ── Email inbox ──────────────────────────────────────────────────────────────
;; The email list/detail live in a Durable Object, not the EAV store, so they
;; are plain GETs rather than the generic /api/query entity dispatch.

(re-frame/reg-event-fx ::load-inbox
  (fn [{:keys [db]} [_ on-success on-failure]]
    (api-request db {:method :get :path "/api/inbox" :timeout 10000
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::load-inbox-email
  (fn [{:keys [db]} [_ id on-success on-failure]]
    (api-request db {:method :get :path (str "/api/inbox/" id) :timeout 10000
                     :on-success on-success :on-failure on-failure})))

;; ── Super-admin: lead inbox (same rationale — content lives in a Durable
;; Object + R2, not the EAV store) ───────────────────────────────────────────

(re-frame/reg-event-fx ::load-lead-inbox
  (fn [{:keys [db]} [_ lead-id on-success on-failure]]
    (api-request db {:method :get :path (str "/api/admin/leads/" lead-id "/inbox") :timeout 10000
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::load-lead-inbox-email
  (fn [{:keys [db]} [_ lead-id email-id on-success on-failure]]
    (api-request db {:method :get :path (str "/api/admin/leads/" lead-id "/inbox/" email-id) :timeout 10000
                     :on-success on-success :on-failure on-failure})))

(re-frame/reg-event-fx ::load-attachment
  (fn [{:keys [db]} [_ r2-key on-success on-failure]]
    (api-request db {:method          :get
                     :path            (str "/api/admin/leads/attachments/"
                                           (str/join "/" (map js/encodeURIComponent (str/split r2-key #"/"))))
                     :timeout         60000
                     :response-format {:read         ajax-protocols/-body
                                       :type         :blob
                                       :description  "file"
                                       :content-type "*/*"}
                     :on-success      on-success
                     :on-failure      on-failure})))

(defn- save-file! [blob filename]
  (let [url (.createObjectURL js/URL blob)
        a   (.createElement js/document "a")]
    (set! (.-href a) url)
    (set! (.-download a) filename)
    (.click a)
    (js/setTimeout #(.revokeObjectURL js/URL url) 1000)))

(defn download-attachment+
  "Saves a lead e-mail's attachment on the user's computer. Fetched here
  instead of linked to, so that the login token never becomes part of a URL."
  [r2-key filename]
  (.then (request+ ::load-attachment r2-key) #(save-file! % filename)))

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
    end-session))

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
