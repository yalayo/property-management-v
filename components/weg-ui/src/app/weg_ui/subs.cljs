(ns app.weg-ui.subs
  (:require [re-frame.core :as re-frame]))

(re-frame/reg-sub
 ::owners
 (fn [db _]
   (get-in db [:weg :owners :list] [])))

(re-frame/reg-sub
 ::owners-loading?
 (fn [db _]
   (get-in db [:weg :owners :loading?] false)))

(re-frame/reg-sub
 ::owners-saving?
 (fn [db _]
   (get-in db [:weg :owners :saving?] false)))

(re-frame/reg-sub
 ::add-owner-dialog-open?
 (fn [db _]
   (get-in db [:weg :owners :add-dialog-open?] false)))

(re-frame/reg-sub
 ::selected-owner-id
 (fn [db _]
   (get-in db [:weg :owners :selected-id])))

(re-frame/reg-sub
 ::wirtschaftsplan-property-id
 (fn [db _]
   (get-in db [:weg :wirtschaftsplan :property-id])))

(re-frame/reg-sub
 ::wirtschaftsplan-year
 (fn [db _]
   (get-in db [:weg :wirtschaftsplan :year] (.getFullYear (js/Date.)))))

(re-frame/reg-sub
 ::wirtschaftsplan
 (fn [db _]
   (get-in db [:weg :wirtschaftsplan :current])))

(re-frame/reg-sub
 ::wirtschaftsplan-lines
 (fn [db _]
   (get-in db [:weg :wirtschaftsplan :lines] [])))

(re-frame/reg-sub
 ::wirtschaftsplan-saving?
 (fn [db _]
   (get-in db [:weg :wirtschaftsplan :saving?] false)))

(re-frame/reg-sub
 ::versammlungen
 (fn [db _]
   (get-in db [:weg :versammlung :list] [])))

(re-frame/reg-sub
 ::versammlung-saving?
 (fn [db _]
   (get-in db [:weg :versammlung :saving?] false)))

(re-frame/reg-sub
 ::beschluesse
 (fn [db _]
   (get-in db [:weg :beschluss :list] [])))

(re-frame/reg-sub
 ::beschluss-saving?
 (fn [db _]
   (get-in db [:weg :beschluss :saving?] false)))

(re-frame/reg-sub
 ::hausgeld-owner-id
 (fn [db _]
   (get-in db [:weg :hausgeld :owner-id])))

(re-frame/reg-sub
 ::hausgeld-payments
 (fn [db _]
   (get-in db [:weg :hausgeld :list] [])))

(re-frame/reg-sub
 ::hausgeld-saving?
 (fn [db _]
   (get-in db [:weg :hausgeld :saving?] false)))

(re-frame/reg-sub
 ::jahresabrechnung
 (fn [db _]
   (get-in db [:weg :jahresabrechnung :current])))

(re-frame/reg-sub
 ::jahresabrechnung-saving?
 (fn [db _]
   (get-in db [:weg :jahresabrechnung :saving?] false)))

(re-frame/reg-sub
 ::jahresabrechnung-payments
 (fn [db _]
   (get-in db [:weg :jahresabrechnung :payments] [])))
