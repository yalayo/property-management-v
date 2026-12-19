(ns app.main-ui.events
  (:require [re-frame.core :as re-frame :refer [after]]
            [cljs.reader]
            [app.main-ui.db :as db]
            [day8.re-frame.http-fx]
            [ajax.edn :as ajax-edn]
            [app.auth-ui.config :as config]
            [app.core-ui.events :as core-events]))

(def local-storage-interceptor (after db/db->local-store))

(re-frame/reg-event-db
 ::change-active-section
 [local-storage-interceptor]
 (fn [db [_ id _]]
   (js/console.log "Id: " id)
   (assoc-in db [:ui :active-section] id)))

(re-frame/reg-event-db
 ::update-sign-in
 [local-storage-interceptor]
 (fn [db [_ id val]]
   (assoc-in db [:user :sign-in :form id] val)))

(re-frame/reg-event-db
 ::update-sign-up
 [local-storage-interceptor]
 (fn [db [_ id val]]
   (assoc-in db [:user :sign-up :form id] val)))

(re-frame/reg-event-fx
 ::get-plans
 (fn [{:keys [db]} [_ base-url]]
   {:http-xhrio {:method          :get
                 :uri             (str base-url "/api/plans")
                 :response-format (ajax-edn/edn-response-format)
                 :timeout         8000
                 :on-success      [::get-plans-successfull]
                 :on-failure      [::get-plans-error]}}))

(re-frame/reg-event-db
 ::get-plans-successfull
 [local-storage-interceptor]
 (fn [db [_ response]]
   (-> db
       (assoc-in [:home :plans] response)
       (assoc-in [:home :loading-plans] false))))

(re-frame/reg-event-fx
 ::get-plans-error
 (fn [{:keys [_]} [_ error]]
   (js/console.error "Loading plans failed:" error)
   {}))

(re-frame/reg-event-db
 ::update-sign-up
 [local-storage-interceptor]
 (fn [db [_ id val]]
   (assoc-in db [:user :sign-up :form id] val)))

(re-frame/reg-event-fx
 ::sign-up
 (fn [{:keys [db]} config]
   {:http-xhrio {:method          :post
                 :uri             (str (:api-url config) "/api/sign-up")
                 :params          (get-in db [:user :sign-up :form])
                 :format          (ajax-edn/edn-request-format)
                 :response-format (ajax-edn/edn-response-format)
                 :timeout         8000
                 :on-success      [::signed-up]
                 :on-failure      [::sign-up-error]}}))

(re-frame/reg-event-db
 ::signed-up
 [local-storage-interceptor]
 (fn [db [_ response]]
   (assoc-in db [:user :token] response)))

(re-frame/reg-event-fx
 ::sign-up-error
 (fn [{:keys [_]} [_ error]]
   (js/console.error "Signup failed:" error)
   {}))

(re-frame/reg-event-db
 ::show-sign-up
 [local-storage-interceptor]
 (fn [db [_ _]]
   (assoc-in db [:user :active-form] :sign-up)))

(re-frame/reg-event-fx
 ::sign-out
 [local-storage-interceptor]
 (fn [_ _]
   ;; Full reset, not just (dissoc db :user) — this db is a single shared
   ;; localStorage blob ("props-state") across every *-ui component, so
   ;; leaving stale keys around (market, selected apartment/tenant, MTD
   ;; tax-year, survey progress, etc.) bleeds into the next login in this
   ;; browser, even for a different org/market. A fresh login re-fetches
   ;; everything it needs anyway.
   {:db           {}
    :rules/logout nil}))

(re-frame/reg-event-db
 ::set-dashboard-tab
 [local-storage-interceptor]
 (fn [db [_ tab]]
   (assoc-in db [:ui :dashboard-tab] tab)))

(re-frame/reg-event-fx
 ::navigate-to-apartments
 [local-storage-interceptor]
 (fn [{:keys [db]} [_ property]]
   {:db       (assoc-in db [:ui :selected-property] property)
    :dispatch [:app.apartment-ui.events/set-property-filter property]}))

(re-frame/reg-event-fx
 ::load-admin-users
 (fn [{:keys [db]} _]
   {:db         (assoc-in db [:admin :loading?] true)
    :dispatch   [::core-events/query
                 {:entity :admin-users}
                 [::admin-users-loaded]
                 [::admin-users-error]]}))

