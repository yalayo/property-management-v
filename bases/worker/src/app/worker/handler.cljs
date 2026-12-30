(ns app.worker.handler
  (:require
   [clojure.string :as str]
   [app.controller.interface :as controller-api]
   [app.worker.async :refer [js-await]]
   [app.worker.cf :as cf]
   [app.worker.fints :as fints]
   [app.worker.hmrc :as hmrc]
   [app.worker.email :as email]
   [app.worker.ratelimit :as ratelimit]
   [app.worker.session :as session]))

(defn- process-stub [^js env process-id]
  (when-let [^js binding (and env (aget env "PROCESS"))]
    (let [^js id (.idFromName binding process-id)]
      (.get binding id))))

(defn- kick-process-outbox!
  "Fire-and-forget: tells that process's ProcessDurableObject to drain its
  outbox right away instead of waiting for the retry alarm. The outbox row
  is already durably committed to D1 by the time this runs, so a missing
  PROCESS binding (e.g. in a unit-test env) or a failed kick just means the
  effect waits for the next alarm/manual drain — never a lost effect, only
  a delayed one. Deliberately lives here (bases/worker), not in
  app.controller.core, so the controller component stays Cloudflare-agnostic."
  [^js env process-id]
  (try
    (when-let [^js stub (process-stub env process-id)]
      (-> (.step stub (clj->js {:action "drain-outbox" :process-id process-id}))
          (.catch (fn [e] (js/console.error "fire: drain-outbox kick failed for" process-id e)))))
    (catch :default e
      (js/console.error "fire: drain-outbox kick threw for" process-id e))))

(defn- notify-process!
  "Fire-and-forget (Phase 4): pushes `result` (the :observe command's
  response) to any browser currently connected to that process's live
  WebSocket stream (see app.worker.handler/process-stream and
  app.worker.process/broadcast!). EDN-encoded here, once, rather than in
  the Durable Object, so the EDN convention this whole API already uses
  stays in one place; the DO just forwards an opaque string to sockets it
  holds. A missing PROCESS binding or a failed kick is silent — nobody is
  necessarily listening, and :observe's own response already carries the
  same data for the caller that triggered it."
  [^js env process-id result]
  (try
    (when-let [^js stub (process-stub env process-id)]
      (let [payload (pr-str (select-keys result [:tx-id :status :values :effects]))]
        (-> (.step stub (clj->js {:action "broadcast" :process-id process-id :payload payload}))
            (.catch (fn [e] (js/console.error "fire: broadcast kick failed for" process-id e))))))
    (catch :default e
      (js/console.error "fire: broadcast kick threw for" process-id e))))

(defn- kick-fire-results!
  "Generalizes the :observe-only kick below to every command that attaches a
  :fire key to its result — see app.controller.core/observe-nk-readiness!,
  called inline from ordinary tenant/cost/payment/property writes (not the
  :observe command), each of which awaits it and rides its
  {:process-id ... :effects [...] ...} result(s) along on :fire so they get
  drained here too. Without this, those inline observations would write
  outbox rows that nothing ever kicks — the DO's alarm only ever fires as a
  *retry* after a failed drain, never as the first attempt. Accepts either
  one result map or a vector of them (app.controller.core/handle-update-property!
  re-observes every apartment on an IBAN change, so it attaches a vector)."
  [^js env fire]
  (doseq [{:keys [process-id effects] :as fire-result} (if (map? fire) [fire] fire)]
    (when process-id
      (when (seq effects) (kick-process-outbox! env process-id))
      (notify-process! env process-id fire-result))))

