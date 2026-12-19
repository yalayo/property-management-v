(ns app.main-ui.subs
  (:require [re-frame.core :as re-frame]))

(re-frame/reg-sub
 ::active-section
 (fn [db]
   (get-in db [:ui :active-section] "home")))

(re-frame/reg-sub
 ::current-user
 (fn [db _]
   (get-in db [:user :info])))

(re-frame/reg-sub
 ::survey-email
 (fn [db _]
   (get-in db [:survey :email] "")))

(re-frame/reg-sub
 ::selected-property
 (fn [db _]
   (get-in db [:ui :selected-property])))

(re-frame/reg-sub
 ::dashboard-tab
 (fn [db _]
   (get-in db [:ui :dashboard-tab] "overview")))

(re-frame/reg-sub
 ::has-active-plan?
 (fn [db _]
   (let [plan  (get-in db [:user :info :plan])
         trial (get-in db [:user :info :trial])]
     (or (some? plan)
         (and (some? trial) (= "active" (:status trial)))))))

(re-frame/reg-sub
 ::trial-info
 (fn [db _]
   (get-in db [:user :info :trial])))

(re-frame/reg-sub
 ::is-super-admin?
 (fn [db _]
   (true? (get-in db [:user :info :superadmin]))))

(re-frame/reg-sub
 ::admin-users
 (fn [db _]
   (get-in db [:admin :users] [])))

(re-frame/reg-sub
 ::admin-loading?
 (fn [db _]
   (get-in db [:admin :loading?] false)))

(re-frame/reg-sub
 ::survey-questions
 (fn [db _]
   (get-in db [:admin :questions] [])))

(re-frame/reg-sub
 ::survey-questions-loading?
 (fn [db _]
   (get-in db [:admin :questions-loading?] false)))

(re-frame/reg-sub
 ::is-impersonating?
 (fn [db _]
   (true? (get-in db [:impersonation :active?]))))

(re-frame/reg-sub
 ::impersonated-user-email
 (fn [db _]
   (get-in db [:user :info :email])))

(re-frame/reg-sub
 ::admin-exporting?
 (fn [db _]
   (get-in db [:admin :exporting?] false)))

(re-frame/reg-sub
 ::admin-importing?
 (fn [db _]
   (get-in db [:admin :importing?] false)))

(re-frame/reg-sub
 ::user-role
 (fn [db _]
   (get-in db [:user :info :role])))

(re-frame/reg-sub
 ::user-sections
 (fn [db _]
   (get-in db [:user :info :sections])))

(re-frame/reg-sub
 ::user-market
 (fn [db _]
   (get-in db [:user :info :market])))

(re-frame/reg-sub
 ::admin-password-status
 (fn [db _]
   (get-in db [:admin :password-status])))

(re-frame/reg-sub
 ::org-features
 (fn [db _]
   (get-in db [:features :enabled])))

(re-frame/reg-sub
 ::admin-features
 (fn [db _]
   (get-in db [:admin :features] [])))

(re-frame/reg-sub
 ::admin-features-loading?
 (fn [db _]
   (get-in db [:admin :features-loading?] false)))

(re-frame/reg-sub
 ::admin-org-features
 (fn [db _]
   (get-in db [:admin :org-features] [])))

(re-frame/reg-sub
 ::admin-org-features-loading?
 (fn [db _]
   (get-in db [:admin :org-features-loading?] false)))

(re-frame/reg-sub
 ::admin-org-features-email
 (fn [db _]
   (get-in db [:admin :org-features-email])))

(re-frame/reg-sub
 ::admin-user-feature-access
 (fn [db _]
   (get-in db [:admin :user-feature-access])))

(re-frame/reg-sub
 ::admin-user-feature-access-loading?
 (fn [db _]
   (get-in db [:admin :user-feature-access-loading?] false)))

(re-frame/reg-sub
 ::admin-user-feature-access-error
 (fn [db _]
   (some-> (get-in db [:admin :user-feature-access-error]) name)))