(re-frame/reg-event-db
 ::admin-users-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :users] (:users response))
       (assoc-in [:admin :loading?] false))))

(re-frame/reg-event-db
 ::admin-users-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :loading?] false)))

(re-frame/reg-event-db
 ::admin-set-plan-ok
 (fn [db [_ email tier _response]]
   (update-in db [:admin :users]
              (fn [users]
                (mapv (fn [u] (if (= (:email u) email) (assoc u :plan tier) u))
                      (or users []))))))

(re-frame/reg-event-db
 ::admin-set-plan-error
 (fn [db [_ _error]]
   db))

(re-frame/reg-event-fx
 ::admin-set-plan
 (fn [{:keys [_db]} [_ email tier]]
   {:dispatch [::core-events/command
               :admin-set-plan
               {:email email :tier tier}
               [::admin-set-plan-ok email tier]
               [::admin-set-plan-error]]}))

(re-frame/reg-event-db
 ::admin-set-org-demo-ok
 (fn [db [_ email demo _response]]
   (update-in db [:admin :users]
              (fn [users]
                (mapv (fn [u] (if (= (:email u) email) (assoc u :demo demo) u))
                      (or users []))))))

(re-frame/reg-event-db
 ::admin-set-org-demo-error
 (fn [db [_ _error]]
   db))

(re-frame/reg-event-fx
 ::admin-set-org-demo
 (fn [{:keys [_db]} [_ email demo]]
   {:dispatch [::core-events/command
               :admin-set-org-demo
               {:email email :demo demo}
               [::admin-set-org-demo-ok email demo]
               [::admin-set-org-demo-error]]}))

;; ── Super-admin: set an org's Hausverwaltung type (WEG vs. Miete) ───────────
;; See FIRE.md's WEG section and app.controller.core/handle-admin-set-management-type! —
;; this also grants/clears the org's section-weg feature-override server-side,
;; so the optimistic local update below only needs to touch :management-type;
;; the next ::load-admin-users/::load-org-features refresh will reflect the
;; feature-flag side effect too.

(re-frame/reg-event-db
 ::admin-set-management-type-ok
 (fn [db [_ email management-type _response]]
   (update-in db [:admin :users]
              (fn [users]
                (mapv (fn [u] (if (= (:email u) email) (assoc u :management-type management-type) u))
                      (or users []))))))

(re-frame/reg-event-db
 ::admin-set-management-type-error
 (fn [db [_ _error]]
   db))

(re-frame/reg-event-fx
 ::admin-set-management-type
 (fn [{:keys [_db]} [_ email management-type]]
   {:dispatch [::core-events/command
               :admin-set-management-type
               {:email email :management-type management-type}
               [::admin-set-management-type-ok email management-type]
               [::admin-set-management-type-error]]}))

;; ── Super-admin: reset a user's password ─────────────────────────────────────

(re-frame/reg-event-fx
 ::admin-set-password
 (fn [{:keys [db]} [_ email password]]
   {:db       (assoc-in db [:admin :password-status] {:email email :state :saving})
    :dispatch [::core-events/command
               :admin-set-password
               {:email email :password password}
               [::admin-set-password-ok email]
               [::admin-set-password-error email]]}))

(re-frame/reg-event-db
 ::admin-set-password-ok
 (fn [db [_ email _response]]
   (assoc-in db [:admin :password-status] {:email email :state :success})))

(re-frame/reg-event-db
 ::admin-set-password-error
 (fn [db [_ email error]]
   (assoc-in db [:admin :password-status]
             {:email email
              :state :error
              :error (or (get-in error [:response :error]) :unknown)})))

(re-frame/reg-event-db
 ::admin-clear-password-status
 (fn [db _]
   (update db :admin dissoc :password-status)))

(re-frame/reg-event-fx
 ::load-survey-questions
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:admin :questions-loading?] true)
    :dispatch [::core-events/query
               {:entity :survey-questions}
               [::survey-questions-loaded]
               [::survey-questions-error]]}))

(re-frame/reg-event-db
 ::survey-questions-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :questions] (:questions response))
       (assoc-in [:admin :questions-loading?] false))))

(re-frame/reg-event-db
 ::survey-questions-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :questions-loading?] false)))

(re-frame/reg-event-fx
 ::admin-create-question
 (fn [{:keys [_db]} [_ text order market]]
   {:dispatch [::core-events/command
               :admin-create-question
               {:text text :order order :market market}
               [::survey-questions-mutated]
               [::survey-questions-error]]}))