(def ^:private rate-limited-commands
  #{:user-sign-up :user-sign-in :submit-survey :submit-satisfaction-vote})

(defn- command-allowed?+
  "Slows down guessing passwords, both from one address and, from many
  addresses at once, against one account."
  [request env command data]
  (if-not (rate-limited-commands command)
    (js/Promise.resolve true)
    (js-await [ip-allowed?      (ratelimit/allowed?+ env ratelimit/ip-limiter
                                                     (str (name command) ":" (ratelimit/client-ip request)))
               account-allowed? (if (and ip-allowed? (= :user-sign-in command))
                                  (ratelimit/allowed?+ env ratelimit/login-limiter
                                                       (str/lower-case (str/trim (str (:user data)))))
                                  ip-allowed?)]
              account-allowed?)))

(defn command
  "Returns a Reitit route handler that delegates to the controller.
  Called once at Integrant init time."
  [_core _storage controller]
  (fn [{:keys [request env user]}]
    (js-await [body (cf/request->edn request)]
              (let [{:keys [command data]} body]
                (cond
                  (contains? controller-api/internal-commands command)
                  (cf/response-edn {:error :unknown-command} {:status 400})

                  (and (nil? user) (not (contains? controller-api/public-commands command)))
                  (cf/response-edn {:error :unauthenticated} {:status 401})

                  :else
                  (js-await [allowed? (command-allowed?+ request env command data)]
                            (if-not allowed?
                              (ratelimit/too-many-requests)
                              (js-await [result (controller {:command command :data data :user user :env env
                                                                   :with-changes? true})]
                                        (do
                                          (when (and (= command :observe) (not (:error result)))
                                            (when (seq (:effects result))
                                              (kick-process-outbox! env (:process-id data)))
                                            (notify-process! env (:process-id data) result))
                                          (when-let [fire (:fire result)]
                                            (kick-fire-results! env fire))
                                          (if (:error result)
                                            (cf/response-edn result {:status 400})
                                            (cf/response-edn result {:status 200})))))))))))

(defn- with-access
  "Runs `f` if the user may use the feature that a route outside the command
  dispatch belongs to. `rule`: see :check-access in the controller."
  [controller rule {:keys [user env]} f]
  (js-await [access (controller {:command :check-access :data rule :user user :env env})]
            (if (:error access)
              (cf/response-edn access {:status 403})
              (f))))

(defn- respond [result]
  (cf/response-edn result {:status (if (:error result) 400 200)}))

(def ^:private entity->command
  {:property              :get-properties
   :apartment             :get-apartments
   :tenant                :get-tenants
   :onboarding            :get-onboardings
   :cost                  :get-costs
   :apartment-cost        :get-apartment-costs
   :rent-payment          :get-rent-payments
   :expense-type          :get-expense-types
   :org-users             :list-org-users
   :admin-users           :admin-list-users
   :org-features          :get-org-features
   :admin-features        :admin-list-features
   :admin-org-features    :admin-list-org-features
   :admin-user-features   :admin-list-user-features
   :admin-leads           :admin-list-leads
   :admin-satisfaction-votes :admin-list-satisfaction-votes
   :admin-app-feedback    :admin-list-app-feedback
   :survey-questions      :get-survey-questions
   :property-tax-config   :get-property-tax-configs
   :property-loan         :get-property-loans
   :property-maintenance  :get-property-maintenances
   :tenant-miete          :get-all-tenant-mieten
   :garage                :get-all-garages
   :garage-payment        :get-all-garage-payments
   :contract-template            :get-all-contract-templates
   :contract-template-paragraph  :get-all-contract-template-paragraphs
   :bank-account          :get-bank-accounts
   :bank-statement        :get-bank-statements
   :org-mailbox           :get-org-mailbox
   :persons-change        :get-all-residents-count-changes
   :nk-settlement         :get-all-nebenkosten-settlements
   :nk-outstanding        :get-all-nk-outstandings
   :nk-explanation-view   :get-all-nk-explanation-views
   :tax-income            :get-all-tax-incomes
   :tax-expense           :get-all-tax-expenses
   :uk-rental-income      :get-all-uk-rental-incomes
   :uk-rental-expense     :get-all-uk-rental-expenses
   :hmrc-connection       :get-hmrc-connection
   :uk-mtd-obligation     :get-uk-obligations
   :uk-mtd-submission     :get-uk-mtd-submissions
   :journal-entry         :get-all-journal-entries
   :mandatory-expense-config :get-all-mandatory-expense-configs
   :audit-log             :get-audit-log
   :property-recurring-expense :get-property-recurring-expenses
   :property-cashflow-entry    :get-property-cashflow-entries
   :accounting-onboarding      :get-accounting-onboarding
   :owner                 :get-owners})

(defn survey-questions
  "Public GET handler — returns survey questions for the visitor's chosen
  market (?market=DE|UK), no auth required. A question with no market is
  shown regardless; omitting the param returns every question."
  [_core _storage controller]
  (fn [{:keys [route env]}]
    (let [market (get-in route [:query-params :market])]
      (js-await [result (controller {:command :get-survey-questions :data {:market market} :user nil :env env})]
                (if (:error result)
                  (cf/response-edn result {:status 400})
                  (cf/response-edn result {:status 200}))))))

(defn public-features
  "Public GET handler — feature keys effective for unauthenticated visitors
  (e.g. landing-page vs. login-first), no auth required."
  [_core _storage controller]
  (fn [{:keys [env]}]
    (js-await [result (controller {:command :get-public-features :data {} :user nil :env env})]
              (if (:error result)
                (cf/response-edn result {:status 400})
                (cf/response-edn result {:status 200})))))

(defn survey-submit
  "Public POST handler — saves a visitor's survey response, no auth required."
  [_core _storage controller]
  (fn [{:keys [request env]}]
    (js-await [body (cf/request->edn request)]
              (js-await [result (controller {:command :submit-survey :data body :user nil :env env})]
                        (if (:error result)
                          (cf/response-edn result {:status 400})
                          (cf/response-edn result {:status 200}))))))

(defn stats-satisfaction
  "Public POST handler — saves a visitor's satisfaction vote (+ optional
  written feedback), no auth required."
  [_core _storage controller]
  (fn [{:keys [request env]}]
    (js-await [body (cf/request->edn request)]
              (js-await [result (controller {:command :submit-satisfaction-vote :data body :user nil :env env})]
                        (if (:error result)
                          (cf/response-edn result {:status 400})
                          (cf/response-edn result {:status 201}))))))

