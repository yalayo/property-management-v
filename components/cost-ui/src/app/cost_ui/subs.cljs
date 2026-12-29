(ns app.cost-ui.subs
  (:require [re-frame.core :as re-frame]
            ["/lib/controlling" :refer [orgMonthlyOverview propertyMonthlyOverview]]))

(re-frame/reg-sub
 ::costs
 (fn [db _]
   (get-in db [:costs :list] [])))

(re-frame/reg-sub
 ::loading?
 (fn [db _]
   (get-in db [:costs :loading?] false)))

(re-frame/reg-sub
 ::saving?
 (fn [db _]
   (get-in db [:costs :saving?] false)))

(re-frame/reg-sub
 ::apartment-costs
 (fn [db _]
   (get-in db [:apartment-costs :list] [])))

(re-frame/reg-sub
 ::apt-costs-loading?
 (fn [db _]
   (get-in db [:apartment-costs :loading?] false)))

(re-frame/reg-sub
 ::apt-costs-saving?
 (fn [db _]
   (get-in db [:apartment-costs :saving?] false)))

(re-frame/reg-sub
 ::apt-cost-save-error?
 (fn [db _]
   (get-in db [:apartment-costs :save-error?] false)))

(re-frame/reg-sub
 ::all-costs
 (fn [db _]
   (get-in db [:all-costs :list] [])))

(re-frame/reg-sub
 ::all-apt-costs
 (fn [db _]
   (get-in db [:all-apt-costs :list] [])))

(re-frame/reg-sub
 ::all-rent-payments
 (fn [db _]
   (get-in db [:all-rent-payments :list] [])))

(re-frame/reg-sub
 ::mandatory-expense-configs
 (fn [db _]
   (get-in db [:mandatory-expense-configs :list] [])))

(re-frame/reg-sub
 ::mandatory-expense-configs-loading?
 (fn [db _]
   (get-in db [:mandatory-expense-configs :loading?] false)))

(re-frame/reg-sub
 ::mandatory-expense-configs-saving?
 (fn [db _]
   (get-in db [:mandatory-expense-configs :saving?] false)))

(re-frame/reg-sub
 ::all-mandatory-expense-configs
 (fn [db _]
   (get-in db [:all-mandatory-expense-configs :list] [])))

(re-frame/reg-sub
 ::expense-types
 (fn [db _]
   (get-in db [:expense-types :list] [])))

(re-frame/reg-sub
 ::expense-types-loading?
 (fn [db _]
   (get-in db [:expense-types :loading?] false)))

(re-frame/reg-sub
 ::expense-types-saving?
 (fn [db _]
   (get-in db [:expense-types :saving?] false)))

(re-frame/reg-sub
 ::expense-types-save-error?
 (fn [db _]
   (get-in db [:expense-types :save-error] false)))

(re-frame/reg-sub
 ::bank-accounts
 (fn [db _]
   (get-in db [:bank-accounts :list] [])))

(re-frame/reg-sub
 ::bank-statements
 (fn [db _]
   (merge {:bank-statements [] :bank-transactions []} (:bank-statements db))))

(re-frame/reg-sub
 ::bank-accounts-loading?
 (fn [db _]
   (get-in db [:bank-accounts :loading?] false)))

(re-frame/reg-sub
 ::bank-accounts-saving?
 (fn [db _]
   (get-in db [:bank-accounts :saving?] false)))

;; ── Property Controlling ──────────────────────────────────────────────────

(re-frame/reg-sub
 ::controlling-lists
 (fn [db _]
   {:properties        (get-in db [:properties :list] [])
    :apartments        (get-in db [:apartments :list] [])
    :rentPayments      (get-in db [:all-rent-payments :list] [])
    :costs             (get-in db [:all-costs :list] [])
    :aptCosts          (get-in db [:all-apt-costs :list] [])
    :expenseTypes      (get-in db [:expense-types :list] [])
    :recurringExpenses (get-in db [:property-controlling :recurring-expenses] [])
    :cashflowEntries   (get-in db [:property-controlling :cashflow-entries] [])}))

(re-frame/reg-sub
 ::controlling-data
 :<- [::controlling-lists]
 (fn [lists _]
   (clj->js lists)))

(re-frame/reg-sub
 ::shown-property-month
 (fn [db _]
   (get-in db [:property-controlling :shown])))

(re-frame/reg-sub
 ::shown-org-month
 (fn [db _]
   (get-in db [:org-controlling :shown])))

(defn- of-property [property-id entries]
  (filterv #(= (str property-id) (str (:property-id %))) entries))

(re-frame/reg-sub
 ::property-recurring-expenses
 :<- [::controlling-lists]
 :<- [::shown-property-month]
 (fn [[{:keys [recurringExpenses]} [property-id]] _]
   (of-property property-id recurringExpenses)))

(re-frame/reg-sub
 ::property-cashflow-entries
 :<- [::controlling-lists]
 :<- [::shown-property-month]
 (fn [[{:keys [cashflowEntries]} [property-id]] _]
   (of-property property-id cashflowEntries)))

(re-frame/reg-sub
 ::property-monthly-overview
 :<- [::controlling-data]
 :<- [::shown-property-month]
 (fn [[data [property-id year month]] _]
   (when property-id
     (propertyMonthlyOverview data #js {:id property-id} year month))))

(re-frame/reg-sub
 ::org-monthly-controlling-overview
 :<- [::controlling-data]
 :<- [::shown-org-month]
 (fn [[data [year month]] _]
   (when year
     (orgMonthlyOverview data year month))))

(re-frame/reg-sub
 ::property-controlling-saving?
 (fn [db _]
   (get-in db [:property-controlling :saving?] false)))

(re-frame/reg-sub
 ::nebenkosten-settlements
 (fn [db _]
   (get-in db [:nk-settlements :list] [])))

(re-frame/reg-sub
 ::nk-settlements-saving?
 (fn [db _]
   (get-in db [:nk-settlements :saving?] false)))

(re-frame/reg-sub
 ::nk-outstandings
 (fn [db _]
   (get-in db [:nk-outstandings :list] [])))

(re-frame/reg-sub
 ::nk-explanation-views
 (fn [db _]
   (get-in db [:nk-explanation-views :list] [])))
