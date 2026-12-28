(ns app.worker.hmrc
  "UK HMRC 'Making Tax Digital for Income Tax' integration. Unlike FinTS
  (app.worker.fints), which deliberately never persists credentials, MTD
  needs persistent OAuth2 tokens that survive across quarterly submission
  windows, so this module reads and writes entities directly through the
  same `storage` map `controller/core.cljs` uses (passed in by the route
  handler constructor, same convention as every `handle-*!` function there).

  Sandbox vs production — see `resolve-environment`: local dev always targets
  HMRC's sandbox, and so does any org explicitly flagged
  `:organization/demo?` (sales demos / internal QA orgs should never touch a
  real taxpayer's HMRC data even once this is deployed to production). Only a
  non-demo org, on a worker actually deployed with NODE_ENV=production, gets
  the production host set — and that's still only wiring, since real
  production access additionally requires:
  1. HMRC's own software-recognition process for this application (a
     business process outside this codebase — not something more code here
     can satisfy), which also means there are no real production
     HMRC_CLIENT_ID/HMRC_CLIENT_SECRET values to even configure yet.
  2. Calling HMRC's 'Test Fraud Prevention Headers' validation API and
     passing it before Gov-Client-*/Gov-Vendor-* headers are trusted on real
     submissions — not implemented here, only the header shape.
  3. Re-verifying every endpoint/version below against the live HMRC
     Developer Hub docs for the specific API version in use — sandbox and
     production share paths/versions for this API family, but HMRC does
     retire versions (Business Details v1 already has), so don't assume
     these stay current without checking.
  HMRC_CLIENT_ID / HMRC_CLIENT_SECRET / HMRC_REDIRECT_URI must be set via
  `wrangler secret put` (or .dev.vars locally) once an application is
  registered on the Developer Hub."
  (:require ["jsonwebtoken" :as jwt]
            [app.worker.async :refer [js-await]]
            [app.worker.auth :as auth]))

;; ── Environment resolution (sandbox vs production) ──────────────────────────

(def ^:private hosts
  {"sandbox"    {:authorize "https://test-www.tax.service.gov.uk/oauth/authorize"
                 :token     "https://test-api.service.hmrc.gov.uk/oauth/token"
                 :api       "https://test-api.service.hmrc.gov.uk"}
   "production" {:authorize "https://www.tax.service.gov.uk/oauth/authorize"
                 :token     "https://api.service.hmrc.gov.uk/oauth/token"
                 :api       "https://api.service.hmrc.gov.uk"}})

(defn resolve-environment
  "Local dev (anything but a worker deployed with NODE_ENV=production), or an
  org flagged :organization/demo?, always resolves to \"sandbox\" — see the
  ns docstring for why. `org` may be nil (e.g. not yet loaded); treated as
  not-demo."
  [env org]
  (if (and (= "production" (aget env "NODE_ENV"))
           (not (:organization/demo? org)))
    "production"
    "sandbox"))

(def ^:private scopes "read:self-assessment write:self-assessment")