(defn- resolve-query-command
  "Shared by `query` (one entity per HTTP call) and `query-batch` (several
  per call): reads :entity from a /query-shaped body and maps it to a read
  command, the same way for both."
  [body]
  (let [entity (:entity body)]
    (cond
      (and (= entity :apartment)      (:property-id body))  :get-apartments-by-property
      (and (= entity :cost)           (:property-id body))  :get-costs
      (= entity :cost)                                       :get-all-costs
      (and (= entity :apartment-cost) (:apartment-id body)) :get-apartment-costs
      (= entity :apartment-cost)                             :get-all-apartment-costs
      (and (= entity :rent-payment)   (:apartment-id body)) :get-rent-payments
      (= entity :rent-payment)                               :get-all-rent-payments
      (and (= entity :mandatory-expense-config) (:property-id body)) :get-mandatory-expense-configs
      (= entity :mandatory-expense-config)                    :get-all-mandatory-expense-configs
      (and (= entity :owner) (:apartment-id body)) :get-owners-by-apartment
      (and (= entity :owner) (:property-id body)) :get-owners-by-property
      (and (= entity :wirtschaftsplan) (:property-id body) (:year body)) :get-wirtschaftsplan
      (and (= entity :versammlung)     (:property-id body)) :get-versammlungen
      (and (= entity :beschluss)       (:property-id body)) :get-beschluesse
      (and (= entity :hausgeld-payment) (:owner-id body))    :get-hausgeld-payments
      (and (= entity :hausgeld-payment) (:property-id body)) :get-hausgeld-payments
      (and (= entity :jahresabrechnung) (:property-id body) (:year body)) :get-jahresabrechnung
      :else (get entity->command entity))))

