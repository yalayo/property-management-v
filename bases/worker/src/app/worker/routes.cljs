(ns app.worker.routes
  (:require
   [app.worker.handler :as handler]))

(defn create-routes [core storage controller]
  [["/command"        {:post {:handler (handler/command         core storage controller)}}]
   ["/query"          {:post {:handler (handler/query           core storage controller) :auth-required? true}}]
   ["/query-batch"    {:post {:handler (handler/query-batch     core storage controller) :auth-required? true}}]
   ["/questions"        {:get  {:handler (handler/survey-questions core storage controller)}}]
   ["/public-features"  {:get  {:handler (handler/public-features  core storage controller)}}]
   ["/survey/submit"    {:post {:handler (handler/survey-submit    core storage controller)}}]
   ["/stats/satisfaction" {:post {:handler (handler/stats-satisfaction core storage controller)}}]
   ["/fints/connect"        {:post {:handler (handler/fints-connect        core storage controller) :auth-required? true}}]
   ["/fints/tan"            {:post {:handler (handler/fints-tan            core storage controller) :auth-required? true}}]
   ["/fints/select-account" {:post {:handler (handler/fints-select-account core storage controller) :auth-required? true}}]
   ["/inbox"                {:get  {:handler (handler/inbox-list           core storage controller) :auth-required? true}}]
   ["/inbox/:id"            {:get  {:handler (handler/inbox-get            core storage controller) :auth-required? true}}]
   ["/hmrc/connect"              {:post {:handler (handler/hmrc-connect             core storage controller) :auth-required? true}}]
   ;; No :auth-required? — HMRC redirects the user's own browser here directly
   ;; after they approve access, so there's no Authorization header to check;
   ;; the signed `state` query param carries the org-id instead (see
   ;; app.worker.hmrc/sign-state / verify-state).
   ["/hmrc/callback"             {:get  {:handler (handler/hmrc-callback            core storage controller)}}]
   ["/hmrc/disconnect"           {:post {:handler (handler/hmrc-disconnect          core storage controller) :auth-required? true}}]
   ["/hmrc/submit-quarterly"     {:post {:handler (handler/hmrc-submit-quarterly    core storage controller) :auth-required? true}}]
   ["/hmrc/submit-final"         {:post {:handler (handler/hmrc-submit-final        core storage controller) :auth-required? true}}]
   ["/hmrc/obligations/refresh"  {:post {:handler (handler/hmrc-refresh-obligations core storage controller) :auth-required? true}}]
   ;; No :auth-required? — a WebSocket handshake can't carry an Authorization
   ;; header, so this accepts the JWT via ?token= (see handler/process-stream,
   ;; which still fully authenticates + fire-architecture-feature-gates before
   ;; forwarding the upgrade).
   ["/process/:id/stream"              {:get {:handler (handler/process-stream core storage controller)}}]
   ["/admin/leads/:id/inbox"           {:get {:handler (handler/admin-lead-inbox-list core storage controller) :auth-required? true}}]
   ["/admin/leads/:id/inbox/:email-id" {:get {:handler (handler/admin-lead-inbox-get  core storage controller) :auth-required? true}}]
   ;; No :auth-required? — a plain browser download link can't set an
   ;; Authorization header, so this route accepts the JWT via ?token= too
   ;; (see handler/admin-lead-attachment); it still rejects anyone who isn't
   ;; superadmin either way.
   ["/admin/leads/attachments/*key"    {:get {:handler (handler/admin-lead-attachment core storage controller)}}]])
