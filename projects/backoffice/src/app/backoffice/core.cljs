(ns app.backoffice.core
  (:require [reagent.core :as r]
            ["react-dom/client" :as rdom]
            [app.business-ui.interface :as business-ui]))

(defonce root (rdom/createRoot (.getElementById js/document "app")))

(defn mount-root []
  (.render root (r/as-element [business-ui/root])))

(defn init []
  (business-ui/init!)
  (mount-root))
