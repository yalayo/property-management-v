(ns app.feedback-ui.events
  "A persistent 'leave feedback' entry point available from every section of
  the authenticated app (not the anonymous landing-page satisfaction vote —
  see app.controller.core's satisfaction-vote handlers for that). The
  section the user was on when they opened the dialog rides along as plain
  data, not re-frame state, so callers (see app.main-ui.views) just pass the
  active tab id through at submit time."
  (:require [re-frame.core :as re-frame]))

(re-frame/reg-event-db
 ::open-dialog
 (fn [db _]
   (-> db
       (assoc-in [:feedback :dialog-open?] true)
       (assoc-in [:feedback :save-error] nil)
       (assoc-in [:feedback :just-saved?] false))))

(re-frame/reg-event-db
 ::close-dialog
 (fn [db _]
   (assoc-in db [:feedback :dialog-open?] false)))

(re-frame/reg-event-fx
 ::submit
 (fn [{:keys [db]} [_ data]]
   {:db       (-> db
                  (assoc-in [:feedback :saving?] true)
                  (assoc-in [:feedback :save-error] nil))
    :dispatch [:app.core-ui.events/command
               :create-app-feedback
               data
               [::submitted]
               [::submit-error]]}))

(re-frame/reg-event-db
 ::submitted
 (fn [db _]
   (-> db
       (assoc-in [:feedback :saving?] false)
       (assoc-in [:feedback :save-error] nil)
       (assoc-in [:feedback :just-saved?] true)
       (assoc-in [:feedback :dialog-open?] false))))

(re-frame/reg-event-db
 ::submit-error
 (fn [db [_ error]]
   (let [err-code (-> error :response :error)]
     (js/console.error "Feedback submit failed - status:" (:status error) "error:" (pr-str err-code))
     (-> db
         (assoc-in [:feedback :saving?] false)
         (assoc-in [:feedback :save-error] (or err-code :unknown))))))
