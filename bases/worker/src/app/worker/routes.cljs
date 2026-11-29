(ns app.worker.routes
  (:require
   [app.worker.handler :as handler]))

(defn create-routes [core storage controller]
  [["/command"        {:post {:handler (handler/command         core storage controller)}}]
   ["/query"          {:post {:handler (handler/query           core storage controller) :auth-required? true}}]
   ["/questions"        {:get  {:handler (handler/survey-questions core storage controller)}}]
   ["/public-features"  {:get  {:handler (handler/public-features  core storage controller)}}]
   ["/survey/submit"    {:post {:handler (handler/survey-submit    core storage controller)}}]
   ["/fints/connect"        {:post {:handler (handler/fints-connect        core storage controller) :auth-required? true}}]
   ["/fints/tan"            {:post {:handler (handler/fints-tan            core storage controller) :auth-required? true}}]
   ["/fints/select-account" {:post {:handler (handler/fints-select-account core storage controller) :auth-required? true}}]
   ["/inbox"                {:get  {:handler (handler/inbox-list           core storage controller) :auth-required? true}}]
   ["/inbox/:id"            {:get  {:handler (handler/inbox-get            core storage controller) :auth-required? true}}]])