(re-frame/reg-event-fx
 ::admin-update-question
 (fn [{:keys [_db]} [_ id text market]]
   {:dispatch [::core-events/command
               :admin-update-question
               ;; market: "DE"/"UK" to restrict, "" (or nil) to clear back to
               ;; "shown to every market" — see handle-admin-update-question!.
               {:id id :text text :market (or market "")}
               [::survey-questions-mutated]
               [::survey-questions-error]]}))

(re-frame/reg-event-fx
 ::admin-delete-question
 (fn [{:keys [_db]} [_ id]]
   {:dispatch [::core-events/command
               :admin-delete-question
               {:id id}
               [::survey-questions-mutated]
               [::survey-questions-error]]}))

(re-frame/reg-event-fx
 ::survey-questions-mutated
 (fn [{:keys [_db]} _]
   {:dispatch [::load-survey-questions]}))

;; ---------------------------------------------------------------------------
;; Feature flags
;; ---------------------------------------------------------------------------

;; Current org's effective-enabled feature keys — used to gate the app.
(re-frame/reg-event-fx
 ::load-org-features
 (fn [{:keys [_db]} _]
   {:dispatch [::core-events/query
               {:entity :org-features}
               [::org-features-loaded]
               [::org-features-error]]}))

(re-frame/reg-event-db
 ::org-features-loaded
 [local-storage-interceptor]
 (fn [db [_ response]]
   (assoc-in db [:features :enabled] (:features response))))

(re-frame/reg-event-db
 ::org-features-error
 (fn [db [_ _error]]
   db))

;; Super-admin: global feature catalog
(re-frame/reg-event-fx
 ::load-admin-features
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:admin :features-loading?] true)
    :dispatch [::core-events/query
               {:entity :admin-features}
               [::admin-features-loaded]
               [::admin-features-error]]}))

(re-frame/reg-event-db
 ::admin-features-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :features] (:features response))
       (assoc-in [:admin :features-loading?] false))))

(re-frame/reg-event-db
 ::admin-features-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :features-loading?] false)))

(re-frame/reg-event-fx
 ::admin-features-mutated
 (fn [{:keys [_db]} _]
   {:dispatch [::load-admin-features]}))

(re-frame/reg-event-fx
 ::admin-create-feature
 (fn [{:keys [_db]} [_ data]]
   {:dispatch [::core-events/command
               :admin-create-feature
               data
               [::admin-features-mutated]
               [::admin-features-error]]}))

(re-frame/reg-event-fx
 ::admin-update-feature
 (fn [{:keys [_db]} [_ id data]]
   {:dispatch [::core-events/command
               :admin-update-feature
               (assoc data :id id)
               [::admin-features-mutated]
               [::admin-features-error]]}))

(re-frame/reg-event-fx
 ::admin-delete-feature
 (fn [{:keys [_db]} [_ id]]
   {:dispatch [::core-events/command
               :admin-delete-feature
               {:id id}
               [::admin-features-mutated]
               [::admin-features-error]]}))

;; Super-admin: per-organization overrides for one user's org
(re-frame/reg-event-fx
 ::load-org-feature-overrides
 (fn [{:keys [db]} [_ email]]
   {:db       (-> db
                  (assoc-in [:admin :org-features-loading?] true)
                  (assoc-in [:admin :org-features-email] email))
    :dispatch [::core-events/query
               {:entity :admin-org-features :email email}
               [::org-feature-overrides-loaded]
               [::org-feature-overrides-error]]}))

(re-frame/reg-event-db
 ::org-feature-overrides-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :org-features] (:features response))
       (assoc-in [:admin :org-features-loading?] false))))

(re-frame/reg-event-db
 ::org-feature-overrides-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :org-features-loading?] false)))

(re-frame/reg-event-fx
 ::admin-set-org-feature
 (fn [{:keys [_db]} [_ email feature-key enabled]]
   {:dispatch [::core-events/command
               :admin-set-org-feature
               {:email email :feature-key feature-key :enabled enabled}
               [::load-org-feature-overrides email]
               [::org-feature-overrides-error]]}))

