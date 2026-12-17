(ns app.business-ui.interface
  (:require [re-frame.core :as re-frame]
            [app.business-ui.events :as events]
            [app.business-ui.views :as views]))

(defn init! []
  (re-frame/dispatch-sync [::events/init]))

(def root views/root)
