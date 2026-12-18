(ns app.weg-ui.interface
  (:require [re-frame.core :as re-frame]
            [app.weg-ui.views :as views]
            [app.weg-ui.events :as events]
            [app.weg-ui.subs]))

(defn component [props]
  [views/component props])

(defn load-owners []
  (re-frame/dispatch [::events/load-owners]))
