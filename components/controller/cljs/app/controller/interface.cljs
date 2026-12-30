(ns app.controller.interface
  (:require [integrant.core :as ig]
            [app.controller.core :as core]))

(def public-commands core/public-commands)
(def internal-commands core/internal-commands)

(defn with-audit-meta [storage user] (core/with-audit-meta storage user nil))

(defmethod ig/init-key ::controller [_ {:keys [core storage]}]
  (fn [ctx]
    (core/dispatch (assoc ctx :core core :storage storage))))
