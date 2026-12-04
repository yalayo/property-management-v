(ns app.tax-ui.events
  (:require [re-frame.core :as re-frame]))

(re-frame/reg-event-fx
 ::load-tax-data
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :loading?] true)
    :dispatch-n [[:app.core-ui.events/query
                  {:entity :property-tax-config}
                  [::tax-configs-loaded]
                  [::tax-error]]
                 [:app.core-ui.events/query
                  {:entity :property-loan}
                  [::loans-loaded]
                  [::tax-error]]
                 [:app.core-ui.events/query
                  {:entity :property-maintenance}
                  [::maintenances-loaded]
                  [::tax-error]]]}))

(re-frame/reg-event-db
 ::tax-configs-loaded
 (fn [db [_ {:keys [property-tax-configs]}]]
   (-> db
       (assoc-in [:tax :configs] (or property-tax-configs []))
       (assoc-in [:tax :loading?] false))))

(re-frame/reg-event-db
 ::loans-loaded
 (fn [db [_ {:keys [property-loans]}]]
   (assoc-in db [:tax :loans] (or property-loans []))))

(re-frame/reg-event-db
 ::tax-error
 (fn [db _]
   (assoc-in db [:tax :loading?] false)))

(re-frame/reg-event-fx
 ::save-tax-config
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :upsert-property-tax-config
               data
               [::tax-config-saved]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::tax-config-saved
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :saving?] false)
    :dispatch [:app.core-ui.events/query
               {:entity :property-tax-config}
               [::tax-configs-loaded]
               [::tax-error]]}))

(re-frame/reg-event-fx
 ::create-loan
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-property-loan
               data
               [::loan-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::update-loan
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-property-loan
               data
               [::loan-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::delete-loan
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-property-loan
               {:id id}
               [::loan-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::loan-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :saving?] false)
    :dispatch [:app.core-ui.events/query
               {:entity :property-loan}
               [::loans-loaded]
               [::tax-error]]}))

(re-frame/reg-event-db
 ::tax-save-error
 (fn [db _]
   (assoc-in db [:tax :saving?] false)))

;; ── Maintenance (Erhaltungsaufwand) ────────────────────────────────────────

(re-frame/reg-event-db
 ::maintenances-loaded
 (fn [db [_ {:keys [property-maintenances]}]]
   (assoc-in db [:tax :maintenances] (or property-maintenances []))))

(re-frame/reg-event-fx
 ::create-maintenance
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-property-maintenance
               data
               [::maintenance-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::update-maintenance
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-property-maintenance
               data
               [::maintenance-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::delete-maintenance
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-property-maintenance
               {:id id}
               [::maintenance-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::maintenance-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :saving?] false)
    :dispatch [:app.core-ui.events/query
               {:entity :property-maintenance}
               [::maintenances-loaded]
               [::tax-error]]}))

;; ── Other income / expenses (Anlage V supplemental) ───────────────────────

(re-frame/reg-event-fx
 ::load-tax-incomes
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :incomes-loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :tax-income}
               [::tax-incomes-loaded]
               [::tax-error]]}))

(re-frame/reg-event-db
 ::tax-incomes-loaded
 (fn [db [_ {:keys [tax-incomes]}]]
   (-> db
       (assoc-in [:tax :incomes] (or tax-incomes []))
       (assoc-in [:tax :incomes-loading?] false))))

(re-frame/reg-event-fx
 ::create-tax-income
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-tax-income
               data
               [::tax-income-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::delete-tax-income
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-tax-income
               {:id id}
               [::tax-income-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::tax-income-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :saving?] false)
    :dispatch [::load-tax-incomes]}))

(re-frame/reg-event-fx
 ::load-tax-expenses
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :expenses-loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :tax-expense}
               [::tax-expenses-loaded]
               [::tax-error]]}))

(re-frame/reg-event-db
 ::tax-expenses-loaded
 (fn [db [_ {:keys [tax-expenses]}]]
   (-> db
       (assoc-in [:tax :expenses] (or tax-expenses []))
       (assoc-in [:tax :expenses-loading?] false))))

(re-frame/reg-event-fx
 ::create-tax-expense
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-tax-expense
               data
               [::tax-expense-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::delete-tax-expense
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:tax :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-tax-expense
               {:id id}
               [::tax-expense-mutated]
               [::tax-save-error]]}))

(re-frame/reg-event-fx
 ::tax-expense-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:tax :saving?] false)
    :dispatch [::load-tax-expenses]}))

;; ── UK Making Tax Digital (rental income/expense, HMRC status, groundwork) ──

(re-frame/reg-event-fx
 ::load-uk-rental-incomes
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:mtd :incomes-loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :uk-rental-income}
               [::uk-rental-incomes-loaded]
               [::mtd-error]]}))

(re-frame/reg-event-db
 ::uk-rental-incomes-loaded
 (fn [db [_ {:keys [uk-rental-incomes]}]]
   (-> db
       (assoc-in [:mtd :incomes] (or uk-rental-incomes []))
       (assoc-in [:mtd :incomes-loading?] false))))

(re-frame/reg-event-fx
 ::create-uk-rental-income
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:mtd :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-uk-rental-income
               data
               [::uk-rental-income-mutated]
               [::mtd-save-error]]}))

(re-frame/reg-event-fx
 ::update-uk-rental-income
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:mtd :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-uk-rental-income
               data
               [::uk-rental-income-mutated]
               [::mtd-save-error]]}))

(re-frame/reg-event-fx
 ::delete-uk-rental-income
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:mtd :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-uk-rental-income
               {:id id}
               [::uk-rental-income-mutated]
               [::mtd-save-error]]}))

