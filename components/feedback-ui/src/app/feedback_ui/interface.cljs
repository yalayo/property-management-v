(ns app.feedback-ui.interface
  (:require [re-frame.core :as re-frame]
            [app.feedback-ui.events :as events]
            [app.feedback-ui.subs]))

(defn open-dialog [] (re-frame/dispatch [::events/open-dialog]))
(defn close-dialog [] (re-frame/dispatch [::events/close-dialog]))
(defn submit [data] (re-frame/dispatch [::events/submit data]))
