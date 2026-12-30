(ns app.main-ui.views
  (:require [reagent.core  :as r]
            [re-frame.core :as re-frame]
            [app.main-ui.subs   :as subs]
            [app.main-ui.events :as events]
            [app.main-ui.analytics :as analytics]
            [app.auth-ui.views      :as auth]
            [app.register-ui.interface :as register]
            [app.plans-ui.interface :as plans-ui]
            [app.property-ui.interface :as property-ui]
            [app.property-ui.subs :as property-subs]
            [app.property-ui.events :as property-events]
            [app.apartment-ui.interface :as apartment-ui]
            [app.apartment-ui.subs     :as apartment-subs]
            [app.apartment-ui.events   :as apartment-events]
            [app.tenant-ui.interface   :as tenant-ui]
            [app.tenant-ui.subs        :as tenant-subs]
            [app.tenant-ui.events      :as tenant-events]
            [app.payment-ui.interface  :as payment-ui]
            [app.cost-ui.subs         :as cost-subs]
            [app.cost-ui.events       :as cost-events]
            [app.rent-ui.subs         :as rent-subs]
            [app.rent-ui.events       :as rent-events]
            [app.letter.billing       :as billing]
            [app.survey-ui.views :as survey]
            [app.tax-ui.views    :as tax-ui]
            [app.tax-ui.subs     :as tax-subs]
            [app.tax-ui.events   :as tax-events]
            [app.accounting-ui.subs   :as accounting-subs]
            [app.accounting-ui.events :as accounting-events]
            [app.weg-ui.interface     :as weg-ui]
            [app.feedback-ui.events   :as feedback-events]
            [app.feedback-ui.subs     :as feedback-subs]
            [app.core-ui.events       :as core-events]
            ;; React page imports (thin wrappers — no separate Polylith component needed)
            ["/pages/main$default"                :as main-js]
            ["/pages/home$default"                :as home-js]
            ["/pages/dashboard$default"           :as dashboard-js]
            ["/pages/onboarding$default"          :as onboarding-js]
            ["/pages/bank-accounts$default"       :as bank-accounts-js]
            ["/pages/change-password$default"     :as change-password-js]
            ["/pages/subscription-tiers$default"  :as subscription-tiers-js]
            ["/pages/waiting-list$default"        :as waiting-list-js]
            ["/pages/features-pricing$default"    :as features-pricing-js]
            ["/pages/not-found$default"           :as not-found-js]
            ["/components/settings/ExpenseTypes$default"  :as expense-types-js]
            ["/components/admin/AdminPanel$default"       :as admin-panel-js]
            ["/components/team/OrgUserManager$default"   :as org-user-manager-js]
            ["/components/team/AuditLog$default"          :as audit-log-js]
            ["/components/inbox/Inbox$default"            :as inbox-js]))

(def main              (r/adapt-react-class main-js))
(def home              (r/adapt-react-class home-js))
(def dashboard         (r/adapt-react-class dashboard-js))
(def onboarding        (r/adapt-react-class onboarding-js))
(def bank-accounts     (r/adapt-react-class bank-accounts-js))
(def change-password   (r/adapt-react-class change-password-js))
(def subscription-tiers (r/adapt-react-class subscription-tiers-js))
(def waiting-list      (r/adapt-react-class waiting-list-js))
(def features-pricing  (r/adapt-react-class features-pricing-js))
(def not-found         (r/adapt-react-class not-found-js))
(def expense-types-comp  (r/adapt-react-class expense-types-js))
(def admin-panel         (r/adapt-react-class admin-panel-js))
(def org-user-manager    (r/adapt-react-class org-user-manager-js))
(def audit-log-comp      (r/adapt-react-class audit-log-js))
(def inbox-comp          (r/adapt-react-class inbox-js))