;; Super-admin: per-user overrides (e.g. fire-architecture) — a feature in
;; userScopedFeatureKeys has no per-org override concept, only this.
(re-frame/reg-event-fx
 ::load-user-feature-access
 (fn [{:keys [db]} [_ email]]
   {:db       (-> db
                  (assoc-in [:admin :user-feature-access-loading?] true)
                  (assoc-in [:admin :user-feature-access-error] nil))
    :dispatch [::core-events/query
               {:entity :admin-user-features :email email}
               [::user-feature-access-loaded]
               [::user-feature-access-error]]}))

(re-frame/reg-event-db
 ::user-feature-access-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :user-feature-access] response)
       (assoc-in [:admin :user-feature-access-loading?] false))))

(re-frame/reg-event-db
 ::user-feature-access-error
 (fn [db [_ error]]
   (-> db
       (assoc-in [:admin :user-feature-access] nil)
       (assoc-in [:admin :user-feature-access-loading?] false)
       (assoc-in [:admin :user-feature-access-error] (get-in error [:response :error])))))

(re-frame/reg-event-fx
 ::admin-set-user-feature
 (fn [{:keys [_db]} [_ email feature-key enabled]]
   {:dispatch [::core-events/command
               :admin-set-user-feature
               {:email email :feature-key feature-key :enabled enabled}
               [::load-user-feature-access email]
               [::user-feature-access-error]]}))

(re-frame/reg-event-db
 ::clear-user-feature-access
 (fn [db _]
   (-> db
       (assoc-in [:admin :user-feature-access] nil)
       (assoc-in [:admin :user-feature-access-loading?] false)
       (assoc-in [:admin :user-feature-access-error] nil))))

;; ---------------------------------------------------------------------------
;; Impersonation
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::admin-impersonate-user
 (fn [{:keys [db]} [_ email]]
   {:dispatch [::core-events/command
               :admin-impersonate
               {:email email}
               [::impersonation-ok]
               [::impersonation-error]]}))

(re-frame/reg-event-db
 ::impersonation-ok
 [local-storage-interceptor]
 (fn [db [_ response]]
   (let [original-token (get-in db [:user :token])
         original-info  (get-in db [:user :info])]
     {:impersonation   {:active?     true
                        :admin-token original-token
                        :admin-info  original-info}
      :current-section :dashboard
      :user            {:token      (:token response)
                        :info       (:user response)
                        :logged-in? true}})))

(re-frame/reg-event-db
 ::impersonation-error
 (fn [db [_ _error]]
   (js/console.error "Impersonation failed")
   db))

(re-frame/reg-event-db
 ::exit-impersonation
 [local-storage-interceptor]
 (fn [db _]
   (let [admin-token (get-in db [:impersonation :admin-token])
         admin-info  (get-in db [:impersonation :admin-info])]
     {:current-section :dashboard
      :user            {:token      admin-token
                        :info       admin-info
                        :logged-in? true}})))

;; ---------------------------------------------------------------------------
;; Admin export / import
;; ---------------------------------------------------------------------------

(re-frame/reg-fx
 :download-edn-file
 (fn [{:keys [data filename]}]
   (let [content (pr-str data)
         blob    (js/Blob. #js [content] #js {:type "text/plain"})
         url     (.createObjectURL js/URL blob)
         a       (.createElement js/document "a")]
     (set! (.-href a) url)
     (set! (.-download a) filename)
     (.appendChild (.-body js/document) a)
     (.click a)
     (.removeChild (.-body js/document) a)
     (.revokeObjectURL js/URL url))))

(re-frame/reg-event-fx
 ::admin-export-data
 (fn [{:keys [db]} [_ email]]
   {:db       (assoc-in db [:admin :exporting?] true)
    :dispatch [::core-events/command
               :admin-export
               {:email email}
               [::admin-export-success]
               [::admin-export-error]]}))

(re-frame/reg-event-fx
 ::admin-export-success
 (fn [{:keys [db]} [_ response]]
   {:db                (assoc-in db [:admin :exporting?] false)
    :download-edn-file {:data     response
                        :filename (str "export-" (.getTime (js/Date.)) ".edn")}}))

(re-frame/reg-event-db
 ::admin-export-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :exporting?] false)))

(re-frame/reg-event-fx
 ::admin-import-raw-edn
 (fn [{:keys [db]} [_ edn-string]]
   {:db       (assoc-in db [:admin :importing?] true)
    :dispatch [::core-events/command
               :admin-import
               (cljs.reader/read-string edn-string)
               [::admin-import-success]
               [::admin-import-error]]}))