;; ── OAuth2 state (CSRF-protects the redirect dance; carries org-id across
;;    HMRC's redirect since the callback request has no Authorization header) ──

;; Signed with the same key as login tokens, so each kind is told apart by a
;; claim only it has: `purpose` here, `user-id` in app.worker.session.
(def ^:private state-purpose "hmrc-connect")

(defn sign-state [org-id secret]
  (jwt/sign #js {:org-id org-id :purpose state-purpose} secret #js {:expiresIn "10m"}))

(defn verify-state [state secret]
  (when-let [decoded (auth/verify-jwt state secret)]
    (when (= state-purpose (aget decoded "purpose"))
      (aget decoded "org-id"))))

(defn- segment
  "A value from a request as one part of a URL, unable to change its path."
  [v]
  (let [encoded (js/encodeURIComponent (str v))]
    (if (contains? #{"" "." ".."} encoded)
      (throw (js/Error. "Invalid HMRC request value"))
      encoded)))

(defn authorize-url [env environment org-id]
  (let [state (sign-state org-id (aget env "JWT_SECRET"))
        qp    (js/URLSearchParams.
               #js {"response_type" "code"
                    "client_id"     (aget env "HMRC_CLIENT_ID")
                    "scope"         scopes
                    "redirect_uri"  (aget env "HMRC_REDIRECT_URI")
                    "state"         state})]
    (str (get-in hosts [environment :authorize]) "?" (.toString qp))))

;; ── Token exchange / refresh ─────────────────────────────────────────────

(defn- token-request+ [env environment params]
  (js-await [resp (js/fetch (get-in hosts [environment :token])
                             #js {:method  "POST"
                                  :headers #js {"Content-Type" "application/x-www-form-urlencoded"
                                                "Accept"       "application/json"}
                                  :body    (.toString (js/URLSearchParams. (clj->js params)))})
             body (.json resp)]
            (if (.-ok resp)
              {:access-token  (aget body "access_token")
               :refresh-token (aget body "refresh_token")
               :expires-in    (aget body "expires_in")}
              {:error (or (aget body "error_description") (aget body "error") "hmrc-token-error")})))

(defn exchange-code+ [env environment code]
  (token-request+ env environment
                  {"grant_type"    "authorization_code"
                   "code"          code
                   "client_id"     (aget env "HMRC_CLIENT_ID")
                   "client_secret" (aget env "HMRC_CLIENT_SECRET")
                   "redirect_uri"  (aget env "HMRC_REDIRECT_URI")}))

(defn refresh-token+ [env environment refresh-token]
  (token-request+ env environment
                  {"grant_type"    "refresh_token"
                   "refresh_token" refresh-token
                   "client_id"     (aget env "HMRC_CLIENT_ID")
                   "client_secret" (aget env "HMRC_CLIENT_SECRET")}))

;; ── Fraud Prevention Headers ─────────────────────────────────────────────
;; HMRC mandates ~20 Gov-Client-*/Gov-Vendor-* headers per call (device,
;; network path, software identity). Some only the BROWSER can know (timezone,
;; screen size, user agent) and must be forwarded from the frontend as
;; `client-data`; the rest are static to this deployment.

(defn fraud-prevention-headers [env client-data]
  (cond-> #js {"Gov-Vendor-Version"      "property-management-v=1.0.0"
               "Gov-Vendor-Product-Name" "property-management-v"
               "Gov-Client-Connection-Method" "WEB_APP_VIA_SERVER"}
    (:device-id client-data)  (doto (aset "Gov-Client-Device-ID" (:device-id client-data)))
    (:timezone client-data)   (doto (aset "Gov-Client-Timezone" (:timezone client-data)))
    (:screen client-data)     (doto (aset "Gov-Client-Screens" (:screen client-data)))
    (:user-agent client-data) (doto (aset "Gov-Client-User-IDs" (:user-agent client-data)))))

;; ── API calls ────────────────────────────────────────────────────────────

(defn- api-get+
  "`test-scenario`, when given, sets the Gov-Test-Scenario header HMRC's
  SANDBOX uses to pick which canned response a GET endpoint returns (e.g.
  Business Details' default/no-header response doesn't include a uk-property
  business — see the endpoint's own 'Test data' table on the Developer Hub
  for the exact scenario name to request one). HMRC ignores/rejects this
  header in production, so callers must never pass one when environment is
  \"production\"."
  ([env environment access-token path accept-version]
   (api-get+ env environment access-token path accept-version nil))
  ([env environment access-token path accept-version test-scenario]
   (js-await [resp (js/fetch (str (get-in hosts [environment :api]) path)
                              #js {:method  "GET"
                                   :headers (cond-> #js {"Authorization" (str "Bearer " access-token)
                                                         "Accept"        (str "application/vnd.hmrc." accept-version "+json")}
                                              test-scenario (doto (aset "Gov-Test-Scenario" test-scenario)))})
              body (.json resp)]
             (if (.-ok resp) {:ok true :body body} {:error (aget body "message")}))))

(defn- api-post+ [env environment access-token path accept-version payload client-data]
  (js-await [resp (js/fetch (str (get-in hosts [environment :api]) path)
                             #js {:method  "POST"
                                  :headers (doto (fraud-prevention-headers env client-data)
                                             (aset "Authorization" (str "Bearer " access-token))
                                             (aset "Content-Type" "application/json")
                                             (aset "Accept" (str "application/vnd.hmrc." accept-version "+json")))
                                  :body    (.stringify js/JSON (clj->js payload))})
             body (.json resp)]
            (if (.-ok resp)
              {:ok true :correlation-id (.get (.-headers resp) "X-CorrelationId") :body body}
              {:error (aget body "message")})))

