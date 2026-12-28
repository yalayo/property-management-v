(ns app.tax-ui.subs
  (:require [re-frame.core :as re-frame]
            ["/lib/ukPeriodSummary" :refer [ukPeriodSummary]]))

(re-frame/reg-sub
 ::loading?
 (fn [db _]
   (get-in db [:tax :loading?] false)))

(re-frame/reg-sub
 ::saving?
 (fn [db _]
   (get-in db [:tax :saving?] false)))

(re-frame/reg-sub
 ::tax-configs
 (fn [db _]
   (get-in db [:tax :configs] [])))

(re-frame/reg-sub
 ::loans
 (fn [db _]
   (get-in db [:tax :loans] [])))

(re-frame/reg-sub
 ::maintenances
 (fn [db _]
   (get-in db [:tax :maintenances] [])))

(re-frame/reg-sub
 ::tax-incomes
 (fn [db _]
   (get-in db [:tax :incomes] [])))

(re-frame/reg-sub
 ::tax-expenses
 (fn [db _]
   (get-in db [:tax :expenses] [])))

;; ── UK Making Tax Digital ────────────────────────────────────────────────

(re-frame/reg-sub
 ::uk-rental-incomes
 (fn [db _]
   (get-in db [:mtd :incomes] [])))

(re-frame/reg-sub
 ::uk-rental-expenses
 (fn [db _]
   (get-in db [:mtd :expenses] [])))

(re-frame/reg-sub
 ::hmrc-connection
 (fn [db _]
   (get-in db [:mtd :hmrc-connection] {:connected false})))

(re-frame/reg-sub
 ::uk-obligations
 (fn [db _]
   (get-in db [:mtd :obligations] [])))

(re-frame/reg-sub
 ::uk-mtd-submissions
 (fn [db _]
   (get-in db [:mtd :submissions] [])))

(re-frame/reg-sub
 ::mtd-saving?
 (fn [db _]
   (get-in db [:mtd :saving?] false)))

(re-frame/reg-sub
 ::uk-period-lists
 (fn [db _]
   {:properties     (get-in db [:properties :list] [])
    :apartments     (get-in db [:apartments :list] [])
    :tenants        (get-in db [:tenants :list] [])
    :rentPayments   (get-in db [:all-rent-payments :list] [])
    :costs          (get-in db [:all-costs :list] [])
    :expenseTypes   (get-in db [:expense-types :list] [])
    :manualIncomes  (get-in db [:mtd :incomes] [])
    :manualExpenses (get-in db [:mtd :expenses] [])
    :connection     (get-in db [:mtd :hmrc-connection])}))

(re-frame/reg-sub
 ::shown-uk-period
 (fn [db _]
   (get-in db [:mtd :shown-period])))

(re-frame/reg-sub
 ::uk-period-summary
 :<- [::uk-period-lists]
 :<- [::shown-uk-period]
 (fn [[lists [period-start period-end]] _]
   (when period-start
     (ukPeriodSummary (clj->js lists) period-start period-end))))
