(ns app.apartment-ui.interface
  (:require [re-frame.core :as re-frame]
            [app.apartment-ui.views :as views]
            [app.apartment-ui.events :as events]
            [app.apartment-ui.subs]))

(defn component [props]
  [views/component props])

(defn assign-dialog-content [on-after-assign]
  (views/assign-dialog-content on-after-assign))

(defn load-apartments []
  (re-frame/dispatch [::events/load-apartments]))