(defn query
  "Returns a Reitit route handler for POST queries.
  Reads :entity from the EDN body and maps it to a read command."
  [_core _storage controller]
  (fn [{:keys [request user env]}]
    (js-await [body (cf/request->edn request)]
              (let [command (resolve-query-command body)]
                (if-not command
                  (cf/response-edn {:error :unknown-entity} {:status 400})
                  (js-await [result (controller {:command command
                                                 :data    (dissoc body :entity)
                                                 :user    user
                                                 :env     env})]
                            (if (:error result)
                              (cf/response-edn result {:status 400})
                              (cf/response-edn result {:status 200}))))))))

(defn query-batch
  "Returns a Reitit route handler for POST /query-batch: runs several /query-
  style entity requests (same body shape each, see resolve-query-command) in
  parallel over one HTTP round trip instead of the frontend firing one
  /query call per entity — see app.core-ui.events/::query's batching layer,
  the caller of this route. Body: {:queries [{:entity :apartment ...} ...]}.
  Response: {:results [<same shape `query` would return for each, in the
  same order, 200 either way — a per-item {:error ...} is still reported, so
  the caller can tell an individual entity's read failing (e.g. feature-
  gated) apart from the whole batch failing>] :versions [...]}.

  A client that keeps a result sends its version back as the query's
  :if-changed-since; if nothing it was built from has changed, the result is
  just {:not-modified true}, and if it is a list and the body has
  :deltas? true, {:delta {:put {key
  [entities]} :removed [ids]}} with the entries that changed. No version
  means: do not keep this result."
  [_core _storage controller]
  (fn [{:keys [request user env]}]
    (js-await [body (cf/request->edn request)]
              (let [queries (:queries body)]
                (if (or (not (sequential? queries)) (empty? queries))
                  (cf/response-edn {:error :no-queries} {:status 400})
                  (js-await [answer (controller
                                     {:command :query-batch
                                      :data    {:deltas? (true? (:deltas? body))
                                                :queries (mapv (fn [q]
                                                                 {:command (resolve-query-command q)
                                                                  :data    (dissoc q :entity :if-changed-since)
                                                                  :known   (:if-changed-since q)})
                                                               queries)}
                                      :user    user
                                      :env     env})]
                            (cf/response-edn answer {:status 200})))))))

;; ── Live bank connection (FinTS) ─────────────────────────────────────────────
;; These bypass the generic `controller` command dispatch on purpose: the
;; FinTS session lives in a Durable Object (bases/worker only — components
;; must never depend on bases), and nothing it returns is persisted here.
;; Saving the resulting transactions as rent-payments/costs still goes through
;; the normal :create-rent-payment / :create-cost commands, unchanged.

