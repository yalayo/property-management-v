(ns app.tax-ui.views
  (:require [reagent.core :as r]
            [re-frame.core :as re-frame]
            [app.tax-ui.subs :as subs]
            [app.tax-ui.events :as events]
            ["/components/tax/AnlageV$default" :as anlage-v-js]
            ["/components/tax-uk/MtdDashboard$default" :as mtd-dashboard-js]))

(def anlage-v (r/adapt-react-class anlage-v-js))
(def mtd-dashboard (r/adapt-react-class mtd-dashboard-js))

;; UK Making Tax Digital — groundwork. `on-connect-hmrc`/`on-disconnect-hmrc`/
;; `on-submit-mtd-quarterly`/`on-submit-mtd-final`/`on-refresh-mtd-obligations`
;; bypass the generic command dispatch (see app.core-ui.events's hmrc-*+
;; functions), so they're passed straight through from main-ui, not re-wrapped
;; here like the CRUD handlers below.
(defn mtd-component [_]
  (fn [{:keys [properties is-read-only? on-add-uk-rental-income on-delete-uk-rental-income
               on-add-uk-rental-expense on-delete-uk-rental-expense
               on-connect-hmrc on-disconnect-hmrc on-submit-mtd-quarterly
               on-submit-mtd-final on-refresh-mtd-obligations on-set-hmrc-nino
               on-navigate-to-properties on-navigate-to-apartment]}]
    (let [uk-rental-incomes  @(re-frame/subscribe [::subs/uk-rental-incomes])
          uk-rental-expenses @(re-frame/subscribe [::subs/uk-rental-expenses])
          hmrc-connection    @(re-frame/subscribe [::subs/hmrc-connection])
          uk-obligations     @(re-frame/subscribe [::subs/uk-obligations])
          uk-mtd-submissions @(re-frame/subscribe [::subs/uk-mtd-submissions])
          period-summary     @(re-frame/subscribe [::subs/uk-period-summary])
          saving?            @(re-frame/subscribe [::subs/mtd-saving?])]
      [mtd-dashboard
       {:properties         (clj->js (or properties []))
        :ukRentalIncomes    (clj->js uk-rental-incomes)
        :ukRentalExpenses   (clj->js uk-rental-expenses)
        :hmrcConnection     (clj->js hmrc-connection)
        :ukObligations      (clj->js uk-obligations)
        :ukMtdSubmissions   (clj->js uk-mtd-submissions)
        :periodSummary      (clj->js period-summary)
        :isReadOnly         is-read-only?
        :isSaving           saving?
        :onAddUkRentalIncome     (when-not is-read-only? on-add-uk-rental-income)
        :onDeleteUkRentalIncome  (when-not is-read-only? on-delete-uk-rental-income)
        :onAddUkRentalExpense    (when-not is-read-only? on-add-uk-rental-expense)
        :onDeleteUkRentalExpense (when-not is-read-only? on-delete-uk-rental-expense)
        :onConnectHmrc           (when-not is-read-only? on-connect-hmrc)
        :onDisconnectHmrc        (when-not is-read-only? on-disconnect-hmrc)
        :onSubmitMtdQuarterly    (when-not is-read-only? on-submit-mtd-quarterly)
        :onSubmitMtdFinal        (when-not is-read-only? on-submit-mtd-final)
        :onRefreshMtdObligations (when-not is-read-only? on-refresh-mtd-obligations)
        :onSetHmrcNino           (when-not is-read-only? on-set-hmrc-nino)
        :onNavigateToProperties  on-navigate-to-properties
        :onNavigateToApartment   on-navigate-to-apartment
        :onLoadPeriodSummary     (fn [data]
                                    (let [d (js->clj data :keywordize-keys true)]
                                      (re-frame/dispatch
                                       [::events/load-uk-period-summary
                                        {:period-start (:periodStart d) :period-end (:periodEnd d)}])))}])))

(defn component [_]
  (re-frame/dispatch [::events/load-tax-data])
  (re-frame/dispatch [::events/load-tax-incomes])
  (re-frame/dispatch [::events/load-tax-expenses])
  (fn [{:keys [properties apartments garages all-rent-payments all-costs is-read-only?]}]
    (let [loading?     @(re-frame/subscribe [::subs/loading?])
          saving?      @(re-frame/subscribe [::subs/saving?])
          configs      @(re-frame/subscribe [::subs/tax-configs])
          loans        @(re-frame/subscribe [::subs/loans])
          maintenances @(re-frame/subscribe [::subs/maintenances])
          tax-incomes  @(re-frame/subscribe [::subs/tax-incomes])
          tax-expenses @(re-frame/subscribe [::subs/tax-expenses])]
      [anlage-v
       {:properties      (clj->js (or properties []))
        :apartments      (clj->js (or apartments []))
        :garages         (clj->js (or garages []))
        :allRentPayments (clj->js (or all-rent-payments []))
        :allCosts        (clj->js (or all-costs []))
        :taxIncomes      (clj->js tax-incomes)
        :taxExpenses     (clj->js tax-expenses)
        :taxConfigs      (clj->js configs)
        :loans           (clj->js loans)
        :maintenances    (clj->js maintenances)
        :isReadOnly      is-read-only?
        :isLoading       loading?
        :isSaving        saving?
        :onSaveTaxConfig (fn [data]
                           (let [d (js->clj data :keywordize-keys true)]
                             (re-frame/dispatch [::events/save-tax-config
                                                 {:property-id    (:propertyId d)
                                                  :land-value     (:landValue d)
                                                  :building-value (:buildingValue d)
                                                  :afa-rate       (:afaRate d)
                                                  :afa-start-date (:afaStartDate d)}])))
        :onAddLoan       (fn [data]
                           (let [d (js->clj data :keywordize-keys true)]
                             (re-frame/dispatch [::events/create-loan
                                                 {:property-id     (:propertyId d)
                                                  :year            (:year d)
                                                  :lender-name     (:lenderName d)
                                                  :annual-interest (:annualInterest d)
                                                  :notes           (:notes d)}])))
        :onUpdateLoan    (fn [data]
                           (let [d (js->clj data :keywordize-keys true)]
                             (re-frame/dispatch [::events/update-loan
                                                 {:id              (:id d)
                                                  :year            (:year d)
                                                  :lender-name     (:lenderName d)
                                                  :annual-interest (:annualInterest d)
                                                  :notes           (:notes d)}])))
        :onDeleteLoan    (fn [id]
                           (re-frame/dispatch [::events/delete-loan id]))
        :onAddMaintenance    (fn [data]
                               (let [d (js->clj data :keywordize-keys true)]
                                 (re-frame/dispatch [::events/create-maintenance
                                                     {:property-id  (:propertyId d)
                                                      :year         (:year d)
                                                      :description  (:description d)
                                                      :amount       (:amount d)
                                                      :spread-years (:spreadYears d)}])))
        :onUpdateMaintenance (fn [data]
                               (let [d (js->clj data :keywordize-keys true)]
                                 (re-frame/dispatch [::events/update-maintenance
                                                     {:id           (:id d)
                                                      :year         (:year d)
                                                      :description  (:description d)
                                                      :amount       (:amount d)
                                                      :spread-years (:spreadYears d)}])))
        :onDeleteMaintenance (fn [id]
                               (re-frame/dispatch [::events/delete-maintenance id]))}])))
