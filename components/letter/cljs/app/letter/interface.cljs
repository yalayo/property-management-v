(ns app.letter.interface
  (:require [integrant.core :as ig]
            [app.letter.system :as core]
            [app.letter.billing :as billing]))

#_(defmethod ig/init-key ::domain [_ _]
  (core/init))

(defn check-readiness
  "Returns {:ready? bool :missing #{:tenant :costs :payments :iban}} — see
  app.letter.billing/check-readiness."
  [params]
  (billing/check-readiness params))