(re-frame/reg-event-db
 ::admin-import-success
 (fn [db [_ _response]]
   (assoc-in db [:admin :importing?] false)))

(re-frame/reg-event-db
 ::admin-import-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :importing?] false)))

;; ---------------------------------------------------------------------------
;; Org user management
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::load-org-users
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:team :loading?] true)
    :dispatch [::core-events/query
               {:entity :org-users}
               [::org-users-loaded]
               [::org-users-error]]}))

(re-frame/reg-event-db
 ::org-users-loaded
 [local-storage-interceptor]
 (fn [db [_ response]]
   (-> db
       (assoc-in [:team :users] (:users response))
       (assoc-in [:team :loading?] false))))

(re-frame/reg-event-db
 ::org-users-error
 (fn [db [_ _error]]
   (assoc-in db [:team :loading?] false)))

(re-frame/reg-event-fx
 ::create-org-user
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:team :saving?] true)
    :dispatch [::core-events/command
               :create-org-user
               data
               [::org-user-created]
               [::org-user-save-error]]}))

(re-frame/reg-event-fx
 ::org-user-created
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:team :saving?] false)
    :dispatch [::load-org-users]}))

(re-frame/reg-event-fx
 ::update-org-user-sections
 (fn [{:keys [db]} [_ membership-id sections]]
   {:db       (assoc-in db [:team :saving?] true)
    :dispatch [::core-events/command
               :update-org-user-sections
               {:membership-id membership-id :sections sections}
               [::org-user-sections-updated]
               [::org-user-save-error]]}))

(re-frame/reg-event-fx
 ::org-user-sections-updated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:team :saving?] false)
    :dispatch [::load-org-users]}))

(re-frame/reg-event-fx
 ::delete-org-user
 (fn [{:keys [db]} [_ account-id membership-id]]
   {:db       (assoc-in db [:team :saving?] true)
    :dispatch [::core-events/command
               :delete-org-user
               {:account-id account-id :membership-id membership-id}
               [::org-user-deleted]
               [::org-user-save-error]]}))

(re-frame/reg-event-fx
 ::org-user-deleted
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:team :saving?] false)
    :dispatch [::load-org-users]}))

(re-frame/reg-event-db
 ::org-user-save-error
 (fn [db [_ _error]]
   (assoc-in db [:team :saving?] false)))

;; ---------------------------------------------------------------------------
;; Audit log
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::load-audit-log
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:audit-log :loading?] true)
    :dispatch [::core-events/query
               {:entity :audit-log}
               [::audit-log-loaded]
               [::audit-log-error]]}))

(re-frame/reg-event-db
 ::audit-log-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:audit-log :transactions] (:transactions response))
       (assoc-in [:audit-log :loading?] false))))

(re-frame/reg-event-db
 ::audit-log-error
 (fn [db _]
   (assoc-in db [:audit-log :loading?] false)))

;; ---------------------------------------------------------------------------
;; Trial
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::pause-trial
 (fn [{:keys [_db]} _]
   {:dispatch [::core-events/command
               :pause-trial
               {}
               [::trial-updated]
               [::trial-error]]}))

(re-frame/reg-event-fx
 ::resume-trial
 (fn [{:keys [_db]} _]
   {:dispatch [::core-events/command
               :resume-trial
               {}
               [::trial-updated]
               [::trial-error]]}))

(re-frame/reg-event-db
 ::trial-updated
 [local-storage-interceptor]
 (fn [db [_ response]]
   (assoc-in db [:user :info :trial] (:trial response))))

(re-frame/reg-event-db
 ::trial-error
 (fn [db [_ _error]]
   db))

(re-frame/reg-event-fx
 ::admin-pause-trial
 (fn [{:keys [_db]} [_ email]]
   {:dispatch [::core-events/command
               :admin-pause-trial
               {:email email}
               [::admin-trial-updated email]
               [::admin-users-error]]}))

(re-frame/reg-event-fx
 ::admin-resume-trial
 (fn [{:keys [_db]} [_ email]]
   {:dispatch [::core-events/command
               :admin-resume-trial
               {:email email}
               [::admin-trial-updated email]
               [::admin-users-error]]}))

(re-frame/reg-event-fx
 ::admin-extend-trial
 (fn [{:keys [_db]} [_ email extra-days]]
   {:dispatch [::core-events/command
               :admin-extend-trial
               {:email email :extra-days extra-days}
               [::admin-trial-updated email]
               [::admin-users-error]]}))