(re-frame/reg-event-fx
 ::uk-rental-income-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:mtd :saving?] false)
    :dispatch [::load-uk-rental-incomes]}))

(re-frame/reg-event-fx
 ::load-uk-rental-expenses
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:mtd :expenses-loading?] true)
    :dispatch [:app.core-ui.events/query
               {:entity :uk-rental-expense}
               [::uk-rental-expenses-loaded]
               [::mtd-error]]}))

(re-frame/reg-event-db
 ::uk-rental-expenses-loaded
 (fn [db [_ {:keys [uk-rental-expenses]}]]
   (-> db
       (assoc-in [:mtd :expenses] (or uk-rental-expenses []))
       (assoc-in [:mtd :expenses-loading?] false))))

(re-frame/reg-event-fx
 ::create-uk-rental-expense
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:mtd :saving?] true)
    :dispatch [:app.core-ui.events/command
               :create-uk-rental-expense
               data
               [::uk-rental-expense-mutated]
               [::mtd-save-error]]}))

(re-frame/reg-event-fx
 ::update-uk-rental-expense
 (fn [{:keys [db]} [_ data]]
   {:db       (assoc-in db [:mtd :saving?] true)
    :dispatch [:app.core-ui.events/command
               :update-uk-rental-expense
               data
               [::uk-rental-expense-mutated]
               [::mtd-save-error]]}))

(re-frame/reg-event-fx
 ::delete-uk-rental-expense
 (fn [{:keys [db]} [_ id]]
   {:db       (assoc-in db [:mtd :saving?] true)
    :dispatch [:app.core-ui.events/command
               :delete-uk-rental-expense
               {:id id}
               [::uk-rental-expense-mutated]
               [::mtd-save-error]]}))

(re-frame/reg-event-fx
 ::uk-rental-expense-mutated
 (fn [{:keys [db]} _]
   {:db       (assoc-in db [:mtd :saving?] false)
    :dispatch [::load-uk-rental-expenses]}))

(re-frame/reg-event-fx
 ::load-hmrc-connection
 (fn [{:keys [db]} _]
   {:dispatch [:app.core-ui.events/query
               {:entity :hmrc-connection}
               [::hmrc-connection-loaded]
               [::mtd-error]]}))

(re-frame/reg-event-db
 ::hmrc-connection-loaded
 (fn [db [_ result]]
   (assoc-in db [:mtd :hmrc-connection] result)))

(re-frame/reg-event-fx
 ::load-uk-obligations
 (fn [{:keys [db]} _]
   {:dispatch [:app.core-ui.events/query
               {:entity :uk-mtd-obligation}
               [::uk-obligations-loaded]
               [::mtd-error]]}))

(re-frame/reg-event-db
 ::uk-obligations-loaded
 (fn [db [_ {:keys [uk-mtd-obligations]}]]
   (assoc-in db [:mtd :obligations] (or uk-mtd-obligations []))))

(re-frame/reg-event-fx
 ::load-uk-mtd-submissions
 (fn [{:keys [db]} _]
   {:dispatch [:app.core-ui.events/query
               {:entity :uk-mtd-submission}
               [::uk-mtd-submissions-loaded]
               [::mtd-error]]}))

(re-frame/reg-event-db
 ::uk-mtd-submissions-loaded
 (fn [db [_ {:keys [uk-mtd-submissions]}]]
   (assoc-in db [:mtd :submissions] (or uk-mtd-submissions []))))

(re-frame/reg-event-db
 ::mtd-error
 (fn [db _] db))

(re-frame/reg-event-db
 ::mtd-save-error
 (fn [db _]
   (assoc-in db [:mtd :saving?] false)))

;; HMRC connect/disconnect/submit themselves go through
;; app.core-ui.events's dedicated hmrc-*+ functions (bypass the generic
;; command dispatch — see that namespace's docstring), not through events
;; here; this component only reloads the affected `:mtd` state afterwards.

(re-frame/reg-event-fx
 ::hmrc-connection-changed
 (fn [_ _]
   {:dispatch [::load-hmrc-connection]}))

;; NINO is stored on the organization (not the OAuth connection) since it's
;; needed to look up the HMRC business ID even before a connection exists —
;; see app.controller.core/handle-set-hmrc-nino! and handle-callback+'s use
;; of it in bases/worker/hmrc.cljs.
(re-frame/reg-event-fx
 ::set-hmrc-nino
 (fn [_ [_ nino]]
   {:dispatch [:app.core-ui.events/command
               :set-hmrc-nino
               {:nino nino}
               [::hmrc-connection-changed]
               [::mtd-error]]}))

;; Period summary — aggregates real rent-payment/cost data (plus manual
;; adjustments scoped to the same period) into the quarterly MTD figures, so
;; day-to-day data entry contributes automatically instead of requiring
;; separate re-entry. See handle-get-uk-period-summary! in controller/core.cljs.

(re-frame/reg-event-fx
 ::load-uk-period-summary
 (fn [{:keys [db]} [_ {:keys [period-start period-end]}]]
   {:db       (assoc-in db [:mtd :period-summary-loading?] true)
    :dispatch [:app.core-ui.events/command
               :get-uk-period-summary
               {:period-start period-start :period-end period-end}
               [::uk-period-summary-loaded]
               [::mtd-error]]}))

(re-frame/reg-event-db
 ::uk-period-summary-loaded
 (fn [db [_ summary]]
   (-> db
       (assoc-in [:mtd :period-summary] summary)
       (assoc-in [:mtd :period-summary-loading?] false))))
