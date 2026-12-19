(ns app.feedback-ui.subs
  (:require [re-frame.core :as re-frame]))

(re-frame/reg-sub
 ::dialog-open?
 (fn [db _] (get-in db [:feedback :dialog-open?] false)))

(re-frame/reg-sub
 ::saving?
 (fn [db _] (get-in db [:feedback :saving?] false)))

(re-frame/reg-sub
 ::save-error
 (fn [db _] (get-in db [:feedback :save-error])))

(re-frame/reg-sub
 ::just-saved?
 (fn [db _] (get-in db [:feedback :just-saved?] false)))