(re-frame/reg-event-db
 ::admin-trial-updated
 (fn [db [_ email response]]
   (update-in db [:admin :users]
              (fn [users]
                (mapv (fn [u] (if (= (:email u) email) (assoc u :trial (:trial response)) u))
                      (or users []))))))

;; ---------------------------------------------------------------------------
;; Inbound email inbox
;; ---------------------------------------------------------------------------

(def ^:private mailbox-domain "busqandote.com")

(re-frame/reg-event-fx
 ::load-inbox-address
 (fn [{:keys [_db]} _]
   {:dispatch [::core-events/query
               {:entity :org-mailbox}
               [::inbox-address-loaded]
               [::inbox-error]]}))

(re-frame/reg-event-db
 ::inbox-address-loaded
 (fn [db [_ response]]
   (assoc-in db [:inbox :address] (str (:mailbox-id response) "@" mailbox-domain))))

(re-frame/reg-event-fx
 ::load-inbox
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:inbox :loading?] true)
    :dispatch [::core-events/load-inbox
               [::inbox-loaded]
               [::inbox-error]]}))

(re-frame/reg-event-db
 ::inbox-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:inbox :emails] (or (:emails response) []))
       (assoc-in [:inbox :loading?] false))))

(re-frame/reg-event-db
 ::inbox-error
 (fn [db [_ _error]]
   (-> db
       (assoc-in [:inbox :loading?] false)
       (assoc-in [:inbox :detail-loading?] false))))

(re-frame/reg-event-fx
 ::select-inbox-email
 (fn [{:keys [db]} [_ id]]
   {:db       (-> db
                  (assoc-in [:inbox :selected-id] id)
                  (assoc-in [:inbox :detail-loading?] true))
    :dispatch [::core-events/load-inbox-email id
               [::inbox-email-loaded]
               [::inbox-error]]}))

(re-frame/reg-event-db
 ::inbox-email-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:inbox :selected] response)
       (assoc-in [:inbox :detail-loading?] false))))

(re-frame/reg-event-db
 ::clear-selected-inbox-email
 (fn [db _]
   (update db :inbox dissoc :selected :selected-id)))

;; ---------------------------------------------------------------------------
;; Super-admin: leads CRM
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::load-admin-leads
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:admin :leads-loading?] true)
    :dispatch [::core-events/query
               {:entity :admin-leads}
               [::admin-leads-loaded]
               [::admin-leads-error]]}))

(re-frame/reg-event-db
 ::admin-leads-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :leads] (:leads response))
       (assoc-in [:admin :leads-loading?] false))))

(re-frame/reg-event-db
 ::admin-leads-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :leads-loading?] false)))

(re-frame/reg-event-fx
 ::admin-leads-mutated
 (fn [{:keys [_db]} _]
   {:dispatch [::load-admin-leads]}))

;; ---------------------------------------------------------------------------
;; Super-admin: satisfaction votes + written feedback
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::load-admin-satisfaction-votes
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:admin :satisfaction-loading?] true)
    :dispatch [::core-events/query
               {:entity :admin-satisfaction-votes}
               [::admin-satisfaction-votes-loaded]
               [::admin-satisfaction-votes-error]]}))

(re-frame/reg-event-db
 ::admin-satisfaction-votes-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :satisfaction-votes]   (:votes response))
       (assoc-in [:admin :satisfaction-summary] (:summary response))
       (assoc-in [:admin :satisfaction-loading?] false))))

(re-frame/reg-event-db
 ::admin-satisfaction-votes-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :satisfaction-loading?] false)))

;; ---------------------------------------------------------------------------
;; Super-admin: in-app feedback inbox (logged-in users, tagged by org/account
;; and UI section — see app.controller.core/handle-admin-list-app-feedback!)
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::load-admin-app-feedback
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:admin :app-feedback-loading?] true)
    :dispatch [::core-events/query
               {:entity :admin-app-feedback}
               [::admin-app-feedback-loaded]
               [::admin-app-feedback-error]]}))

(re-frame/reg-event-db
 ::admin-app-feedback-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :app-feedback]         (:feedback response))
       (assoc-in [:admin :app-feedback-loading?] false))))

(re-frame/reg-event-db
 ::admin-app-feedback-error
 (fn [db [_ _error]]
   (assoc-in db [:admin :app-feedback-loading?] false)))

