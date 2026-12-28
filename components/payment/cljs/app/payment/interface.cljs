(ns app.payment.interface
  (:require [integrant.core :as ig]
            [app.payment.handler :as handler]
            [app.payment.routes :as routes]))

(defn verify-intent+ [env intent-id tier org-id]
  (handler/verify-intent+ env intent-id tier org-id))

(defn get-routes [] routes/routes)

(defmethod ig/init-key ::routes [_ _] routes/routes)