(defn component [{:keys []}]
  (let [active               @(re-frame/subscribe [::subs/active-section])
        current-user         @(re-frame/subscribe [::subs/current-user])
        survey-email         @(re-frame/subscribe [::subs/survey-email])
        properties           @(re-frame/subscribe [::property-subs/properties])
        prop-loading?        @(re-frame/subscribe [::property-subs/loading?])
        prop-saving?         @(re-frame/subscribe [::property-subs/saving?])
        prop-save-error      @(re-frame/subscribe [::property-subs/save-error])
        prop-just-saved?     @(re-frame/subscribe [::property-subs/just-saved?])
        all-apartments       @(re-frame/subscribe [::apartment-subs/apartments])
        all-garages          @(re-frame/subscribe [::apartment-subs/garages])
        apts-loading?        @(re-frame/subscribe [::apartment-subs/loading?])
        apts-saving?         @(re-frame/subscribe [::apartment-subs/saving?])
        selected-apt-id      @(re-frame/subscribe [::apartment-subs/selected-apartment-id])
        selected-garage-id   @(re-frame/subscribe [::apartment-subs/selected-garage-id])
        selected-tenant-id   @(re-frame/subscribe [::tenant-subs/selected-tenant-id])
        tenants              @(re-frame/subscribe [::tenant-subs/tenants])
        tenants-loading?     @(re-frame/subscribe [::tenant-subs/loading?])
        tenants-saving?      @(re-frame/subscribe [::tenant-subs/saving?])
        persons-changes      @(re-frame/subscribe [::tenant-subs/persons-changes])
        persons-loaded?      @(re-frame/subscribe [::tenant-subs/persons-changes-loaded?])
        on-after-assign      (fn []
                               (tenant-ui/load-tenants)
                               (re-frame/dispatch [::rent-events/load-all-tenant-mieten]))
        costs                @(re-frame/subscribe [::cost-subs/costs])
        costs-loading?       @(re-frame/subscribe [::cost-subs/loading?])
        costs-saving?        @(re-frame/subscribe [::cost-subs/saving?])
        apt-costs            @(re-frame/subscribe [::cost-subs/apartment-costs])
        apt-costs-loading?   @(re-frame/subscribe [::cost-subs/apt-costs-loading?])
        apt-costs-saving?    @(re-frame/subscribe [::cost-subs/apt-costs-saving?])
        apt-cost-save-error? @(re-frame/subscribe [::cost-subs/apt-cost-save-error?])
        mandatory-expense-configs    @(re-frame/subscribe [::cost-subs/mandatory-expense-configs])
        mandatory-expense-saving?    @(re-frame/subscribe [::cost-subs/mandatory-expense-configs-saving?])
        all-mandatory-expense-configs @(re-frame/subscribe [::cost-subs/all-mandatory-expense-configs])
        property-recurring-expenses  @(re-frame/subscribe [::cost-subs/property-recurring-expenses])
        property-cashflow-entries    @(re-frame/subscribe [::cost-subs/property-cashflow-entries])
        property-monthly-overview    @(re-frame/subscribe [::cost-subs/property-monthly-overview])
        property-controlling-saving? @(re-frame/subscribe [::cost-subs/property-controlling-saving?])
        org-controlling-overview     @(re-frame/subscribe [::cost-subs/org-monthly-controlling-overview])
        rent-payments        @(re-frame/subscribe [::rent-subs/rent-payments])
        rent-loading?        @(re-frame/subscribe [::rent-subs/loading?])
        rent-saving?         @(re-frame/subscribe [::rent-subs/saving?])
        tenant-mieten        @(re-frame/subscribe [::rent-subs/tenant-mieten])
        miete-saving?        @(re-frame/subscribe [::rent-subs/miete-saving?])
        expense-types        @(re-frame/subscribe [::cost-subs/expense-types])
        expense-types-loading? @(re-frame/subscribe [::cost-subs/expense-types-loading?])
        expense-types-saving?  @(re-frame/subscribe [::cost-subs/expense-types-saving?])
        expense-types-error?   @(re-frame/subscribe [::cost-subs/expense-types-save-error?])
        dashboard-tab        @(re-frame/subscribe [::subs/dashboard-tab])
        all-costs            @(re-frame/subscribe [::cost-subs/all-costs])
        all-apt-costs        @(re-frame/subscribe [::cost-subs/all-apt-costs])
        all-rent-payments    @(re-frame/subscribe [::cost-subs/all-rent-payments])
        garage-payments      @(re-frame/subscribe [::rent-subs/garage-payments])
        contract-templates   @(re-frame/subscribe [::rent-subs/contract-templates])
        contract-templates-saving? @(re-frame/subscribe [::rent-subs/contract-templates-saving?])
        contract-template-paragraphs @(re-frame/subscribe [::rent-subs/contract-template-paragraphs])
        contract-template-paragraphs-saving? @(re-frame/subscribe [::rent-subs/contract-template-paragraphs-saving?])
        has-active-plan?     @(re-frame/subscribe [::subs/has-active-plan?])
        is-super-admin?      @(re-frame/subscribe [::subs/is-super-admin?])
        is-impersonating?    @(re-frame/subscribe [::subs/is-impersonating?])
        can-create?          (or has-active-plan? is-super-admin? is-impersonating?)
        admin-users          @(re-frame/subscribe [::subs/admin-users])
        admin-loading?       @(re-frame/subscribe [::subs/admin-loading?])
        admin-exporting?     @(re-frame/subscribe [::subs/admin-exporting?])
        admin-importing?     @(re-frame/subscribe [::subs/admin-importing?])
        survey-questions     @(re-frame/subscribe [::subs/survey-questions])
        survey-q-loading?    @(re-frame/subscribe [::subs/survey-questions-loading?])
        org-features         @(re-frame/subscribe [::subs/org-features])
        admin-features       @(re-frame/subscribe [::subs/admin-features])
        admin-features-loading? @(re-frame/subscribe [::subs/admin-features-loading?])
        admin-org-features   @(re-frame/subscribe [::subs/admin-org-features])
        admin-org-features-loading? @(re-frame/subscribe [::subs/admin-org-features-loading?])
        admin-user-feature-access @(re-frame/subscribe [::subs/admin-user-feature-access])
        admin-user-feature-access-loading? @(re-frame/subscribe [::subs/admin-user-feature-access-loading?])
        admin-user-feature-access-error   @(re-frame/subscribe [::subs/admin-user-feature-access-error])
        admin-password-status @(re-frame/subscribe [::subs/admin-password-status])
        admin-leads           @(re-frame/subscribe [::subs/admin-leads])
        admin-leads-loading?  @(re-frame/subscribe [::subs/admin-leads-loading?])
        admin-satisfaction-votes   @(re-frame/subscribe [::subs/admin-satisfaction-votes])
        admin-satisfaction-summary @(re-frame/subscribe [::subs/admin-satisfaction-summary])
        admin-satisfaction-loading? @(re-frame/subscribe [::subs/admin-satisfaction-loading?])
        admin-app-feedback         @(re-frame/subscribe [::subs/admin-app-feedback])
        admin-app-feedback-loading? @(re-frame/subscribe [::subs/admin-app-feedback-loading?])
        feedback-dialog-open? @(re-frame/subscribe [::feedback-subs/dialog-open?])
        feedback-saving?      @(re-frame/subscribe [::feedback-subs/saving?])
        feedback-save-error   @(re-frame/subscribe [::feedback-subs/save-error])
        admin-lead-email-sending? @(re-frame/subscribe [::subs/admin-lead-email-sending?])
        admin-lead-inbox-emails  @(re-frame/subscribe [::subs/admin-lead-inbox-emails])
        admin-lead-inbox-loading? @(re-frame/subscribe [::subs/admin-lead-inbox-loading?])
        admin-lead-inbox-detail-loading? @(re-frame/subscribe [::subs/admin-lead-inbox-detail-loading?])
        admin-lead-inbox-selected @(re-frame/subscribe [::subs/admin-lead-inbox-selected])
        admin-lead-inbox-selected-id @(re-frame/subscribe [::subs/admin-lead-inbox-selected-id])
        impersonated-email   @(re-frame/subscribe [::subs/impersonated-user-email])
        tax-configs          @(re-frame/subscribe [::tax-subs/tax-configs])
        tax-loans            @(re-frame/subscribe [::tax-subs/loans])
        user-role            @(re-frame/subscribe [::subs/user-role])
        user-sections        @(re-frame/subscribe [::subs/user-sections])
        user-market          @(re-frame/subscribe [::subs/user-market])
        org-users            @(re-frame/subscribe [::subs/org-users])
        org-users-loading?   @(re-frame/subscribe [::subs/org-users-loading?])
        org-users-saving?    @(re-frame/subscribe [::subs/org-users-saving?])
        audit-log-txns       @(re-frame/subscribe [::subs/audit-log-transactions])
        audit-log-loading?   @(re-frame/subscribe [::subs/audit-log-loading?])
        trial-info           @(re-frame/subscribe [::subs/trial-info])
        inbox-address        @(re-frame/subscribe [::subs/inbox-address])
        inbox-emails         @(re-frame/subscribe [::subs/inbox-emails])
        inbox-loading?       @(re-frame/subscribe [::subs/inbox-loading?])
        inbox-selected       @(re-frame/subscribe [::subs/inbox-selected])
        inbox-detail-loading? @(re-frame/subscribe [::subs/inbox-detail-loading?])
        bank-accounts        @(re-frame/subscribe [::cost-subs/bank-accounts])
        bank-statements      @(re-frame/subscribe [::cost-subs/bank-statements])
        bank-accounts-loading? @(re-frame/subscribe [::cost-subs/bank-accounts-loading?])
        bank-accounts-saving?  @(re-frame/subscribe [::cost-subs/bank-accounts-saving?])
        nk-settlements       @(re-frame/subscribe [::cost-subs/nebenkosten-settlements])
        nk-settlements-saving? @(re-frame/subscribe [::cost-subs/nk-settlements-saving?])
        nk-outstandings      @(re-frame/subscribe [::cost-subs/nk-outstandings])
        nk-explanation-views @(re-frame/subscribe [::cost-subs/nk-explanation-views])
        on-explanation-opened (fn [data]
                                (let [d (js->clj data :keywordize-keys true)]
                                  (re-frame/dispatch
                                   [::cost-events/record-nk-explanation-view
                                    {:apartment-id (:apartmentId d)
                                     :tenant-id    (:tenantId d)
                                     :year         (:year d)}])))
        tax-incomes          @(re-frame/subscribe [::tax-subs/tax-incomes])
        tax-expenses         @(re-frame/subscribe [::tax-subs/tax-expenses])
        tax-maintenances     @(re-frame/subscribe [::tax-subs/maintenances])
        journal-entries      @(re-frame/subscribe [::accounting-subs/journal-entries])
        journal-saving?      @(re-frame/subscribe [::accounting-subs/saving?])
        acc-onboarding       @(re-frame/subscribe [::accounting-subs/onboarding])
        opening-balances     @(re-frame/subscribe [::accounting-subs/opening-balances])
        acc-onboarding-loaded? @(re-frame/subscribe [::accounting-subs/onboarding-loaded?])]
    [:<>
     [main
      {:activeComponent
       (r/as-element
       (case active         
         "onboarding"         [onboarding {}]
         "bank-accounts"      [bank-accounts {:user                  current-user
                                              :bankAccounts          (clj->js bank-accounts)
                                              :bankAccountsLoading   bank-accounts-loading?
                                              :bankAccountsSaving    bank-accounts-saving?
                                              :onCreateBankAccount   (when can-create?
                                                                       (fn [data]
                                                                         (let [d (js->clj data :keywordize-keys true)]
                                                                           (re-frame/dispatch
                                                                            [::cost-events/create-bank-account
                                                                             {:iban        (:iban d)
                                                                              :owner       (:owner d)
                                                                              :bank-name   (:bankName d)
                                                                              :description (:description d)}]))))
                                              :onUpdateBankAccount   (when can-create?
                                                                       (fn [data]
                                                                         (let [d (js->clj data :keywordize-keys true)]
                                                                           (re-frame/dispatch
                                                                            [::cost-events/update-bank-account
                                                                             {:id          (:id d)
                                                                              :iban        (:iban d)
                                                                              :owner       (:owner d)
                                                                              :bank-name   (:bankName d)
                                                                              :description (:description d)}]))))
                                              :onDeleteBankAccount   (when can-create?
                                                                       (fn [id]
                                                                         (re-frame/dispatch [::cost-events/delete-bank-account id])))
                                              :onNavigateToDashboard #(re-frame/dispatch [::events/change-active-section "home"])}]
         "change-password"    [change-password {:user current-user}]
         "subscription-tiers" [subscription-tiers {}]
         "waiting-list"       [waiting-list
                               {:email         survey-email
                                :onViewPricing #(re-frame/dispatch [::events/change-active-section "features-pricing"])
                                :onGoHome      #(re-frame/dispatch [::events/change-active-section "home"])
                                :onSelectPlan  (fn [tier-id]
                                                 (re-frame/dispatch [::events/change-active-section "payment"])
                                                 (payment-ui/select-tier tier-id))}]
         "features-pricing"   [features-pricing
                               {:email        survey-email
                                :onSignIn     (when-not current-user #(re-frame/dispatch [::events/change-active-section "auth"]))
                                :onSignUp     (when-not current-user #(re-frame/dispatch [::events/change-active-section "register"]))
                                :onGoHome     #(re-frame/dispatch [::events/change-active-section "home"])
                                :onSelectPlan (fn [tier-id]
                                                (re-frame/dispatch [::events/change-active-section "payment"])
                                                (payment-ui/select-tier tier-id))}]
         "plans"              [plans-ui/component {:id "plans"}]
         "payment"            [payment-ui/component {}]
         [dashboard
          ;; Switching users (impersonation) starts from a fresh dashboard.
          {:key                (:email current-user)
           :onLogout           #(re-frame/dispatch [::events/sign-out])
           :isReadOnly         (not can-create?)
           :onUpgrade          #(re-frame/dispatch [::events/change-active-section "features-pricing"])
           :activeTab          dashboard-tab
           :onChangeTab        #(re-frame/dispatch [::events/set-dashboard-tab %])
           :userKey            (:email current-user)
           :onLoadData         (fn []
                                 (property-ui/load-properties)
                                 (re-frame/dispatch [::apartment-events/load-apartments])
                                 (re-frame/dispatch [::tenant-events/load-tenants])
                                 (re-frame/dispatch [::cost-events/load-expense-types])
                                 (re-frame/dispatch [::cost-events/load-all-costs])
                                 (re-frame/dispatch [::cost-events/load-all-apt-costs])
                                 (re-frame/dispatch [::cost-events/load-all-mandatory-expense-configs])
                                 (re-frame/dispatch [::cost-events/load-all-rent-payments])
                                 (re-frame/dispatch [::rent-events/load-all-garage-payments])
                                 (re-frame/dispatch [::rent-events/load-all-tenant-mieten])
                                 (re-frame/dispatch [::rent-events/load-all-contract-templates])
                                 (re-frame/dispatch [::rent-events/load-all-contract-template-paragraphs])
                                 (re-frame/dispatch [::apartment-events/load-garages])
                                 (re-frame/dispatch [::tax-events/load-tax-data])
                                 (re-frame/dispatch [::cost-events/load-bank-accounts])
                                 (re-frame/dispatch [::cost-events/load-bank-statements])
                                 (re-frame/dispatch [::tenant-events/load-residents-count-changes])
                                 (re-frame/dispatch [::cost-events/load-nebenkosten-settlements])
                                 (re-frame/dispatch [::cost-events/load-nk-outstandings])
                                 (re-frame/dispatch [::cost-events/load-nk-explanation-views])
                                 (re-frame/dispatch [::tax-events/load-tax-incomes])
                                 (re-frame/dispatch [::tax-events/load-tax-expenses])
                                 (when (= "UK" user-market)
                                   (re-frame/dispatch [::tax-events/load-uk-rental-incomes])
                                   (re-frame/dispatch [::tax-events/load-uk-rental-expenses])
                                   (re-frame/dispatch [::tax-events/load-hmrc-connection])
                                   (re-frame/dispatch [::tax-events/load-uk-obligations])
                                   (re-frame/dispatch [::tax-events/load-uk-mtd-submissions]))
                                 (re-frame/dispatch [::accounting-events/load-journal-entries])
                                 (re-frame/dispatch [::accounting-events/load-accounting-onboarding])
                                 (re-frame/dispatch [::events/load-org-features])
                                 (when-let [tier (js/localStorage.getItem "pm-pending-plan")]
                                   (js/localStorage.removeItem "pm-pending-plan")
                                   (re-frame/dispatch [::events/change-active-section "payment"])
                                   (payment-ui/select-tier tier)))
           :garages            (clj->js all-garages)
           :properties         (clj->js properties)
           :propertiesLoading  prop-loading?
           :apartmentsLoading  apts-loading?
           :isSaving           prop-saving?
           :propSaveError      (when prop-save-error (name prop-save-error))
           :propJustSaved      prop-just-saved?
           :tenants            (clj->js tenants)
           :tenantsLoading     tenants-loading?
           :apartments         (clj->js all-apartments)
           :latePayments       (clj->js [])
           :paymentsLoading    false
           :apartmentsView     (r/as-element [apartment-ui/component
                                              {:properties         properties
                                               :is-read-only?      (not can-create?)
                                               :market             (or user-market "DE")
                                               :tenants            tenants
                                               :expense-types      expense-types
                                               :all-costs          all-costs
                                               :on-after-assign    on-after-assign
                                               :on-update-tenant   (fn [id data]
                                                                     (let [d (js->clj data :keywordize-keys true)]
                                                                       (re-frame/dispatch
                                                                        [::tenant-events/update-tenant id
                                                                         {:first-name        (:firstName d)
                                                                          :last-name         (:lastName d)
                                                                          :email             (:email d)
                                                                          :phone             (:phone d)
                                                                          :start-date        (:startDate d)
                                                                          :end-date          (:endDate d)
                                                                          :birthday          (:birthday d)
                                                                          :household-members (:householdMembers d)
                                                                          :residents-count   (:residentsCount d)
                        :kaltmiete         (:kaltmiete d)
                        :nebenkosten-warm  (:nebenkostenWarm d)
                        :deposit           (:deposit d)
                        :street            (:street d)
                        :postal-city       (:postalCity d)
                        :archived          (:archived d)}])))
                                               :tenants-saving?    tenants-saving?
                                               :apt-costs          (clj->js apt-costs)
                                               :apt-costs-loading?    apt-costs-loading?
                                               :apt-costs-saving?     apt-costs-saving?
                                               :apt-cost-save-error?  apt-cost-save-error?
                                               :on-clear-apt-cost-error (fn [] (re-frame/dispatch [::cost-events/clear-apt-cost-error]))
                                               :on-load-apt-costs  (fn [apt-id]
                                                                     (re-frame/dispatch [::cost-events/load-apartment-costs apt-id]))
                                               :on-add-apt-cost    (fn [data]
                                                                     (let [d (js->clj data :keywordize-keys true)]
                                                                       (re-frame/dispatch
                                                                        [::cost-events/create-apartment-cost
                                                                         (cond-> {:apartment-id (:apartmentId d)
                                                                                  :line         (:line d)
                                                                                  :name         (:name d)
                                                                                  :year         (:year d)
                                                                                  :value        (:value d)
                                                                                  :verteiler    (:verteiler d)
                                                                                  :anteil       (:anteil d)
                                                                                  :schluessel   (:schluessel d)}
                                                                           (:tenantId d) (assoc :tenant-id (:tenantId d)))])))
                                               :on-update-apt-cost (fn [data]
                                                                     (let [d (js->clj data :keywordize-keys true)]
                                                                       (re-frame/dispatch
                                                                        [::cost-events/update-apartment-cost
                                                                         {:id          (:id d)
                                                                          :value       (:value d)
                                                                          :verteiler   (:verteiler d)
                                                                          :anteil      (:anteil d)
                                                                          :schluessel  (:schluessel d)
                                                                          :skip        (:skip d)}])))
                                               :on-delete-apt-cost          (fn [id]
                                                                              (re-frame/dispatch [::cost-events/delete-apartment-cost id]))
                                               :rent-payments               (clj->js rent-payments)
                                               :rent-loading?               rent-loading?
                                               :rent-saving?                rent-saving?
                                               :on-load-rent-payments       (fn [apt-id]
                                                                              (re-frame/dispatch [::rent-events/load-rent-payments apt-id]))
                                               :on-add-rent-payment         (fn [data]
                                                                              (let [d (js->clj data :keywordize-keys true)]
                                                                                (re-frame/dispatch
                                                                                 [::rent-events/create-rent-payment
                                                                                  (cond-> {:apartment-id (:apartmentId d)
                                                                                           :year         (:year d)
                                                                                           :month        (:month d)
                                                                                           :value        (:value d)}
                                                                                    (some? (:kaltmiete d))        (assoc :kaltmiete (:kaltmiete d))
                                                                                    (some? (:nebenkostenWarm d))  (assoc :nebenkosten-warm (:nebenkostenWarm d))
                                                                                    (some? (:notPaid d))          (assoc :not-paid (:notPaid d)))])))
                                               :on-update-rent-payment      (fn [data]
                                                                              (let [d (js->clj data :keywordize-keys true)]
                                                                                (re-frame/dispatch
                                                                                 [::rent-events/update-rent-payment
                                                                                  (cond-> {:id    (:id d)
                                                                                           :value (:value d)}
                                                                                    (some? (:kaltmiete d))        (assoc :kaltmiete (:kaltmiete d))
                                                                                    (some? (:nebenkostenWarm d))  (assoc :nebenkosten-warm (:nebenkostenWarm d))
                                                                                    (some? (:notPaid d))          (assoc :not-paid (:notPaid d)))])))
                                               :on-delete-rent-payment      (fn [id]
                                                                              (rent-events/booking-command+ :delete-rent-payment {:id id}))
                                               :tenant-mieten               (clj->js tenant-mieten)
                                               :miete-saving?               miete-saving?
                                               :on-upsert-tenant-miete      (fn [data]
                                                                              (let [d (js->clj data :keywordize-keys true)]
                                                                                (re-frame/dispatch
                                                                                 [::rent-events/upsert-tenant-miete
                                                                                  {:tenant-id       (:tenantId d)
                                                                                   :year            (:year d)
                                                                                   :kaltmiete       (:kaltmiete d)
                                                                                   :nebenkosten-warm (:nebenkostenWarm d)}])))
                                               :on-delete-tenant-miete      (fn [id]
                                                                              (re-frame/dispatch [::rent-events/delete-tenant-miete id]))
                                               :on-update-apartment         (fn [id data]
                                                                              (let [d (js->clj data :keywordize-keys true)]
                                                                                (re-frame/dispatch
                                                                                 [::apartment-events/update-apartment id
                                                                                  (cond-> {}
                                                                                    (:code d)        (assoc :code (:code d))
                                                                                    (:wohnflaeche d) (assoc :wohnflaeche (:wohnflaeche d))
                                                                                    (some? (:marketRent d)) (assoc :market-rent (:marketRent d))
                                                                                    (some? (:stromZaehlerNr d))   (assoc :strom-zaehler-nr (:stromZaehlerNr d))
                                                                                    (some? (:wasserZaehlerNrn d)) (assoc :wasser-zaehler-nrn (:wasserZaehlerNrn d))
                                                                                    (some? (:special d))     (assoc :special (:special d))
                                                                                    (some? (:specialKey d))  (assoc :special-key (:specialKey d)))])))
                                               :on-load-costs               (fn [property-id]
                                                                              (re-frame/dispatch [::cost-events/load-costs property-id]))
                                               :on-edit-property            (when can-create?
                                                                              (fn [id data]
                                                                                (let [d (js->clj data :keywordize-keys true)]
                                                                                  (re-frame/dispatch
                                                                                   [::property-events/update-property id
                                                                                    {:name                 (:name d)
                                                                                     :address              (:address d)
                                                                                     :city                 (:city d)
                                                                                     :postal-code          (:postalCode d)
                                                                                     :units                (:units d)
                                                                                     :iban                 (:iban d)
                                                                                     :bank-name            (:bankName d)
                                                                                     :landlord-name        (:landlordName d)
                                                                                     :landlord-street      (:landlordStreet d)
                                                                                     :landlord-postal-city (:landlordPostalCity d)}]))))
                                               :prop-saving?                prop-saving?
                                               :persons-changes             persons-changes
                                               :on-add-persons-change       (when can-create?
                                                                              (fn [data]
                                                                                (let [d (js->clj data :keywordize-keys true)]
                                                                                  (re-frame/dispatch
                                                                                   [::tenant-events/create-residents-count-change
                                                                                    {:tenant-id    (:tenantId d)
                                                                                     :apartment-id (:apartmentId d)
                                                                                     :year         (:year d)
                                                                                     :from-date    (:fromDate d)
                                                                                     :count        (:count d)}]))))
                                               :on-delete-persons-change    (when can-create?
                                                                              (fn [id]
                                                                                (re-frame/dispatch
                                                                                 [::tenant-events/delete-residents-count-change id])))
                                               :nk-settlements              nk-settlements
                                               :on-delete-nk-settlement     (when can-create?
                                                                              (fn [id]
                                                                                (re-frame/dispatch
                                                                                 [::cost-events/delete-nebenkosten-settlement id])))
                                               :on-add-nk-settlement        (when can-create?
                                                                              (fn [data]
                                                                                (let [d (js->clj data :keywordize-keys true)]
                                                                                  (re-frame/dispatch
                                                                                   [::cost-events/create-nebenkosten-settlement
                                                                                    {:apartment-id (:apartmentId d)
                                                                                     :tenant-id    (:tenantId d)
                                                                                     :year         (:year d)
                                                                                     :amount       (:amount d)
                                                                                     :date         (:date d)
                                                                                     :notes        (:notes d)}]))))
                                               :all-apt-costs               all-apt-costs
                                               :nk-explanation-views        nk-explanation-views
                                               :on-explanation-opened       on-explanation-opened
                                               :nk-outstandings             nk-outstandings
                                               :on-mark-nk-outstanding      (when can-create?
                                                                              (fn [data]
                                                                                (let [d (js->clj data :keywordize-keys true)]
                                                                                  (re-frame/dispatch
                                                                                   [::cost-events/upsert-nk-outstanding
                                                                                    {:apartment-id (:apartmentId d)
                                                                                     :tenant-id    (:tenantId d)
                                                                                     :year         (:year d)
                                                                                     :amount       (:amount d)
                                                                                     :date         (:date d)
                                                                                     :source       (:source d)}]))))
                                               :on-unmark-nk-outstanding    (when can-create?
                                                                              (fn [id reason]
                                                                                (re-frame/dispatch
                                                                                 [::cost-events/delete-nk-outstanding id reason])))
                                               :contract-templates            contract-templates
                                               :contract-template-paragraphs  contract-template-paragraphs
                                               :on-assign-contract-template   (when can-create?
                                                                                (fn [tenant-id template-id]
                                                                                  (re-frame/dispatch
                                                                                   [::rent-events/assign-contract-template tenant-id template-id])))}])
           :rentSaving         rent-saving?
           :bankAccounts       (clj->js bank-accounts)
           :bankStatements     (clj->js (:bank-statements bank-statements))
           :bankTransactions   (clj->js (:bank-transactions bank-statements))
           :onRegisterStatement (when can-create?
                                  (fn [data]
                                    (let [d (js->clj data :keywordize-keys true)]
                                      (rent-events/booking-command+
                                       :register-bank-statement
                                       {:source          (:source d)
                                        :file-name       (:fileName d)
                                        :file-hash       (:fileHash d)
                                        :iban            (:iban d)
                                        :bank-name       (:bankName d)
                                        :owner           (:owner d)
                                        :own-account     (:ownAccount d)
                                        :period-from     (:from d)
                                        :period-to       (:to d)
                                        :year            (:year d)
                                        :month           (:month d)
                                        :opening-balance (:opening d)
                                        :closing-balance (:closing d)
                                        :transactions    (mapv #(select-keys % [:date :amount :description])
                                                               (:transactions d))}))))
           :onCorrectStatement (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (rent-events/booking-command+
                                      :update-bank-statement
                                      {:id              (:id d)
                                       :opening-balance (:opening d)
                                       :closing-balance (:closing d)
                                       :year            (:year d)
                                       :month           (:month d)}))))
           :onDeleteStatement  (when can-create?
                                 (fn [id] (rent-events/booking-command+ :delete-bank-statement {:id id})))
           :onIgnoreTransaction (when can-create?
                                  (fn [id ignored]
                                    (rent-events/booking-command+ :ignore-bank-transaction {:id id :ignored ignored})))
           :onSaveBankAccount  (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (re-frame/dispatch
                                      [::cost-events/create-bank-account
                                       {:iban        (:iban d)
                                        :owner       (:owner d)
                                        :bank-name   (:bankName d)
                                        :description (:description d)}]))))
           :onUpdateBankAccount (when can-create?
                                  (fn [data]
                                    (let [d (js->clj data :keywordize-keys true)]
                                      (re-frame/dispatch
                                       [::cost-events/update-bank-account
                                        {:id        (:id d)
                                         :iban      (:iban d)
                                         :owner     (:owner d)
                                         :bank-name (:bankName d)}]))))
           :onDeleteBankAccount (when can-create?
                                  (fn [id]
                                    (re-frame/dispatch [::cost-events/delete-bank-account id])))
           :onFintsConnect       (when can-create? core-events/fints-connect+)
           :onFintsSubmitTan     (when can-create? core-events/fints-submit-tan+)
           :onFintsSelectAccount (when can-create? core-events/fints-select-account+)
           :onAssignPayment    (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (rent-events/booking-command+
                                      :create-rent-payment
                                      (cond-> {:apartment-id  (:apartmentId d)
                                               :year          (:year d)
                                               :month         (:month d)
                                               :value         (:value d)
                                               :date          (:date d)
                                               :description   (:description d)
                                               :payment-type  (:type d)
                                               :source-file   (:sourceFile d)
                                               :recorded-at   (:recordedAt d)}
                                        (:kaltmiete d)       (assoc :kaltmiete (:kaltmiete d)
                                                                    :nebenkosten-warm (:nebenkostenWarm d))
                                        (:replaces d)        (assoc :replaces (:replaces d))
                                        (:bankAccountId d)   (assoc :bank-account-id (:bankAccountId d))
                                        (:bankTransactionId d) (assoc :bank-transaction-id (:bankTransactionId d)))))))
           :onRecordExpense    (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (rent-events/booking-command+
                                      :create-cost
                                      (cond-> {:property-id         (:propertyId d)
                                               :line                (or (not-empty (:expenseLine d)) "sonstige")
                                               :name                (:description d)
                                               :year                (:year d)
                                               :value               (:value d)
                                               :date                (:date d)
                                               :source-file         (:sourceFile d)
                                               :recorded-at         (:recordedAt d)
                                               :allocations         (:allocations d)
                                               :removed-allocations (:removedAllocations d)}
                                        (:bankAccountId d) (assoc :bank-account-id (:bankAccountId d))
                                        (:bankTransactionId d) (assoc :bank-transaction-id (:bankTransactionId d)))))))
           :onReassignBooking  (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (rent-events/booking-command+
                                      :reassign-booking
                                      (if (= "rent" (:to d))
                                        {:id               (:id d)
                                         :to               "rent"
                                         :apartment-id     (:apartmentId d)
                                         :year             (:year d)
                                         :month            (:month d)
                                         :payment-type     (:paymentType d)
                                         :kaltmiete        (:kaltmiete d)
                                         :nebenkosten-warm (:nebenkostenWarm d)
                                         :replaces         (:replaces d)}
                                        {:id                  (:id d)
                                         :to                  "expense"
                                         :property-id         (:propertyId d)
                                         :line                (:line d)
                                         :year                (:year d)
                                         :name                (:name d)
                                         :allocations         (:allocations d)
                                         :removed-allocations (:removedAllocations d)})))))
           :onUnassignBooking  (when can-create?
                                 (fn [kind id]
                                   (rent-events/booking-command+
                                    (if (= "rent" kind) :delete-rent-payment :delete-cost) {:id id})))
           :tenantsView        (r/as-element [tenant-ui/component {:apartments     all-apartments
                                                                       :properties     properties
                                                                       :garages        all-garages
                                                                       :tenant-mieten  tenant-mieten
                                                                       :is-read-only?  (not can-create?)}])
           :wegView            (r/as-element [weg-ui/component {:properties    properties
                                                                 :apartments    all-apartments
                                                                 :is-read-only? (not can-create?)}])
           :taxView            (r/as-element [tax-ui/component
                                              {:properties       properties
                                               :apartments       all-apartments
                                               :garages          all-garages
                                               :all-rent-payments all-rent-payments
                                               :all-costs        all-costs
                                               :is-read-only?    (not can-create?)}])
           :mtdView            (r/as-element [tax-ui/mtd-component
                                              {:properties                  properties
                                               :is-read-only?               (not can-create?)
                                               :on-add-uk-rental-income     (fn [data]
                                                                              (let [d (js->clj data :keywordize-keys true)]
                                                                                (re-frame/dispatch
                                                                                 [::tax-events/create-uk-rental-income
                                                                                  {:property-id  (:propertyId d)
                                                                                   :tax-year     (:taxYear d)
                                                                                   :category     (:category d)
                                                                                   :amount       (:amount d)
                                                                                   :period-start (:periodStart d)
                                                                                   :period-end   (:periodEnd d)}])))
                                               :on-delete-uk-rental-income  (fn [id] (re-frame/dispatch [::tax-events/delete-uk-rental-income id]))
                                               :on-add-uk-rental-expense    (fn [data]
                                                                              (let [d (js->clj data :keywordize-keys true)]
                                                                                (re-frame/dispatch
                                                                                 [::tax-events/create-uk-rental-expense
                                                                                  {:property-id  (:propertyId d)
                                                                                   :tax-year     (:taxYear d)
                                                                                   :category     (:category d)
                                                                                   :amount       (:amount d)
                                                                                   :period-start (:periodStart d)
                                                                                   :period-end   (:periodEnd d)}])))
                                               :on-delete-uk-rental-expense (fn [id] (re-frame/dispatch [::tax-events/delete-uk-rental-expense id]))
                                               :on-connect-hmrc
                                                 (fn []
                                                   (-> (core-events/hmrc-connect+)
                                                       (.then (fn [result]
                                                                (when-let [url (aget result "authorize-url")]
                                                                  (set! (.-href js/window.location) url))))))
                                               :on-disconnect-hmrc
                                                 (fn []
                                                   (-> (core-events/hmrc-disconnect+)
                                                       (.then (fn [_] (re-frame/dispatch [::tax-events/hmrc-connection-changed])))))
                                               :on-submit-mtd-quarterly
                                                 (fn [data]
                                                   (-> (core-events/hmrc-submit-quarterly+ data)
                                                       (.then (fn [_] (re-frame/dispatch [::tax-events/load-uk-mtd-submissions])))))
                                               :on-submit-mtd-final
                                                 (fn [data]
                                                   (-> (core-events/hmrc-submit-final+ data)
                                                       (.then (fn [_] (re-frame/dispatch [::tax-events/load-uk-mtd-submissions])))))
                                               :on-refresh-mtd-obligations
                                                 (fn [data]
                                                   (-> (core-events/hmrc-refresh-obligations+ data)
                                                       (.then (fn [_] (re-frame/dispatch [::tax-events/load-uk-obligations])))))
                                               :on-set-hmrc-nino
                                                 (fn [nino]
                                                   (re-frame/dispatch [::tax-events/set-hmrc-nino nino]))
                                               :on-navigate-to-properties
                                                 (fn [] (re-frame/dispatch [::events/set-dashboard-tab "properties"]))
                                               :on-navigate-to-apartment
                                                 (fn [apt-id tab]
                                                   (re-frame/dispatch [::apartment-events/select-apartment apt-id tab])
                                                   (re-frame/dispatch [::events/set-dashboard-tab "apartments"]))}])
           :expensesView       (r/as-element [expense-types-comp
                                              {:expenseTypes (clj->js expense-types)
                                               :canEditShared (boolean (:superadmin current-user))
                                               :isReadOnly   (not can-create?)
                                               :isLoading    expense-types-loading?
                                               :isSaving     expense-types-saving?
                                               :saveError    expense-types-error?
                                               :onLoad       #(re-frame/dispatch [::cost-events/load-expense-types])
                                               :onAdd        (fn [data]
                                                               (let [d (js->clj data :keywordize-keys true)]
                                                                 (re-frame/dispatch [::cost-events/create-expense-type
                                                                                    {:key                 (:key d)
                                                                                     :name-en             (:nameEn d)
                                                                                     :name-de             (:nameDe d)
                                                                                     :distribution-method (:distributionMethod d)}])))
                                               :onUpdate     (fn [id name-en name-de distribution-method]
                                                               (re-frame/dispatch [::cost-events/update-expense-type
                                                                                  {:id                  id
                                                                                   :name-en             name-en
                                                                                   :name-de             name-de
                                                                                   :distribution-method distribution-method}]))
                                               :onDelete     (fn [id]
                                                               (re-frame/dispatch [::cost-events/delete-expense-type id]))}])
           :onImportDemoData    (when can-create?
                                  (fn [guest-data]
                                    (let [d         (js->clj guest-data :keywordize-keys true)
                                          props-list (:properties d [])
                                          et-list    (:expenseTypes d [])]
                                      (doseq [p props-list]
                                        (re-frame/dispatch
                                         [::property-events/add-property
                                          {:name        (:name p)
                                           :address     (:address p)
                                           :city        (:city p)
                                           :postal-code (:postalCode p)
                                           :units       (:units p)}]))
                                      (doseq [et et-list]
                                        (re-frame/dispatch
                                         [::cost-events/create-expense-type
                                          {:key     (:key et)
                                           :name-en (:name-en et)
                                           :name-de (:name-de et)}])))))
           :onAddProperty      (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (re-frame/dispatch
                                      [::property-events/add-property
                                       {:name             (:name d)
                                        :address          (:address d)
                                        :city             (:city d)
                                        :postal-code      (:postalCode d)
                                        :units            (:units d)
                                        :acquisition-date (:acquisitionDate d)
                                        :purchase-price   (:purchasePrice d)
                                        :current-value    (:currentValue d)
                                        :land-value       (:landValue d)
                                        :building-value   (:buildingValue d)
                                        :ownership-share  (:ownershipShare d)
                                        :living-area-m2   (:livingAreaM2 d)
                                        :rental-area-m2   (:rentalAreaM2 d)
                                        :year-built       (:yearBuilt d)
                                        :usage            (:usage d)}]))))
           ;; Persistent in-app feedback entry point (every section, not just
           ;; the landing page — see app.feedback-ui.events). `section`
           ;; already rides along inside the submitted data (dashboard.tsx's
           ;; FeedbackDialog bundles its own active tab/label in), so the
           ;; dispatch below just forwards it as-is.
           :feedbackDialogOpen (boolean feedback-dialog-open?)
           :feedbackSaving     (boolean feedback-saving?)
           :feedbackSaveError  (some-> feedback-save-error name)
           :onOpenFeedback     #(re-frame/dispatch [::feedback-events/open-dialog])
           :onCloseFeedback    #(re-frame/dispatch [::feedback-events/close-dialog])
           :onSubmitFeedback   (fn [data]
                                  (let [d (js->clj data :keywordize-keys true)]
                                    (re-frame/dispatch
                                     [::feedback-events/submit
                                      {:message  (:message d)
                                       :category (:category d)
                                       :section  (:section d)}])))
           :onEditProperty     (when can-create?
                                 (fn [id data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (re-frame/dispatch
                                      [::property-events/update-property id
                                       {:name             (:name d)
                                        :address          (:address d)
                                        :city             (:city d)
                                        :postal-code      (:postalCode d)
                                        :units            (:units d)
                                        :acquisition-date (:acquisitionDate d)
                                        :purchase-price   (:purchasePrice d)
                                        :current-value    (:currentValue d)
                                        :iban                 (:iban d)
                                        :bank-name            (:bankName d)
                                        :landlord-name        (:landlordName d)
                                        :landlord-street      (:landlordStreet d)
                                        :landlord-postal-city (:landlordPostalCity d)
                                        :land-value       (:landValue d)
                                        :building-value   (:buildingValue d)
                                        :ownership-share  (:ownershipShare d)
                                        :living-area-m2   (:livingAreaM2 d)
                                        :rental-area-m2   (:rentalAreaM2 d)
                                        :year-built       (:yearBuilt d)
                                        :usage            (:usage d)}]))))
           :onDeleteProperty   (when can-create?
                                 (fn [id]
                                   (re-frame/dispatch [::property-events/delete-property id])))
           :onAddRentPayment   (when can-create?
                                 (fn [data]
                                   (let [d    (js->clj data :keywordize-keys true)
                                         kalt (or (:kaltmiete d) 0)
                                         nk   (or (:nebenkostenWarm d) 0)]
                                     (re-frame/dispatch
                                      [::rent-events/create-rent-payment
                                       (cond-> {:apartment-id     (:apartmentId d)
                                                :year             (:year d)
                                                :month            (:month d)
                                                :kaltmiete        kalt
                                                :nebenkosten-warm nk
                                                :value            (+ kalt nk)}
                                         (some? (:notPaid d)) (assoc :not-paid (:notPaid d)))]))))
           :onAddRentPayments  (when can-create?
                                 (fn [data]
                                   (let [d      (js->clj data :keywordize-keys true)
                                         apt-id (str (:apartmentId d))
                                         year   (:year d)
                                         batch  (mapv (fn [p]
                                                        (let [kalt (or (:kaltmiete p) 0)
                                                              nk   (or (:nebenkostenWarm p) 0)]
                                                          {:apartment-id     apt-id
                                                           :year             year
                                                           :month            (:month p)
                                                           :kaltmiete        kalt
                                                           :nebenkosten-warm nk
                                                           :value            (+ kalt nk)}))
                                                      (:payments d))]
                                     (re-frame/dispatch
                                      [::rent-events/create-rent-payments-batch batch apt-id]))))
           :onUpdateRentPayment (when can-create?
                                  (fn [data]
                                    (let [d (js->clj data :keywordize-keys true)]
                                      (re-frame/dispatch
                                       [::rent-events/update-rent-payment
                                        (cond-> {:id (:id d)}
                                          (some? (:value d))           (assoc :value (:value d))
                                          (some? (:kaltmiete d))       (assoc :kaltmiete (:kaltmiete d))
                                          (some? (:nebenkostenWarm d)) (assoc :nebenkosten-warm (:nebenkostenWarm d))
                                          (some? (:notPaid d))         (assoc :not-paid (:notPaid d)))]))))
           :onDeleteRentPayment (when can-create?
                                  (fn [id]
                                    (re-frame/dispatch [::rent-events/delete-rent-payment id])))
           :onAddGaragePayments (when can-create?
                                  (fn [data]
                                    (let [d     (js->clj data :keywordize-keys true)
                                          gid   (str (:garageId d))
                                          year  (:year d)
                                          batch (mapv (fn [p]
                                                        {:garage-id gid
                                                         :year      year
                                                         :month     (:month p)
                                                         :value     (or (:value p) 0)})
                                                      (:payments d))]
                                      (re-frame/dispatch
                                       [::rent-events/create-garage-payments-batch batch]))))
           ;; Backs the PendingTasksWidget apartment modals (Wohnfläche,
           ;; ortsübliche Vergleichsmiete, Leerstand bestätigen). Every key a
           ;; modal can send must be forwarded here — anything missing is
           ;; silently dropped and the task never clears.
           :onUpdateApartment  (when can-create?
                                 (fn [apt-id data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (re-frame/dispatch
                                      [::apartment-events/update-apartment apt-id
                                       (cond-> {}
                                         (some? (:wohnflaeche d))  (assoc :wohnflaeche (:wohnflaeche d))
                                         (some? (:marketRent d))   (assoc :market-rent (:marketRent d))
                                         (some? (:leerstand d))    (assoc :leerstand (:leerstand d)))]))))
           :onUpdateTenant    (when can-create?
                                (fn [id data]
                                  (let [d (js->clj data :keywordize-keys true)]
                                    (re-frame/dispatch
                                     [::tenant-events/update-tenant id
                                      (cond-> {}
                                        (:startDate d)       (assoc :start-date (:startDate d))
                                        (:kaltmiete d)       (assoc :kaltmiete (:kaltmiete d))
                                        (:nebenkostenWarm d) (assoc :nebenkosten-warm (:nebenkostenWarm d))
                                        (:residentsCount d)  (assoc :residents-count (:residentsCount d))
                                        ;; Archiving an overlapping/duplicate tenant record (see
                                        ;; ApartmentView.tsx's overlap warning) — hides it from every
                                        ;; tenant list/calculation without deleting its history.
                                        (some? (:archived d)) (assoc :archived (:archived d)))]))))
           :onAddAptCost      (when can-create?
                                (fn [data]
                                  (let [d (js->clj data :keywordize-keys true)]
                                    (re-frame/dispatch
                                     [::cost-events/create-apartment-cost
                                      (cond-> {:apartment-id (:apartmentId d)
                                               :line         (:line d)
                                               :name         (:name d)
                                               :year         (:year d)
                                               :value        (:value d)}
                                        (:verteiler d)  (assoc :verteiler (:verteiler d))
                                        (:anteil d)     (assoc :anteil (:anteil d))
                                        (:schluessel d) (assoc :schluessel (:schluessel d)))]))))
           :onUpdateAptCost   (when can-create?
                                (fn [data]
                                  (let [d (js->clj data :keywordize-keys true)]
                                    (re-frame/dispatch
                                     [::cost-events/update-apartment-cost
                                      (cond-> {:id (:id d)}
                                        (some? (:verteiler d)) (assoc :verteiler (:verteiler d))
                                        (some? (:anteil d))    (assoc :anteil (:anteil d))
                                        (some? (:value d))     (assoc :value (:value d))
                                        (some? (:skip d))      (assoc :skip (:skip d)))]))))
           :onUpdateAptCosts  (when can-create?
                                (fn [updates]
                                  (re-frame/dispatch
                                   [::cost-events/update-apartment-costs
                                    (mapv #(select-keys % [:id :value :verteiler :anteil])
                                          (js->clj updates :keywordize-keys true))])))
           :aptCosts           (clj->js apt-costs)
           :aptCostsLoading    apt-costs-loading?
           :rentPayments       (clj->js rent-payments)
           :rentLoading        rent-loading?
           :onLoadAptCosts     (fn [apt-id]
                                 (re-frame/dispatch [::cost-events/load-apartment-costs apt-id]))
           :onLoadRentPayments (fn [apt-id]
                                 (re-frame/dispatch [::rent-events/load-rent-payments apt-id]))
           :computeReadiness   (fn [data]
                                 (let [d (js->clj data :keywordize-keys true)]
                                   (when-let [r (billing/check-readiness
                                                 {:has-tenant?    (:hasTenant d)
                                                  :has-all-costs? (:hasAllCosts d)
                                                  :has-payments?  (:hasPayments d)
                                                  :has-iban?      (:hasIban d)})]
                                     (clj->js {:ready   (:ready? r)
                                               :missing (vec (:missing r))}))))
           :aptsSaving              apts-saving?
           :tenantsSaving           tenants-saving?
           :personsChanges          (clj->js persons-changes)
           :personsChangesLoaded    persons-loaded?
           :onAddPersonsChange      (when can-create?
                                      (fn [data]
                                        (let [d (js->clj data :keywordize-keys true)]
                                          (re-frame/dispatch
                                           [::tenant-events/create-residents-count-change
                                            {:tenant-id    (:tenantId d)
                                             :apartment-id (:apartmentId d)
                                             :year         (:year d)
                                             :from-date    (:fromDate d)
                                             :count        (:count d)}]))))
           :onDeletePersonsChange   (when can-create?
                                      (fn [id]
                                        (re-frame/dispatch
                                         [::tenant-events/delete-residents-count-change id])))
           :tenantMieten            (clj->js tenant-mieten)
           :onboardingsByApartment  (clj->js @(re-frame/subscribe [::apartment-subs/onboardings-by-apartment]))
           :onAssignApartmentTenant (fn [apt-id]
                                      (re-frame/dispatch [::apartment-events/open-assign-dialog apt-id]))
           :isAssignDialogOpen      (some? @(re-frame/subscribe [::apartment-subs/assign-apt-id]))
           :onCloseAssignDialog     #(re-frame/dispatch [::apartment-events/close-assign-dialog])
           :assignDialogContent     (apartment-ui/assign-dialog-content on-after-assign)
           :onAssignGarageTenant    (fn [garage-id tenant-id]
                                      (re-frame/dispatch [::apartment-events/assign-tenant-to-garage garage-id tenant-id]))
           :selectedApartmentId     selected-apt-id
           :selectedGarageId        selected-garage-id
           :selectedTenantId        selected-tenant-id
           :onSelectApartmentInline (fn [apt-id initial-tab]
                                      (re-frame/dispatch [::apartment-events/select-apartment apt-id initial-tab]))
           :onClearSelectedApartment #(re-frame/dispatch [::apartment-events/clear-selected-apartment])
           :onAddApartment     (when can-create?
                                 (fn [property-id js-data]
                                   (let [d (js->clj js-data :keywordize-keys true)]
                                     (re-frame/dispatch [::apartment-events/set-new-property-id property-id])
                                     (re-frame/dispatch [::apartment-events/set-new-code (:code d)])
                                     (re-frame/dispatch [::apartment-events/set-new-wohnflaeche
                                                         (when (seq (:wohnflaeche d))
                                                           (js/parseFloat (:wohnflaeche d)))])
                                     (re-frame/dispatch [::apartment-events/set-new-strom-zaehler-nr
                                                         (not-empty (:stromZaehlerNr d))])
                                     (re-frame/dispatch [::apartment-events/set-new-wasser-zaehler-nrn
                                                         (or (:wasserZaehlerNrn d) [])])
                                     (re-frame/dispatch [::apartment-events/set-new-special
                                                         (boolean (:special d))])
                                     (re-frame/dispatch [::apartment-events/set-new-special-key
                                                         (when (and (:special d) (seq (:specialKey d)))
                                                           (js/parseFloat (:specialKey d)))])
                                     (re-frame/dispatch [::apartment-events/add-apartment]))))
           :onAddTenant        (when can-create?
                                 (fn [data]
                                   (let [d (js->clj data :keywordize-keys true)]
                                     (re-frame/dispatch [::tenant-events/add-tenant
                                                         {:first-name   (:firstName d)
                                                          :last-name    (:lastName d)
                                                          :email        (:email d)
                                                          :phone        (:phone d)
                                                          :start-date   (:startDate d)
                                                          :end-date     (:endDate d)
                                                          :apartment-id (when-not (empty? (:apartmentId d))
                                                                          (:apartmentId d))
                                                          :deposit      (:deposit d)}]))))
           :onAddGarage         (when can-create?
                                  (fn [property-id js-data]
                                    (let [d (js->clj js-data :keywordize-keys true)]
                                      (re-frame/dispatch [::apartment-events/set-new-garage-property-id property-id])
                                      (re-frame/dispatch [::apartment-events/set-new-garage-code (:code d)])
                                      (when (seq (:flaeche d))
                                        (re-frame/dispatch [::apartment-events/set-new-garage-flaeche
                                                            (js/parseFloat (:flaeche d))]))
                                      (when (seq (:monthlyRent d))
                                        (re-frame/dispatch [::apartment-events/set-new-garage-monthly-rent
                                                            (js/parseFloat (:monthlyRent d))]))
                                      (when (seq (:tenantId d))
                                        (re-frame/dispatch [::apartment-events/set-new-garage-tenant-id (:tenantId d)]))
                                      (re-frame/dispatch [::apartment-events/add-garage]))))
           :onSelectGarageInline (fn [garage-id]
                                   (re-frame/dispatch [::apartment-events/select-garage garage-id]))
           :onNavigateToApartment (fn [apt-id initial-tab]
                                    (re-frame/dispatch [::apartment-events/select-apartment apt-id initial-tab])
                                    (re-frame/dispatch [::events/set-dashboard-tab "apartments"]))
           ;; Selects exactly what is given and clears the rest.
           :onShowOnly            (fn [selection]
                                    (let [{:keys [apartmentId apartmentTab garageId tenantId]}
                                          (js->clj selection :keywordize-keys true)]
                                      (re-frame/dispatch
                                       (if apartmentId
                                         [::apartment-events/select-apartment apartmentId apartmentTab]
                                         [::apartment-events/clear-selected-apartment]))
                                      (when-not apartmentId
                                        (re-frame/dispatch [::apartment-events/select-garage garageId]))
                                      (re-frame/dispatch [::tenant-events/select-tenant tenantId])))
           :onSetApartmentYear    (fn [year]
                                    (re-frame/dispatch [::apartment-events/set-apartment-year year]))
           :onNavigateToTenant (fn [tenant-id]
                                 (re-frame/dispatch [::tenant-events/select-tenant tenant-id])
                                 (re-frame/dispatch [::events/set-dashboard-tab "tenants"]))
           :onViewApartments   (fn [property]
                                 (re-frame/dispatch [::events/navigate-to-apartments (js->clj property :keywordize-keys true)]))
           :costs              (clj->js costs)
           :expenseTypes       (clj->js expense-types)
           :costsLoading       costs-loading?
           :costsSaving        costs-saving?
           :onLoadCosts        (fn [property-id]
                                 (re-frame/dispatch [::cost-events/load-costs property-id]))
           :onAddCost          (fn [data]
                                 (let [d (js->clj data :keywordize-keys true)]
                                   (re-frame/dispatch
                                    [::cost-events/create-cost
                                     (cond-> {:property-id (:propertyId d)
                                              :line        (:line d)
                                              :name        (:name d)
                                              :year        (:year d)
                                              :value       (:value d)}
                                       (:sourceFile d)         (assoc :source-file (:sourceFile d))
                                       (:schluessel d)         (assoc :schluessel (:schluessel d))
                                       (:allocations d)        (assoc :allocations (:allocations d))
                                       (:removedAllocations d) (assoc :removed-allocations (:removedAllocations d)))])))
           :onUpdateCost       (fn [data]
                                 (let [d (js->clj data :keywordize-keys true)]
                                   (re-frame/dispatch
                                    [::cost-events/update-cost
                                     (cond-> {:id    (:id d)
                                              :value (:value d)}
                                       (:schluessel d)         (assoc :schluessel (:schluessel d))
                                       (:allocations d)        (assoc :allocations (:allocations d))
                                       (:removedAllocations d) (assoc :removed-allocations (:removedAllocations d)))])))
           :onDeleteCost       (fn [id]
                                 (re-frame/dispatch [::cost-events/delete-cost id]))
           :mandatoryExpenseKeys (clj->js (mapv :mandatory-expense-config/expense-type-key mandatory-expense-configs))
           :mandatorySaving       mandatory-expense-saving?
           :onLoadMandatoryExpenseKeys (fn [property-id]
                                          (re-frame/dispatch [::cost-events/load-mandatory-expense-configs property-id]))
           :onSetMandatoryExpenseKeys  (fn [property-id keys]
                                          (re-frame/dispatch
                                           [::cost-events/set-mandatory-expense-configs
                                            property-id (js->clj keys)]))
           ;; Objekt-Controlling — current-month liquidity dashboard, kept
           ;; separate from the cost/mandatory-expense state above (see
           ;; app.cost-ui.events's "Property Controlling" section).
           :propertyRecurringExpenses (clj->js property-recurring-expenses)
           :propertyCashflowEntries   (clj->js property-cashflow-entries)
           :propertyMonthlyOverview   property-monthly-overview
           :controllingSaving         property-controlling-saving?
           :onCreateRecurringExpense  (fn [data]
                                        (let [d (js->clj data :keywordize-keys true)]
                                          (re-frame/dispatch
                                           [::cost-events/create-property-recurring-expense
                                            (cond-> {:property-id (:propertyId d)
                                                     :label       (:label d)
                                                     :category    (:category d)}
                                              (:expectedAmount d) (assoc :expected-amount (:expectedAmount d)))])))
           :onDeleteRecurringExpense  (fn [id]
                                        (re-frame/dispatch [::cost-events/delete-property-recurring-expense id]))
           :onCreateCashflowEntry     (fn [data]
                                        (let [d (js->clj data :keywordize-keys true)]
                                          (re-frame/dispatch
                                           [::cost-events/create-property-cashflow-entry
                                            (cond-> {:property-id (:propertyId d)
                                                     :type        (:type d)
                                                     :category    (:category d)
                                                     :amount      (:amount d)
                                                     :year        (:year d)
                                                     :month       (:month d)}
                                              (:label d)              (assoc :label (:label d))
                                              (:recurringExpenseId d) (assoc :recurring-expense-id (:recurringExpenseId d)))])))
           :onDeleteCashflowEntry     (fn [id]
                                        (re-frame/dispatch [::cost-events/delete-property-cashflow-entry id]))
           :onShowMonth               (fn [property-id year month]
                                        (re-frame/dispatch [::cost-events/show-property-month property-id year month]))
           :orgControllingOverview    org-controlling-overview
           :onShowOrgMonth            (fn [year month]
                                        (re-frame/dispatch [::cost-events/show-org-month year month]))
           :allMandatoryExpenseConfigs (clj->js all-mandatory-expense-configs)
           :allCosts           (clj->js all-costs)
           :allAptCosts        (clj->js all-apt-costs)
           :allRentPayments    (clj->js all-rent-payments)
           :garagePayments     (clj->js garage-payments)
           :contractTemplates           (clj->js contract-templates)
           :contractTemplatesSaving     contract-templates-saving?
           :contractTemplateParagraphs  (clj->js contract-template-paragraphs)
           :contractTemplateParagraphsSaving contract-template-paragraphs-saving?
           :onAddContractTemplate       (when can-create?
                                          (fn [data]
                                            (let [d (js->clj data :keywordize-keys true)]
                                              (re-frame/dispatch
                                               [::rent-events/create-contract-template
                                                {:name (:name d)}]))))
           :onUpdateContractTemplate    (when can-create?
                                          (fn [data]
                                            (let [d (js->clj data :keywordize-keys true)]
                                              (re-frame/dispatch
                                               [::rent-events/update-contract-template
                                                {:id (:id d) :name (:name d)}]))))
           :onDeleteContractTemplate    (when can-create?
                                          (fn [id]
                                            (re-frame/dispatch [::rent-events/delete-contract-template id])))
           :onAddContractTemplateParagraph
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::rent-events/create-contract-template-paragraph
                     {:template-id (:templateId d)
                      :order       (:order d)
                      :heading     (:heading d)
                      :body        (:body d)}]))))
           :onUpdateContractTemplateParagraph
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::rent-events/update-contract-template-paragraph
                     (cond-> {:id (:id d)}
                       (some? (:order d))   (assoc :order (:order d))
                       (some? (:heading d)) (assoc :heading (:heading d))
                       (some? (:body d))    (assoc :body (:body d)))]))))
           :onDeleteContractTemplateParagraph
             (when can-create?
               (fn [id]
                 (re-frame/dispatch [::rent-events/delete-contract-template-paragraph id])))
           :taxConfigs         (clj->js tax-configs)
           :taxLoans           (clj->js tax-loans)
           :userRole            user-role
           :userMarket          (or user-market "DE")
           :userSections        user-sections
           :orgFeatures         (clj->js org-features)
           :teamView            (when (= "admin" user-role)
                                  (r/as-element
                                   [org-user-manager
                                    {:users            (clj->js org-users)
                                     :orgFeatures      (clj->js org-features)
                                     :isLoading        org-users-loading?
                                     :isSaving         org-users-saving?
                                     :trialPaused      (= "paused" (:status trial-info))
                                     :currentUserEmail (:email current-user)
                                     :onLoad           #(re-frame/dispatch [::events/load-org-users])
                                     :onCreateUser     (fn [data]
                                                         (let [d (js->clj data :keywordize-keys true)]
                                                           (re-frame/dispatch
                                                            [::events/create-org-user
                                                             {:email    (:email d)
                                                              :name     (:name d)
                                                              :password (:password d)
                                                              :sections (:sections d)}])))
                                     :onUpdateSections (fn [membership-id sections]
                                                         (re-frame/dispatch
                                                          [::events/update-org-user-sections
                                                           membership-id
                                                           (js->clj sections)]))
                                     :onDeleteUser     (fn [account-id membership-id]
                                                         (re-frame/dispatch
                                                          [::events/delete-org-user account-id membership-id]))}]))
           :auditLogView        (when (= "admin" user-role)
                                  (r/as-element
                                   [audit-log-comp
                                    {:transactions (clj->js audit-log-txns)
                                     :isLoading    audit-log-loading?
                                     :onLoad       #(re-frame/dispatch [::events/load-audit-log])}]))
           :inboxView           (r/as-element
                                  [inbox-comp
                                   {:address         inbox-address
                                    :emails          (clj->js (or inbox-emails []))
                                    :isLoading       inbox-loading?
                                    :selected        (when inbox-selected (clj->js inbox-selected))
                                    :isLoadingDetail inbox-detail-loading?
                                    :onLoad          (fn []
                                                        (re-frame/dispatch [::events/load-inbox-address])
                                                        (re-frame/dispatch [::events/load-inbox]))
                                    :onSelect        (fn [id] (re-frame/dispatch [::events/select-inbox-email id]))
                                    :onClearSelected #(re-frame/dispatch [::events/clear-selected-inbox-email])}])
           :nebenkostenSettlements nk-settlements
           :nkSettlementsSaving    nk-settlements-saving?
           :onAddNebenkostenSettlement
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::cost-events/create-nebenkosten-settlement
                     {:apartment-id (:apartmentId d)
                      :tenant-id    (:tenantId d)
                      :year         (:year d)
                      :amount       (:amount d)
                      :date         (:date d)
                      :notes        (:notes d)}]))))
           :onDeleteNebenkostenSettlement
             (when can-create?
               (fn [id]
                 (re-frame/dispatch [::cost-events/delete-nebenkosten-settlement id])))
           :nkOutstandings nk-outstandings
           :nkExplanationViews  (clj->js nk-explanation-views)
           :onExplanationOpened on-explanation-opened
           :onMarkNkOutstanding
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::cost-events/upsert-nk-outstanding
                     {:apartment-id (:apartmentId d)
                      :tenant-id    (:tenantId d)
                      :year         (:year d)
                      :amount       (:amount d)
                      :date         (:date d)
                      :source       (:source d)}]))))
           :onUnmarkNkOutstanding
             (when can-create?
               (fn [id reason]
                 (re-frame/dispatch [::cost-events/delete-nk-outstanding id reason])))
           :taxIncomes    (clj->js tax-incomes)
           :taxExpenses   (clj->js tax-expenses)
           :onAddTaxIncome
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::tax-events/create-tax-income
                     {:property-id (:propertyId d)
                      :year        (:year d)
                      :description (:description d)
                      :amount      (:amount d)
                      :category    (:category d)
                      :date        (:date d)}]))))
           :onDeleteTaxIncome
             (when can-create?
               (fn [id]
                 (re-frame/dispatch [::tax-events/delete-tax-income id])))
           :onAddTaxExpense
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::tax-events/create-tax-expense
                     {:property-id (:propertyId d)
                      :year        (:year d)
                      :description (:description d)
                      :amount      (:amount d)
                      :category    (:category d)
                      :date        (:date d)}]))))
           :onDeleteTaxExpense
             (when can-create?
               (fn [id]
                 (re-frame/dispatch [::tax-events/delete-tax-expense id])))
           :taxMaintenances (clj->js tax-maintenances)
           :journalEntries  (clj->js journal-entries)
           :journalSaving   journal-saving?
           :onAddJournalEntry
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::accounting-events/create-journal-entry
                     {:date           (:date d)
                      :description    (:description d)
                      :debit-account  (:debitAccount d)
                      :credit-account (:creditAccount d)
                      :amount         (:amount d)
                      :property-id    (:propertyId d)
                      :reference      (:reference d)}]))))
           :onStornoJournalEntry
             (when can-create?
               (fn [id]
                 (re-frame/dispatch [::accounting-events/storno-journal-entry id])))
           :accountingOnboarding       (clj->js acc-onboarding)
           :openingBalances            (clj->js opening-balances)
           :accountingOnboardingLoaded acc-onboarding-loaded?
           :onCompleteAccountingOnboarding
             (when can-create?
               (fn [data]
                 (let [d (js->clj data :keywordize-keys true)]
                   (re-frame/dispatch
                    [::accounting-events/complete-accounting-onboarding
                     {:date      (:date d)
                      :positions (mapv (fn [p] {:account (:account p)
                                                :side    (:side p)
                                                :amount  (:amount p)})
                                       (:positions d))}]))))
           :isSuperAdmin        is-super-admin?
           :isImpersonating     is-impersonating?
           :impersonatedEmail   impersonated-email
           :onExitImpersonation #(re-frame/dispatch [::events/exit-impersonation])
           ;; trial banner is itself feature-gated (module "trial-system");
           ;; nil org-features = not loaded yet → show as before.
           :trialInfo           (when (and (not is-super-admin?)
                                           (or (nil? org-features)
                                               (some #(= "trial-system" %) org-features)))
                                  (clj->js trial-info))
           :onPauseTrial        (when-not is-super-admin? #(re-frame/dispatch [::events/pause-trial]))
           :onResumeTrial       (when-not is-super-admin? #(re-frame/dispatch [::events/resume-trial]))
           :adminPanel          (when (and is-super-admin? (not is-impersonating?))
                                 (r/as-element
                                  [admin-panel
                                   {:users            (clj->js admin-users)
                                    :isLoading        admin-loading?
                                    :onLoad           #(re-frame/dispatch [::events/load-admin-users])
                                    :onSetPlan        (fn [email tier]
                                                        (re-frame/dispatch [::events/admin-set-plan email tier]))
                                    :onSetOrgDemo     (fn [email demo]
                                                        (re-frame/dispatch [::events/admin-set-org-demo email demo]))
                                    :onSetManagementType (fn [email management-type]
                                                           (re-frame/dispatch [::events/admin-set-management-type email management-type]))
                                    :passwordStatus   (clj->js admin-password-status)
                                    :onSetPassword    (fn [email password]
                                                        (re-frame/dispatch [::events/admin-set-password email password]))
                                    :onClearPasswordStatus #(re-frame/dispatch [::events/admin-clear-password-status])
                                    :onImpersonate    (fn [email]
                                                        (re-frame/dispatch [::events/admin-impersonate-user email]))
                                    :questions        (clj->js survey-questions)
                                    :questionsLoading survey-q-loading?
                                    :onLoadQuestions  #(re-frame/dispatch [::events/load-survey-questions])
                                    :onAddQuestion    (fn [text order market]
                                                        (re-frame/dispatch [::events/admin-create-question text order market]))
                                    :onUpdateQuestion (fn [id text market]
                                                        (re-frame/dispatch [::events/admin-update-question id text market]))
                                    :onDeleteQuestion (fn [id]
                                                        (re-frame/dispatch [::events/admin-delete-question id]))
                                    :onExportData     (fn [email]
                                                        (re-frame/dispatch [::events/admin-export-data email]))
                                    :onImportEdn      (fn [raw-edn]
                                                        (re-frame/dispatch [::events/admin-import-raw-edn raw-edn]))
                                    :isExporting      admin-exporting?
                                    :isImporting      admin-importing?
                                    :onPauseUserTrial  (fn [email]
                                                         (re-frame/dispatch [::events/admin-pause-trial email]))
                                    :onResumeUserTrial (fn [email]
                                                         (re-frame/dispatch [::events/admin-resume-trial email]))
                                    :onExtendUserTrial (fn [email extra-days]
                                                         (re-frame/dispatch [::events/admin-extend-trial email extra-days]))
                                    ;; flatten namespaced entity keys — clj->js drops
                                    ;; keyword namespaces, so pass explicit flat maps
                                    :features            (clj->js
                                                          (mapv (fn [f]
                                                                  {:id          (:db/id f)
                                                                   :key         (:feature/key f)
                                                                   :name        (:feature/name f)
                                                                   :description (:feature/description f)
                                                                   :category    (:feature/category f)
                                                                   :default-on  (:feature/default-on f)
                                                                   :enabled     (:feature/enabled f)})
                                                                admin-features))
                                    :featuresLoading     admin-features-loading?
                                    :onLoadFeatures      #(re-frame/dispatch [::events/load-admin-features])
                                    :onCreateFeature     (fn [data]
                                                           (re-frame/dispatch [::events/admin-create-feature (js->clj data :keywordize-keys true)]))
                                    :onUpdateFeature     (fn [id data]
                                                           (re-frame/dispatch [::events/admin-update-feature id (js->clj data :keywordize-keys true)]))
                                    :onDeleteFeature     (fn [id]
                                                           (re-frame/dispatch [::events/admin-delete-feature id]))
                                    :orgFeatures         (clj->js admin-org-features)
                                    :orgFeaturesLoading  admin-org-features-loading?
                                    :onLoadOrgFeatures   (fn [email]
                                                           (re-frame/dispatch [::events/load-org-feature-overrides email]))
                                    :onSetOrgFeature     (fn [email feature-key enabled]
                                                           (re-frame/dispatch [::events/admin-set-org-feature email feature-key enabled]))
                                    :userScopedFeatureKeys     #js ["fire-architecture"]
                                    :userFeatureAccess         (when admin-user-feature-access (clj->js admin-user-feature-access))
                                    :userFeatureAccessLoading  admin-user-feature-access-loading?
                                    :userFeatureAccessError    admin-user-feature-access-error
                                    :onLoadUserFeatureAccess   (fn [email]
                                                                 (re-frame/dispatch [::events/load-user-feature-access email]))
                                    :onSetUserFeature          (fn [email feature-key enabled]
                                                                 (re-frame/dispatch [::events/admin-set-user-feature email feature-key enabled]))
                                    :onClearUserFeatureAccess  #(re-frame/dispatch [::events/clear-user-feature-access])
                                    ;; lead maps/emails already come back flat from the
                                    ;; backend (see app.controller.core/normalize-lead) —
                                    ;; no namespaced keys to strip here.
                                    :leads               (clj->js admin-leads)
                                    :leadsLoading        admin-leads-loading?
                                    :onLoadLeads         #(re-frame/dispatch [::events/load-admin-leads])
                                    :onCreateLead        (fn [data]
                                                           (re-frame/dispatch [::events/admin-create-lead (js->clj data :keywordize-keys true)]))
                                    :onUpdateLead        (fn [id data]
                                                           (re-frame/dispatch [::events/admin-update-lead id (js->clj data :keywordize-keys true)]))
                                    :onDeleteLead        (fn [id]
                                                           (re-frame/dispatch [::events/admin-delete-lead id]))
                                    :leadEmailSending    admin-lead-email-sending?
                                    :onSendLeadEmail     (fn [id subject message]
                                                           (re-frame/dispatch [::events/admin-send-lead-email id subject message]))
                                    :leadInboxEmails         (clj->js admin-lead-inbox-emails)
                                    :leadInboxLoading        admin-lead-inbox-loading?
                                    :leadInboxDetailLoading  admin-lead-inbox-detail-loading?
                                    :leadInboxSelected       (clj->js admin-lead-inbox-selected)
                                    :leadInboxSelectedId     admin-lead-inbox-selected-id
                                    :onLoadLeadInbox         (fn [lead-id]
                                                               (re-frame/dispatch [::events/admin-load-lead-inbox lead-id]))
                                    :onSelectLeadInboxEmail  (fn [email-id]
                                                               (re-frame/dispatch [::events/admin-select-lead-inbox-email email-id]))
                                    :onDownloadLeadAttachment (fn [r2-key filename]
                                                                (core-events/download-attachment+ r2-key filename))
                                    :onClearLeadInbox        #(re-frame/dispatch [::events/admin-clear-lead-inbox])
                                    ;; vote maps already come back flat from the
                                    ;; backend (see app.controller.core/normalize-satisfaction-vote).
                                    :satisfactionVotes       (clj->js admin-satisfaction-votes)
                                    :satisfactionSummary     (clj->js admin-satisfaction-summary)
                                    :satisfactionLoading     admin-satisfaction-loading?
                                    :onLoadSatisfactionVotes #(re-frame/dispatch [::events/load-admin-satisfaction-votes])
                                    ;; feedback entries already come back flat from the
                                    ;; backend (see app.controller.core/normalize-app-feedback).
                                    :appFeedback             (clj->js admin-app-feedback)
                                    :appFeedbackLoading      admin-app-feedback-loading?
                                    :onLoadAppFeedback       #(re-frame/dispatch [::events/load-admin-app-feedback])}]))}]))}]]))