(re-frame/reg-event-fx
 ::admin-create-lead
 (fn [{:keys [_db]} [_ data]]
   {:dispatch [::core-events/command
               :admin-create-lead
               data
               [::admin-leads-mutated]
               [::admin-leads-error]]}))

(re-frame/reg-event-fx
 ::admin-update-lead
 (fn [{:keys [_db]} [_ id data]]
   {:dispatch [::core-events/command
               :admin-update-lead
               (assoc data :id id)
               [::admin-leads-mutated]
               [::admin-leads-error]]}))

(re-frame/reg-event-fx
 ::admin-delete-lead
 (fn [{:keys [_db]} [_ id]]
   {:dispatch [::core-events/command
               :admin-delete-lead
               {:id id}
               [::admin-leads-mutated]
               [::admin-leads-error]]}))

(re-frame/reg-event-fx
 ::admin-send-lead-email
 (fn [{:keys [db]} [_ id subject message]]
   {:db       (assoc-in db [:admin :lead-email-sending?] id)
    :dispatch [::core-events/command
               :admin-send-lead-email
               {:id id :subject subject :message message}
               [::admin-send-lead-email-done]
               [::admin-send-lead-email-done]]}))

(re-frame/reg-event-fx
 ::admin-send-lead-email-done
 (fn [{:keys [db]} [_ response]]
   {:db       (assoc-in db [:admin :lead-email-sending?] nil)
    :dispatch [::load-admin-leads]}))

(re-frame/reg-event-fx
 ::admin-load-lead-inbox
 (fn [{:keys [db]} [_ lead-id]]
   {:db       (-> db
                  (assoc-in [:admin :lead-inbox :lead-id] lead-id)
                  (assoc-in [:admin :lead-inbox :loading?] true))
    :dispatch [::core-events/load-lead-inbox lead-id
               [::admin-lead-inbox-loaded]
               [::admin-lead-inbox-error]]}))

(re-frame/reg-event-db
 ::admin-lead-inbox-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :lead-inbox :emails] (or (:emails response) []))
       (assoc-in [:admin :lead-inbox :loading?] false))))

(re-frame/reg-event-db
 ::admin-lead-inbox-error
 (fn [db [_ _error]]
   (-> db
       (assoc-in [:admin :lead-inbox :loading?] false)
       (assoc-in [:admin :lead-inbox :detail-loading?] false))))

(re-frame/reg-event-fx
 ::admin-select-lead-inbox-email
 (fn [{:keys [db]} [_ email-id]]
   {:db       (-> db
                  (assoc-in [:admin :lead-inbox :selected-id] email-id)
                  (assoc-in [:admin :lead-inbox :detail-loading?] true))
    :dispatch [::core-events/load-lead-inbox-email
               (get-in db [:admin :lead-inbox :lead-id]) email-id
               [::admin-lead-inbox-email-loaded]
               [::admin-lead-inbox-error]]}))

(re-frame/reg-event-db
 ::admin-lead-inbox-email-loaded
 (fn [db [_ response]]
   (-> db
       (assoc-in [:admin :lead-inbox :selected] response)
       (assoc-in [:admin :lead-inbox :detail-loading?] false))))

(re-frame/reg-event-db
 ::admin-clear-lead-inbox
 (fn [db _]
   (update db :admin dissoc :lead-inbox)))

;; ---------------------------------------------------------------------------
;; Self-service: link a lead's prior email thread to the account the
;; person just signed up with (see components/controller/.../handle-link-
;; lead-to-account!) — entered manually, or carried in an invite link's
;; ?lead= query param.
;; ---------------------------------------------------------------------------

(re-frame/reg-event-fx
 ::link-lead-to-account
 (fn [{:keys [db]} [_ unique-id]]
   {:db       (assoc-in db [:lead-link :status] "saving")
    :dispatch [::core-events/command
               :link-lead-to-account
               {:unique-id unique-id}
               [::lead-link-done]
               [::lead-link-error]]}))

(re-frame/reg-event-db
 ::lead-link-done
 (fn [db _]
   (assoc-in db [:lead-link :status] "success")))

(re-frame/reg-event-db
 ::lead-link-error
 (fn [db [_ error]]
   (-> db
       (assoc-in [:lead-link :status] "error")
       (assoc-in [:lead-link :error] (:error error)))))