(defn get-business-details+
  "Lists the taxpayer's businesses (Business Details API v2.0 — v1 was retired
  by HMRC) and returns the `uk-property` one's businessId, if any. Requires
  the taxpayer's NINO, which OAuth doesn't hand us — it's collected from the
  org admin and stored on the organization entity (:organization/hmrc-nino).

  In sandbox, HMRC has no real backing data for a made-up NINO, so without a
  Gov-Test-Scenario header this call's default canned response doesn't
  include a uk-property business — defaults to \"PROPERTY\" (confirmed via
  the Business Details v2.0 OAS 'Test data' table: \"Simulate a successful
  response with a uk-property business\"), overridable via
  HMRC_BUSINESS_DETAILS_TEST_SCENARIO (.dev.vars locally / `wrangler secret
  put` once deployed) for testing other scenarios. Never sent in production."
  [env environment access-token nino]
  (js-await [result (api-get+ env environment access-token
                               (str "/individuals/business/details/" (segment nino) "/list")
                               "2.0"
                               (when (= environment "sandbox")
                                 (or (aget env "HMRC_BUSINESS_DETAILS_TEST_SCENARIO") "PROPERTY")))]
            (if (:ok result)
              (let [businesses (array-seq (aget (:body result) "listOfBusinesses"))
                    uk-property (first (filter #(= "uk-property" (aget % "typeOfBusiness")) businesses))]
                {:ok true :business-id (when uk-property (aget uk-property "businessId"))})
              result)))

(defn list-obligations+ [env environment access-token business-id from-date to-date]
  (api-get+ env environment access-token
            (str "/individuals/business/" (segment business-id) "/income-and-expenditure/obligations"
                 "?from=" (segment from-date) "&to=" (segment to-date))
            "1.0"))

(defn submit-quarterly-update+ [env environment access-token business-id tax-year period-payload client-data]
  (api-post+ env environment access-token
             (str "/individuals/business/property/" (segment business-id) "/period/" (segment tax-year))
             "1.0" period-payload client-data))

(defn submit-final-declaration+ [env environment access-token business-id tax-year client-data]
  (api-post+ env environment access-token
             (str "/individuals/business/" (segment business-id) "/" (segment tax-year) "/declaration")
             "1.0" {} client-data))

;; ── Storage-touching orchestration (mirrors controller/core.cljs's
;;    `handle-*!` shape, but lives here since it calls out to HMRC) ─────────

(defn- find-connection+ [storage org-id]
  (js-await [eids ((:find-by-attr storage) :uk-hmrc-connection/organization-id org-id)]
            (if-let [eid (first eids)]
              ((:pull storage) eid '*)
              (js/Promise.resolve nil))))

(defn handle-connect+ [storage env org-id]
  (js-await [org ((:pull storage) org-id '[*])]
            {:authorize-url (authorize-url env (resolve-environment env org) org-id)}))

(defn handle-callback+ [storage env code state]
  (let [org-id (verify-state state (aget env "JWT_SECRET"))]
    (if (nil? org-id)
      (js/Promise.resolve {:error :invalid-state})
      (js-await [org  ((:pull storage) org-id '[*])
                 environment (resolve-environment env org)
                 {:keys [access-token refresh-token expires-in error]} (exchange-code+ env environment code)]
                (if error
                  {:error error}
                  ;; Fetch the business ID now — without it, a submission has
                  ;; nowhere to send to (the period/declaration endpoints are
                  ;; path-scoped by business ID). Needs the org's NINO (set by
                  ;; the admin beforehand, see handle-set-hmrc-nino! in
                  ;; controller/core.cljs) — HMRC's OAuth grant doesn't expose
                  ;; it. Best-effort either way: a connection is still useful
                  ;; without a business ID (shows as connected; the readiness
                  ;; check in the client's ukPeriodSummary.ts flags what's
                  ;; missing before letting the user submit).
                  (js-await [nino (:organization/hmrc-nino org)
                             business-result (if nino
                                               (get-business-details+ env environment access-token nino)
                                               (js/Promise.resolve {:error "no NINO on file"}))
                             business-id (:business-id business-result)
                             ;; Surfaced to the frontend (handle-get-hmrc-connection!) so a
                             ;; failed lookup is diagnosable from the UI instead of only from
                             ;; wrangler's console — e.g. a sandbox NINO that doesn't match any
                             ;; HMRC test user, or no uk-property business on that test user.
                             lookup-error (when (nil? business-id)
                                            (or (:error business-result) "no uk-property business found for this NINO"))
                             existing (find-connection+ storage org-id)]
                            (js-await [_ ((:transact! storage)
                                          [(cond-> {:db/type                           "uk-hmrc-connection"
                                                    :uk-hmrc-connection/organization-id org-id
                                                    :uk-hmrc-connection/access-token    access-token
                                                    :uk-hmrc-connection/refresh-token   refresh-token
                                                    :uk-hmrc-connection/token-expiry    (+ (.now js/Date) (* 1000 expires-in))
                                                    :uk-hmrc-connection/environment     environment
                                                    :uk-hmrc-connection/connected-at    (.now js/Date)}
                                             existing    (assoc :db/id (:db/id existing))
                                             business-id (assoc :uk-hmrc-connection/hmrc-business-id business-id)
                                             true        (assoc :uk-hmrc-connection/business-lookup-error lookup-error))] nil)]
                                      {:ok true})))))))

(defn handle-disconnect+ [storage org-id]
  (js-await [existing (find-connection+ storage org-id)]
            (if existing
              (js-await [_ ((:excise! storage) (:db/id existing) nil)] {:ok true})
              {:ok true})))

(defn- ensure-fresh-token+ [storage env connection]
  (let [expiring-soon? (< (:uk-hmrc-connection/token-expiry connection) (+ (.now js/Date) 60000))]
    (if (not expiring-soon?)
      (js/Promise.resolve (:uk-hmrc-connection/access-token connection))
      (js-await [{:keys [access-token refresh-token expires-in error]}
                 (refresh-token+ env (:uk-hmrc-connection/environment connection) (:uk-hmrc-connection/refresh-token connection))]
                (if error
                  (js/Promise.resolve nil)
                  (js-await [_ ((:transact! storage)
                                [{:db/id                             (:db/id connection)
                                  :uk-hmrc-connection/access-token   access-token
                                  :uk-hmrc-connection/refresh-token  refresh-token
                                  :uk-hmrc-connection/token-expiry   (+ (.now js/Date) (* 1000 expires-in))}] nil)]
                            access-token))))))

(defn- record-submission+ [storage org-id type tax-year period-payload result]
  ((:transact! storage)
   [(cond-> {:db/type                        "uk-mtd-submission"
             :uk-mtd-submission/organization-id org-id
             :uk-mtd-submission/type             type
             :uk-mtd-submission/tax-year          tax-year
             :uk-mtd-submission/payload-snapshot (pr-str period-payload)
             :uk-mtd-submission/status           (if (:error result) "error" "submitted")
             :uk-mtd-submission/submitted-at     (.now js/Date)}
      (:correlation-id result) (assoc :uk-mtd-submission/hmrc-correlation-id (:correlation-id result))
      (:error result)          (assoc :uk-mtd-submission/error-message (:error result)))]
   nil))

(defn handle-submit-quarterly+ [storage env org-id {:keys [business-id tax-year period-payload client-data]}]
  (js-await [connection (find-connection+ storage org-id)]
            (if (nil? connection)
              (js/Promise.resolve {:error :not-connected})
              (js-await [access-token (ensure-fresh-token+ storage env connection)]
                        (if (nil? access-token)
                          (js/Promise.resolve {:error :token-refresh-failed})
                          (js-await [result (submit-quarterly-update+ env (:uk-hmrc-connection/environment connection) access-token business-id tax-year period-payload client-data)]
                                    (js-await [_ (record-submission+ storage org-id "quarterly" tax-year period-payload result)]
                                              result)))))))

(defn handle-submit-final+ [storage env org-id {:keys [business-id tax-year client-data]}]
  (js-await [connection (find-connection+ storage org-id)]
            (if (nil? connection)
              (js/Promise.resolve {:error :not-connected})
              (js-await [access-token (ensure-fresh-token+ storage env connection)]
                        (if (nil? access-token)
                          (js/Promise.resolve {:error :token-refresh-failed})
                          (js-await [result (submit-final-declaration+ env (:uk-hmrc-connection/environment connection) access-token business-id tax-year client-data)]
                                    (js-await [_ (record-submission+ storage org-id "final-declaration" tax-year {} result)]
                                              result)))))))

(defn handle-refresh-obligations+ [storage env org-id {:keys [business-id from-date to-date]}]
  (js-await [connection (find-connection+ storage org-id)]
            (if (nil? connection)
              (js/Promise.resolve {:error :not-connected})
              (js-await [access-token (ensure-fresh-token+ storage env connection)]
                        (if (nil? access-token)
                          (js/Promise.resolve {:error :token-refresh-failed})
                          (js-await [{:keys [ok body error]} (list-obligations+ env (:uk-hmrc-connection/environment connection) access-token business-id from-date to-date)]
                                    (if error
                                      {:error error}
                                      (js-await [_ ((:transact! storage)
                                                    (mapv (fn [o]
                                                            {:db/type                        "uk-mtd-obligation"
                                                             :uk-mtd-obligation/organization-id org-id
                                                             :uk-mtd-obligation/period-start     (aget o "start")
                                                             :uk-mtd-obligation/period-end       (aget o "end")
                                                             :uk-mtd-obligation/due-date         (aget o "due")
                                                             :uk-mtd-obligation/status           (aget o "status")
                                                             :uk-mtd-obligation/cached-at        (.now js/Date)})
                                                          (array-seq (aget body "obligations"))) nil)]
                                                {:ok true}))))))))