(re-frame/reg-sub
 ::org-users
 (fn [db _]
   (get-in db [:team :users] [])))

(re-frame/reg-sub
 ::org-users-loading?
 (fn [db _]
   (get-in db [:team :loading?] false)))

(re-frame/reg-sub
 ::org-users-saving?
 (fn [db _]
   (get-in db [:team :saving?] false)))

(re-frame/reg-sub
 ::audit-log-transactions
 (fn [db _]
   (get-in db [:audit-log :transactions] [])))

(re-frame/reg-sub
 ::audit-log-loading?
 (fn [db _]
   (get-in db [:audit-log :loading?] false)))

(re-frame/reg-sub
 ::inbox-address
 (fn [db _]
   (get-in db [:inbox :address])))

(re-frame/reg-sub
 ::inbox-emails
 (fn [db _]
   (or (get-in db [:inbox :emails]) [])))

(re-frame/reg-sub
 ::inbox-loading?
 (fn [db _]
   (get-in db [:inbox :loading?] false)))

(re-frame/reg-sub
 ::inbox-selected
 (fn [db _]
   (get-in db [:inbox :selected])))

(re-frame/reg-sub
 ::inbox-selected-id
 (fn [db _]
   (get-in db [:inbox :selected-id])))

(re-frame/reg-sub
 ::inbox-detail-loading?
 (fn [db _]
   (get-in db [:inbox :detail-loading?] false)))

;; ---------------------------------------------------------------------------
;; Super-admin: leads CRM
;; ---------------------------------------------------------------------------

(re-frame/reg-sub
 ::admin-leads
 (fn [db _]
   (get-in db [:admin :leads] [])))

(re-frame/reg-sub
 ::admin-leads-loading?
 (fn [db _]
   (get-in db [:admin :leads-loading?] false)))

;; ---------------------------------------------------------------------------
;; Super-admin: satisfaction votes + written feedback
;; ---------------------------------------------------------------------------

(re-frame/reg-sub
 ::admin-satisfaction-votes
 (fn [db _]
   (get-in db [:admin :satisfaction-votes] [])))

(re-frame/reg-sub
 ::admin-satisfaction-summary
 (fn [db _]
   (get-in db [:admin :satisfaction-summary])))

(re-frame/reg-sub
 ::admin-satisfaction-loading?
 (fn [db _]
   (get-in db [:admin :satisfaction-loading?] false)))

;; ---------------------------------------------------------------------------
;; Super-admin: in-app feedback inbox
;; ---------------------------------------------------------------------------

(re-frame/reg-sub
 ::admin-app-feedback
 (fn [db _]
   (get-in db [:admin :app-feedback] [])))

(re-frame/reg-sub
 ::admin-app-feedback-loading?
 (fn [db _]
   (get-in db [:admin :app-feedback-loading?] false)))

(re-frame/reg-sub
 ::admin-lead-email-sending?
 (fn [db _]
   (get-in db [:admin :lead-email-sending?])))

(re-frame/reg-sub
 ::admin-lead-inbox-emails
 (fn [db _]
   (or (get-in db [:admin :lead-inbox :emails]) [])))

(re-frame/reg-sub
 ::admin-lead-inbox-loading?
 (fn [db _]
   (get-in db [:admin :lead-inbox :loading?] false)))

(re-frame/reg-sub
 ::admin-lead-inbox-detail-loading?
 (fn [db _]
   (get-in db [:admin :lead-inbox :detail-loading?] false)))

(re-frame/reg-sub
 ::admin-lead-inbox-selected
 (fn [db _]
   (get-in db [:admin :lead-inbox :selected])))

(re-frame/reg-sub
 ::admin-lead-inbox-selected-id
 (fn [db _]
   (get-in db [:admin :lead-inbox :selected-id])))

(re-frame/reg-sub
 ::lead-link-status
 (fn [db _]
   (get-in db [:lead-link :status])))

(re-frame/reg-sub
 ::lead-link-error
 (fn [db _]
   (get-in db [:lead-link :error])))