(def ^:private bank-access {:feature "section-bank" :sections #{"bank"} :trial? true})

(defn- fints-route [controller handle]
  (fn [{:keys [request env user] :as ctx}]
    (with-access controller bank-access ctx
      (fn []
        (js-await [body   (cf/request->edn request)
                   result (handle env (:user-id user) body)]
                  (respond result))))))

(defn fints-connect [_core _storage controller]
  (fints-route controller fints/handle-connect))

(defn fints-tan [_core _storage controller]
  (fints-route controller fints/handle-tan))

(defn fints-select-account [_core _storage controller]
  (fints-route controller fints/handle-select-account))

;; ── UK HMRC Making Tax Digital (sandbox groundwork) ──────────────────────────
;; Bypasses the generic `controller` command dispatch for the same reason as
;; FinTS above: this needs direct js/fetch calls to HMRC with env secrets, and
;; components must never depend on bases (see app.worker.hmrc's docstring).
;; Unlike FinTS, tokens here ARE persisted (OAuth2 refresh tokens must survive
;; across quarterly submission windows) — written straight to `storage`.

(def ^:private hmrc-access {:feature "section-mtd" :sections #{"mtd"}})
(def ^:private hmrc-admin-access (assoc hmrc-access :admin? true))

(defn hmrc-connect
  [_core storage controller]
  (fn [{:keys [env user] :as ctx}]
    (with-access controller hmrc-admin-access ctx
      (fn []
        (js-await [result (hmrc/handle-connect+ storage env (:org-id user))]
                  (respond result))))))

(defn hmrc-callback
  "HMRC redirects the user's browser here directly (not an XHR call) after
  they approve access, so this is a plain GET with no Authorization header —
  the signed `state` param (see app.worker.hmrc/sign-state) carries the org-id
  instead. Redirects the browser back into the app either way."
  [_core storage _controller]
  (fn [{:keys [route env]}]
    (let [{:keys [code state]} (:query-params route)
          app-url              (or (aget env "APP_URL") "/")]
      (js-await [result (hmrc/handle-callback+ storage env code state)]
                (js/Response.redirect
                 (str app-url (if (:error result) "?hmrc=error" "?hmrc=connected"))
                 302)))))

(defn hmrc-disconnect
  [_core storage controller]
  (fn [{:keys [user] :as ctx}]
    (with-access controller hmrc-admin-access ctx
      (fn []
        (js-await [result (hmrc/handle-disconnect+ (controller-api/with-audit-meta storage user) (:org-id user))]
                  (respond result))))))

(defn- hmrc-route [storage controller handle]
  (fn [{:keys [request env user] :as ctx}]
    (with-access controller hmrc-access ctx
      (fn []
        (js-await [body   (cf/request->edn request)
                   result (handle (controller-api/with-audit-meta storage user) env (:org-id user) body)]
                  (respond result))))))

(defn hmrc-submit-quarterly [_core storage controller]
  (hmrc-route storage controller hmrc/handle-submit-quarterly+))

(defn hmrc-submit-final [_core storage controller]
  (hmrc-route storage controller hmrc/handle-submit-final+))

(defn hmrc-refresh-obligations [_core storage controller]
  (hmrc-route storage controller hmrc/handle-refresh-obligations+))

;; ── Email inbox ──────────────────────────────────────────────────────────────
;; Same rationale as the FinTS handlers above: the email content lives in a
;; Durable Object (bases/worker only), so these bypass the generic
;; command/query dispatch for the content itself. The org's mailbox-id — the
;; only EAV-backed piece — still goes through the controller.

(defn- resolve-mailbox-id+ [controller env user]
  (js-await [access (controller {:command :check-access
                                 :data    {:feature "section-inbox" :sections #{"inbox"}}
                                 :user    user
                                 :env     env})]
            (if (:error access)
              access
              (controller {:command :get-org-mailbox :data {} :user user :env env}))))

(defn inbox-list
  [_core _storage controller]
  (fn [{:keys [route env user]}]
    (js-await [mailbox (resolve-mailbox-id+ controller env user)]
              (if (:error mailbox)
                (cf/response-edn mailbox {:status 400})
                (let [query-params (:query-params route)
                      limit        (some-> (:limit query-params) (js/parseInt 10))
                      offset       (some-> (:offset query-params) (js/parseInt 10))]
                  (js-await [result (email/handle-list+ env (:mailbox-id mailbox)
                                                         (cond-> {}
                                                           limit  (assoc :limit limit)
                                                           offset (assoc :offset offset)))]
                            (cf/response-edn result {:status 200})))))))

(defn inbox-get
  [_core _storage controller]
  (fn [{:keys [route env user]}]
    (js-await [mailbox (resolve-mailbox-id+ controller env user)]
              (if (:error mailbox)
                (cf/response-edn mailbox {:status 400})
                (let [id (-> route :path-params :id)]
                  (js-await [result (email/handle-get+ env (:mailbox-id mailbox) id)]
                            (if (:error result)
                              (cf/response-edn result {:status 404})
                              (cf/response-edn result {:status 200}))))))))

;; ── Lead inbox / attachments (super-admin only) ─────────────────────────────
;; Same rationale as the org inbox handlers above: a lead's email content
;; lives in a Durable Object (keyed "lead-<unique-id>", see app.worker.email)
;; and attachments in R2, so these bypass the generic command/query dispatch
;; for the content itself. The lead record (incl. its unique-id) still goes
;; through the controller, and every one of these routes requires superadmin.

(defn- lead-mailbox-id+ [controller env user id]
  (js-await [result (controller {:command :admin-get-lead :data {:id id} :user user :env env})]
            (if (:error result)
              result
              {:mailbox-id (str "lead-" (get-in result [:lead :unique-id]))})))

(defn admin-lead-inbox-list
  [_core _storage controller]
  (fn [{:keys [route env user]}]
    (let [id (-> route :path-params :id)]
      (js-await [mailbox (lead-mailbox-id+ controller env user id)]
                (if (:error mailbox)
                  (cf/response-edn mailbox {:status 400})
                  (let [query-params (:query-params route)
                        limit        (some-> (:limit query-params) (js/parseInt 10))
                        offset       (some-> (:offset query-params) (js/parseInt 10))]
                    (js-await [result (email/handle-list+ env (:mailbox-id mailbox)
                                                           (cond-> {}
                                                             limit  (assoc :limit limit)
                                                             offset (assoc :offset offset)))]
                              (cf/response-edn result {:status 200}))))))))

(defn admin-lead-inbox-get
  [_core _storage controller]
  (fn [{:keys [route env user]}]
    (let [id       (-> route :path-params :id)
          email-id (-> route :path-params :email-id)]
      (js-await [mailbox (lead-mailbox-id+ controller env user id)]
                (if (:error mailbox)
                  (cf/response-edn mailbox {:status 400})
                  (js-await [result (email/handle-get+ env (:mailbox-id mailbox) email-id)]
                            (if (:error result)
                              (cf/response-edn result {:status 404})
                              (cf/response-edn result {:status 200}))))))))

(defn- download-headers
  "Whoever wrote the e-mail chose the file's name and type, so a browser must
  only ever save it, never display it."
  [filename]
  #js {"Content-Type"            "application/octet-stream"
       "Content-Disposition"     (str "attachment; filename*=UTF-8''"
                                      (.replace (js/encodeURIComponent filename) (js/RegExp. "['()*]" "g") "_"))
       "Content-Security-Policy" "sandbox; default-src 'none'"
       "X-Content-Type-Options"  "nosniff"
       "Cache-Control"           "no-store"})

(defn admin-lead-attachment
  "Streams one stored attachment back from R2. `:key` is the full R2 object
  key (a reitit wildcard path-param, since keys are `leads/<unique-id>/...`)."
  [_core _storage _controller]
  (fn [{:keys [route env user]}]
    (let [key        (str (-> route :path-params :key))
          ^js bucket (aget env "LEAD_ATTACHMENTS")]
      (cond
        (not (:superadmin user))
        (cf/response-edn {:error :forbidden} {:status 403})

        (not (str/starts-with? key "leads/"))
        (cf/response-edn {:error :not-found} {:status 404})

        :else
        (js-await [^js obj (.get bucket key)]
                  (if-not obj
                    (cf/response-edn {:error :not-found} {:status 404})
                    (js/Response. (.-body obj)
                                  #js {:headers (download-headers (last (str/split key #"/")))})))))))

;; ── FIRE process live updates (Phase 4) ─────────────────────────────────────
;; A WebSocket upgrade, forwarded to ProcessDurableObject/fetch once this
;; handler has done the one thing the DO can't: authenticate the caller and
;; check that they may see this process. The token travels as ?token= because
;; a WebSocket handshake can't carry an Authorization header.

(defn process-stream
  [_core storage controller]
  (fn [{:keys [route request env]}]
    (let [process-id (-> route :path-params :id)]
      (js-await [user   (session/user+ storage env (get-in route [:query-params :token]))
                 access (when user
                          (controller {:command :check-process-access
                                       :data    {:process-id process-id}
                                       :user    user
                                       :env     env}))]
                (cond
                  (nil? user)
                  (cf/response-edn {:error :unauthenticated} {:status 401})

                  (:error access)
                  (cf/response-edn access {:status 403})

                  :else
                  (if-let [^js stub (process-stub env process-id)]
                    (.fetch stub request)
                    (cf/response-edn {:error :unavailable} {:status 503})))))))
