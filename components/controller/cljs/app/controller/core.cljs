(ns app.controller.core
  (:require ["jsonwebtoken" :as jwt]
            [app.worker.async :refer [js-await]]
            [app.controller.bank-statements :as bank-statements]
            [app.controller.features :as features]
            [app.controller.passwords :as passwords]
            [app.controller.revalidation :as revalidation]
            [app.process-graph.interface :as process-graph]
            [app.fire-engine.interface :as fire-engine]
            [app.billing-graph.interface :as billing-graph]
            [app.weg-graph.interface :as weg-graph]
            [app.payment.interface :as payment]
            [clojure.string :as str]))

;; ---------------------------------------------------------------------------
;; Shared helpers
;; ---------------------------------------------------------------------------

(defn- with-org
  "Guards a handler that needs an authenticated org-id.
  Calls (f org-id) when user is authenticated, returns {:error :unauthorized} otherwise."
  [user f]
  (if-let [org-id (:org-id user)]
    (f org-id)
    {:error :unauthorized}))

(defn- pull-many+ [storage eids pattern]
  ((:pull-many storage) eids pattern))

(defn- audit-base-meta
  "Actor info stamped onto every write's tx-meta: who (account email/id) in
  which org performed it, for the audit log. Anonymous commands (sign-up,
  sign-in) simply stamp nils — actor is unknown until an account exists."
  [user]
  (cond-> {:actor-email (:email user)
           :actor-id    (:user-id user)
           :org-id      (:org-id user)}
    ;; Superadmin commands write into other orgs; see storage's :changes-since.
    (:superadmin user)      (assoc :superadmin true)
    (:impersonated-by user) (assoc :impersonated-by (:impersonated-by user))))

(defn- as-meta-map
  "Normalizes a caller-supplied tx-meta into a map so it can be merged with
  audit-base-meta. Some call sites still pass a hand-rolled JSON string
  (e.g. desktop sync's \"{\\\"source\\\":\\\"desktop-sync\\\"}\") — recover
  that as a map rather than letting it be clobbered."
  [m]
  (cond
    (map? m)    m
    (string? m) (try (js->clj (.parse js/JSON m) :keywordize-keys true)
                      (catch :default _ {}))
    :else       {}))

(defn with-audit-meta
  "Wraps storage's :transact!/:excise! so every write — across every entity
  in the app — carries who performed it, merged with any tx-meta the handler
  itself supplies. tx-meta is passed through as a plain Clojure map; the
  storage layer's own `encode-value` is what JSON-stringifies it exactly once."
  [storage user]
  (let [base (audit-base-meta user)]
    (-> storage
        (update :transact! (fn [t!] (fn [entities caller-meta] (t! entities (merge (as-meta-map caller-meta) base)))))
        (update :excise!   (fn [e!] (fn [eid caller-meta]      (e! eid      (merge (as-meta-map caller-meta) base))))))))

(defn- trial-access? [user]
  (or (:superadmin user)
      (:impersonated-by user)
      (some? (:plan user))
      (and (some? (:trialExpiresAt user))
           (> (:trialExpiresAt user) (.now js/Date))
           (not (:trialPaused user)))))

(def ^:private trial-gated-commands
  #{:create-property      :create-apartment         :start-onboarding
    :create-tenant        :assign-tenant-to-apartment
    :create-rent-payment  :create-apartment-cost    :create-cost
    :create-expense-type  :upsert-tenant-miete
    :create-garage        :assign-tenant-to-garage  :create-garage-payment
    :upsert-property-tax-config
    :create-property-loan :create-property-maintenance
    :create-bank-account  :register-bank-statement  :sync-push})

(defn- fetch-account [storage email]
  (js-await [eids ((:find-by-attr storage) :account/email email)]
            (when-let [eid (first eids)]
              ((:pull storage) eid '*))))

(defn- normalize-email [email]
  (some-> email str str/trim str/lower-case not-empty))

(defn- fetch-account-by-login
  "Accounts created before e-mail addresses were normalized may still be
  stored with capital letters, so the address is also tried as typed."
  [storage email]
  (js-await [account (when email (fetch-account storage email))]
            (or account
                (when-let [normalized (normalize-email email)]
                  (when (not= normalized email)
                    (fetch-account storage normalized))))))

(defn- new-login-error
  "Why no account may be created for this e-mail and password, or nil. The
  super admin is recognized by e-mail address, and addresses are not verified,
  so that one can never be claimed by signing up."
  [email password env]
  (cond
    (not (re-matches #"[^\s@]+@[^\s@]+\.[^\s@]+" (or email "")))
    {:error :invalid-email}

    (< (count password) passwords/min-length)
    {:error :password-too-short}

    (= email (normalize-email (when env (aget env "SUPER_ADMIN_EMAIL"))))
    {:error :user-already-exists}))

(defn- fetch-membership [storage account-id]
  (js-await [eids ((:find-by-attr storage) :membership/account-id account-id)]
            (when-let [eid (first eids)]
              ((:pull storage) eid '*))))

(defn- generate-mailbox-id
  "Random local-part for an org's inbound email address (<id>@busqandote.com).
  12 hex chars of a UUID is plenty of entropy for this app's scale."
  []
  (.. (js/crypto.randomUUID) (replace (js/RegExp. "-" "g") "") (slice 0 12)))

(declare dates-overlap?)
(declare ensure-features-seeded! fire-feature-blocked?)
(declare admin-guard org-admin-guard)

;; ---------------------------------------------------------------------------
;; Trial helpers
;; ---------------------------------------------------------------------------

(def ^:private trial-duration-ms (* 7 24 60 60 1000))

(defn- compute-trial [org]
  (let [started-at (:organization/trial-started-at org)]
    (when started-at
      (let [elapsed-ms (or (:organization/trial-elapsed-ms org) 0)
            resumed-at (:organization/trial-resumed-at org)
            paused?    (boolean (:organization/trial-paused org))
            now        (.now js/Date)
            active-ms  (if (and (not paused?) (number? resumed-at) (pos? resumed-at))
                         (max 0 (- now resumed-at)) 0)
            total-ms   (+ elapsed-ms active-ms)
            remaining  (max 0 (- trial-duration-ms total-ms))
            expired?   (>= total-ms trial-duration-ms)
            status     (cond expired? "expired" paused? "paused" :else "active")]
        {:status         status
         :days-remaining (/ remaining 86400000.0)
         :expires-at     (when (= status "active") (+ now remaining))
         :started-at     started-at
         :paused         paused?
         :history        (try (js->clj (js/JSON.parse (or (:organization/trial-history org) "[]")) :keywordize-keys false)
                               (catch :default _ []))}))))

;; ---------------------------------------------------------------------------
;; Auth handlers
;; ---------------------------------------------------------------------------

(defn- create-account-with-org! [core storage data env]
  (js-await [db-user (fetch-account-by-login storage (:email data))]
            (let [data    (update data :email normalize-email)
                  process (:process core)
                  transact (:transact! storage)
                  result (process {:command :user-sign-up :data data :db-user db-user})]
              (if (= :create-account-with-org (:action result))
                (js-await [hashed              (passwords/hash+ (get-in result [:user-data :password]))
                           {account-eids :entity-ids} (transact
                                                        [{:db/type          "account"
                                                          :account/email    (get-in result [:user-data :email])
                                                          :account/name     (get-in result [:user-data :name])
                                                          :account/password hashed
                                                          :account/verified false
                                                          :account/plan     nil}] nil)
                           {org-eids :entity-ids}     (transact
                                                        [{:db/type                 "organization"
                                                          :organization/name       (get-in result [:user-data :name])
                                                          :organization/mailbox-id (generate-mailbox-id)
                                                          ;; "DE" or "UK" — chosen at signup, gates which
                                                          ;; market-specific features this org sees (see
                                                          ;; components/controller/cljs/app/controller/features.cljs).
                                                          ;; Defaults to "DE" for callers that don't send it.
                                                          :organization/market     (if (= "UK" (:country data)) "UK" "DE")}] nil)
                           _                          (transact
                                                       [{:db/type                    "membership"
                                                         :membership/account-id      (first account-eids)
                                                         :membership/organization-id (first org-eids)
                                                         :membership/role            "admin"}] nil)]
                          {:ok         true
                           :account-id (first account-eids)
                           :org-id     (first org-eids)})
                result))))

(defn- handle-sign-up! [core storage data env]
  (or (new-login-error (normalize-email (:email data)) (:password data) env)
      (create-account-with-org! core storage data env)))

(defn- handle-sign-in! [core storage data env]
  (js-await [db-user       (fetch-account-by-login storage (:user data))
             provided-hash (passwords/hash-like+ (:password data) (:account/password db-user) (aget env "JWT_SECRET"))]
            (let [result ((:process core) {:command       :user-sign-in
                                           :data          data
                                           :db-user       db-user
                                           :provided-hash provided-hash})]
              (if (= :sign-in-ok (:action result))
                (js-await [upgraded   (when (passwords/legacy? (:account/password db-user))
                                        (passwords/hash+ (:password data)))
                           _          (when upgraded
                                        ((:transact! storage)
                                         [{:db/id (:db/id db-user) :account/password upgraded}] nil))
                           membership (fetch-membership storage (get-in result [:user :id]))]
                          (let [org-id   (:membership/organization-id membership)
                                role     (:membership/role membership)
                                sections (:membership/sections membership)]
                            (js-await [org ((:pull storage) org-id '[*])]
                                      (let [plan         (:organization/plan org)
                                            now          (.now js/Date)
                                            needs-trial? (and (nil? plan)
                                                              (nil? (:organization/trial-started-at org)))]
                                        (js-await [_ (if needs-trial?
                                                       ((:transact! storage)
                                                        [{:db/id                         org-id
                                                          :organization/trial-started-at now
                                                          :organization/trial-elapsed-ms 0
                                                          :organization/trial-resumed-at now
                                                          :organization/trial-paused     false
                                                          :organization/trial-history    (.stringify js/JSON #js [#js {:type "start" :ts now}])}] nil)
                                                       (js/Promise.resolve nil))
                                                   final-org (if needs-trial?
                                                               ((:pull storage) org-id '[*])
                                                               (js/Promise.resolve org))]
                                                  (let [trial       (when (nil? plan) (compute-trial final-org))
                                                        email       (get-in result [:user :email])
                                                        super-email (aget env "SUPER_ADMIN_EMAIL")
                                                        superadmin? (and (some? super-email) (= email super-email))
                                                        market      (or (:organization/market final-org) "DE")
                                                        claims      (cond-> #js {:email   email
                                                                                  :user-id (get-in result [:user :id])
                                                                                  :org-id  org-id
                                                                                  :role    role
                                                                                  :market  market
                                                                                  :exp     (+ (js/Math.floor (/ (.now js/Date) 1000)) 86400)}
                                                                       sections    (doto (aset "sections" sections))
                                                                       superadmin? (doto (aset "superadmin" true))
                                                                       plan        (doto (aset "plan" plan))
                                                                       (and (some? trial) (= "active" (:status trial)))
                                                                       (doto (aset "trialExpiresAt" (+ (.now js/Date) (* (:days-remaining trial) 86400000.0))))
                                                                       (and (some? trial) (= "paused" (:status trial)))
                                                                       (doto (aset "trialPaused" true)))
                                                        token       (jwt/sign claims (aget env "JWT_SECRET"))]
                                                    {:token token
                                                     :user  (cond-> (assoc (:user result)
                                                                           :org-id   org-id
                                                                           :role     role
                                                                           :sections sections
                                                                           :plan     plan
                                                                           :market   market)
                                                              superadmin? (assoc :superadmin true)
                                                              trial       (assoc :trial trial))}))))))
                result))))

(defn- handle-activate-plan!
  "Grants a plan only for a payment Stripe confirms, and only once per payment."
  [storage data user env]
  (org-admin-guard user
    (fn [org-id]
      (let [{:keys [tier intent-id]} data]
        (js-await [verified (payment/verify-intent+ env intent-id tier org-id)
                   used-by  (when (:ok verified)
                              ((:find-by-attr storage) :organization/payment-intent-id intent-id))]
                  (cond
                    (:error verified)              verified
                    (some #(not= org-id %) used-by) {:error :payment-already-used}
                    :else
                    (js-await [_ ((:transact! storage)
                                  [{:db/id                          org-id
                                    :organization/plan              tier
                                    :organization/payment-intent-id intent-id}] nil)]
                              {:ok true :plan tier})))))))

;; ---------------------------------------------------------------------------
;; FIRE: billing-readiness observation triggers
;;
;; The billing-readiness pilot graph (components/billing-graph) has no
;; dedicated "start" command — a process begins the first time any of the
;; four domain writes below observes it, and keeps advancing on every later
;; one. One process per (apartment-id, year), mirroring how the dashboard's
;; own Nebenkosten-readiness checks are already scoped (see
;; PendingTasksWidget.tsx / NebenkostenAbrechnung.tsx).
;; ---------------------------------------------------------------------------

(defn- refund?
  "Money that came back for a cost, e.g. from a supplier, is kept as a negative
  cost. It lowers the first expense of the same property, line and year."
  [cost]
  (neg? (:cost/value cost)))

(defn- nk-process-id [apartment-id year]
  (str "nk-readiness:" apartment-id ":" year))

(defn- current-year [] (.getFullYear (js/Date.)))

(defn- tenant-active-in-year? [tenant year]
  (let [year-start (str year "-01-01")
        year-end   (str year "-12-31")
        start      (:tenant/start-date tenant)
        end        (:tenant/end-date tenant)]
    (and (or (str/blank? start) (<= (compare start year-end) 0))
         (or (str/blank? end)   (>= (compare end year-start) 0)))))

(defn- compute-nk-readiness-inputs!
  "Pragmatic, intentionally simplified stand-in for the dashboard's own, much
  more detailed Nebenkosten-readiness checks (mandatory-expense-config,
  special apartments, Wohnfläche, per-month payment coverage, etc. — see
  PendingTasksWidget.tsx / NebenkostenAbrechnung.tsx for the authoritative
  logic). This exists only to give the FIRE pilot graph real, non-synthetic
  observations to react to; it isn't meant to replace or exactly match those
  checks. Resolves to nil if `apartment-id` doesn't resolve to a real
  apartment (e.g. deleted between the triggering write and this read).

  Emits the RAW counts/sets this apartment/year's domain data actually has —
  not the reduced has-tenant?/has-all-costs?/has-payments?/has-iban? booleans
  app.billing-graph.interface used to require directly. Since v2, that
  aggregation (\"are all required cost lines present\", etc.) is itself part
  of the graph (see billing-graph's :has-all-costs? node and friends), so the
  FIRE console's visualizer can show *why* a boolean came out the way it did,
  not just the already-collapsed result. Cost lines go out as plain string
  vectors (mapv name ...), not keyword sets — see billing-graph's docstring
  for why a keyword-as-bare-vector-element never survives this app's
  storage/transact! JSON round trip as a keyword."
  [storage user apartment-id year]
  (js-await [apartment ((:pull storage) apartment-id '*)]
            (let [property-id (:apartment/property-id apartment)]
              (if (or (nil? property-id)
                      (not= (:org-id user) (:apartment/organization-id apartment)))
                (js/Promise.resolve nil)
                (js-await [property       ((:pull storage) property-id '*)
                           tenant-eids    ((:find-by-attr storage) :tenant/apartment-id apartment-id)
                           tenants-raw    (pull-many+ storage (vec tenant-eids) '[*])
                           prop-cost-eids ((:q storage) {:where [['?e :cost/property-id property-id]
                                                                  ['?e :cost/year year]]})
                           prop-costs     (pull-many+ storage (vec prop-cost-eids) '[*])
                           apt-cost-eids  ((:q storage) {:where [['?e :apartment-cost/apartment-id apartment-id]
                                                                  ['?e :apartment-cost/year year]]})
                           apt-costs      (pull-many+ storage (vec apt-cost-eids) '[*])
                           payment-eids   ((:q storage) {:where [['?e :rent-payment/apartment-id apartment-id]
                                                                  ['?e :rent-payment/year year]]})]
                          (let [tenants             (remove :tenant/archived tenants-raw)
                                active-tenant-count (count (filter #(tenant-active-in-year? % year) tenants))
                                required-lines      (into #{} (comp (remove refund?) (map :cost/line)) prop-costs)
                                present-lines       (into #{} (map :apartment-cost/line) apt-costs)
                                process-id          (nk-process-id apartment-id year)]
                            {:process-id  process-id
                             :property-id property-id
                             :facts       [[:db/add process-id :active-tenant-count active-tenant-count]
                                           [:db/add process-id :required-cost-lines (mapv name required-lines)]
                                           [:db/add process-id :present-cost-lines  (mapv name present-lines)]
                                           [:db/add process-id :payment-count       (count payment-eids)]
                                           [:db/add process-id :iban                (or (:property/iban property) "")]]}))))))

(defn- observe-nk-readiness!
  "Recomputes this apartment/year's Nebenkosten-readiness inputs from real
  domain data and feeds them through the FIRE pilot graph. Never fails the
  triggering command — any error is logged and swallowed, resolving to nil
  rather than rejecting, the same way app.worker.handler/notify-process!
  treats the live-update broadcast — a FIRE-architecture hiccup must never
  break a real tenant/cost/payment/property write.

  Resolves to nil if the flag is off for this user, the apartment doesn't
  resolve to real data, or anything above throws; otherwise to
  app.fire-engine.interface/observe!'s result map with :process-id added,
  so a caller that awaits this (every call site below does, purely to learn
  whether an outbox row needs draining — see the :fire key on their return
  values and app.worker.handler/command's generic kick/notify branch) can
  tell a Durable Object to drain the resulting outbox row right away instead
  of waiting on its retry-only alarm, which otherwise never fires for a
  process that was never explicitly kicked.

  Gated behind the acting user's own per-user 'fire-architecture' flag (same
  check fire-feature-guard uses, superadmin bypassed) — this runs inline from
  ordinary tenant/cost/payment/property writes, not from the :observe command
  itself, so without this check every such write for every user/org would
  start feeding the FIRE pilot graph regardless of who has the flag."
  [storage user apartment-id year]
  (-> (if (:superadmin user)
        (js/Promise.resolve true)
        (js-await [_        (ensure-features-seeded! storage)
                   blocked? (fire-feature-blocked? storage (:user-id user))]
                  (not blocked?)))
      (.then (fn [enabled?]
               (when enabled?
                 (compute-nk-readiness-inputs! storage user apartment-id year))))
      (.then (fn [inputs]
               (when inputs
                 (let [{:keys [process-id property-id facts]} inputs]
                   (-> (fire-engine/observe! storage
                                             {:process-id   process-id
                                              :graph-id     billing-graph/graph-id
                                              :facts        facts
                                              :extra-inputs {:property-id property-id}})
                       (.then (fn [result] (assoc result :process-id process-id))))))))
      (.catch (fn [e]
                (js/console.error "fire: nk-readiness observe failed for" apartment-id year e)
                nil))))

(defn- org-feature-blocked?
  "Promise<boolean> — true when the feature is restricted to a different market
  than this org's, or the feature entity exists and resolves to off for this
  org (master switch off, or override/default off). Missing catalog data ⇒ not
  blocked, so an unseeded DB can never lock users out.

  Defined here (rather than next to its other caller, feature-gate, much
  later in this file) so the WEG observation triggers below — which gate on
  the org-level \"section-weg\" flag, not the per-user fire-architecture flag
  observe-nk-readiness! above uses — can call it without a forward
  reference; ClojureScript requires a var to exist before another form in
  the same namespace references it by name."
  [storage org-id feature-key market]
  (if (not (features/market-allowed? feature-key market))
    (js/Promise.resolve true)
    (js-await [feature-eids ((:find-by-attr storage) :feature/key feature-key)]
              (if-let [feid (first feature-eids)]
                (js-await [feature ((:pull storage) feid '[*])
                           ov-eids ((:q storage) {:where [['?e :feature-override/organization-id org-id]
                                                          ['?e :feature-override/feature-key      feature-key]]})]
                          (if-let [oeid (first ov-eids)]
                            (js-await [override ((:pull storage) oeid '[*])]
                                      (features/feature-blocked? feature override))
                            (features/feature-blocked? feature nil)))
                false))))

;; ---------------------------------------------------------------------------
;; FIRE: WEG Wirtschaftsplan-readiness observation triggers — see FIRE.md's
;; WEG section. One process per (property-id, year), gated on the org-level
;; "section-weg" feature (not the per-user fire-architecture flag the
;; billing-readiness pilot above uses) since this is a real product
;; capability, not an internal dev tool.
;; ---------------------------------------------------------------------------

(defn- weg-wirtschaftsplan-process-id [property-id year]
  (str "weg-wirtschaftsplan:" property-id ":" year))

(defn- compute-weg-wirtschaftsplan-readiness-inputs!
  "Emits the raw leaf facts app.weg-graph.interface's :weg-wirtschaftsplan-readiness
  graph aggregates — owner count + Miteigentumsanteile sum across the
  property's apartments, the chosen cost-allocation policy fact, the reserve-
  fund target plus the real accumulated balance (summed from this year's
  Hausgeld-payments' :ruecklage-portion, Phase 4 — not a placeholder field on
  the Wirtschaftsplan), and this year's Wirtschaftsplan status. (Once Phase
  3's Beschluss entity links to a Wirtschaftsplan, :beschluss-status should
  be sourced from the real Beschluss record instead of this Wirtschaftsplan's
  own :status field — this is a caller-side refinement, not a graph change,
  so it needs no new :graph/version.) Fails for another org's property."
  [storage org-id property-id year]
  (js-await [property   ((:pull storage) property-id '[*])
             _          (when-not (contains? #{nil org-id} (:property/organization-id property))
                          (throw (js/Error. "property belongs to another organization")))
             apt-eids   ((:q storage) {:where [['?e :apartment/property-id property-id]]})
             apartments (pull-many+ storage (vec apt-eids) '[*])
             owner-eids ((:q storage) {:where [['?e :owner/organization-id org-id]]})
             owners     (pull-many+ storage (vec owner-eids) '[*])
             wp-eids    ((:q storage) {:where [['?e :wirtschaftsplan/property-id property-id]
                                               ['?e :wirtschaftsplan/year year]]})
             hg-eids    ((:q storage) {:where [['?e :hausgeld-payment/organization-id org-id]
                                               ['?e :hausgeld-payment/year           year]]})
             hg-payments (pull-many+ storage (vec hg-eids) '[*])]
            (js-await [wirtschaftsplan (when-let [wp-eid (first wp-eids)] ((:pull storage) wp-eid '*))]
                      (let [apartment-ids    (set apt-eids)
                            relevant-owners  (filter #(contains? apartment-ids (:owner/apartment-id %)) owners)
                            owner-ids        (set (map :db/id relevant-owners))
                            relevant-payments (filter #(contains? owner-ids (:hausgeld-payment/owner-id %)) hg-payments)
                            ruecklage-balance (reduce + 0 (keep :hausgeld-payment/ruecklage-portion relevant-payments))
                            mea-sum          (reduce + 0 (keep :apartment/miteigentumsanteile apartments))
                            process-id       (weg-wirtschaftsplan-process-id property-id year)]
                        {:process-id process-id
                         :facts
                         [[:db/add process-id :owner-count (count relevant-owners)]
                          [:db/add process-id :miteigentumsanteile-sum mea-sum]
                          [:db/add process-id :cost-allocation-method (or (:wirtschaftsplan/cost-allocation-method wirtschaftsplan) "")]
                          [:db/add process-id :ruecklage-target-set? (some? (:wirtschaftsplan/ruecklage-target wirtschaftsplan))]
                          [:db/add process-id :ruecklage-balance ruecklage-balance]
                          [:db/add process-id :beschluss-status (if (= "beschlossen" (:wirtschaftsplan/status wirtschaftsplan)) "angenommen" "entwurf")]]}))))

(defn- observe-weg-wirtschaftsplan-readiness!
  "Recomputes this property/year's Wirtschaftsplan-readiness inputs from real
  domain data and feeds them through app.weg-graph.interface's
  :weg-wirtschaftsplan-readiness graph. Never fails the triggering command —
  same swallow-and-log contract as observe-nk-readiness! above.

  Gated on whether \"section-weg\" is effectively on for this org (the
  org-level feature a super-admin grants via :admin-set-management-type —
  see handle-admin-set-management-type! — not a per-user flag), so ordinary
  Mietverwaltung orgs never start feeding this graph."
  [storage org-id property-id year]
  (-> (org-feature-blocked? storage org-id "section-weg" nil)
      (.then (fn [blocked?]
               (when-not blocked?
                 (compute-weg-wirtschaftsplan-readiness-inputs! storage org-id property-id year))))
      (.then (fn [inputs]
               (when inputs
                 (let [{:keys [process-id facts]} inputs]
                   (-> (fire-engine/observe! storage
                                             {:process-id   process-id
                                              :graph-id     weg-graph/wirtschaftsplan-graph-id
                                              :facts        facts
                                              :extra-inputs {:property-id property-id}})
                       (.then (fn [result] (assoc result :process-id process-id))))))))
      (.catch (fn [e]
                (js/console.error "fire: weg-wirtschaftsplan-readiness observe failed for" property-id year e)
                nil))))

;; ---------------------------------------------------------------------------
;; FIRE: WEG Beschluss-ergebnis observation trigger — see FIRE.md's WEG
;; section. One process per Beschluss, gated on the same org-level
;; "section-weg" feature as the Wirtschaftsplan trigger above. Deliberately
;; has no quorum check — §25 Abs. 3 WEG (2020 reform) abolished it.
;; ---------------------------------------------------------------------------

(defn- weg-beschluss-process-id [beschluss-id]
  (str "weg-beschluss:" beschluss-id))

(defn- observe-weg-beschluss-ergebnis!
  "Recomputes this Beschluss's vote outcome from its own votes-for/
  votes-against/voting-method fields and feeds them through
  app.weg-graph.interface's :weg-beschluss-ergebnis graph. Never fails the
  triggering command — same swallow-and-log contract as the other WEG/
  billing observation triggers."
  [storage org-id beschluss-id]
  (-> (org-feature-blocked? storage org-id "section-weg" nil)
      (.then (fn [blocked?]
               (when-not blocked?
                 (js-await [beschluss ((:pull storage) beschluss-id '*)]
                           (when beschluss
                             (let [process-id (weg-beschluss-process-id beschluss-id)]
                               {:process-id process-id
                                :facts [[:db/add process-id :votes-for     (or (:beschluss/votes-for beschluss) 0)]
                                        [:db/add process-id :votes-against (or (:beschluss/votes-against beschluss) 0)]
                                        [:db/add process-id :voting-method (or (:beschluss/voting-method beschluss) "kopfprinzip")]]}))))))
      (.then (fn [inputs]
               (when inputs
                 (let [{:keys [process-id facts]} inputs]
                   (-> (fire-engine/observe! storage
                                             {:process-id process-id
                                              :graph-id   weg-graph/beschluss-graph-id
                                              :facts      facts})
                       (.then (fn [result] (assoc result :process-id process-id))))))))
      (.catch (fn [e]
                (js/console.error "fire: weg-beschluss-ergebnis observe failed for" beschluss-id e)
                nil))))

;; ---------------------------------------------------------------------------
;; Property handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-properties! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids       ((:find-by-attr storage) :property/organization-id org-id)
                 properties (pull-many+ storage eids '[*])]
                {:properties properties}))))

(defn- handle-create-property! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-property :data data})]
        (if (:error result)
          result
          (let [{:keys [name address city postal-code country units
                        acquisition-date purchase-price current-value
                        land-value building-value ownership-share
                        living-area-m2 rental-area-m2 year-built usage]} (:entity result)]
            (js-await [dups ((:q storage) {:where [['?e :property/organization-id org-id]
                                                    ['?e :property/name name]]})]
                      (if (seq dups)
                        {:error :duplicate-name}
                        (js-await [{:keys [tx-id entity-ids]}
                                   ((:transact! storage)
                                    [(cond-> {:db/type                   "property"
                                              :property/organization-id  org-id
                                              :property/name             name
                                              :property/address          address
                                              :property/city             city
                                              :property/postal-code      postal-code
                                              :property/country          country
                                              :property/units            units
                                              :property/acquisition-date acquisition-date
                                              :property/purchase-price   purchase-price
                                              :property/current-value    current-value}
                                       land-value      (assoc :property/land-value land-value)
                                       building-value  (assoc :property/building-value building-value)
                                       ownership-share (assoc :property/ownership-share ownership-share)
                                       living-area-m2  (assoc :property/living-area-m2 living-area-m2)
                                       rental-area-m2  (assoc :property/rental-area-m2 rental-area-m2)
                                       year-built      (assoc :property/year-built year-built)
                                       usage           (assoc :property/usage usage))] nil)]
                                  {:tx-id tx-id :property-id (first entity-ids)})))))))))

(defn- handle-update-property! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-property :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [name address city postal-code country units
                                      purchase-price current-value iban bank-name landlord-name landlord-street landlord-postal-city
                                      acquisition-date land-value building-value ownership-share
                                      living-area-m2 rental-area-m2 year-built usage]} (:updates result)]
                          (js-await [dups ((:q storage) {:where [['?e :property/organization-id org-id]
                                                                   ['?e :property/name name]]})]
                                    (let [conflicts (filter #(not= % eid) (vec dups))]
                                      (if (seq conflicts)
                                        {:error :duplicate-name}
                                        (js-await [{:keys [tx-id]}
                                                   ((:transact! storage)
                                                    [(cond-> {:db/id eid}
                                                       (some? name)                 (assoc :property/name                 name)
                                                       (some? address)              (assoc :property/address              address)
                                                       (some? city)                 (assoc :property/city                 city)
                                                       (some? postal-code)          (assoc :property/postal-code          postal-code)
                                                       (some? country)              (assoc :property/country              country)
                                                       (some? units)                (assoc :property/units                units)
                                                       (some? purchase-price)       (assoc :property/purchase-price       purchase-price)
                                                       (some? current-value)        (assoc :property/current-value        current-value)
                                                       (some? iban)                 (assoc :property/iban                 iban)
                                                       (some? bank-name)            (assoc :property/bank-name            bank-name)
                                                       (some? landlord-name)        (assoc :property/landlord-name        landlord-name)
                                                       (some? landlord-street)      (assoc :property/landlord-street      landlord-street)
                                                       (some? landlord-postal-city) (assoc :property/landlord-postal-city landlord-postal-city)
                                                       (some? acquisition-date)     (assoc :property/acquisition-date     acquisition-date)
                                                       (some? land-value)           (assoc :property/land-value           land-value)
                                                       (some? building-value)       (assoc :property/building-value       building-value)
                                                       (some? ownership-share)      (assoc :property/ownership-share      ownership-share)
                                                       (some? living-area-m2)       (assoc :property/living-area-m2       living-area-m2)
                                                       (some? rental-area-m2)       (assoc :property/rental-area-m2       rental-area-m2)
                                                       (some? year-built)           (assoc :property/year-built           year-built)
                                                       (some? usage)                (assoc :property/usage                usage))] nil)]
                                                  (js-await [fire-results
                                                             (if (some? iban)
                                                               ;; IBAN is a property-wide fact — re-observe every
                                                               ;; apartment's current-year process, since it may flip
                                                               ;; has-iban? for all of them at once. Awaited (not
                                                               ;; fire-and-forget) so each result's :process-id/
                                                               ;; :effects can ride along on :fire below — see
                                                               ;; app.worker.handler/command's generic kick/notify
                                                               ;; branch, which is what actually drains the resulting
                                                               ;; outbox rows; nothing else ever does.
                                                               (js-await [apt-eids ((:q storage) {:where [['?e :apartment/property-id eid]]})]
                                                                 (-> (js/Promise.all
                                                                      (into-array
                                                                       (map #(observe-nk-readiness! storage user % (current-year))
                                                                            apt-eids)))
                                                                     (.then (fn [results] (vec (remove nil? (array-seq results)))))))
                                                               (js/Promise.resolve []))]
                                                    (cond-> {:tx-id tx-id}
                                                      (seq fire-results) (assoc :fire fire-results))))))))))))))))

(defn- handle-delete-property! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Desktop sync handlers (Property/Apartment/Tenant — see the desktop plan's
;; Phase N3/N4 for the client side)
;;
;; Protocol: the desktop client pushes full current snapshots (not raw
;; assert/retract deltas) of every entity it touched since its last
;; successful push, and pulls full current snapshots of every property
;; touched (by any client) since its last successful pull. Conflict policy is
;; last-write-wins per attribute by server tx order — the same semantics
;; `current_facts` already gives every other client. org-id is always taken
;; from the authenticated `user`, never trusted from the request body.
;; ---------------------------------------------------------------------------

(def ^:private syncable-org-attr
  "db/type -> the organization-id attribute to force-inject on push, so a
  pushed entity is always scoped to the authenticated user's org regardless of
  what (if anything) the client sent for that attribute."
  {"property"  :property/organization-id
   "apartment" :apartment/organization-id
   "tenant"    :tenant/organization-id})

(defn- syncable-entity
  "The pushed entity reduced to its own type's attributes and tied to the
  caller's org; nil for a type that cannot be synced."
  [org-id entity]
  (let [etype (:db/type entity)]
    (when-let [org-attr (syncable-org-attr etype)]
      (assoc (into (select-keys entity [:db/id :db/type])
                   (filter (fn [[attr _]] (and (keyword? attr) (= etype (namespace attr)))))
                   entity)
             org-attr org-id))))

(defn- handle-sync-push!
  "Refuses the whole push if any pushed id already belongs to something other
  than an entity of that type in the caller's own org."
  [storage data user]
  (with-org user
    (fn [org-id]
      (let [entities (vec (keep #(syncable-entity org-id %) (:entities data)))
            with-id  (filterv :db/id entities)]
        (if (empty? entities)
          {:ok true :count 0}
          (js-await [stored (pull-many+ storage (mapv :db/id with-id) '[*])]
                    (if (some (fn [[pushed existing]]
                                (and (seq (dissoc existing :db/id))
                                     (not= org-id (get existing (syncable-org-attr (:db/type pushed))))))
                              (map vector with-id stored))
                      {:error :forbidden}
                      (js-await [{:keys [tx-id]} ((:transact! storage) entities "{\"source\":\"desktop-sync\"}")]
                                {:ok true :count (count entities) :tx-id tx-id}))))))))

(defn- handle-sync-pull! [storage data user]
  (with-org user
    (fn [org-id]
      (let [since (or (:since-tx-id data) 0)]
        (js-await [eids      ((:find-by-attr storage) :property/organization-id org-id)
                   histories (js/Promise.all (into-array (map (:history storage) eids)))]
                  (let [histories (array-seq histories)
                        touched   (->> (map vector eids histories)
                                      (filter (fn [[_ h]] (some #(> (:tx-id %) since) h)))
                                      (map first))
                        max-tx-id (reduce max since (mapcat #(map :tx-id %) histories))]
                    (js-await [properties (pull-many+ storage touched '[*])]
                              {:properties properties :max-tx-id max-tx-id})))))))

;; ---------------------------------------------------------------------------
;; Apartment handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-apartments! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids       ((:find-by-attr storage) :apartment/organization-id org-id)
                 apartments (pull-many+ storage eids '[*])]
                {:apartments apartments}))))

(defn- handle-get-apartments-by-property! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [eids       ((:q storage) {:where [['?e :apartment/property-id property-id]
                                                      ['?e :apartment/organization-id org-id]]})
                   apartments (pull-many+ storage (vec eids) '[*])]
                  {:apartments apartments})))))

(defn- handle-create-apartment! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-apartment :data data})]
        (if (:error result)
          result
          (let [{:keys [property-id code]} (:entity result)]
            (js-await [dups ((:q storage) {:where [['?e :apartment/property-id property-id]
                                                    ['?e :apartment/code code]]})]
                      (if (seq dups)
                        {:error :duplicate-code}
                        (js-await [{:keys [tx-id entity-ids]}
                                   ((:transact! storage)
                                    [(cond-> {:db/type                   "apartment"
                                              :apartment/organization-id org-id
                                              :apartment/property-id     property-id
                                              :apartment/code            code
                                              :apartment/occupied        false}
                                       (some? (:wohnflaeche (:entity result)))
                                       (assoc :apartment/wohnflaeche (js/parseFloat (str (:wohnflaeche (:entity result)))))
                                       (some? (:market-rent (:entity result)))
                                       (assoc :apartment/market-rent (js/parseFloat (str (:market-rent (:entity result)))))
                                       (some? (:strom-zaehler-nr (:entity result)))
                                       (assoc :apartment/strom-zaehler-nr (:strom-zaehler-nr (:entity result)))
                                       (some? (:wasser-zaehler-nrn (:entity result)))
                                       (assoc :apartment/wasser-zaehler-nrn (vec (:wasser-zaehler-nrn (:entity result))))
                                       (some? (:special (:entity result)))
                                       (assoc :apartment/special (boolean (:special (:entity result))))
                                       (some? (:special-key (:entity result)))
                                       (assoc :apartment/special-key (js/parseFloat (str (:special-key (:entity result)))))
                                       (some? (:miteigentumsanteile (:entity result)))
                                       (assoc :apartment/miteigentumsanteile (js/parseFloat (str (:miteigentumsanteile (:entity result))))))] nil)]
                                  {:tx-id tx-id :apartment-id (first entity-ids)})))))))))

(defn- handle-update-apartment! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:apartment/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-apartment :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [code occupied wohnflaeche market-rent strom-zaehler-nr wasser-zaehler-nrn leerstand special special-key miteigentumsanteile]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? code)        (assoc :apartment/code code)
                                      (some? occupied)    (assoc :apartment/occupied (boolean occupied))
                                      (some? wohnflaeche) (assoc :apartment/wohnflaeche (js/parseFloat (str wohnflaeche)))
                                      (some? market-rent) (assoc :apartment/market-rent (js/parseFloat (str market-rent)))
                                      (some? strom-zaehler-nr)   (assoc :apartment/strom-zaehler-nr strom-zaehler-nr)
                                      (some? wasser-zaehler-nrn) (assoc :apartment/wasser-zaehler-nrn (vec wasser-zaehler-nrn))
                                      (some? leerstand)          (assoc :apartment/leerstand (boolean leerstand))
                                      (some? special)            (assoc :apartment/special (boolean special))
                                      (some? special-key)        (assoc :apartment/special-key (js/parseFloat (str special-key)))
                                      (some? miteigentumsanteile) (assoc :apartment/miteigentumsanteile (js/parseFloat (str miteigentumsanteile))))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)]
                                    {:tx-id tx-id}))))))))))

(defn- handle-delete-apartment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:apartment/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-onboardings! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids        ((:find-by-attr storage) :onboarding/organization-id org-id)
                 onboardings (pull-many+ storage eids '[*])]
                {:onboardings onboardings}))))

(defn- handle-get-onboarding! [storage data user]
  (with-org user
    (fn [org-id]
      (let [apartment-id (:apartment-id data)]
        (js-await [eids ((:q storage) {:where [['?e :onboarding/apartment-id apartment-id]
                                                ['?e :onboarding/organization-id org-id]]})]
                  (if-let [eid (first eids)]
                    (js-await [onboarding ((:pull storage) eid '*)]
                              {:onboarding onboarding})
                    {:onboarding nil}))))))

(defn- handle-start-onboarding! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :start-onboarding :data data})]
        (if (:error result)
          result
          (let [{:keys [apartment-id email]} (:entity result)]
            (js-await [{:keys [tx-id entity-ids]}
                       ((:transact! storage)
                        [{:db/type                    "onboarding"
                          :onboarding/organization-id org-id
                          :onboarding/apartment-id    apartment-id
                          :onboarding/email           email
                          :onboarding/status          "pending"}] nil)]
                      {:tx-id tx-id :onboarding-id (first entity-ids)})))))))

;; ---------------------------------------------------------------------------
;; Tenant handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-tenants! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :tenant/organization-id org-id)
                 tenants (pull-many+ storage eids '[*])]
                ;; Archived tenants (see handle-update-tenant!) are kept in storage for
                ;; history but excluded here so every screen/calculation built on this
                ;; bulk list (billing, onboarding tasks, reports, ...) ignores them.
                {:tenants (remove :tenant/archived tenants)}))))

(defn- handle-get-tenants-by-apartment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [apartment-id (:apartment-id data)]
        (js-await [eids    ((:q storage) {:where [['?e :tenant/apartment-id apartment-id]
                                                   ['?e :tenant/organization-id org-id]]})
                   tenants (pull-many+ storage (vec eids) '[*])]
                  {:tenants (remove :tenant/archived tenants)})))))

(defn- handle-create-tenant! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-tenant :data data})]
        (if (:error result)
          result
          (let [{:keys [apartment-id first-name last-name email phone start-date end-date birthday household-members street postal-city]} (:entity result)
                {:keys [kaltmiete nebenkosten-warm residents-count deposit]} data
                miete-year (if (seq start-date)
                             (js/parseInt (.substring start-date 0 4))
                             (.getFullYear (js/Date.)))]
            (js-await [dups ((:q storage) {:where [['?e :tenant/organization-id org-id]
                                                    ['?e :tenant/first-name first-name]
                                                    ['?e :tenant/last-name last-name]]})]
                      (if (seq dups)
                        {:error :duplicate-name}
                        (let [do-transact!
                              (fn []
                                (js-await [{:keys [tx-id entity-ids]}
                                           ((:transact! storage)
                                            [(cond-> {:db/type                  "tenant"
                                                      :tenant/organization-id   org-id
                                                      :tenant/first-name        first-name
                                                      :tenant/last-name         last-name
                                                      :tenant/email             email
                                                      :tenant/phone             phone
                                                      :tenant/start-date        start-date
                                                      :tenant/end-date          end-date
                                                      :tenant/birthday          birthday
                                                      :tenant/household-members household-members}
                                               apartment-id             (assoc :tenant/apartment-id apartment-id)
                                               (some? kaltmiete)        (assoc :tenant/kaltmiete kaltmiete)
                                               (some? nebenkosten-warm) (assoc :tenant/nebenkosten-warm nebenkosten-warm)
                                               (some? residents-count)  (assoc :tenant/residents-count residents-count)
                                               (some? deposit)          (assoc :tenant/deposit deposit)
                                               (some? street)           (assoc :tenant/street street)
                                               (some? postal-city)      (assoc :tenant/postal-city postal-city))] nil)]
                                          (let [tenant-id (first entity-ids)]
                                            ;; Awaited, not fire-and-forget: fire-result's :process-id/:effects
                                            ;; ride along on this command's own :fire key — see
                                            ;; app.worker.handler/command's generic kick/notify branch, which is
                                            ;; what actually drains the resulting outbox row.
                                            (js-await [fire-result (if apartment-id
                                                                      (observe-nk-readiness! storage user apartment-id miete-year)
                                                                      (js/Promise.resolve nil))]
                                              (if (or (some? kaltmiete) (some? nebenkosten-warm))
                                                (js-await [_ ((:transact! storage)
                                                              [(cond-> {:db/type                      "tenant-miete"
                                                                        :tenant-miete/organization-id org-id
                                                                        :tenant-miete/tenant-id       tenant-id
                                                                        :tenant-miete/year            miete-year}
                                                                 (some? kaltmiete)        (assoc :tenant-miete/kaltmiete kaltmiete)
                                                                 (some? nebenkosten-warm) (assoc :tenant-miete/nebenkosten-warm nebenkosten-warm))] nil)]
                                                          (cond-> {:tx-id tx-id :tenant-id tenant-id}
                                                            fire-result (assoc :fire [fire-result])))
                                                (cond-> {:tx-id tx-id :tenant-id tenant-id}
                                                  fire-result (assoc :fire [fire-result])))))))]
                          (if (and apartment-id (seq start-date))
                            (js-await [apt-eids ((:q storage) {:where [['?e :tenant/apartment-id apartment-id]
                                                                         ['?e :tenant/organization-id org-id]]})
                                       apt-tenants (pull-many+ storage (vec apt-eids) '[*])]
                                      (if (some #(dates-overlap? start-date end-date
                                                                  (:tenant/start-date %)
                                                                  (:tenant/end-date %))
                                                apt-tenants)
                                        {:error :date-overlap}
                                        (do-transact!)))
                            (do-transact!)))))))))))

(defn- handle-update-tenant! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:tenant/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-tenant :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [first-name last-name email phone start-date end-date birthday household-members residents-count kaltmiete nebenkosten-warm deposit street postal-city archived]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? first-name)        (assoc :tenant/first-name first-name)
                                      (some? last-name)         (assoc :tenant/last-name last-name)
                                      (some? email)             (assoc :tenant/email email)
                                      (some? phone)             (assoc :tenant/phone phone)
                                      (some? start-date)        (assoc :tenant/start-date start-date)
                                      (some? end-date)          (assoc :tenant/end-date end-date)
                                      (some? birthday)          (assoc :tenant/birthday birthday)
                                      (some? household-members) (assoc :tenant/household-members household-members)
                                      (some? residents-count)   (assoc :tenant/residents-count residents-count)
                                      (some? kaltmiete)         (assoc :tenant/kaltmiete kaltmiete)
                                      (some? nebenkosten-warm)  (assoc :tenant/nebenkosten-warm nebenkosten-warm)
                                      (some? deposit)           (assoc :tenant/deposit deposit)
                                      (some? street)            (assoc :tenant/street street)
                                      (some? postal-city)       (assoc :tenant/postal-city postal-city)
                                      ;; Archiving never deletes the tenant row — it just hides it from
                                      ;; the normal tenant lists (handle-get-tenants!/-by-apartment!) so
                                      ;; historical data and any past calculations stay intact and
                                      ;; auditable, while a duplicate/overlapping record stops showing
                                      ;; up in the UI and stops being double-counted.
                                      (some? archived)          (assoc :tenant/archived archived))
                              do-transact!
                              (fn []
                                (js-await [{:keys [tx-id]}
                                           ((:transact! storage)
                                            [facts] nil)]
                                          (js-await [fire-result
                                                     (let [apartment-id (:tenant/apartment-id entity)
                                                           eff-start    (or start-date (:tenant/start-date entity))
                                                           year         (if (seq eff-start)
                                                                          (js/parseInt (.substring eff-start 0 4))
                                                                          (current-year))]
                                                       (if apartment-id
                                                         (observe-nk-readiness! storage user apartment-id year)
                                                         (js/Promise.resolve nil)))]
                                                    (cond-> {:tx-id tx-id}
                                                      fire-result (assoc :fire [fire-result])))))
                              apartment-id (:tenant/apartment-id entity)]
                          ;; Only re-check for overlaps when the edit actually touches the
                          ;; lease dates — see handle-create-tenant!'s identical guard. This
                          ;; is what closes the gap that let the duplicate/overlapping-tenant
                          ;; records (the one PendingTasksWidget's "big warning" now surfaces)
                          ;; get created in the first place: creation was already guarded,
                          ;; editing dates afterwards wasn't.
                          (if (and apartment-id (or (some? start-date) (some? end-date)))
                            (let [eff-start (if (some? start-date) start-date (:tenant/start-date entity))
                                  eff-end   (if (some? end-date)   end-date   (:tenant/end-date entity))]
                              (js-await [other-eids ((:q storage) {:where [['?e :tenant/apartment-id apartment-id]
                                                                            ['?e :tenant/organization-id org-id]]})
                                         others      (pull-many+ storage (vec other-eids) '[*])]
                                        (if (some #(and (not= (:db/id %) eid)
                                                        (not (:tenant/archived %))
                                                        (dates-overlap? eff-start eff-end
                                                                        (:tenant/start-date %)
                                                                        (:tenant/end-date %)))
                                                  others)
                                          {:error :date-overlap}
                                          (do-transact!))))
                            (do-transact!)))))))))))

(defn- handle-delete-tenant! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:tenant/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; WEG: Eigentümer (owner) handlers — see FIRE.md's WEG section. Owners are
;; the WEG analogue of tenants: they live on an apartment, not a property,
;; and their Miteigentumsanteile (apartment/miteigentumsanteile) is what
;; drives cost-allocation and vote weighting in later WEG phases.
;; ---------------------------------------------------------------------------

(defn- handle-get-owners! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids   ((:find-by-attr storage) :owner/organization-id org-id)
                 owners (pull-many+ storage eids '[*])]
                {:owners owners}))))

(defn- handle-get-owners-by-apartment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [apartment-id (:apartment-id data)]
        (js-await [eids   ((:q storage) {:where [['?e :owner/apartment-id apartment-id]
                                                  ['?e :owner/organization-id org-id]]})
                   owners (pull-many+ storage (vec eids) '[*])]
                  {:owners owners})))))

(defn- handle-get-owners-by-property! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [apt-eids ((:q storage) {:where [['?e :apartment/property-id property-id]
                                                    ['?e :apartment/organization-id org-id]]})
                   owner-eids ((:q storage) {:where [['?e :owner/organization-id org-id]]})
                   owners (pull-many+ storage (vec owner-eids) '[*])]
                  {:owners (filterv #(contains? (set apt-eids) (:owner/apartment-id %)) owners)})))))

(defn- handle-create-owner! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-owner :data data})]
        (if (:error result)
          result
          (let [{:keys [apartment-id name email phone start-date end-date]} (:entity result)]
            (js-await [apt ((:pull storage) apartment-id '*)]
                      (if (not= (:apartment/organization-id apt) org-id)
                        {:error :not-found}
                        (js-await [{:keys [tx-id entity-ids]}
                                   ((:transact! storage)
                                    [(cond-> {:db/type                "owner"
                                              :owner/organization-id  org-id
                                              :owner/apartment-id     apartment-id
                                              :owner/name             name}
                                       (some? email)      (assoc :owner/email email)
                                       (some? phone)      (assoc :owner/phone phone)
                                       (some? start-date) (assoc :owner/start-date start-date)
                                       (some? end-date)   (assoc :owner/end-date end-date))] nil)]
                                  (js-await [fire-result (observe-weg-wirtschaftsplan-readiness!
                                                          storage org-id (:apartment/property-id apt) (current-year))]
                                            (cond-> {:tx-id tx-id :owner-id (first entity-ids)}
                                              fire-result (assoc :fire [fire-result]))))))))))))

(defn- handle-update-owner! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:owner/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-owner :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [name email phone start-date end-date]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? name)       (assoc :owner/name name)
                                      (some? email)      (assoc :owner/email email)
                                      (some? phone)      (assoc :owner/phone phone)
                                      (some? start-date) (assoc :owner/start-date start-date)
                                      (some? end-date)   (assoc :owner/end-date end-date))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)
                                     apt ((:pull storage) (:owner/apartment-id entity) '*)]
                                    (js-await [fire-result (observe-weg-wirtschaftsplan-readiness!
                                                            storage org-id (:apartment/property-id apt) (current-year))]
                                              (cond-> {:tx-id tx-id}
                                                fire-result (assoc :fire [fire-result])))))))))))))

(defn- handle-delete-owner! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:owner/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_   ((:excise! storage) eid nil)
                               apt ((:pull storage) (:owner/apartment-id entity) '*)]
                              (js-await [fire-result (observe-weg-wirtschaftsplan-readiness!
                                                      storage org-id (:apartment/property-id apt) (current-year))]
                                        (cond-> {:ok true}
                                          fire-result (assoc :fire [fire-result]))))))))))

;; ---------------------------------------------------------------------------
;; WEG: Wirtschaftsplan (annual budget, §28 WEG) + its line items. One
;; Wirtschaftsplan per (property-id, year) — the readiness graph above reads
;; it back by that same key.
;; ---------------------------------------------------------------------------

(defn- handle-get-wirtschaftsplan! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year]} data]
        (js-await [eids ((:q storage) {:where [['?e :wirtschaftsplan/property-id   property-id]
                                                ['?e :wirtschaftsplan/year         year]
                                                ['?e :wirtschaftsplan/organization-id org-id]]})]
                  (if-let [eid (first eids)]
                    (js-await [wirtschaftsplan ((:pull storage) eid '*)
                               line-eids ((:q storage) {:where [['?e :wirtschaftsplan-line/wirtschaftsplan-id eid]]})
                               lines (pull-many+ storage (vec line-eids) '[*])]
                              {:wirtschaftsplan wirtschaftsplan :lines lines})
                    {:wirtschaftsplan nil :lines []}))))))

(defn- handle-create-wirtschaftsplan! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-wirtschaftsplan :data data})]
        (if (:error result)
          result
          (let [{:keys [property-id year cost-allocation-method ruecklage-target status]} (:entity result)]
            (js-await [{:keys [tx-id entity-ids]}
                       ((:transact! storage)
                        [(cond-> {:db/type                             "wirtschaftsplan"
                                  :wirtschaftsplan/organization-id     org-id
                                  :wirtschaftsplan/property-id         property-id
                                  :wirtschaftsplan/year                year
                                  :wirtschaftsplan/cost-allocation-method cost-allocation-method
                                  :wirtschaftsplan/status               status}
                           (some? ruecklage-target) (assoc :wirtschaftsplan/ruecklage-target ruecklage-target))] nil)]
                      (js-await [fire-result (observe-weg-wirtschaftsplan-readiness! storage org-id property-id year)]
                                (cond-> {:tx-id tx-id :wirtschaftsplan-id (first entity-ids)}
                                  fire-result (assoc :fire [fire-result]))))))))))

(defn- handle-update-wirtschaftsplan! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:wirtschaftsplan/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-wirtschaftsplan :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [cost-allocation-method ruecklage-target ruecklage-balance status]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? cost-allocation-method) (assoc :wirtschaftsplan/cost-allocation-method cost-allocation-method)
                                      (some? ruecklage-target)       (assoc :wirtschaftsplan/ruecklage-target ruecklage-target)
                                      (some? ruecklage-balance)      (assoc :wirtschaftsplan/ruecklage-balance ruecklage-balance)
                                      (some? status)                 (assoc :wirtschaftsplan/status status))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)]
                                    (js-await [fire-result (observe-weg-wirtschaftsplan-readiness!
                                                            storage org-id (:wirtschaftsplan/property-id entity) (:wirtschaftsplan/year entity))]
                                              (cond-> {:tx-id tx-id}
                                                fire-result (assoc :fire [fire-result])))))))))))))

(defn- handle-delete-wirtschaftsplan! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:wirtschaftsplan/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-create-wirtschaftsplan-line! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-wirtschaftsplan-line :data data})]
        (if (:error result)
          result
          (let [{:keys [wirtschaftsplan-id line amount]} (:entity result)]
            (js-await [wp ((:pull storage) wirtschaftsplan-id '*)]
                      (if (not= (:wirtschaftsplan/organization-id wp) org-id)
                        {:error :not-found}
                        (js-await [{:keys [tx-id entity-ids]}
                                   ((:transact! storage)
                                    [{:db/type                          "wirtschaftsplan-line"
                                      :wirtschaftsplan-line/wirtschaftsplan-id wirtschaftsplan-id
                                      :wirtschaftsplan-line/line               line
                                      :wirtschaftsplan-line/amount             amount}] nil)]
                                  {:tx-id tx-id :wirtschaftsplan-line-id (first entity-ids)})))))))))

(defn- handle-update-wirtschaftsplan-line! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)
                   wp      ((:pull storage) (:wirtschaftsplan-line/wirtschaftsplan-id entity) '*)]
                  (if (not= (:wirtschaftsplan/organization-id wp) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-wirtschaftsplan-line :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [line amount]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? line)   (assoc :wirtschaftsplan-line/line line)
                                      (some? amount) (assoc :wirtschaftsplan-line/amount amount))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)]
                                    {:tx-id tx-id}))))))))))

(defn- handle-delete-wirtschaftsplan-line! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)
                   wp      ((:pull storage) (:wirtschaftsplan-line/wirtschaftsplan-id entity) '*)]
                  (if (not= (:wirtschaftsplan/organization-id wp) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; WEG: Eigentümerversammlung (owners' meeting) + Beschluss (resolution)
;; handlers — see FIRE.md's WEG section. A Beschluss's versammlung-id is
;; optional (§23 Abs. 3 WEG — Umlaufbeschluss, passed without a meeting).
;; ---------------------------------------------------------------------------

(defn- handle-get-versammlungen! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [eids ((:q storage) {:where [['?e :eigentuemerversammlung/property-id property-id]
                                                ['?e :eigentuemerversammlung/organization-id org-id]]})
                   versammlungen (pull-many+ storage (vec eids) '[*])]
                  {:versammlungen versammlungen})))))

(defn- handle-create-versammlung! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-versammlung :data data})]
        (if (:error result)
          result
          (let [{:keys [property-id date location status protocol-notes]} (:entity result)]
            (js-await [{:keys [tx-id entity-ids]}
                       ((:transact! storage)
                        [(cond-> {:db/type                               "eigentuemerversammlung"
                                  :eigentuemerversammlung/organization-id org-id
                                  :eigentuemerversammlung/property-id     property-id
                                  :eigentuemerversammlung/date            date
                                  :eigentuemerversammlung/status          status}
                           (some? location)       (assoc :eigentuemerversammlung/location location)
                           (some? protocol-notes)  (assoc :eigentuemerversammlung/protocol-notes protocol-notes))] nil)]
                      {:tx-id tx-id :versammlung-id (first entity-ids)})))))))

(defn- handle-update-versammlung! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:eigentuemerversammlung/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-versammlung :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [date location status protocol-notes]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? date)           (assoc :eigentuemerversammlung/date date)
                                      (some? location)       (assoc :eigentuemerversammlung/location location)
                                      (some? status)         (assoc :eigentuemerversammlung/status status)
                                      (some? protocol-notes) (assoc :eigentuemerversammlung/protocol-notes protocol-notes))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)]
                                    {:tx-id tx-id}))))))))))

(defn- handle-delete-versammlung! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:eigentuemerversammlung/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-beschluesse! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [eids ((:q storage) {:where [['?e :beschluss/property-id property-id]
                                                ['?e :beschluss/organization-id org-id]]})
                   beschluesse (pull-many+ storage (vec eids) '[*])]
                  {:beschluesse beschluesse})))))

(defn- handle-create-beschluss! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-beschluss :data data})]
        (if (:error result)
          result
          (let [{:keys [property-id versammlung-id title description voting-method
                        votes-for votes-against votes-abstain wirtschaftsplan-id status]} (:entity result)]
            (js-await [{:keys [tx-id entity-ids]}
                       ((:transact! storage)
                        [(cond-> {:db/type                "beschluss"
                                  :beschluss/organization-id org-id
                                  :beschluss/property-id     property-id
                                  :beschluss/title           title
                                  :beschluss/voting-method   voting-method
                                  :beschluss/votes-for       votes-for
                                  :beschluss/votes-against   votes-against
                                  :beschluss/votes-abstain   votes-abstain
                                  :beschluss/status          status}
                           (some? versammlung-id)     (assoc :beschluss/versammlung-id versammlung-id)
                           (some? description)         (assoc :beschluss/description description)
                           (some? wirtschaftsplan-id)  (assoc :beschluss/wirtschaftsplan-id wirtschaftsplan-id))] nil)]
                      (let [beschluss-id (first entity-ids)]
                        (js-await [fire-result (observe-weg-beschluss-ergebnis! storage org-id beschluss-id)]
                                  (cond-> {:tx-id tx-id :beschluss-id beschluss-id}
                                    fire-result (assoc :fire [fire-result])))))))))))

(defn- handle-update-beschluss! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:beschluss/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-beschluss :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [title description voting-method votes-for votes-against votes-abstain]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? title)         (assoc :beschluss/title title)
                                      (some? description)   (assoc :beschluss/description description)
                                      (some? voting-method) (assoc :beschluss/voting-method voting-method)
                                      (some? votes-for)     (assoc :beschluss/votes-for votes-for)
                                      (some? votes-against) (assoc :beschluss/votes-against votes-against)
                                      (some? votes-abstain) (assoc :beschluss/votes-abstain votes-abstain))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)]
                                    (js-await [fire-result (observe-weg-beschluss-ergebnis! storage org-id eid)]
                                              (cond-> {:tx-id tx-id}
                                                fire-result (assoc :fire [fire-result])))))))))))))

(defn- handle-delete-beschluss! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:beschluss/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; WEG: Hausgeld (monthly owner contribution) payments — see FIRE.md's WEG
;; section. :ruecklage-portion earmarks part of a payment for the
;; Instandhaltungsrücklage (§19 Abs. 2 Nr. 4 WEG); summed across a property's
;; owners for a year, it feeds the :weg-wirtschaftsplan-readiness graph's
;; :ruecklage-balance leaf fact (see compute-weg-wirtschaftsplan-readiness-inputs!
;; above) — recording/changing/removing a payment re-triggers that readiness
;; check the same way owner/Wirtschaftsplan changes do.
;; ---------------------------------------------------------------------------

(defn- hausgeld-payment-owner->property-id+year!
  "Resolves the (property-id, year) a Hausgeld-payment's readiness re-check
  should target: the owner's apartment's property, and the payment's own
  year (not today's calendar year — payments can be entered for a past or
  future budget year)."
  [storage owner-id year]
  (js-await [owner ((:pull storage) owner-id '*)]
            (when owner
              (js-await [apt ((:pull storage) (:owner/apartment-id owner) '*)]
                        (when apt
                          {:property-id (:apartment/property-id apt) :year year})))))

(defn- handle-get-hausgeld-payments! [storage data user]
  (with-org user
    (fn [org-id]
      (if-let [owner-id (:owner-id data)]
        (js-await [eids     ((:q storage) {:where [['?e :hausgeld-payment/owner-id        owner-id]
                                                    ['?e :hausgeld-payment/organization-id org-id]]})
                   payments (pull-many+ storage (vec eids) '[*])]
                  {:hausgeld-payments payments})
        (if-let [property-id (:property-id data)]
          ;; Jahresabrechnung (Phase 5) needs every owner's payments for a
          ;; property/year at once, not one owner at a time — resolve the
          ;; property's owners first, then filter the org's payments by them.
          (js-await [apt-eids     ((:q storage) {:where [['?e :apartment/property-id property-id]]})
                     owner-eids   ((:q storage) {:where [['?e :owner/organization-id org-id]]})
                     owners       (pull-many+ storage (vec owner-eids) '[*])
                     pay-eids     ((:q storage) {:where [['?e :hausgeld-payment/organization-id org-id]]})
                     all-payments (pull-many+ storage (vec pay-eids) '[*])]
                    (let [apartment-ids (set apt-eids)
                          owner-ids     (set (map :db/id (filter #(contains? apartment-ids (:owner/apartment-id %)) owners)))]
                      {:hausgeld-payments (filterv #(contains? owner-ids (:hausgeld-payment/owner-id %)) all-payments)}))
          {:hausgeld-payments []})))))

(defn- handle-create-hausgeld-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [owner-id year month value ruecklage-portion paid date]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                           "hausgeld-payment"
                              :hausgeld-payment/organization-id  org-id
                              :hausgeld-payment/owner-id          owner-id
                              :hausgeld-payment/year              year
                              :hausgeld-payment/month             month
                              :hausgeld-payment/value             value}
                       (some? ruecklage-portion) (assoc :hausgeld-payment/ruecklage-portion ruecklage-portion)
                       (some? paid)              (assoc :hausgeld-payment/paid paid)
                       (some? date)              (assoc :hausgeld-payment/date date))] nil)]
                  (js-await [target (hausgeld-payment-owner->property-id+year! storage owner-id year)]
                            (js-await [fire-result (if target
                                                      (observe-weg-wirtschaftsplan-readiness!
                                                       storage org-id (:property-id target) (:year target))
                                                      (js/Promise.resolve nil))]
                                      (cond-> {:tx-id tx-id :hausgeld-payment-id (first entity-ids)}
                                        fire-result (assoc :fire [fire-result])))))))))

(defn- handle-update-hausgeld-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:hausgeld-payment/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:value data))             (assoc :hausgeld-payment/value (:value data))
                                   (some? (:ruecklage-portion data)) (assoc :hausgeld-payment/ruecklage-portion (:ruecklage-portion data))
                                   (some? (:paid data))              (assoc :hausgeld-payment/paid (:paid data)))] nil)]
                              (js-await [target (hausgeld-payment-owner->property-id+year!
                                                 storage (:hausgeld-payment/owner-id entity) (:hausgeld-payment/year entity))]
                                        (js-await [fire-result (if target
                                                                  (observe-weg-wirtschaftsplan-readiness!
                                                                   storage org-id (:property-id target) (:year target))
                                                                  (js/Promise.resolve nil))]
                                                  (cond-> {:tx-id tx-id}
                                                    fire-result (assoc :fire [fire-result])))))))))))

(defn- handle-delete-hausgeld-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:hausgeld-payment/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              (js-await [target (hausgeld-payment-owner->property-id+year!
                                                 storage (:hausgeld-payment/owner-id entity) (:hausgeld-payment/year entity))]
                                        (js-await [fire-result (if target
                                                                  (observe-weg-wirtschaftsplan-readiness!
                                                                   storage org-id (:property-id target) (:year target))
                                                                  (js/Promise.resolve nil))]
                                                  (cond-> {:ok true}
                                                    fire-result (assoc :fire [fire-result])))))))))))

;; ---------------------------------------------------------------------------
;; WEG: Jahresabrechnung (annual settlement, §28 WEG) — reconciles actual
;; costs against the Wirtschaftsplan budget. Per-owner Nachzahlung/Guthaben
;; is computed client-side from this entity's :actual-total-costs, owners'
;; Miteigentumsanteile, and their Hausgeld-payments for the year — the same
;; approach the rental NebenkostenAbrechnung uses, no FIRE graph needed
;; (this is a one-shot aggregate reconciliation, not a multi-step readiness
;; check).
;; ---------------------------------------------------------------------------

(defn- handle-get-jahresabrechnung! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year]} data]
        (js-await [eids ((:q storage) {:where [['?e :jahresabrechnung/property-id     property-id]
                                                ['?e :jahresabrechnung/year            year]
                                                ['?e :jahresabrechnung/organization-id org-id]]})]
                  (if-let [eid (first eids)]
                    (js-await [ja ((:pull storage) eid '*)] {:jahresabrechnung ja})
                    {:jahresabrechnung nil}))))))

(defn- handle-create-jahresabrechnung! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-jahresabrechnung :data data})]
        (if (:error result)
          result
          (let [{:keys [property-id year wirtschaftsplan-id actual-total-costs status]} (:entity result)]
            (js-await [{:keys [tx-id entity-ids]}
                       ((:transact! storage)
                        [(cond-> {:db/type                             "jahresabrechnung"
                                  :jahresabrechnung/organization-id    org-id
                                  :jahresabrechnung/property-id        property-id
                                  :jahresabrechnung/year                year
                                  :jahresabrechnung/actual-total-costs  actual-total-costs
                                  :jahresabrechnung/status              status}
                           (some? wirtschaftsplan-id) (assoc :jahresabrechnung/wirtschaftsplan-id wirtschaftsplan-id))] nil)]
                      {:tx-id tx-id :jahresabrechnung-id (first entity-ids)})))))))

(defn- handle-update-jahresabrechnung! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:jahresabrechnung/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-jahresabrechnung :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [actual-total-costs status wirtschaftsplan-id]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? actual-total-costs) (assoc :jahresabrechnung/actual-total-costs actual-total-costs)
                                      (some? status)              (assoc :jahresabrechnung/status status)
                                      (some? wirtschaftsplan-id)  (assoc :jahresabrechnung/wirtschaftsplan-id wirtschaftsplan-id))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage)
                                      [facts] nil)]
                                    {:tx-id tx-id}))))))))))

(defn- handle-delete-jahresabrechnung! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:jahresabrechnung/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Cost handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-costs! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [eids  ((:q storage) {:where [['?e :cost/property-id    property-id]
                                                  ['?e :cost/organization-id org-id]]})
                   costs (pull-many+ storage (vec eids) '[*])]
                  {:costs costs})))))

(def ^:private cost-keys
  "How a property cost can be split between the apartments. Stored on the cost
  as :cost/schluessel; without it the expense type's method applies."
  #{"Wohnfläche" "Anzahl Personen" "Wohneinheiten" "MEA" "Verbraucht"})

(defn- shares-of-cost!
  "The apartments' stored shares of a property's cost line in one year."
  [storage org-id {:keys [property-id line year]}]
  (js-await [apt-eids ((:q storage) {:where [['?e :apartment/property-id property-id]]})
             ac-eids  ((:q storage) {:where [['?e :apartment-cost/line            line]
                                             ['?e :apartment-cost/year            year]
                                             ['?e :apartment-cost/organization-id org-id]]})
             entries  (pull-many+ storage (vec ac-eids) '[*])]
            (let [apt-ids (into #{} (map str) apt-eids)]
              (filterv #(contains? apt-ids (str (:apartment-cost/apartment-id %))) entries))))

(defn- allocation-changes!
  "What a changed property cost means for the apartments' stored shares of that
  line and year: {:txns [...] :removed [eid ...]}. The client computes the
  shares (`allocations`, `removed-allocations`); a stored share it did not
  mention is recomputed here from its own Verteiler/Anteil. Only entries of
  this property are ever touched, whatever ids the client sends."
  [storage org-id {:keys [value] :as cost} {:keys [allocations removed-allocations]}]
  (js-await [entries (shares-of-cost! storage org-id cost)]
            (let [removed? (into #{} (map str) removed-allocations)
                  by-id    (into {} (map (juxt (comp str :id) identity)) allocations)]
              {:removed (into [] (comp (map :db/id) (filter #(removed? (str %)))) entries)
               :txns
               (into []
                     (keep (fn [{:apartment-cost/keys [verteiler anteil] :as entry}]
                             (let [eid (:db/id entry)
                                   a   (by-id (str eid))]
                               (cond
                                 (removed? (str eid)) nil
                                 a (cond-> {:db/id eid}
                                     (number? (:value a))              (assoc :apartment-cost/value (:value a))
                                     (number? (:verteiler a))          (assoc :apartment-cost/verteiler (:verteiler a))
                                     (number? (:anteil a))             (assoc :apartment-cost/anteil (:anteil a))
                                     (contains? cost-keys (:schluessel a)) (assoc :apartment-cost/schluessel (:schluessel a)))
                                 (and (some? verteiler) (some? anteil) (pos? verteiler))
                                 {:db/id                eid
                                  :apartment-cost/value (/ (* (double value) (double anteil)) (double verteiler))}))))
                     entries)})))

(defn- excise-all! [storage eids]
  (js/Promise.all (into-array (map (fn [eid] ((:excise! storage) eid nil)) eids))))

(defn- cost-place [cost]
  {:property-id (:cost/property-id cost) :line (:cost/line cost) :year (:cost/year cost)})

(defn- costs-at!
  "The costs recorded for one property, line and year, oldest first."
  [storage org-id {:keys [property-id] :as place}]
  (js-await [eids  ((:find-by-attr storage) :cost/property-id property-id)
             costs (pull-many+ storage (vec eids) '[*])]
            (filterv #(and (= org-id (:cost/organization-id %)) (= place (cost-place %))) costs)))

(defn- counted-total
  "What the apartments share of the costs recorded for one property, line and
  year: the first expense less all refunds. Further expenses are not added.
  nil without an expense."
  [costs]
  (when-let [expense (first (remove refund? costs))]
    (/ (js/Math.round (* 100 (transduce (map :cost/value) + (:cost/value expense) (filter refund? costs)))) 100)))

(defn- shares-without-cost!
  "What taking `cost` away from its place means for the apartments' shares
  there, in the shape of allocation-changes!. Without another expense of that
  line and year they have nothing left to divide and go too; otherwise they
  follow the total that remains."
  [storage org-id cost]
  (js-await [costs (costs-at! storage org-id (cost-place cost))]
            (let [before (counted-total costs)
                  after  (counted-total (remove #(= (:db/id cost) (:db/id %)) costs))]
              (if (= before after)
                {:txns [] :removed []}
                (js-await [shares (shares-of-cost! storage org-id (cost-place cost))]
                          (if (nil? after)
                            {:txns [] :removed (mapv :db/id shares)}
                            {:removed []
                             :txns (vec (for [{:apartment-cost/keys [value verteiler anteil] :as share} shares
                                              :when (and (some? anteil) (some? verteiler) (pos? verteiler))]
                                          {:db/id (:db/id share)
                                           :apartment-cost/value
                                           ;; In proportion, so that a share for part of the year stays one.
                                           (if (and (number? value) (not (zero? before)))
                                             (/ (* value after) before)
                                             (/ (* after anteil) verteiler))}))}))))))

(defn- shares-with-cost!
  "What adding `cost` to its place, or changing it there, means for the
  apartments' shares, in the shape of allocation-changes!. Nothing for a
  further expense, or for a refund without an expense."
  [storage org-id cost data]
  (js-await [costs (costs-at! storage org-id (cost-place cost))]
            (let [eid     (:db/id cost)
                  counts? (and eid (= eid (:db/id (first (remove refund? costs)))))
                  after   (counted-total (if (and eid (some #(= eid (:db/id %)) costs))
                                         (map #(if (= eid (:db/id %)) cost %) costs)
                                         (conj costs cost)))]
              (if (or (nil? after) (and (not counts?) (= after (counted-total costs))))
                {:txns [] :removed []}
                (allocation-changes! storage org-id (assoc (cost-place cost) :value after) data)))))

(defn- earlier-cost-key!
  "The key of the latest earlier cost for the same property and line, so that a
  new year keeps being split the same way."
  [storage org-id property-id line year]
  (js-await [eids  ((:q storage) {:where [['?e :cost/property-id     property-id]
                                          ['?e :cost/line            line]
                                          ['?e :cost/organization-id org-id]]})
             costs (pull-many+ storage (vec eids) '[*])]
            (->> costs
                 (filter #(and (< (:cost/year %) year) (not (refund? %))))
                 (sort-by :cost/year)
                 last
                 :cost/schluessel)))

(defn- unless-booked
  "Runs `f` unless the bank transaction it books is unknown or already in the
  accounting."
  [storage org-id bank-transaction-id f]
  (js-await [error (bank-statements/booking-error+ storage org-id bank-transaction-id)]
            (if error {:error error} (f))))

(defn- handle-create-cost! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id line name year value date source-file recorded-at bank-account-id
                    bank-transaction-id schluessel]} data]
        (if (and (some? schluessel) (not (contains? cost-keys schluessel)))
          {:error :invalid-schluessel}
          (unless-booked storage org-id bank-transaction-id
            (fn []
              (js-await [cost-key (or schluessel (earlier-cost-key! storage org-id property-id line year))
                         {:keys [txns removed]}
                         (shares-with-cost! storage org-id
                                            {:cost/property-id property-id :cost/line line :cost/year year :cost/value value}
                                            data)
                         {:keys [tx-id entity-ids]}
                         ((:transact! storage)
                          [(cond-> {:db/type              "cost"
                                    :cost/organization-id  org-id
                                    :cost/property-id      property-id
                                    :cost/line             line
                                    :cost/name             name
                                    :cost/year             year
                                    :cost/value            value}
                             (some? cost-key)        (assoc :cost/schluessel cost-key)
                             (some? date)            (assoc :cost/date date)
                             (some? source-file)     (assoc :cost/source-file source-file)
                             (some? recorded-at)     (assoc :cost/recorded-at recorded-at)
                             (some? bank-account-id) (assoc :cost/bank-account-id bank-account-id)
                             (some? bank-transaction-id) (assoc :cost/bank-transaction-id bank-transaction-id))]
                          nil)
                         _ (when (seq txns) ((:transact! storage) txns nil))
                         _ (excise-all! storage removed)]
                        {:tx-id tx-id :cost-id (first entity-ids)}))))))))

(defn- handle-update-cost! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{eid :id :keys [value schluessel]} data]
        (js-await [entity ((:pull storage) eid '*)]
                  (cond
                    (not= (:cost/organization-id entity) org-id)
                    {:error :not-found}

                    (and (some? schluessel) (not (contains? cost-keys schluessel)))
                    {:error :invalid-schluessel}

                    :else
                    (js-await [{:keys [txns removed]}
                               (shares-with-cost! storage org-id (assoc entity :cost/value value) data)
                               {:keys [tx-id]}
                               ((:transact! storage)
                                (into [(cond-> {:db/id eid :cost/value value}
                                         (some? schluessel) (assoc :cost/schluessel schluessel))]
                                      txns)
                                nil)
                               _ (excise-all! storage removed)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-cost! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:cost/organization-id entity) org-id)
                    {:error :not-found}
                    ;; The apartments' shares go with it, so that every reader of
                    ;; apartment-cost (e.g. apartment-annual-nk-share above) drops them.
                    (js-await [{:keys [txns removed]} (shares-without-cost! storage org-id entity)
                               _ (when (seq txns) ((:transact! storage) txns nil))
                               _ (excise-all! storage (cons eid removed))]
                              {:ok true :removed-apartment-costs (count removed)})))))))

;; ---------------------------------------------------------------------------
;; Rent-payment handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-rent-payments! [storage data user]
  (with-org user
    (fn [org-id]
      (let [apartment-id (:apartment-id data)]
        (js-await [eids  ((:q storage) {:where [['?e :rent-payment/apartment-id    apartment-id]
                                                  ['?e :rent-payment/organization-id org-id]]})
                   rents (pull-many+ storage (vec eids) '[*])]
                  {:rent-payments rents})))))

(defn- same-month-payment!
  "Whether `eid` is a payment of exactly this apartment and month, which a new
  one may take the place of."
  [storage org-id eid {:keys [apartment-id year month]}]
  (js-await [old ((:pull storage) eid '*)]
            (= [org-id apartment-id year month]
               ((juxt :rent-payment/organization-id :rent-payment/apartment-id
                      :rent-payment/year :rent-payment/month) old))))

(defn- create-rent-payment! [storage org-id data user]
  (let [{:keys [apartment-id year month value kaltmiete nebenkosten-warm date description
                payment-type source-file recorded-at bank-account-id bank-transaction-id not-paid replaces]} data]
    (js-await [{:keys [tx-id entity-ids]}
               ((:transact! storage)
                [(cond-> {:db/type                      "rent-payment"
                           :rent-payment/organization-id  org-id
                           :rent-payment/apartment-id     apartment-id
                           :rent-payment/year             year
                           :rent-payment/month            month
                           :rent-payment/value            value
                           :rent-payment/date             date
                           :rent-payment/description      description}
                   (some? kaltmiete)        (assoc :rent-payment/kaltmiete kaltmiete)
                   (some? nebenkosten-warm) (assoc :rent-payment/nebenkosten-warm nebenkosten-warm)
                   (some? payment-type)     (assoc :rent-payment/payment-type payment-type)
                   (some? source-file)      (assoc :rent-payment/source-file source-file)
                   (some? recorded-at)      (assoc :rent-payment/recorded-at recorded-at)
                   (some? bank-account-id)  (assoc :rent-payment/bank-account-id bank-account-id)
                   (some? bank-transaction-id) (assoc :rent-payment/bank-transaction-id bank-transaction-id)
                   (some? not-paid)         (assoc :rent-payment/not-paid not-paid))] nil)
               _ (when replaces ((:excise! storage) replaces nil))]
              (js-await [fire-result (if apartment-id
                                       (observe-nk-readiness! storage user apartment-id year)
                                       (js/Promise.resolve nil))]
                (cond-> {:tx-id tx-id :rent-payment-id (first entity-ids)}
                  fire-result (assoc :fire [fire-result]))))))

(defn- handle-create-rent-payment!
  "`:replaces` names a payment of the same month that this one takes the place
  of, e.g. one entered by hand before the bank statement was imported."
  [storage data user]
  (with-org user
    (fn [org-id]
      (js-await [ok? (or (nil? (:replaces data))
                         (same-month-payment! storage org-id (:replaces data) data))]
                (if ok?
                  (unless-booked storage org-id (:bank-transaction-id data)
                    #(create-rent-payment! storage org-id data user))
                  {:error :invalid-replacement})))))

(defn- handle-update-rent-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:rent-payment/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id              eid
                                          :rent-payment/value (:value data)}
                                   (some? (:kaltmiete data))        (assoc :rent-payment/kaltmiete (:kaltmiete data))
                                   (some? (:nebenkosten-warm data)) (assoc :rent-payment/nebenkosten-warm (:nebenkosten-warm data))
                                   (some? (:not-paid data))         (assoc :rent-payment/not-paid (:not-paid data)))] nil)]
                              {:tx-id tx-id})))))))

(defn- observe-readiness-of!
  "observe-nk-readiness! for the apartments and years of these rent payments."
  [storage user payments]
  (js-await [results (js/Promise.all
                      (into-array
                       (map (fn [[apartment-id year]] (observe-nk-readiness! storage user apartment-id year))
                            (distinct (keep (fn [{:rent-payment/keys [apartment-id year]}]
                                              (when apartment-id [apartment-id year]))
                                            payments)))))]
            (vec (remove nil? (array-seq results)))))

(defn- handle-delete-rent-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:rent-payment/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_    ((:excise! storage) eid nil)
                               fire (observe-readiness-of! storage user [entity])]
                              (cond-> {:ok true} (seq fire) (assoc :fire fire)))))))))

;; ---------------------------------------------------------------------------
;; Reassigning a booking (a rent payment or a property cost)
;; ---------------------------------------------------------------------------

(defn- valid-target!
  [storage org-id {:keys [to apartment-id month property-id line year]}]
  (case to
    "rent"    (js-await [apt ((:pull storage) apartment-id '*)]
                        (and (int? year) (int? month) (<= 1 month 12)
                             (= org-id (:apartment/organization-id apt))))
    "expense" (js-await [property ((:pull storage) property-id '*)]
                        (and (int? year) (string? line) (not (str/blank? line))
                             (= org-id (:property/organization-id property))))
    (js/Promise.resolve false)))

(defn- booking-source
  "Where a booking came from, under the names both kinds share."
  [entity]
  (if (:rent-payment/organization-id entity)
    (let [{:rent-payment/keys [value date description source-file recorded-at bank-account-id bank-transaction-id]} entity]
      {:value value :date date :text description :source-file source-file :recorded-at recorded-at
       :bank-account-id bank-account-id :bank-transaction-id bank-transaction-id})
    (let [{:cost/keys [value date name source-file recorded-at bank-account-id bank-transaction-id]} entity]
      {:value value :date date :text name :source-file source-file :recorded-at recorded-at
       :bank-account-id bank-account-id :bank-transaction-id bank-transaction-id})))

(defn- amount-as!
  "The amount a booking gets as `to`: rent counts money in, an expense money
  out, so money back from a supplier is a negative cost. The bank entry it was
  made from knows the direction best; without one, an expense may be an earlier
  import that did not keep it. The client's lib/bookings.ts does the same."
  [storage entity to]
  (let [{:keys [value bank-transaction-id]} (booking-source entity)
        rent? (some? (:rent-payment/organization-id entity))]
    (js-await [transaction (if bank-transaction-id
                             ((:pull storage) bank-transaction-id '*)
                             (js/Promise.resolve nil))]
              (let [entry    (or (:bank-transaction/value transaction) 0)
                    own      (if rent? value (- value))
                    money-in (if (zero? entry) own (* (js/Math.sign entry) (js/Math.abs own)))]
                (cond
                  (= to "expense") (- money-in)
                  rent?            value
                  (zero? entry)    (js/Math.abs value)
                  :else            money-in)))))

(defn- handle-reassign-booking!
  "Moves a rent payment or a property cost that was assigned wrongly: to
  another apartment/month (`:to` \"rent\") or another property/line/year (`:to`
  \"expense\"), also from one kind to the other. Amount, date, text and the bank
  statement it came from stay; whether an expense is a cost or a refund follows
  from the bank entry (amount-as!). The apartments' shares follow at both ends;
  an expense already recorded at the new place keeps the shares there."
  [storage {eid :id :keys [to apartment-id year month payment-type kaltmiete nebenkosten-warm
                           replaces property-id line name] :as data} user]
  (with-org user
    (fn [org-id]
      (js-await [entity ((:pull storage) eid '*)
                 rent?  (= org-id (:rent-payment/organization-id entity))
                 cost?  (= org-id (:cost/organization-id entity))
                 valid? (when (or rent? cost?) (valid-target! storage org-id data))
                 replaceable? (or (nil? replaces)
                                  (and valid? (= to "rent") (not= replaces eid)
                                       (same-month-payment! storage org-id replaces data)))
                 value  (if valid? (amount-as! storage entity to) (js/Promise.resolve nil))]
        (cond
          (not (or rent? cost?)) {:error :not-found}
          (not valid?)           {:error :invalid-target}
          (not replaceable?)     {:error :invalid-replacement}

          (= to "rent")
          (js-await [left (if cost? (shares-without-cost! storage org-id entity) (js/Promise.resolve nil))
                     payment (merge {:rent-payment/apartment-id     apartment-id
                                     :rent-payment/year             year
                                     :rent-payment/month            month
                                     :rent-payment/payment-type     (or payment-type "miete")
                                     :rent-payment/kaltmiete        kaltmiete
                                     :rent-payment/nebenkosten-warm nebenkosten-warm}
                                    (if rent?
                                      {:db/id eid}
                                      (let [{:keys [date text source-file recorded-at bank-account-id bank-transaction-id]} (booking-source entity)]
                                        (cond-> {:db/type                      "rent-payment"
                                                 :rent-payment/organization-id org-id
                                                 :rent-payment/value           value
                                                 :rent-payment/date            date
                                                 :rent-payment/description     text}
                                          source-file     (assoc :rent-payment/source-file source-file)
                                          recorded-at     (assoc :rent-payment/recorded-at recorded-at)
                                          bank-account-id (assoc :rent-payment/bank-account-id bank-account-id)
                                          bank-transaction-id (assoc :rent-payment/bank-transaction-id bank-transaction-id)))))
                     {:keys [tx-id]} ((:transact! storage) (into [payment] (:txns left)) nil)
                     _ (excise-all! storage (cond->> (:removed left)
                                              cost?    (cons eid)
                                              replaces (cons replaces)))
                     fire (observe-readiness-of! storage user [entity payment])]
            (cond-> {:tx-id tx-id} (seq fire) (assoc :fire fire)))

          :else
          (let [place  {:property-id property-id :line line :year year}
                moved? (or rent? (not= place (cost-place entity)))]
            (if-not (or moved? (not= value (:cost/value entity)))
              {:ok true}
              (js-await [{:keys [date text source-file recorded-at bank-account-id bank-transaction-id]} (booking-source entity)
                         left    (if (and cost? moved?) (shares-without-cost! storage org-id entity) (js/Promise.resolve nil))
                         arrived (shares-with-cost! storage org-id
                                                    {:db/id (when cost? eid) :cost/property-id property-id :cost/line line
                                                     :cost/year year :cost/value value}
                                                    data)
                         cost-key (if moved?
                                    (earlier-cost-key! storage org-id property-id line year)
                                    (js/Promise.resolve (:cost/schluessel entity)))
                         cost    (merge {:cost/property-id property-id :cost/line line :cost/year year
                                         :cost/schluessel  cost-key    :cost/value value}
                                        (if cost?
                                          (cond-> {:db/id eid} name (assoc :cost/name name))
                                          (cond-> {:db/type              "cost"
                                                   :cost/organization-id org-id
                                                   :cost/name            (or text line)}
                                            date            (assoc :cost/date date)
                                            source-file     (assoc :cost/source-file source-file)
                                            recorded-at     (assoc :cost/recorded-at recorded-at)
                                            bank-account-id (assoc :cost/bank-account-id bank-account-id)
                                            bank-transaction-id (assoc :cost/bank-transaction-id bank-transaction-id))))
                         {:keys [tx-id]} ((:transact! storage)
                                          (-> [cost] (into (:txns left)) (into (:txns arrived))) nil)
                         _ (excise-all! storage (cond->> (concat (:removed left) (:removed arrived))
                                                  rent? (cons eid)))
                         fire (observe-readiness-of! storage user [entity])]
                (cond-> {:tx-id tx-id} (seq fire) (assoc :fire fire))))))))))

;; ---------------------------------------------------------------------------
;; Apartment-cost handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-apartment-costs! [storage data user]
  (with-org user
    (fn [org-id]
      (let [apartment-id (:apartment-id data)]
        (js-await [eids  ((:q storage) {:where [['?e :apartment-cost/apartment-id    apartment-id]
                                                  ['?e :apartment-cost/organization-id org-id]]})
                   costs (pull-many+ storage (vec eids) '[*])]
                  {:costs costs})))))

(defn- handle-create-apartment-cost! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [apartment-id line name year value verteiler anteil schluessel tenant-id]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                        "apartment-cost"
                              :apartment-cost/organization-id org-id
                              :apartment-cost/apartment-id    apartment-id
                              :apartment-cost/line            line
                              :apartment-cost/name            name
                              :apartment-cost/year            year
                              :apartment-cost/value           value}
                       verteiler  (assoc :apartment-cost/verteiler  verteiler)
                       anteil     (assoc :apartment-cost/anteil     anteil)
                       schluessel (assoc :apartment-cost/schluessel schluessel)
                       tenant-id  (assoc :apartment-cost/tenant-id  tenant-id))] nil)]
                  (js-await [fire-result (observe-nk-readiness! storage user apartment-id year)]
                    (cond-> {:tx-id tx-id :cost-id (first entity-ids)}
                      fire-result (assoc :fire [fire-result]))))))))

(defn- handle-update-apartment-cost! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:apartment-cost/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:value     data)) (assoc :apartment-cost/value     (:value     data))
                                   (some? (:verteiler data)) (assoc :apartment-cost/verteiler (:verteiler data))
                                   (some? (:anteil    data)) (assoc :apartment-cost/anteil    (:anteil    data))
                                   (some? (:schluessel data)) (assoc :apartment-cost/schluessel (:schluessel data))
                                   (some? (:skip      data)) (assoc :apartment-cost/skip      (:skip      data)))] nil)]
                              (js-await [fire-result (observe-nk-readiness! storage user
                                                                             (:apartment-cost/apartment-id entity)
                                                                             (:apartment-cost/year entity))]
                                (cond-> {:tx-id tx-id}
                                  fire-result (assoc :fire [fire-result]))))))))))

(defn- handle-update-apartment-costs!
  "Several shares at once, recalculated by the client because what they are
  split by changed (e.g. the number of persons). One transaction, so a cost is
  never left divided partly by the old and partly by the new numbers."
  [storage data user]
  (with-org user
    (fn [org-id]
      (let [by-id (into {} (map (juxt (comp str :id) identity)) (:updates data))]
        (js-await [entries (pull-many+ storage (vec (keys by-id)) '[*])]
                  (let [txns (into []
                                   (comp (filter #(= org-id (:apartment-cost/organization-id %)))
                                         (map (fn [{eid :db/id}]
                                                (let [{:keys [value verteiler anteil]} (by-id (str eid))]
                                                  (cond-> {:db/id eid}
                                                    (number? value)     (assoc :apartment-cost/value value)
                                                    (number? verteiler) (assoc :apartment-cost/verteiler verteiler)
                                                    (number? anteil)    (assoc :apartment-cost/anteil anteil)))))
                                         (filter #(< 1 (count %))))
                                   entries)]
                    (if (empty? txns)
                      {:error :not-found}
                      (js-await [{:keys [tx-id]} ((:transact! storage) txns nil)]
                                {:tx-id tx-id :updated (count txns)}))))))))

(defn- handle-delete-apartment-cost! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:apartment-cost/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Expense-type handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-expense-types! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [org-eids      ((:find-by-attr storage) :expense-type/organization-id org-id)
                 sys-eids      ((:find-by-attr storage) :expense-type/organization-id "system")
                 expense-types (pull-many+ storage (vec (distinct (concat sys-eids org-eids))) '[*])]
                ;; System types (org-id "system") are shared defaults, some DE-only
                ;; (Nebenkosten) and some UK-only (HMRC property-expense categories,
                ;; see :expense-type/market); an org's OWN custom types have no
                ;; market restriction since an org only ever operates in one market.
                {:expense-types (filterv (fn [et]
                                           (or (not= (:expense-type/organization-id et) "system")
                                               (nil? (:expense-type/market et))
                                               (= (:expense-type/market et) (:market user))))
                                         expense-types)}))))

(defn- handle-create-expense-type!
  "Only the German name is required; it is shown wherever another is missing."
  [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [key name-en name-de distribution-method hmrc-category]} data]
        (if (str/blank? name-de)
          {:error :missing-name}
          (js-await [{:keys [tx-id entity-ids]}
                     ((:transact! storage)
                      [(cond-> {:db/type                          "expense-type"
                                :expense-type/organization-id     org-id
                                :expense-type/key                 key
                                :expense-type/name-de             name-de
                                :expense-type/distribution-method (or distribution-method "living-area")}
                         (not (str/blank? name-en)) (assoc :expense-type/name-en name-en)
                         (seq hmrc-category)        (assoc :expense-type/hmrc-category hmrc-category))] nil)]
                    {:tx-id tx-id :expense-type-id (first entity-ids)}))))))

(defn- handle-update-expense-type! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  ;; System types are shared by every org.
                  (if (not (or (= org-id (:expense-type/organization-id entity))
                               (and (:superadmin user)
                                    (= "system" (:expense-type/organization-id entity)))))
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   ;; "" removes the English name; the German one can't be removed.
                                   (some? (:name-en data))     (assoc :expense-type/name-en             (:name-en data))
                                   (not (str/blank? (:name-de data)))
                                   (assoc :expense-type/name-de (:name-de data))
                                   (:distribution-method data) (assoc :expense-type/distribution-method (:distribution-method data))
                                   (:hmrc-category data)       (assoc :expense-type/hmrc-category       (:hmrc-category data)))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-expense-type! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:expense-type/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Mandatory-expense-config handlers
;; Existence of a row = "this expense type is mandatory for this property."
;; Un-marking retracts the row rather than flipping a boolean.
;; ---------------------------------------------------------------------------

(defn- handle-get-mandatory-expense-configs! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [eids    ((:q storage) {:where [['?e :mandatory-expense-config/property-id    property-id]
                                                     ['?e :mandatory-expense-config/organization-id org-id]]})
                   configs (pull-many+ storage (vec eids) '[*])]
                  {:mandatory-expense-configs configs})))))

(defn- handle-get-all-mandatory-expense-configs! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :mandatory-expense-config/organization-id org-id)
                 configs (pull-many+ storage eids '[*])]
                {:mandatory-expense-configs configs}))))

(defn- handle-set-mandatory-expense-configs! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id expense-type-keys]} data
            wanted (set expense-type-keys)]
        (js-await [eids     ((:q storage) {:where [['?e :mandatory-expense-config/property-id    property-id]
                                                      ['?e :mandatory-expense-config/organization-id org-id]]})
                   existing (pull-many+ storage (vec eids) '[*])]
                  (let [existing-by-key (into {} (map (fn [c] [(:mandatory-expense-config/expense-type-key c) c]) existing))
                        to-create       (remove existing-by-key wanted)
                        to-remove       (remove (fn [[k _]] (contains? wanted k)) existing-by-key)
                        creates         (mapv (fn [k]
                                                 {:db/type                                      "mandatory-expense-config"
                                                  :mandatory-expense-config/organization-id      org-id
                                                  :mandatory-expense-config/property-id          property-id
                                                  :mandatory-expense-config/expense-type-key     k})
                                               to-create)]
                    (js-await [_ (if (seq creates) ((:transact! storage) creates nil) (js/Promise.resolve nil))
                               _ (js/Promise.all
                                  (into-array (map (fn [[_ c]] ((:excise! storage) (:db/id c) nil)) to-remove)))]
                              {:ok true})))))))

(defn- handle-get-all-costs! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids  ((:find-by-attr storage) :cost/organization-id org-id)
                 costs (pull-many+ storage eids '[*])]
                {:costs costs}))))

(defn- handle-get-all-apartment-costs! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids  ((:find-by-attr storage) :apartment-cost/organization-id org-id)
                 costs (pull-many+ storage eids '[*])]
                {:costs costs}))))

(defn- handle-get-all-rent-payments! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids  ((:find-by-attr storage) :rent-payment/organization-id org-id)
                 rents (pull-many+ storage eids '[*])]
                {:rent-payments rents}))))

;; ---------------------------------------------------------------------------
;; Residents-count-change handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-all-residents-count-changes! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :persons-change/organization-id org-id)
                 changes (pull-many+ storage eids '[*])]
                {:residents-count-changes changes}))))

(defn- handle-create-residents-count-change!
  "A tenant has one number of persons per day: entering another one for the same
  day corrects it."
  [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [tenant-id apartment-id year from-date count]} data]
        (js-await [eids    ((:find-by-attr storage) :persons-change/organization-id org-id)
                   changes (pull-many+ storage (vec eids) '[*])]
                  (let [same-day (filterv #(and (= (str tenant-id) (str (:persons-change/tenant-id %)))
                                                (= from-date (:persons-change/from-date %)))
                                          changes)]
                    (js-await [{:keys [tx-id entity-ids]}
                               ((:transact! storage)
                                (if (seq same-day)
                                  (mapv (fn [change] {:db/id (:db/id change) :persons-change/count count}) same-day)
                                  [{:db/type                         "persons-change"
                                    :persons-change/organization-id org-id
                                    :persons-change/tenant-id       tenant-id
                                    :persons-change/apartment-id    apartment-id
                                    :persons-change/year            year
                                    :persons-change/from-date       from-date
                                    :persons-change/count           count}]) nil)]
                              {:tx-id tx-id :change-id (or (:db/id (first same-day)) (first entity-ids))})))))))

(defn- handle-delete-residents-count-change! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:persons-change/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Journal-entry handlers (Doppelte Buchführung / FiBu)
;;
;; GoBD: gebuchte Belege sind unveränderlich — kein Update, kein Delete.
;; Korrekturen erfolgen ausschließlich per Storno (Bruttostorno mit
;; getauschten Soll-/Haben-Konten). Belegnummern werden serverseitig
;; fortlaufend und lückenlos vergeben.
;; ---------------------------------------------------------------------------

(defn- next-journal-number [entries]
  (inc (reduce (fn [m e] (max m (or (:journal-entry/number e) 0))) 0 entries)))

(defn- fetch-accounting-onboarding
  "Returns the org's accounting-onboarding entity or nil."
  [storage org-id]
  (js-await [eids ((:find-by-attr storage) :accounting-onboarding/organization-id org-id)]
            (when-let [eid (first eids)]
              ((:pull storage) eid '*))))

(defn- handle-get-all-journal-entries! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :journal-entry/organization-id org-id)
                 entries (pull-many+ storage eids '[*])]
                {:journal-entries entries}))))

(defn- handle-create-journal-entry! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [date description debit-account credit-account amount property-id reference]} data]
        (if (or (empty? date) (empty? debit-account) (empty? credit-account)
                (nil? amount) (not (pos? amount)) (= debit-account credit-account))
          {:error :invalid-entry}
          (js-await [onboarding (fetch-accounting-onboarding storage org-id)]
            (if (and onboarding (< date (:accounting-onboarding/date onboarding)))
              ;; GoB: keine Buchungen vor dem Eröffnungsbilanzstichtag
              {:error :before-opening-date}
              (js-await [eids    ((:find-by-attr storage) :journal-entry/organization-id org-id)
                         entries (pull-many+ storage eids '[:journal-entry/number])]
                    (let [number (next-journal-number entries)]
                      (js-await [{:keys [tx-id entity-ids]}
                                 ((:transact! storage)
                                  [(cond-> {:db/type                        "journal-entry"
                                            :journal-entry/organization-id org-id
                                            :journal-entry/number          number
                                            :journal-entry/date            date
                                            :journal-entry/year            (js/parseInt (subs date 0 4))
                                            :journal-entry/description     (or description "")
                                            :journal-entry/debit-account   debit-account
                                            :journal-entry/credit-account  credit-account
                                            :journal-entry/amount          amount
                                            :journal-entry/created-at      (.now js/Date)}
                                     (seq property-id) (assoc :journal-entry/property-id property-id)
                                     (seq reference)   (assoc :journal-entry/reference reference))] nil)]
                                {:tx-id tx-id :entry-id (first entity-ids) :number number}))))))))))

(defn- handle-storno-journal-entry! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (cond
                    (not= (:journal-entry/organization-id entity) org-id)
                    {:error :not-found}

                    (:journal-entry/stornoed entity)
                    {:error :already-stornoed}

                    (some? (:journal-entry/storno-of entity))
                    {:error :is-storno}

                    :else
                    (js-await [eids    ((:find-by-attr storage) :journal-entry/organization-id org-id)
                               entries (pull-many+ storage eids '[:journal-entry/number])]
                              (let [number (next-journal-number entries)]
                                (js-await [{:keys [tx-id entity-ids]}
                                           ((:transact! storage)
                                            [{:db/type                        "journal-entry"
                                              :journal-entry/organization-id org-id
                                              :journal-entry/number          number
                                              :journal-entry/date            (:journal-entry/date entity)
                                              :journal-entry/year            (:journal-entry/year entity)
                                              :journal-entry/description     (str "Storno Beleg Nr. "
                                                                                  (:journal-entry/number entity)
                                                                                  ": " (:journal-entry/description entity))
                                              :journal-entry/debit-account   (:journal-entry/credit-account entity)
                                              :journal-entry/credit-account  (:journal-entry/debit-account entity)
                                              :journal-entry/amount          (:journal-entry/amount entity)
                                              :journal-entry/storno-of       eid
                                              :journal-entry/created-at      (.now js/Date)}
                                             {:db/id                   eid
                                              :journal-entry/stornoed true}] nil)]
                                          {:tx-id tx-id :storno-id (first entity-ids) :number number})))))))))

;; ---------------------------------------------------------------------------
;; Accounting-Onboarding (Eröffnungsbilanz / Saldenvortrag)
;;
;; Einmalige Aufnahme des Buchführungs-Anfangsbestands beim Start der Nutzung.
;; Positionen werden gegen Konto 9000 (Saldenvorträge) eingebucht; die
;; Eröffnungsbilanz muss ausgeglichen sein (Summe Soll = Summe Haben).
;; ---------------------------------------------------------------------------

(defn- handle-get-accounting-onboarding! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [onboarding (fetch-accounting-onboarding storage org-id)
                 ob-eids    ((:find-by-attr storage) :opening-balance/organization-id org-id)
                 balances   (pull-many+ storage ob-eids '[*])]
                {:onboarding       onboarding
                 :opening-balances balances}))))

(defn- handle-complete-accounting-onboarding! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [date positions]} data
            positions (vec (filter #(and (seq (:account %))
                                         (number? (:amount %))
                                         (pos? (:amount %))) positions))
            soll      (transduce (comp (filter #(= (:side %) "S")) (map :amount)) + 0 positions)
            haben     (transduce (comp (filter #(= (:side %) "H")) (map :amount)) + 0 positions)]
        (cond
          (empty? date)
          {:error :invalid-date}

          (> (js/Math.abs (- soll haben)) 0.01)
          {:error :not-balanced}

          :else
          (js-await [existing (fetch-accounting-onboarding storage org-id)]
            (if existing
              {:error :already-completed}
              (js-await [{:keys [tx-id]}
                         ((:transact! storage)
                          (into [{:db/type                              "accounting-onboarding"
                                  :accounting-onboarding/organization-id org-id
                                  :accounting-onboarding/date            date
                                  :accounting-onboarding/completed       true
                                  :accounting-onboarding/created-at      (.now js/Date)}]
                                (map (fn [{:keys [account side amount]}]
                                       {:db/type                        "opening-balance"
                                        :opening-balance/organization-id org-id
                                        :opening-balance/account         account
                                        :opening-balance/side            side
                                        :opening-balance/amount          amount
                                        :opening-balance/date            date})
                                     positions)) nil)]
                        {:tx-id tx-id :ok true}))))))))

;; ---------------------------------------------------------------------------
;; Nebenkosten-Settlement handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-all-nebenkosten-settlements! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids       ((:find-by-attr storage) :nk-settlement/organization-id org-id)
                 settlements (pull-many+ storage eids '[*])]
                {:nebenkosten-settlements settlements}))))

(defn- handle-create-nebenkosten-settlement! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [apartment-id tenant-id year amount date notes]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                       "nk-settlement"
                              :nk-settlement/organization-id org-id
                              :nk-settlement/apartment-id    apartment-id
                              :nk-settlement/tenant-id       tenant-id
                              :nk-settlement/year            year
                              :nk-settlement/amount          amount
                              :nk-settlement/date            date}
                       (seq notes) (assoc :nk-settlement/notes notes))] nil)]
                  {:tx-id tx-id :settlement-id (first entity-ids)})))))

(defn- handle-delete-nebenkosten-settlement! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:nk-settlement/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; NK-Outstanding handlers (Nachzahlung als offen vorgemerkt)
;;
;; Expliziter Vermerk, dass die Nachzahlung eines Abrechnungsjahres offen ist.
;; Der Betrag wird beim Vermerken festgeschrieben und im Folgejahr als offener
;; Posten angezeigt (abzüglich erfasster Zahlungen). Upsert je Whg/Mieter/Jahr.
;; ---------------------------------------------------------------------------

(defn- handle-get-all-nk-outstandings! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids        ((:find-by-attr storage) :nk-outstanding/organization-id org-id)
                 outstandings (pull-many+ storage eids '[*])]
                {:nk-outstandings outstandings}))))

(defn- handle-upsert-nk-outstanding! [storage data user]
  (with-org user
    (fn [org-id]
      ;; A "system" marker (computed from real settlement data, e.g. via the
      ;; "mark unpaid" button once a year's Nebenkosten/payments exist) always
      ;; overrides a "manual" one (a placeholder entered for a year the system
      ;; had no data for yet) for the same apartment/tenant/year, since the
      ;; upsert key below is unchanged — the newer write simply replaces it.
      (let [{:keys [apartment-id tenant-id year amount date source]} data
            source (or source "system")]
        (js-await [eids ((:q storage) {:where [['?e :nk-outstanding/apartment-id apartment-id]
                                               ['?e :nk-outstanding/tenant-id tenant-id]
                                               ['?e :nk-outstanding/year year]
                                               ['?e :nk-outstanding/organization-id org-id]]})]
                  (let [eid (or (first eids) (str (random-uuid)))]
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [{:db/id                          eid
                                  :db/type                        "nk-outstanding"
                                  :nk-outstanding/organization-id org-id
                                  :nk-outstanding/apartment-id    apartment-id
                                  :nk-outstanding/tenant-id       tenant-id
                                  :nk-outstanding/year            year
                                  :nk-outstanding/amount          amount
                                  :nk-outstanding/date            date
                                  :nk-outstanding/source          source}] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-nk-outstanding! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid    (:id data)
            reason (:reason data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:nk-outstanding/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid (when (seq reason) {:reason reason}))]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; NK-Explanation-View handlers — one record per time a landlord opens the
;; explanation of a tenant's Nebenkostenabrechnung. Deliberately absent from
;; features/command->feature and trial-gated-commands: opening it is possible
;; for read-only users too, and must not silently go unrecorded.
;; ---------------------------------------------------------------------------

(defn- handle-get-all-nk-explanation-views! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids  ((:find-by-attr storage) :nk-explanation-view/organization-id org-id)
                 views (pull-many+ storage eids '[*])
                 ;; Looked up on read, so a renamed account shows its current name.
                 accounts (js/Promise.all
                           (into-array (map #(fetch-account storage %)
                                            (distinct (keep :nk-explanation-view/account-email views)))))]
                (let [name-by-email (into {} (map (juxt :account/email :account/name)) accounts)]
                  {:nk-explanation-views
                   (mapv #(assoc % :nk-explanation-view/account-name
                                 (name-by-email (:nk-explanation-view/account-email %)))
                         views)})))))

(defn- handle-record-nk-explanation-view! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [apartment-id tenant-id year]} data]
        (js-await [apartment ((:pull storage) apartment-id '*)
                   tenant    ((:pull storage) tenant-id '*)]
                  (if-not (and (= org-id (:apartment/organization-id apartment))
                               (= org-id (:tenant/organization-id tenant)))
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [{:db/type                             "nk-explanation-view"
                                  :nk-explanation-view/organization-id org-id
                                  :nk-explanation-view/apartment-id    apartment-id
                                  :nk-explanation-view/tenant-id       tenant-id
                                  :nk-explanation-view/year            year
                                  :nk-explanation-view/viewed-at       (.now js/Date)
                                  :nk-explanation-view/account-email   (:email user)}] nil)]
                              {:tx-id tx-id})))))))

;; ---------------------------------------------------------------------------
;; Tax-income / tax-expense handlers (Anlage V supplemental)
;; ---------------------------------------------------------------------------

(defn- handle-get-all-tax-incomes! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :tax-income/organization-id org-id)
                 incomes (pull-many+ storage eids '[*])]
                {:tax-incomes incomes}))))

(defn- handle-create-tax-income! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year description amount category date]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                     "tax-income"
                              :tax-income/organization-id org-id
                              :tax-income/property-id     property-id
                              :tax-income/year            year
                              :tax-income/description     description
                              :tax-income/amount          amount}
                       (seq category) (assoc :tax-income/category category)
                       (seq date)     (assoc :tax-income/date date))] nil)]
                  {:tx-id tx-id :income-id (first entity-ids)})))))

(defn- handle-delete-tax-income! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:tax-income/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-all-tax-expenses! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids     ((:find-by-attr storage) :tax-expense/organization-id org-id)
                 expenses (pull-many+ storage eids '[*])]
                {:tax-expenses expenses}))))

(defn- handle-create-tax-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year description amount category date]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                      "tax-expense"
                              :tax-expense/organization-id org-id
                              :tax-expense/property-id     property-id
                              :tax-expense/year            year
                              :tax-expense/description     description
                              :tax-expense/amount          amount}
                       (seq category) (assoc :tax-expense/category category)
                       (seq date)     (assoc :tax-expense/date date))] nil)]
                  {:tx-id tx-id :expense-id (first entity-ids)})))))

(defn- handle-delete-tax-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:tax-expense/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; UK Making Tax Digital for Income Tax — rental income/expense CRUD, and
;; read-only status for the HMRC connection/obligations/submissions entities
;; actually written by bases/worker/src/app/worker/hmrc.cljs (which, unlike
;; this component, is allowed to call out to HMRC and hold the env secrets —
;; components must never depend on bases, so none of that lives here).
;; ---------------------------------------------------------------------------

(defn- handle-get-all-uk-rental-incomes! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :uk-rental-income/organization-id org-id)
                 incomes (pull-many+ storage eids '[*])]
                {:uk-rental-incomes incomes}))))

(defn- handle-create-uk-rental-income! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id tax-year period-start period-end category amount notes]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                          "uk-rental-income"
                              :uk-rental-income/organization-id org-id
                              :uk-rental-income/property-id     property-id
                              :uk-rental-income/tax-year        tax-year
                              :uk-rental-income/period-start    period-start
                              :uk-rental-income/period-end      period-end
                              :uk-rental-income/category        category
                              :uk-rental-income/amount          amount}
                       (seq notes) (assoc :uk-rental-income/notes notes))] nil)]
                  {:tx-id tx-id :income-id (first entity-ids)})))))

(defn- handle-update-uk-rental-income! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [id category amount notes period-start period-end]} data]
        (js-await [entity ((:pull storage) id '*)]
                  (if (not= (:uk-rental-income/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id id}
                                   (some? category)     (assoc :uk-rental-income/category category)
                                   (some? amount)        (assoc :uk-rental-income/amount amount)
                                   (some? notes)         (assoc :uk-rental-income/notes notes)
                                   (some? period-start)  (assoc :uk-rental-income/period-start period-start)
                                   (some? period-end)    (assoc :uk-rental-income/period-end period-end))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-uk-rental-income! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:uk-rental-income/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-all-uk-rental-expenses! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids     ((:find-by-attr storage) :uk-rental-expense/organization-id org-id)
                 expenses (pull-many+ storage eids '[*])]
                {:uk-rental-expenses expenses}))))

(defn- handle-create-uk-rental-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id tax-year period-start period-end category amount notes]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                           "uk-rental-expense"
                              :uk-rental-expense/organization-id org-id
                              :uk-rental-expense/property-id     property-id
                              :uk-rental-expense/tax-year        tax-year
                              :uk-rental-expense/period-start    period-start
                              :uk-rental-expense/period-end      period-end
                              :uk-rental-expense/category        category
                              :uk-rental-expense/amount          amount}
                       (seq notes) (assoc :uk-rental-expense/notes notes))] nil)]
                  {:tx-id tx-id :expense-id (first entity-ids)})))))

(defn- handle-update-uk-rental-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [id category amount notes period-start period-end]} data]
        (js-await [entity ((:pull storage) id '*)]
                  (if (not= (:uk-rental-expense/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id id}
                                   (some? category)     (assoc :uk-rental-expense/category category)
                                   (some? amount)        (assoc :uk-rental-expense/amount amount)
                                   (some? notes)         (assoc :uk-rental-expense/notes notes)
                                   (some? period-start)  (assoc :uk-rental-expense/period-start period-start)
                                   (some? period-end)    (assoc :uk-rental-expense/period-end period-end))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-uk-rental-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:uk-rental-expense/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-hmrc-connection! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [org  ((:pull storage) org-id '[*])
                 eids ((:find-by-attr storage) :uk-hmrc-connection/organization-id org-id)]
                (if-let [eid (first eids)]
                  (js-await [conn ((:pull storage) eid '*)]
                            ;; Status only — access/refresh tokens never leave the backend.
                            {:connected          true
                             :environment        (:uk-hmrc-connection/environment conn)
                             :hmrc-business-id   (:uk-hmrc-connection/hmrc-business-id conn)
                             :connected-at       (:uk-hmrc-connection/connected-at conn)
                             :nino               (:organization/hmrc-nino org)
                             :business-lookup-error (:uk-hmrc-connection/business-lookup-error conn)})
                  {:connected false
                   :nino      (:organization/hmrc-nino org)})))))

(defn- handle-set-hmrc-nino! [storage data user]
  (with-org user
    (fn [org-id]
      (let [nino (some-> (:nino data) str str/trim str/upper-case not-empty)]
        (js-await [_ ((:transact! storage) [{:db/id org-id :organization/hmrc-nino nino}] nil)]
                  {:ok true})))))

(defn- handle-get-uk-obligations! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids        ((:find-by-attr storage) :uk-mtd-obligation/organization-id org-id)
                 obligations (pull-many+ storage eids '[*])]
                {:uk-mtd-obligations obligations}))))

(defn- handle-get-uk-mtd-submissions! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids        ((:find-by-attr storage) :uk-mtd-submission/organization-id org-id)
                 submissions (pull-many+ storage eids '[*])]
                {:uk-mtd-submissions submissions}))))


;; ---------------------------------------------------------------------------
;; Tenant-Miete handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-all-tenant-mieten! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids   ((:find-by-attr storage) :tenant-miete/organization-id org-id)
                 mieten (pull-many+ storage eids '[*])]
                {:tenant-mieten mieten}))))

(defn- handle-upsert-tenant-miete! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [tenant-id year kaltmiete nebenkosten-warm]} data]
        (js-await [eids ((:q storage) {:where [['?e :tenant-miete/tenant-id tenant-id]
                                               ['?e :tenant-miete/year year]
                                               ['?e :tenant-miete/organization-id org-id]]})]
                  (let [eid (or (first eids) (str (random-uuid)))]
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id                        eid
                                          :db/type                      "tenant-miete"
                                          :tenant-miete/organization-id org-id
                                          :tenant-miete/tenant-id       tenant-id
                                          :tenant-miete/year            year}
                                   (some? kaltmiete)        (assoc :tenant-miete/kaltmiete kaltmiete)
                                   (some? nebenkosten-warm) (assoc :tenant-miete/nebenkosten-warm nebenkosten-warm))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-tenant-miete! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:tenant-miete/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-all-garages! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids   ((:find-by-attr storage) :garage/organization-id org-id)
                 garages (pull-many+ storage eids '[*])]
                {:garages garages}))))

(defn- handle-create-garage! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [result ((:process core) {:command :create-garage :data data})]
        (if (:error result)
          result
          (let [{:keys [property-id code flaeche monthly-rent]} (:entity result)
                tenant-id (:tenant-id data)]
            (js-await [{:keys [entity-ids]}
                       ((:transact! storage)
                        [(cond-> {:db/type                "garage"
                                  :garage/organization-id org-id
                                  :garage/property-id     property-id
                                  :garage/code            code
                                  :garage/occupied        (boolean tenant-id)}
                           (some? flaeche)      (assoc :garage/flaeche (js/parseFloat (str flaeche)))
                           (some? monthly-rent) (assoc :garage/monthly-rent (js/parseFloat (str monthly-rent)))
                           (some? tenant-id)    (assoc :garage/tenant-id tenant-id))]
                        nil)]
                      {:garage-id (first entity-ids)})))))))

(defn- handle-assign-tenant-to-garage! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [tenant-id garage-id]} data]
        (js-await [garage ((:pull storage) garage-id '*)]
                  (if (not= (:garage/organization-id garage) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [{:db/id            garage-id
                                  :garage/tenant-id  tenant-id
                                  :garage/occupied   true}]
                                nil)]
                              {:tx-id tx-id})))))))

(defn- handle-unassign-tenant-from-garage! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [garage-id]} data]
        (js-await [garage ((:pull storage) garage-id '*)]
                  (if (not= (:garage/organization-id garage) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [{:db/id            garage-id
                                  :garage/tenant-id  nil
                                  :garage/occupied   false}]
                                nil)]
                              {:tx-id tx-id})))))))

(defn- handle-update-garage! [core storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:garage/organization-id entity) org-id)
                    {:error :not-found}
                    (let [result ((:process core) {:command :update-garage :data data})]
                      (if (:error result)
                        result
                        (let [{:keys [code occupied flaeche monthly-rent]} (:updates result)
                              facts (cond-> {:db/id eid}
                                      (some? code)         (assoc :garage/code code)
                                      (some? occupied)     (assoc :garage/occupied (boolean occupied))
                                      (some? flaeche)      (assoc :garage/flaeche (js/parseFloat (str flaeche)))
                                      (some? monthly-rent) (assoc :garage/monthly-rent (js/parseFloat (str monthly-rent))))]
                          (js-await [{:keys [tx-id]}
                                     ((:transact! storage) [facts] nil)]
                                    {:tx-id tx-id}))))))))))

(defn- handle-delete-garage! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:garage/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Garage payment handlers — monthly rent actually received for a garage,
;; mirrors rent-payment but keyed by garage-id.
;; ---------------------------------------------------------------------------

(defn- handle-get-all-garage-payments! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids     ((:find-by-attr storage) :garage-payment/organization-id org-id)
                 payments (pull-many+ storage eids '[*])]
                {:garage-payments payments}))))

(defn- handle-create-garage-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [garage-id year month value date description]} data]
        (js-await [garage ((:pull storage) garage-id '*)]
                  (if (not= (:garage/organization-id garage) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id entity-ids]}
                               ((:transact! storage)
                                [(cond-> {:db/type                        "garage-payment"
                                          :garage-payment/organization-id org-id
                                          :garage-payment/garage-id       garage-id
                                          :garage-payment/year            year
                                          :garage-payment/month           month
                                          :garage-payment/value           value}
                                   (some? date)        (assoc :garage-payment/date date)
                                   (some? description) (assoc :garage-payment/description description))] nil)]
                              {:tx-id tx-id :garage-payment-id (first entity-ids)})))))))

(defn- handle-delete-garage-payment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:garage-payment/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Contract template handlers — reusable Mietvertrag templates, each made of
;; ordered paragraphs with {{token}} placeholders filled from tenant/apartment
;; /property/garage data at PDF-generation time (client-side, see
;; ui/lib/contractTokens.ts). A tenant references at most one template via
;; :tenant/contract-template-id, set through the dedicated assign command
;; below rather than through :update-tenant.
;; ---------------------------------------------------------------------------

(defn- handle-get-all-contract-templates! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids      ((:find-by-attr storage) :contract-template/organization-id org-id)
                 templates (pull-many+ storage eids '[*])]
                {:contract-templates templates}))))

(defn- handle-create-contract-template! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [name]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [{:db/type                       "contract-template"
                      :contract-template/organization-id org-id
                      :contract-template/name        name
                      :contract-template/created-at  (.toISOString (js/Date.))}] nil)]
                  {:tx-id tx-id :contract-template-id (first entity-ids)})))))

(defn- handle-update-contract-template! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:contract-template/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:name data)) (assoc :contract-template/name (:name data)))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-contract-template! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:contract-template/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-all-contract-template-paragraphs! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids       ((:find-by-attr storage) :contract-template-paragraph/organization-id org-id)
                 paragraphs (pull-many+ storage eids '[*])]
                {:contract-template-paragraphs paragraphs}))))

(defn- handle-create-contract-template-paragraph! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [template-id order heading body]} data]
        (js-await [template ((:pull storage) template-id '*)]
                  (if (not= (:contract-template/organization-id template) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id entity-ids]}
                               ((:transact! storage)
                                [(cond-> {:db/type                                 "contract-template-paragraph"
                                          :contract-template-paragraph/organization-id org-id
                                          :contract-template-paragraph/template-id template-id
                                          :contract-template-paragraph/order       order
                                          :contract-template-paragraph/body        (or body "")}
                                   (some? heading) (assoc :contract-template-paragraph/heading heading))] nil)]
                              {:tx-id tx-id :contract-template-paragraph-id (first entity-ids)})))))))

(defn- handle-update-contract-template-paragraph! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:contract-template-paragraph/organization-id entity) org-id)
                    {:error :not-found}
                    (let [{:keys [order heading body]} data
                          facts (cond-> {:db/id eid}
                                  (some? order)   (assoc :contract-template-paragraph/order order)
                                  (some? heading) (assoc :contract-template-paragraph/heading heading)
                                  (some? body)    (assoc :contract-template-paragraph/body body))]
                      (js-await [{:keys [tx-id]}
                                 ((:transact! storage) [facts] nil)]
                                {:tx-id tx-id}))))))))

(defn- handle-delete-contract-template-paragraph! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:contract-template-paragraph/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-assign-contract-template-to-tenant! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [tenant-id template-id]} data]
        (js-await [tenant ((:pull storage) tenant-id '*)]
                  (if (not= (:tenant/organization-id tenant) org-id)
                    {:error :not-found}
                    (if (nil? template-id)
                      (js-await [{:keys [tx-id]}
                                 ((:transact! storage)
                                  [{:db/id tenant-id :tenant/contract-template-id nil}] nil)]
                                {:tx-id tx-id})
                      (js-await [template ((:pull storage) template-id '*)]
                                (if (not= (:contract-template/organization-id template) org-id)
                                  {:error :not-found}
                                  (js-await [{:keys [tx-id]}
                                             ((:transact! storage)
                                              [{:db/id tenant-id :tenant/contract-template-id template-id}] nil)]
                                            {:tx-id tx-id}))))))))))

(defn- handle-assign-tenant-to-apartment! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [tenant-id apartment-id]} data]
        (js-await [tenant ((:pull storage) tenant-id '*)]
                  (if (not= (:tenant/organization-id tenant) org-id)
                    {:error :not-found}
                    (js-await [apartment ((:pull storage) apartment-id '*)]
                              (if (not= (:apartment/organization-id apartment) org-id)
                                {:error :not-found}
                                (js-await [{:keys [tx-id]}
                                           ((:transact! storage)
                                            [{:db/id               tenant-id
                                              :tenant/apartment-id  apartment-id}
                                             {:db/id               apartment-id
                                              :apartment/occupied   true}] nil)]
                                          {:tx-id tx-id})))))))))

;; ---------------------------------------------------------------------------
;; Survey handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-survey-questions! [storage data]
  (let [market (:market data)]
    (js-await [eids      ((:find-by-type storage) "survey-question")
               questions (pull-many+ storage eids '[*])]
              ;; A question with no :question/market is shown to every market;
              ;; omitting the param (market = nil) returns everything, which is
              ;; also what the super-admin panel wants when listing all of them.
              {:questions (->> questions
                                (filter (fn [q] (or (nil? market)
                                                     (nil? (:question/market q))
                                                     (= market (:question/market q)))))
                                (sort-by :question/order))})))

(defn- handle-submit-survey! [storage data]
  (let [{:keys [email responses]} data
        email   (str email)
        answers (js/JSON.stringify (clj->js responses))]
    (if (or (> (count email) 254) (> (count answers) 20000))
      {:error :too-long}
      (js-await [_ ((:transact! storage)
                    [{:db/type           "survey-response"
                      :response/email    email
                      :response/answers  answers}] nil)]
                {:ok true}))))

;; ---------------------------------------------------------------------------
;; Satisfaction votes (landing-page thumbs up/down + optional written
;; feedback). Anonymous by design — only a client-generated, non-identifying
;; session-id is stored (no IP, no user-agent, no account linkage), so a
;; visitor's free-text comment is the only potentially-identifying thing here
;; and that's on them, same as any feedback box.
;; ---------------------------------------------------------------------------

(defn- normalize-satisfaction-vote [v]
  {:id         (:db/id v)
   :satisfied  (boolean (:vote/satisfied v))
   :market     (:vote/market v)
   :language   (:vote/language v)
   :feedback   (:vote/feedback v)
   :created-at (:vote/created-at v)})

(defn- handle-submit-satisfaction-vote! [storage data]
  (let [{:keys [satisfied session-id market language feedback]} data]
    (if (nil? satisfied)
      {:error :missing-satisfied}
      (let [trimmed-feedback (some-> feedback str/trim)
            feedback'        (when (seq trimmed-feedback)
                                (if (> (count trimmed-feedback) 2000)
                                  (subs trimmed-feedback 0 2000)
                                  trimmed-feedback))
            market'          (when (contains? #{"DE" "UK"} market) market)
            language'        (when (contains? #{"en" "de"} language) language)]
        (js-await [_ ((:transact! storage)
                      [(cond-> {:db/type         "satisfaction-vote"
                                :vote/satisfied   (boolean satisfied)
                                :vote/session-id  (subs (str (or session-id (random-uuid))) 0 36)
                                :vote/created-at  (.now js/Date)}
                         market'   (assoc :vote/market market')
                         language' (assoc :vote/language language')
                         feedback' (assoc :vote/feedback feedback'))] nil)]
                  {:ok true})))))

;; ---------------------------------------------------------------------------
;; In-app feedback — unlike the anonymous landing-page vote above, this is for
;; a logged-in user leaving free-text feedback from anywhere inside the app
;; (not one widget per section — a single persistent entry point in the top
;; bar tags the section the user was on when they opened it). Explicit
;; organization-id/account-id/account-email/section fields are stamped on the
;; entity itself — not relying only on with-audit-meta's tx-meta stamp — so a
;; superadmin feedback inbox can list/filter without joining through the
;; audit log, consistent with how property-tax-config stores organization-id
;; directly. Deliberately absent from features/command->feature (a
;; cross-cutting capability, not a gated section) and from
;; trial-gated-commands (a paused trial must not block giving feedback).
;; ---------------------------------------------------------------------------

(defn- normalize-app-feedback [f]
  {:id            (:db/id f)
   :org-id        (:app-feedback/organization-id f)
   :account-id    (:app-feedback/account-id f)
   :account-email (:app-feedback/account-email f)
   :section       (:app-feedback/section f)
   :message       (:app-feedback/message f)
   :category      (:app-feedback/category f)
   :created-at    (:app-feedback/created-at f)})

(defn- handle-create-app-feedback! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [message section category]} data
            trimmed-message (some-> message str/trim)]
        (if (str/blank? trimmed-message)
          {:error :missing-message}
          (let [message'  (if (> (count trimmed-message) 4000)
                             (subs trimmed-message 0 4000)
                             trimmed-message)
                section'  (or (some-> section str/trim not-empty) "unknown")
                category' (when (contains? #{"bug" "idea" "praise" "other"} category) category)]
            (js-await [_ ((:transact! storage)
                          [(cond-> {:db/type                      "app-feedback"
                                    :app-feedback/organization-id org-id
                                    :app-feedback/account-id      (:user-id user)
                                    :app-feedback/account-email   (:email user)
                                    :app-feedback/section         section'
                                    :app-feedback/message         message'
                                    :app-feedback/created-at      (.now js/Date)}
                             category' (assoc :app-feedback/category category'))] nil)]
                      {:ok true})))))))

(defn- handle-admin-list-app-feedback! [storage user]
  (admin-guard user
    (fn []
      (js-await [eids     ((:find-by-type storage) "app-feedback")
                 items     (pull-many+ storage eids '[*])
                 org-eids  ((:find-by-type storage) "organization")
                 orgs      (pull-many+ storage org-eids '[*])]
                (let [org-id->name (into {} (map (fn [o] [(:db/id o) (:organization/name o)]) orgs))
                      normalized   (->> items
                                        (mapv (fn [f] (assoc (normalize-app-feedback f)
                                                             :org-name (get org-id->name (:app-feedback/organization-id f)))))
                                        (sort-by :created-at) reverse vec)]
                  {:feedback normalized})))))

;; ---------------------------------------------------------------------------
;; Property Tax Config handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-property-tax-configs! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids    ((:find-by-attr storage) :property-tax-config/organization-id org-id)
                 configs (pull-many+ storage eids '[*])]
                {:property-tax-configs configs}))))

(defn- handle-upsert-property-tax-config! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id land-value building-value afa-rate afa-start-date]} data]
        (js-await [eids ((:q storage) {:where [['?e :property-tax-config/property-id     property-id]
                                               ['?e :property-tax-config/organization-id org-id]]})]
                  (let [eid (or (first eids) (str (random-uuid)))]
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id                               eid
                                          :db/type                             "property-tax-config"
                                          :property-tax-config/organization-id org-id
                                          :property-tax-config/property-id     property-id
                                          :property-tax-config/land-value      land-value
                                          :property-tax-config/building-value  building-value
                                          :property-tax-config/afa-rate        afa-rate}
                                   afa-start-date (assoc :property-tax-config/afa-start-date afa-start-date))] nil)]
                              {:tx-id tx-id})))))))

;; ---------------------------------------------------------------------------
;; Property Controlling — current-month liquidity dashboard per property.
;; Deliberately separate from `cost` (annual-only, feeds the yearly
;; Nebenkostenabrechnung): this reflects CURRENT status, not a
;; recalculation from past-year data. Not market-restricted — see
;; app.controller.features/canonical-features "section-controlling".
;; ---------------------------------------------------------------------------

(defn- normalize-recurring-expense [re]
  {:id              (:db/id re)
   :property-id     (:property-recurring-expense/property-id re)
   :label           (:property-recurring-expense/label re)
   :category        (:property-recurring-expense/category re)
   :expected-amount (:property-recurring-expense/expected-amount re)
   :active          (boolean (:property-recurring-expense/active re))})

(defn- normalize-cashflow-entry [e]
  {:id                   (:db/id e)
   :property-id          (:property-cashflow-entry/property-id e)
   :type                 (:property-cashflow-entry/type e)
   :category             (:property-cashflow-entry/category e)
   :label                (:property-cashflow-entry/label e)
   :amount               (:property-cashflow-entry/amount e)
   :year                 (:property-cashflow-entry/year e)
   :month                (:property-cashflow-entry/month e)
   :recurring-expense-id (some-> (:property-cashflow-entry/recurring-expense-id e) str)
   :notes                (:property-cashflow-entry/notes e)})

(defn- handle-get-property-recurring-expenses! [storage data user]
  (with-org user
    (fn [org-id]
      (let [property-id (:property-id data)]
        (js-await [eids    ((:q storage) {:where (cond-> [['?e :property-recurring-expense/organization-id org-id]]
                                                   property-id (conj ['?e :property-recurring-expense/property-id property-id]))})
                   configs (pull-many+ storage (vec eids) '[*])]
                  {:property-recurring-expenses (mapv normalize-recurring-expense configs)})))))

(defn- handle-create-property-recurring-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id label category expected-amount]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                                    "property-recurring-expense"
                              :property-recurring-expense/organization-id org-id
                              :property-recurring-expense/property-id     property-id
                              :property-recurring-expense/label           label
                              :property-recurring-expense/category        category
                              :property-recurring-expense/active          true
                              :property-recurring-expense/created-at      (.now js/Date)}
                       expected-amount (assoc :property-recurring-expense/expected-amount expected-amount))] nil)]
                  {:tx-id tx-id :id (first entity-ids)})))))

(defn- handle-update-property-recurring-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-recurring-expense/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:label data))           (assoc :property-recurring-expense/label (:label data))
                                   (some? (:category data))        (assoc :property-recurring-expense/category (:category data))
                                   (some? (:expected-amount data)) (assoc :property-recurring-expense/expected-amount (:expected-amount data))
                                   (contains? data :active)        (assoc :property-recurring-expense/active (boolean (:active data))))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-property-recurring-expense! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-recurring-expense/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

(defn- handle-get-property-cashflow-entries! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year]} data]
        (js-await [eids    ((:q storage) {:where (cond-> [['?e :property-cashflow-entry/organization-id org-id]]
                                                   property-id (conj ['?e :property-cashflow-entry/property-id property-id])
                                                   year        (conj ['?e :property-cashflow-entry/year year]))})
                   entries (pull-many+ storage (vec eids) '[*])]
                  {:property-cashflow-entries (mapv normalize-cashflow-entry entries)})))))

(defn- handle-create-property-cashflow-entry! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id type category label amount year month recurring-expense-id notes]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                                 "property-cashflow-entry"
                              :property-cashflow-entry/organization-id org-id
                              :property-cashflow-entry/property-id     property-id
                              :property-cashflow-entry/type            type
                              :property-cashflow-entry/category        category
                              :property-cashflow-entry/amount          amount
                              :property-cashflow-entry/year            year
                              :property-cashflow-entry/month           month
                              :property-cashflow-entry/created-at      (.now js/Date)}
                       label                 (assoc :property-cashflow-entry/label label)
                       recurring-expense-id  (assoc :property-cashflow-entry/recurring-expense-id recurring-expense-id)
                       notes                 (assoc :property-cashflow-entry/notes notes))] nil)]
                  {:tx-id tx-id :id (first entity-ids)})))))

(defn- handle-delete-property-cashflow-entry! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-cashflow-entry/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))


;; ---------------------------------------------------------------------------
;; Property Loan handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-property-loans! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids  ((:find-by-attr storage) :property-loan/organization-id org-id)
                 loans (pull-many+ storage eids '[*])]
                {:property-loans loans}))))

(defn- handle-create-property-loan! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year lender-name annual-interest notes]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                      "property-loan"
                              :property-loan/organization-id org-id
                              :property-loan/property-id    property-id
                              :property-loan/year           year
                              :property-loan/annual-interest annual-interest}
                       lender-name (assoc :property-loan/lender-name lender-name)
                       notes       (assoc :property-loan/notes notes))] nil)]
                  {:tx-id tx-id :loan-id (first entity-ids)})))))

(defn- handle-update-property-loan! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-loan/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:year data))             (assoc :property-loan/year             (:year data))
                                   (some? (:annual-interest data))  (assoc :property-loan/annual-interest  (:annual-interest data))
                                   (some? (:lender-name data))      (assoc :property-loan/lender-name      (:lender-name data))
                                   (some? (:notes data))            (assoc :property-loan/notes            (:notes data)))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-property-loan! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-loan/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Property Maintenance (Erhaltungsaufwand) handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-property-maintenances! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids         ((:find-by-attr storage) :property-maintenance/organization-id org-id)
                 maintenances (pull-many+ storage eids '[*])]
                {:property-maintenances maintenances}))))

(defn- handle-create-property-maintenance! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [property-id year description amount spread-years]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type                              "property-maintenance"
                              :property-maintenance/organization-id org-id
                              :property-maintenance/property-id     property-id
                              :property-maintenance/year            year
                              :property-maintenance/amount          amount
                              :property-maintenance/spread-years    (or spread-years 1)}
                       description (assoc :property-maintenance/description description))] nil)]
                  {:tx-id tx-id :maintenance-id (first entity-ids)})))))

(defn- handle-update-property-maintenance! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-maintenance/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:year data))         (assoc :property-maintenance/year         (:year data))
                                   (some? (:amount data))       (assoc :property-maintenance/amount       (:amount data))
                                   (some? (:spread-years data)) (assoc :property-maintenance/spread-years (:spread-years data))
                                   (some? (:description data))  (assoc :property-maintenance/description  (:description data)))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-property-maintenance! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:property-maintenance/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Date-range helpers
;; ---------------------------------------------------------------------------

(defn- dates-overlap? [new-start new-end existing-start existing-end]
  (let [new-end-inf?      (or (nil? new-end) (= "" new-end))
        existing-end-inf? (or (nil? existing-end) (= "" existing-end))
        eff-es (if (or (nil? existing-start) (= "" existing-start)) "0000-01-01" existing-start)]
    (cond
      (and new-end-inf? existing-end-inf?) true
      new-end-inf?      (not (pos? (compare new-start (or existing-end ""))))
      existing-end-inf? (not (pos? (compare eff-es (or new-end ""))))
      :else             (and (not (pos? (compare new-start (or existing-end ""))))
                             (not (pos? (compare eff-es (or new-end ""))))))))

;; ---------------------------------------------------------------------------
;; Org user management handlers
;; ---------------------------------------------------------------------------

(defn- org-admin-guard
  "Guards a handler that requires the authenticated user to be an org admin (role=admin)."
  [user f]
  (if (= "admin" (:role user))
    (with-org user f)
    {:error :forbidden}))

(defn- handle-list-org-users! [storage user]
  (org-admin-guard user
    (fn [org-id]
      (js-await [membership-eids ((:find-by-attr storage) :membership/organization-id org-id)
                 memberships     (pull-many+ storage membership-eids '[*])]
                (if (empty? memberships)
                  {:users []}
                  (let [account-eids (mapv :membership/account-id memberships)]
                    (js-await [accounts (pull-many+ storage account-eids '[*])]
                              (let [accounts-by-id (into {} (map (fn [a] [(:db/id a) a]) accounts))]
                                {:users (mapv (fn [m]
                                               (let [a (get accounts-by-id (:membership/account-id m))]
                                                 {:id            (:membership/account-id m)
                                                  :membership-id (:db/id m)
                                                  :email         (:account/email a)
                                                  :name          (:account/name a)
                                                  :role          (:membership/role m)
                                                  :sections      (:membership/sections m)}))
                                             memberships)}))))))))

(defn- handle-create-org-user! [storage data user env]
  (org-admin-guard user
    (fn [org-id]
      (let [{:keys [name password sections]} data
            email   (normalize-email (:email data))
            invalid (new-login-error email password env)]
        (js-await [existing (when-not invalid (fetch-account-by-login storage (:email data)))]
                  (cond
                    (= :user-already-exists (:error invalid)) {:error :email-taken}
                    invalid                                   invalid
                    existing                                  {:error :email-taken}
                    :else
                    (js-await [hashed                    (passwords/hash+ password)
                               {account-eids :entity-ids} ((:transact! storage)
                                                             [{:db/type          "account"
                                                               :account/email    email
                                                               :account/name     name
                                                               :account/password hashed
                                                               :account/verified true
                                                               :account/plan     nil}] nil)
                               _                          ((:transact! storage)
                                                           [(cond-> {:db/type                    "membership"
                                                                     :membership/account-id      (first account-eids)
                                                                     :membership/organization-id org-id
                                                                     :membership/role            "member"}
                                                              (some? sections) (assoc :membership/sections (str/join "," sections)))] nil)]
                             {:ok true :account-id (first account-eids)})))))))

(defn- handle-update-org-user-sections! [storage data user]
  (org-admin-guard user
    (fn [org-id]
      (let [{:keys [membership-id sections]} data]
        (js-await [membership ((:pull storage) membership-id '[*])]
                  (if (not= org-id (:membership/organization-id membership))
                    {:error :forbidden}
                    (js-await [_ ((:transact! storage)
                                  [{:db/id               membership-id
                                    :membership/sections (str/join "," sections)}] nil)]
                              {:ok true})))))))

(defn- handle-get-audit-log! [storage data user]
  (org-admin-guard user
    (fn [org-id]
      (js-await [transactions ((:recent-transactions storage)
                                {:org-id       org-id
                                 :limit        (or (:limit data) 50)
                                 :before-tx-id (:before-tx-id data)})]
                {:transactions transactions}))))

(defn- handle-delete-org-user! [storage data user]
  (org-admin-guard user
    (fn [org-id]
      (let [{:keys [membership-id]} data]
        (js-await [membership ((:pull storage) membership-id '[*])]
                  (let [account-id (:membership/account-id membership)]
                    (cond
                      (not= org-id (:membership/organization-id membership))
                      {:error :forbidden}

                      (= account-id (:user-id user))
                      {:error :cannot-delete-self}

                      :else
                      (js-await [_ ((:excise! storage) membership-id nil)
                                 _ ((:excise! storage) account-id nil)]
                                {:ok true}))))))))

;; ---------------------------------------------------------------------------
;; Trial handlers
;; ---------------------------------------------------------------------------

(defn- handle-pause-trial! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [org ((:pull storage) org-id '[*])]
                (let [trial (compute-trial org)]
                  (if (= "active" (:status trial))
                    (let [now        (.now js/Date)
                          history    (try (js/JSON.parse (or (:organization/trial-history org) "[]"))
                                          (catch :default _ #js []))
                          new-hist   (.stringify js/JSON (.concat history #js [#js {:type "pause" :ts now}]))
                          elapsed-ms (or (:organization/trial-elapsed-ms org) 0)
                          resumed-at (:organization/trial-resumed-at org)
                          new-elapsed (+ elapsed-ms (if (and (number? resumed-at) (pos? resumed-at))
                                                      (max 0 (- now resumed-at)) 0))]
                      (js-await [_ ((:transact! storage)
                                    [{:db/id                         org-id
                                      :organization/trial-paused     true
                                      :organization/trial-elapsed-ms new-elapsed
                                      :organization/trial-history    new-hist}] nil)]
                                (let [updated-org (assoc org
                                                         :organization/trial-paused true
                                                         :organization/trial-elapsed-ms new-elapsed)]
                                  {:ok true :trial (compute-trial updated-org)})))
                    {:error :trial-not-active}))))))

(defn- handle-resume-trial! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [org ((:pull storage) org-id '[*])]
                (let [trial (compute-trial org)]
                  (if (= "paused" (:status trial))
                    (let [now      (.now js/Date)
                          history  (try (js/JSON.parse (or (:organization/trial-history org) "[]"))
                                        (catch :default _ #js []))
                          new-hist (.stringify js/JSON (.concat history #js [#js {:type "resume" :ts now}]))]
                      (js-await [_ ((:transact! storage)
                                    [{:db/id                         org-id
                                      :organization/trial-paused     false
                                      :organization/trial-resumed-at now
                                      :organization/trial-history    new-hist}] nil)]
                                (let [updated-org (assoc org
                                                         :organization/trial-paused false
                                                         :organization/trial-resumed-at now)]
                                  {:ok true :trial (compute-trial updated-org)})))
                    {:error :trial-not-paused}))))))

;; ---------------------------------------------------------------------------
;; Inbound email mailbox handlers
;; ---------------------------------------------------------------------------
;; The email content itself never touches this EAV store — it's kept in a
;; Durable Object (bases/worker only, see app.worker.email), keyed by the
;; org's mailbox-id. This component only owns resolving that id.

(defn- handle-get-org-mailbox! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [org ((:pull storage) org-id '[*])]
                (if-let [mailbox-id (:organization/mailbox-id org)]
                  {:mailbox-id mailbox-id}
                  (let [mailbox-id (generate-mailbox-id)]
                    (js-await [_ ((:transact! storage)
                                  [{:db/id org-id :organization/mailbox-id mailbox-id}] nil)]
                              {:mailbox-id mailbox-id})))))))

(defn- handle-find-org-by-mailbox-id!
  "Internal lookup used only by the Worker's Email Routing entry point
  (app.worker.email/handle-inbound!) — never reachable over HTTP, so it takes
  no `user` and does no auth guard."
  [storage data]
  (js-await [org-eids ((:find-by-attr storage) :organization/mailbox-id (:mailbox-id data))]
            (if-let [org-id (first org-eids)]
              {:org-id org-id}
              {:error :not-found})))

;; ---------------------------------------------------------------------------
;; Lead handlers (super-admin CRM + Cloudflare Email Routing for lead replies)
;; ---------------------------------------------------------------------------
;; Each lead gets a random :lead/unique-id, the same shape as an org's
;; mailbox-id, used as the local part of the Reply-To address on the outbound
;; outreach email (<unique-id>@busqandote.com). A reply routes through
;; app.worker.email/handle-inbound!, which tries an org mailbox-id first and
;; falls back to handle-find-lead-by-unique-id! below — the email content and
;; any attachments stay off this EAV store (Durable Object + R2), same as org
;; inbound mail; this component only owns the lead record and resolving its id.

(defn- normalize-lead [lead]
  (when lead
    {:id              (:db/id lead)
     :name            (:lead/name lead)
     :email           (:lead/email lead)
     :phone           (:lead/phone lead)
     :company         (:lead/company lead)
     :notes           (:lead/notes lead)
     :unique-id       (:lead/unique-id lead)
     :status          (or (:lead/status lead) "new")
     :created-at      (:lead/created-at lead)
     :last-emailed-at (:lead/last-emailed-at lead)
     :account-id      (:lead/account-id lead)}))

(defn- handle-admin-list-leads! [storage user]
  (admin-guard user
    (fn []
      (js-await [eids  ((:find-by-type storage) "lead")
                 leads (pull-many+ storage eids '[*])]
                {:leads (->> leads
                             (remove #(= "deleted" (:lead/status %)))
                             (mapv normalize-lead))}))))

(defn- handle-admin-list-satisfaction-votes! [storage user]
  (admin-guard user
    (fn []
      (js-await [eids  ((:find-by-type storage) "satisfaction-vote")
                 votes (pull-many+ storage eids '[*])]
                (let [normalized  (->> votes (mapv normalize-satisfaction-vote)
                                       (sort-by :created-at) reverse vec)
                      total       (count normalized)
                      satisfied-n (count (filter :satisfied normalized))
                      by-market   (->> normalized
                                        (group-by #(or (:market %) "unknown"))
                                        (map (fn [[k vs]] [k {:total (count vs)
                                                              :satisfied (count (filter :satisfied vs))}]))
                                        (into {}))]
                  {:votes   normalized
                   :summary {:total              total
                             :satisfied          satisfied-n
                             :satisfaction-rate  (when (pos? total) (/ satisfied-n total))
                             :with-feedback      (count (filter :feedback normalized))
                             :by-market          by-market}})))))

(defn- handle-admin-get-lead! [storage data user]
  (admin-guard user
    (fn []
      (js-await [lead ((:pull storage) (:id data) '[*])]
                (if lead
                  {:lead (normalize-lead lead)}
                  {:error :not-found})))))

(defn- handle-admin-create-lead! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [name email phone company notes]} data]
        (if (str/blank? (some-> name str/trim))
          {:error :invalid-name}
          (js-await [{:keys [entity-ids]}
                     ((:transact! storage)
                      [{:db/type         "lead"
                        :lead/name       (str/trim name)
                        :lead/email      (some-> email str/trim)
                        :lead/phone      phone
                        :lead/company    company
                        :lead/notes      notes
                        :lead/unique-id  (generate-mailbox-id)
                        :lead/status     "new"
                        :lead/created-at (.now js/Date)}] nil)]
                    (js-await [lead ((:pull storage) (first entity-ids) '[*])]
                              {:lead (normalize-lead lead)})))))))

(defn- handle-admin-update-lead! [storage data user]
  (admin-guard user
    (fn []
      (js-await [_ ((:transact! storage)
                    [(cond-> {:db/id (:id data)}
                       (some? (:name data))    (assoc :lead/name    (:name data))
                       (some? (:email data))   (assoc :lead/email   (:email data))
                       (some? (:phone data))   (assoc :lead/phone   (:phone data))
                       (some? (:company data)) (assoc :lead/company (:company data))
                       (some? (:notes data))   (assoc :lead/notes   (:notes data))
                       (some? (:status data))  (assoc :lead/status  (:status data)))] nil)]
                {:ok true}))))

(defn- handle-admin-delete-lead! [storage data user]
  ;; Soft delete, consistent with the EAV store's append-only history model —
  ;; see handle-admin-list-leads! filtering these out.
  (admin-guard user
    (fn []
      (js-await [_ ((:transact! storage) [{:db/id (:id data) :lead/status "deleted"}] nil)]
                {:ok true}))))

(defn- resend-send+ [env {:keys [to subject html text reply-to from]}]
  (-> (js/fetch "https://api.resend.com/emails"
                (clj->js {:method  "POST"
                          :headers {"Authorization" (str "Bearer " (aget env "RESEND_API_KEY"))
                                    "Content-Type"  "application/json"}
                          :body    (js/JSON.stringify
                                    (clj->js (cond-> {:from    from
                                                      :to      [to]
                                                      :subject subject}
                                               html     (assoc :html html)
                                               text     (assoc :text text)
                                               reply-to (assoc :reply_to reply-to))))}))
      (.then (fn [^js resp]
               (if (.-ok resp)
                 {:ok true}
                 (-> (.json resp)
                     (.then (fn [^js body] {:error (or (.-message body) "Resend error")}))))))))

(defn- handle-admin-send-lead-email! [storage data user env]
  (admin-guard user
    (fn []
      (let [{:keys [id subject message]} data]
        (js-await [lead ((:pull storage) id '[*])]
                  (if-not lead
                    {:error :not-found}
                    (js-await [result (resend-send+ env {:to       (:lead/email lead)
                                                          :subject  subject
                                                          :text     message
                                                          :reply-to (str (:lead/unique-id lead) "@busqandote.com")
                                                          :from     "Busqandote <leads@busqandote.com>"})]
                              (if (:error result)
                                result
                                (js-await [_ ((:transact! storage)
                                              [{:db/id id :lead/status "contacted" :lead/last-emailed-at (.now js/Date)}] nil)]
                                          {:ok true})))))))))

(defn- handle-find-lead-by-unique-id!
  "Internal lookup used only by the Worker's Email Routing entry point
  (app.worker.email/handle-inbound!) when a reply's recipient isn't a known
  org mailbox-id — never reachable over HTTP, so it takes no `user` and does
  no auth guard."
  [storage data]
  (js-await [lead-eids ((:find-by-attr storage) :lead/unique-id (:unique-id data))]
            (if-let [lead-id (first lead-eids)]
              {:lead-id lead-id}
              {:error :not-found})))

(defn- handle-link-lead-to-account! [storage data user]
  (if-let [account-id (:account-id user)]
    (js-await [lead-eids ((:find-by-attr storage) :lead/unique-id (:unique-id data))]
              (if-let [lead-id (first lead-eids)]
                (js-await [_ ((:transact! storage)
                              [{:db/id lead-id :lead/account-id account-id :lead/status "linked"}] nil)]
                          {:ok true})
                {:error :not-found}))
    {:error :unauthorized}))

;; ---------------------------------------------------------------------------
;; Admin handlers
;; ---------------------------------------------------------------------------

(defn- admin-guard [user f]
  (if (:superadmin user)
    (f)
    {:error :forbidden}))

(defn- handle-admin-pause-trial! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email]} data]
        (js-await [account-eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first account-eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if membership
                                (let [org-id (:membership/organization-id membership)]
                                  (handle-pause-trial! storage {:org-id org-id}))
                                {:error :not-found}))
                    {:error :not-found}))))))

(defn- handle-admin-resume-trial! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email]} data]
        (js-await [account-eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first account-eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if membership
                                (let [org-id (:membership/organization-id membership)]
                                  (handle-resume-trial! storage {:org-id org-id}))
                                {:error :not-found}))
                    {:error :not-found}))))))

(defn- handle-admin-extend-trial! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email extra-days]} data
            extra-ms (* (or extra-days 0) 86400000)]
        (if (<= extra-ms 0)
          {:error :invalid-days}
          (js-await [account-eids ((:find-by-attr storage) :account/email email)]
                    (if-let [account-eid (first account-eids)]
                      (js-await [membership (fetch-membership storage account-eid)]
                                (if membership
                                  (let [org-id (:membership/organization-id membership)]
                                    (js-await [org ((:pull storage) org-id '[*])]
                                              (let [current-elapsed (or (:organization/trial-elapsed-ms org) 0)
                                                    new-elapsed     (max 0 (- current-elapsed extra-ms))
                                                    now             (.now js/Date)
                                                    history         (try (js->clj (js/JSON.parse (or (:organization/trial-history org) "[]")) :keywordize-keys false)
                                                                         (catch :default _ []))
                                                    new-hist        (.stringify js/JSON (clj->js (conj history {:type "extend" :ts now :days extra-days})))]
                                                (js-await [_ ((:transact! storage)
                                                              [{:db/id                         org-id
                                                                :organization/trial-elapsed-ms new-elapsed
                                                                :organization/trial-history    new-hist}] nil)]
                                                          (let [updated-org (assoc org
                                                                                   :organization/trial-elapsed-ms new-elapsed
                                                                                   :organization/trial-history    new-hist)]
                                                            {:ok true :trial (compute-trial updated-org)})))))
                                  {:error :not-found}))
                      {:error :not-found})))))))


(defn- handle-admin-list-users! [storage user]
  (admin-guard user
    (fn []
      (js-await [account-eids ((:find-by-type storage) "account")
                 accounts     (pull-many+ storage account-eids '[*])
                 mem-eids     ((:find-by-type storage) "membership")
                 memberships  (pull-many+ storage mem-eids '[*])]
                (let [acct->org-id (into {} (map (fn [m] [(:membership/account-id m) (:membership/organization-id m)]) memberships))
                      org-ids      (vec (distinct (remove nil? (vals acct->org-id))))]
                  (js-await [orgs (pull-many+ storage org-ids '[*])]
                            (let [org-id->org  (into {} (map (fn [o] [(:db/id o) o]) orgs))
                                  org-id->plan (into {} (map (fn [o] [(:db/id o) (:organization/plan o)]) orgs))]
                              {:users (mapv (fn [a]
                                             (let [org-id (get acct->org-id (:db/id a))
                                                   org    (get org-id->org org-id)]
                                               {:id              (:db/id a)
                                                :email           (:account/email a)
                                                :name            (:account/name a)
                                                :plan            (get org-id->plan org-id)
                                                :trial           (when org (compute-trial org))
                                                :demo            (boolean (:organization/demo? org))
                                                :management-type (or (:organization/management-type org) "mietverwaltung")}))
                                           accounts)})))))))

(defn- handle-admin-set-plan! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email tier]} data]
        (js-await [eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if membership
                                (js-await [_ ((:transact! storage)
                                              [{:db/id             (:membership/organization-id membership)
                                                :organization/plan tier}] nil)]
                                          {:ok true :email email :plan tier})
                                {:error :not-found}))
                    {:error :not-found}))))))

(defn- handle-admin-set-org-demo! [storage data user]
  ;; Demo/sales-trial/internal-QA orgs — flagging one here means its HMRC
  ;; integration always targets HMRC's sandbox regardless of deployment
  ;; environment, so a demo never touches a real taxpayer's data even once
  ;; this app is live in production. See app.worker.hmrc/resolve-environment.
  (admin-guard user
    (fn []
      (let [{:keys [email demo]} data]
        (js-await [eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if membership
                                (js-await [_ ((:transact! storage)
                                              [{:db/id                 (:membership/organization-id membership)
                                                :organization/demo?    (boolean demo)}] nil)]
                                          {:ok true :email email :demo (boolean demo)})
                                {:error :not-found}))
                    {:error :not-found}))))))

(defn- handle-admin-set-password! [storage data user env]
  (admin-guard user
    (fn []
      (let [{:keys [email password]} data]
        (cond
          (< (count password) passwords/min-length)
          {:error :password-too-short}

          :else
          (js-await [eids ((:find-by-attr storage) :account/email email)]
                    (if-let [account-eid (first eids)]
                      (js-await [hashed (passwords/hash+ password)
                                 ;; Ends the account's sessions, see app.worker.session.
                                 _      ((:transact! storage)
                                         [{:db/id                       account-eid
                                           :account/password            hashed
                                           :account/password-changed-at (.now js/Date)}] nil)]
                                {:ok true :email email})
                      {:error :not-found})))))))

(defn- handle-admin-create-question! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [text order market]} data]
        (js-await [{:keys [tx-id entity-ids]}
                   ((:transact! storage)
                    [(cond-> {:db/type         "survey-question"
                              :question/text   text
                              :question/order  (or order 0)}
                       ;; Absent/nil market = shown to every market (see
                       ;; handle-get-survey-questions!'s filter).
                       (seq market) (assoc :question/market market))] nil)]
                  {:tx-id tx-id :question-id (first entity-ids)})))))

(defn- handle-admin-update-question! [storage data user]
  (admin-guard user
    (fn []
      (let [eid (:id data)]
        (js-await [_ ((:transact! storage)
                      [(cond-> {:db/id eid}
                         (:text data)  (assoc :question/text  (:text data))
                         (:order data) (assoc :question/order (:order data))
                         ;; "" clears it back to "shown to every market".
                         (contains? data :market) (assoc :question/market (not-empty (:market data))))] nil)]
                  {:ok true})))))

(defn- handle-admin-delete-question! [storage data user]
  (admin-guard user
    (fn []
      (js-await [_ ((:excise! storage) (:id data) nil)]
                {:ok true}))))

;; ---------------------------------------------------------------------------
;; Feature flags — global catalog + per-organization overrides
;; ---------------------------------------------------------------------------

(defn- ensure-features-seeded!
  "Idempotently inserts any canonical features not yet present in the catalog.
  Writes only when something is missing (normally just the very first call)."
  [storage]
  (js-await [eids     ((:find-by-type storage) "feature")
             existing (pull-many+ storage eids '[:feature/key])]
            (let [have    (set (map :feature/key existing))
                  missing (remove #(have (:key %)) features/canonical-features)
                  now     (.now js/Date)]
              (if (empty? missing)
                (js/Promise.resolve nil)
                ((:transact! storage)
                 (mapv (fn [f]
                         {:db/type             "feature"
                          :feature/key         (:key f)
                          :feature/name        (:name f)
                          :feature/description (:description f)
                          :feature/category    (:category f)
                          ;; canonical-features entries default to on unless
                          ;; the entry itself opts out (e.g. fire-architecture)
                          :feature/default-on  (if (contains? f :default-on) (boolean (:default-on f)) true)
                          :feature/enabled     true
                          :feature/created-at  now})
                       missing) nil)))))

(defn- all-features [storage]
  (js-await [eids ((:find-by-type storage) "feature")
             fs   (pull-many+ storage eids '[*])]
            (vec (sort-by (juxt :feature/category :feature/name) fs))))

(defn- org-feature-overrides [storage org-id]
  (js-await [eids ((:find-by-attr storage) :feature-override/organization-id org-id)
             ovs  (pull-many+ storage eids '[*])]
            (vec ovs)))

(defn- handle-admin-list-features! [storage user]
  (admin-guard user
    (fn []
      (js-await [_  (ensure-features-seeded! storage)
                 fs (all-features storage)]
                {:features fs}))))

(defn- handle-admin-create-feature! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [key name description category default-on]} data
            fkey (some-> key str str/trim)]
        (if (str/blank? fkey)
          {:error :invalid-key}
          (js-await [existing ((:find-by-attr storage) :feature/key fkey)]
                    (if (seq existing)
                      {:error :duplicate-key}
                      (js-await [{:keys [tx-id entity-ids]}
                                 ((:transact! storage)
                                  [{:db/type             "feature"
                                    :feature/key         fkey
                                    :feature/name        (or name fkey)
                                    :feature/description (or description "")
                                    :feature/category    (or category "module")
                                    :feature/default-on  (if (some? default-on) (boolean default-on) true)
                                    :feature/enabled     true
                                    :feature/created-at  (.now js/Date)}] nil)]
                                {:tx-id tx-id :feature-id (first entity-ids)}))))))))

(defn- handle-admin-update-feature! [storage data user]
  (admin-guard user
    (fn []
      (js-await [_ ((:transact! storage)
                    [(cond-> {:db/id (:id data)}
                       (some? (:name data))        (assoc :feature/name        (:name data))
                       (some? (:description data)) (assoc :feature/description (:description data))
                       (some? (:category data))    (assoc :feature/category    (:category data))
                       (some? (:default-on data))  (assoc :feature/default-on  (boolean (:default-on data)))
                       (some? (:enabled data))     (assoc :feature/enabled     (boolean (:enabled data))))] nil)]
                {:ok true}))))

(defn- handle-admin-delete-feature! [storage data user]
  (admin-guard user
    (fn []
      (js-await [_ ((:excise! storage) (:id data) nil)]
                {:ok true}))))

(defn- handle-admin-list-org-features! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email]} data]
        (js-await [account-eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first account-eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if-not membership
                                {:error :not-found}
                                (let [org-id (:membership/organization-id membership)]
                                  (js-await [_   (ensure-features-seeded! storage)
                                             fs  (all-features storage)
                                             ovs (org-feature-overrides storage org-id)]
                                            (let [ov-by-key (into {} (map (fn [o] [(:feature-override/feature-key o) o]) ovs))]
                                              {:email    email
                                               :org-id   org-id
                                               :features (mapv (fn [f]
                                                                 (let [ov (get ov-by-key (:feature/key f))]
                                                                   {:key         (:feature/key f)
                                                                    :name        (:feature/name f)
                                                                    :description (:feature/description f)
                                                                    :category    (:feature/category f)
                                                                    :default-on  (:feature/default-on f)
                                                                    :enabled     (:feature/enabled f)
                                                                    :override    (when ov (:feature-override/enabled ov))
                                                                    :effective   (features/feature-effective? f ov)}))
                                                               fs)})))))
                    {:error :not-found}))))))

(defn- handle-admin-set-org-feature! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email feature-key enabled]} data]
        (js-await [account-eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first account-eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if-not membership
                                {:error :not-found}
                                (let [org-id (:membership/organization-id membership)]
                                  (js-await [eids ((:q storage) {:where [['?e :feature-override/organization-id org-id]
                                                                         ['?e :feature-override/feature-key      feature-key]]})]
                                            (let [existing-eid (first eids)]
                                              (if (nil? enabled)
                                                (if existing-eid
                                                  (js-await [_ ((:excise! storage) existing-eid nil)] {:ok true})
                                                  {:ok true})
                                                (js-await [_ ((:transact! storage)
                                                              [(cond-> {:db/type                          "feature-override"
                                                                        :feature-override/organization-id org-id
                                                                        :feature-override/feature-key     feature-key
                                                                        :feature-override/enabled         (boolean enabled)}
                                                                 existing-eid (assoc :db/id existing-eid))] nil)]
                                                          {:ok true})))))))
                    {:error :not-found}))))))

(defn- handle-get-org-features! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [_   (ensure-features-seeded! storage)
                 fs  (all-features storage)
                 ovs (org-feature-overrides storage org-id)]
                {:features (features/resolve-enabled fs ovs (:market user))}))))

(defn- handle-admin-set-management-type!
  "Superadmin-only: sets an org's Hausverwaltung type — \"mietverwaltung\"
  (the existing rental-management default) or \"weg-verwaltung\" (German
  condominium-association management; see FIRE.md's WEG section for the
  domain rules this module follows). One admin action, two effects: it also
  grants/clears the org's \"section-weg\" feature-override by delegating to
  handle-admin-set-org-feature! — reusing its upsert/clear logic instead of
  duplicating it keeps this from ever drifting out of step with how every
  other org-scoped feature toggle behaves. Switching to weg-verwaltung grants
  section-weg; switching back to mietverwaltung clears the override entirely
  (not just sets it false), reverting section-weg to its catalog default of
  off, the same semantics admin-set-user-feature's `enabled nil` already has."
  [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email management-type]} data
            weg?    (= management-type "weg-verwaltung")
            mgmt    (if weg? "weg-verwaltung" "mietverwaltung")]
        (js-await [eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first eids)]
                    (js-await [membership (fetch-membership storage account-eid)]
                              (if membership
                                (js-await [_ ((:transact! storage)
                                              [{:db/id                        (:membership/organization-id membership)
                                                :organization/management-type mgmt}] nil)
                                           _ (handle-admin-set-org-feature! storage
                                                                            {:email       email
                                                                             :feature-key "section-weg"
                                                                             :enabled     (when weg? true)}
                                                                            user)]
                                          {:ok true :email email :management-type mgmt})
                                {:error :not-found}))
                    {:error :not-found}))))))

(defn- handle-get-public-features!
  "Public, unauthenticated: features effective for visitors (used pre-login,
  e.g. to decide landing page vs. login-first). Read-only — deliberately does
  NOT seed, so the public endpoint never writes."
  [storage]
  (js-await [fs (all-features storage)]
            {:features (features/resolve-public fs)}))

;; ---------------------------------------------------------------------------
;; FIRE architecture — per-user feature gate ("fire-architecture"), off by
;; default in production, enabled per individual user (not per org) so the
;; whole feature can be deployed without affecting anyone else. See
;; app.controller.features/user-feature-effective?.
;; ---------------------------------------------------------------------------

(defn- user-feature-overrides [storage user-id]
  (js-await [eids ((:find-by-attr storage) :feature-user-override/user-id user-id)
             ovs  (pull-many+ storage eids '[*])]
            (vec ovs)))

(defn- fire-feature-blocked? [storage user-id]
  (js-await [feature-eids ((:find-by-attr storage) :feature/key "fire-architecture")]
            (if-let [feid (first feature-eids)]
              (js-await [feature ((:pull storage) feid '[*])
                         ov-eids ((:q storage) {:where [['?e :feature-user-override/user-id      user-id]
                                                        ['?e :feature-user-override/feature-key "fire-architecture"]]})]
                        (if-let [oeid (first ov-eids)]
                          (js-await [override ((:pull storage) oeid '[*])]
                                    (features/user-feature-blocked? feature override))
                          (features/user-feature-blocked? feature nil)))
              (js/Promise.resolve (features/user-feature-blocked? nil nil)))))

(defn- fire-feature-guard
  "Guards a handler behind the per-user 'fire-architecture' flag. Superadmins
  always pass, mirroring admin-guard/feature-gate's existing bypass."
  [storage user f]
  (if (:superadmin user)
    (f)
    (js-await [_        (ensure-features-seeded! storage)
               blocked? (fire-feature-blocked? storage (:user-id user))]
              (if blocked?
                {:error :feature-disabled :feature "fire-architecture"}
                (f)))))

(defn- handle-get-my-features!
  "Effective per-user feature keys for the authenticated user (no org
  needed) — currently just reports whether fire-architecture is on for them."
  [storage user]
  (js-await [_   (ensure-features-seeded! storage)
             fs  (all-features storage)
             ovs (user-feature-overrides storage (:user-id user))]
            {:features (features/resolve-user-enabled fs ovs)}))

(defn- resolve-user-id-by-email [storage email]
  (js-await [account-eids ((:find-by-attr storage) :account/email email)]
            (first account-eids)))

(defn- handle-admin-list-user-features!
  "Superadmin-only: every *user-scoped* feature's (see
  features/user-scoped-feature-keys — currently just fire-architecture)
  effective on/off for one user, by email. The per-user mirror of
  handle-admin-list-org-features!, restricted to user-scoped keys only:
  org-scoped features (the majority of the catalog) have no per-user
  override concept, so they're left out of this list rather than shown with
  a toggle that wouldn't do anything."
  [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email]} data]
        (js-await [user-id (resolve-user-id-by-email storage email)]
                  (if (nil? user-id)
                    {:error :not-found}
                    (js-await [_   (ensure-features-seeded! storage)
                               fs  (all-features storage)
                               ovs (user-feature-overrides storage user-id)]
                              (let [ov-by-key (into {} (map (fn [o] [(:feature-user-override/feature-key o) o]) ovs))
                                    fs         (filterv #(contains? features/user-scoped-feature-keys (:feature/key %)) fs)]
                                {:email    email
                                 :user-id  user-id
                                 :features (mapv (fn [f]
                                                    (let [ov (get ov-by-key (:feature/key f))]
                                                      {:key         (:feature/key f)
                                                       :name        (:feature/name f)
                                                       :description (:feature/description f)
                                                       :category    (:feature/category f)
                                                       :default-on  (:feature/default-on f)
                                                       :enabled     (:feature/enabled f)
                                                       :override    (when ov (:feature-user-override/enabled ov))
                                                       :effective   (features/user-feature-effective? f ov)}))
                                                  fs)}))))))))

(defn- handle-admin-set-user-feature!
  "Superadmin-only: grants, revokes, or clears `feature-key` for one user.
  `enabled` true/false upserts an explicit override; `enabled` nil (vs. an
  explicit `false`) removes any override entirely, reverting the user to the
  feature's global default — the same three-state default/on/off semantics
  handle-admin-set-org-feature! already has for orgs. Accepts either
  `user-id` directly, or `email` (resolved to the account's id here — the
  AdminPanel, like every other admin action in this panel, works by email
  rather than asking the admin to know a user's internal id)."
  [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [user-id email feature-key enabled]} data]
        (js-await [user-id' (if user-id (js/Promise.resolve user-id) (resolve-user-id-by-email storage email))]
                  (if (nil? user-id')
                    {:error :not-found}
                    (js-await [ov-eids ((:q storage) {:where [['?e :feature-user-override/user-id      user-id']
                                                               ['?e :feature-user-override/feature-key feature-key]]})]
                              (let [oeid (first ov-eids)]
                                (if (nil? enabled)
                                  (if oeid
                                    (js-await [_ ((:excise! storage) oeid nil)] {:ok true})
                                    (js/Promise.resolve {:ok true}))
                                  (if oeid
                                    (js-await [_ ((:transact! storage)
                                                  [{:db/id oeid :feature-user-override/enabled (boolean enabled)}] nil)]
                                              {:ok true})
                                    (js-await [_ ((:transact! storage)
                                                  [{:db/type                           "feature-user-override"
                                                    :feature-user-override/user-id     user-id'
                                                    :feature-user-override/feature-key feature-key
                                                    :feature-user-override/enabled     (boolean enabled)}] nil)]
                                              {:ok true})))))))))))

;; A process belongs to the org of the entity named in its id. One with a free
;; id (started from the FIRE console) belongs to whoever observed it first.

(def ^:private process-subjects
  [[#"^nk-readiness:(.+):\d+$"        :apartment/organization-id]
   [#"^weg-wirtschaftsplan:(.+):\d+$" :property/organization-id]
   [#"^weg-beschluss:(.+)$"           :beschluss/organization-id]])

(defn- process-subject
  "[entity-id owner-attribute] that decide who a process belongs to."
  [process-id]
  (or (some (fn [[re attr]]
              (when-let [[_ eid] (re-matches re process-id)] [eid attr]))
            process-subjects)
      [process-id :process/owner]))

(defn- process-owner [user] (or (:org-id user) (:user-id user)))

(defn- accessible-processes+
  "Set of those `process-ids` the user may see. Superadmins may see all."
  [storage user process-ids]
  (if (:superadmin user)
    (js/Promise.resolve (set process-ids))
    (let [subjects (mapv process-subject process-ids)
          owner    (process-owner user)]
      (js-await [entities (pull-many+ storage (mapv first subjects) '[*])]
                (into #{}
                      (keep (fn [[pid [_ attr] entity]]
                              (when (and owner (= owner (get entity attr))) pid)))
                      (map vector process-ids subjects entities))))))

(defn- with-process
  "Runs `f` if the user has the FIRE feature and may see this process."
  [storage process-id user f]
  (fire-feature-guard storage user
    (fn []
      (if-not (string? process-id)
        {:error :not-found}
        (js-await [accessible (accessible-processes+ storage user [process-id])]
                  (if (contains? accessible process-id) (f) {:error :not-found}))))))

(defn- process-fact?
  "An observation may only write plain inputs of its own process: attributes
  with a namespace belong to the app's entities."
  [process-id datum]
  (let [plain? (fn [attr] (and (keyword? attr) (not (str/includes? (subs (str attr) 1) "/"))))]
    (cond
      (vector? datum) (let [[op eid attr] datum]
                        (and (#{:db/add :db/retract} op) (= process-id eid) (plain? attr)))
      (map? datum)    (and (= process-id (:db/id datum))
                           (every? plain? (keys (dissoc datum :db/id :db/type)))))))

(defn- claim-process+
  "Facts that make an unused, freely named process the user's own; nil if the
  process may not be observed by them."
  [storage user process-id]
  (js-await [accessible (accessible-processes+ storage user [process-id])
             entity     ((:pull storage) process-id '*)]
            (cond
              (contains? accessible process-id)
              []

              (and (= :process/owner (second (process-subject process-id)))
                   (empty? (dissoc entity :db/id)))
              [[:db/add process-id :process/owner (process-owner user)]])))

(defn- handle-observe!
  "FIRE entry point — records an observation and evaluates its process's
  registered graph. See app.fire-engine.interface/observe!."
  [storage data user]
  (fire-feature-guard storage user
    (fn []
      (let [{:keys [process-id facts]} data]
        (if-not (and (string? process-id) (every? #(process-fact? process-id %) facts))
          {:error :invalid-observation}
          (js-await [claim (claim-process+ storage user process-id)]
                    (if (nil? claim)
                      {:error :not-found}
                      (fire-engine/observe! storage
                                            (-> (select-keys data [:process-id :graph-id :extra-inputs])
                                                (assoc :facts (into claim facts)))))))))))

(defn- handle-get-graph-definitions!
  "Registered process-graphs, with each node's function stripped (functions
  aren't serializable) — only the :in dependency list is sent, which is all
  the business-ui visualizer needs to draw the graph's shape."
  [storage user]
  (fire-feature-guard storage user
    (fn []
      {:graphs (mapv (fn [g]
                        (update g :nodes
                                (fn [nodes] (into {} (map (fn [[k v]] [k (select-keys v [:in])])) nodes))))
                      (process-graph/all-graphs))})))

(defn- handle-get-process-evaluations!
  "Evaluation + outbox history for one process-id, for the business-ui
  visualizer's node inspector."
  [storage data user]
  (with-process storage (:process-id data) user
    (fn []
      (let [{:keys [process-id limit]} data]
        (js-await [evaluations ((:recent-evaluations storage) process-id {:limit limit})
                   outbox      ((:recent-outbox storage) process-id {})]
                  {:evaluations evaluations :outbox outbox})))))

(defn- handle-get-process-history!
  "Full attribute-change timeline for one process-id (every fact ever
  transacted against it, in tx-id order) — feeds the business-ui
  visualizer's generation-by-attribute matrix. See
  app.storage.interface/history."
  [storage data user]
  (with-process storage (:process-id data) user
    (fn []
      (let [{:keys [process-id]} data]
        (js-await [history ((:history storage) process-id)]
                  {:history history})))))

(defn- handle-list-processes!
  "All process-ids that have at least one recorded evaluation, most recently
  evaluated first — lets the business-ui visualizer offer a pick list to
  debug from instead of requiring a process-id to already be known."
  [storage data user]
  (fire-feature-guard storage user
    (fn []
      (let [{:keys [limit]} data]
        (js-await [processes  ((:list-processes storage) {:limit limit})
                   accessible (accessible-processes+ storage user (mapv :process-id processes))]
                  {:processes (filterv #(contains? accessible (:process-id %)) processes)})))))

(defn- handle-admin-diff-process-graphs!
  "Phase 4 shadow-mode safety tool: compares two already-registered graph
  versions (e.g. :billing-readiness vs. a candidate :billing-readiness-v2)
  against a set of real process-ids' current facts, before cutting real
  traffic over to the new version. See
  app.fire-engine.interface/diff-process-graphs!. Superadmin-only, like
  every other admin-* command here — not also fire-feature-guard'd, since
  admin-guard is already the strictly narrower check (every superadmin
  bypasses fire-feature-guard anyway)."
  [storage data user]
  (admin-guard user
    (fn [] (fire-engine/diff-process-graphs! storage data))))

(defn- handle-admin-impersonate! [storage data user env]
  (admin-guard user
    (fn []
      (let [{:keys [email]} data]
        (js-await [target-eids ((:find-by-attr storage) :account/email email)]
                  (if-let [target-eid (first target-eids)]
                    (js-await [target-account    ((:pull storage) target-eid '*)
                               target-membership (fetch-membership storage target-eid)]
                              (if (nil? target-membership)
                                {:error :not-found}
                                (let [org-id (:membership/organization-id target-membership)
                                      role   (:membership/role target-membership)]
                                  (js-await [target-org ((:pull storage) org-id '[*])]
                                            (let [plan   (:organization/plan target-org)
                                                  trial  (when (nil? plan) (compute-trial target-org))
                                                  market (or (:organization/market target-org) "DE")
                                                  claims #js {:email           email
                                                              :user-id         target-eid
                                                              :org-id          org-id
                                                              :role            role
                                                              :market          market
                                                              :impersonated-by (:email user)
                                                              :exp             (+ (js/Math.floor (/ (.now js/Date) 1000)) 3600)}
                                                  token  (jwt/sign claims (aget env "JWT_SECRET"))]
                                              {:token token
                                               :user  (cond-> {:email           email
                                                               :name            (:account/name target-account)
                                                               :org-id          org-id
                                                               :role            role
                                                               :plan            plan
                                                               :market          market
                                                               :impersonated-by (:email user)}
                                                        trial (assoc :trial trial))})))))
                    {:error :not-found}))))))

;; ---------------------------------------------------------------------------
;; Bank-account handlers
;; ---------------------------------------------------------------------------

(defn- handle-get-bank-accounts! [storage user]
  (with-org user
    (fn [org-id]
      (js-await [eids     ((:q storage) {:where [['?e :bank-account/organization-id org-id]]})
                 accounts (pull-many+ storage (vec eids) '[*])]
                {:bank-accounts accounts}))))

(defn- handle-create-bank-account! [storage data user]
  (with-org user
    (fn [org-id]
      (let [{:keys [iban owner bank-name description]} data]
        (js-await [same (bank-statements/accounts-with-iban+ storage org-id iban)]
          (if (seq same)
            {:error :bank-account-exists}
            (js-await [{:keys [tx-id entity-ids]}
                       ((:transact! storage)
                        [(cond-> {:db/type                       "bank-account"
                                  :bank-account/organization-id  org-id
                                  :bank-account/iban             iban
                                  :bank-account/owner            owner
                                  :bank-account/bank-name        bank-name}
                           (some? description) (assoc :bank-account/description description))] nil)]
                      {:tx-id tx-id :bank-account-id (first entity-ids)})))))))

(defn- handle-update-bank-account! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:bank-account/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [{:keys [tx-id]}
                               ((:transact! storage)
                                [(cond-> {:db/id eid}
                                   (some? (:iban data))        (assoc :bank-account/iban (:iban data))
                                   (some? (:owner data))       (assoc :bank-account/owner (:owner data))
                                   (some? (:bank-name data))   (assoc :bank-account/bank-name (:bank-name data))
                                   (some? (:description data)) (assoc :bank-account/description (:description data)))] nil)]
                              {:tx-id tx-id})))))))

(defn- handle-delete-bank-account! [storage data user]
  (with-org user
    (fn [org-id]
      (let [eid (:id data)]
        (js-await [entity ((:pull storage) eid '*)]
                  (if (not= (:bank-account/organization-id entity) org-id)
                    {:error :not-found}
                    (js-await [_ ((:excise! storage) eid nil)]
                              {:ok true})))))))

;; ---------------------------------------------------------------------------
;; Bank-statement handlers, see app.controller.bank-statements
;; ---------------------------------------------------------------------------

(defn- handle-get-bank-statements! [storage user]
  (with-org user #(bank-statements/all+ storage %)))

(defn- handle-register-bank-statement! [storage data user]
  (with-org user #(bank-statements/register!+ storage % data)))

(defn- handle-update-bank-statement! [storage data user]
  (with-org user #(bank-statements/update!+ storage % data)))

(defn- handle-delete-bank-statement! [storage data user]
  (with-org user #(bank-statements/delete!+ storage % data)))

(defn- handle-ignore-bank-transaction! [storage data user]
  (with-org user #(bank-statements/ignore-transaction!+ storage % data)))

;; ---------------------------------------------------------------------------
;; Admin export / import
;; ---------------------------------------------------------------------------

(defn- handle-admin-export! [storage data user]
  (admin-guard user
    (fn []
      (let [{:keys [email]} data]
        (js-await [account-eids ((:find-by-attr storage) :account/email email)]
                  (if-let [account-eid (first account-eids)]
                    (js-await [target-membership (fetch-membership storage account-eid)]
                              (if (nil? target-membership)
                                {:error :not-found}
                                (let [org-id         (:membership/organization-id target-membership)
                                      membership-eid (:db/id target-membership)]
                                  ((:dump-org storage) org-id account-eid membership-eid))))
                    {:error :not-found}))))))

(defn- handle-admin-import! [storage data user]
  (admin-guard user
    (fn []
      ((:restore-org! storage) data))))

;; ---------------------------------------------------------------------------
;; Dispatcher
;; ---------------------------------------------------------------------------

(def public-commands
  "The only commands the Worker accepts from someone who is not signed in."
  #{:user-sign-up :user-sign-in :get-survey-questions :submit-survey
    :submit-satisfaction-vote :get-public-features})

(def internal-commands
  "Commands the Worker runs itself (e.g. to route an incoming e-mail); they
  check no user and are refused when requested over HTTP."
  #{:query-batch :find-org-by-mailbox-id :find-lead-by-unique-id
    :check-access :check-process-access})

(defn- trial-access-live? [storage user]
  (let [org-id (:org-id user)]
    (if-not org-id
      (js/Promise.resolve false)
      (js-await [org ((:pull storage) org-id '[*])]
                (let [plan  (:organization/plan org)
                      trial (when (nil? plan) (compute-trial org))]
                  (or (some? plan) (= "active" (:status trial))))))))

(defn- handle-check-access!
  "For Worker routes that bypass the command dispatch (bank, HMRC, inbox):
  applies the same feature, section, role and trial rules a command would get.
  `data`: {:feature key :sections #{..} :admin? bool :trial? bool}."
  [storage {:keys [feature sections admin? trial?]} user]
  (with-org user
    (fn [org-id]
      (js-await [blocked? (when-not (or (:superadmin user) (:impersonated-by user))
                            (org-feature-blocked? storage org-id feature (:market user)))
                 active?  (or (not trial?) (trial-access? user) (trial-access-live? storage user))]
                (cond
                  blocked?                                     {:error :feature-disabled :feature feature}
                  (not (features/sections-allowed? sections user)) {:error :forbidden}
                  (and admin? (not= "admin" (:role user)))     {:error :forbidden}
                  (not active?)                                {:error :trial-expired}
                  :else                                        {:ok true})))))

(defn- run-command! [core storage command data env user]
  (let [storage (with-audit-meta storage user)]
    (case command
      :user-sign-up                    (handle-sign-up! core storage data env)
      :user-sign-in                    (handle-sign-in! core storage data env)
      :get-properties                  (handle-get-properties! storage user)
    :create-property                 (handle-create-property! core storage data user)
    :update-property                 (handle-update-property! core storage data user)
    :delete-property                 (handle-delete-property! storage data user)
    :sync-push                       (handle-sync-push! storage data user)
    :sync-pull                       (handle-sync-pull! storage data user)
    :get-apartments                  (handle-get-apartments! storage user)
    :get-apartments-by-property      (handle-get-apartments-by-property! storage data user)
    :create-apartment                (handle-create-apartment! core storage data user)
    :update-apartment                (handle-update-apartment! core storage data user)
    :delete-apartment                (handle-delete-apartment! storage data user)
    :get-onboardings                 (handle-get-onboardings! storage user)
    :get-onboarding                  (handle-get-onboarding! storage data user)
    :start-onboarding                (handle-start-onboarding! core storage data user)
    :get-tenants                     (handle-get-tenants! storage user)
    :get-tenants-by-apartment        (handle-get-tenants-by-apartment! storage data user)
    :create-tenant                   (handle-create-tenant! core storage data user)
    :update-tenant                   (handle-update-tenant! core storage data user)
    :delete-tenant                   (handle-delete-tenant! storage data user)
    :assign-tenant-to-apartment      (handle-assign-tenant-to-apartment! storage data user)
    :get-owners                       (handle-get-owners! storage user)
    :get-owners-by-apartment          (handle-get-owners-by-apartment! storage data user)
    :get-owners-by-property           (handle-get-owners-by-property! storage data user)
    :create-owner                     (handle-create-owner! core storage data user)
    :update-owner                     (handle-update-owner! core storage data user)
    :delete-owner                     (handle-delete-owner! storage data user)
    :get-wirtschaftsplan              (handle-get-wirtschaftsplan! storage data user)
    :create-wirtschaftsplan           (handle-create-wirtschaftsplan! core storage data user)
    :update-wirtschaftsplan           (handle-update-wirtschaftsplan! core storage data user)
    :delete-wirtschaftsplan           (handle-delete-wirtschaftsplan! storage data user)
    :create-wirtschaftsplan-line      (handle-create-wirtschaftsplan-line! core storage data user)
    :update-wirtschaftsplan-line      (handle-update-wirtschaftsplan-line! core storage data user)
    :delete-wirtschaftsplan-line      (handle-delete-wirtschaftsplan-line! storage data user)
    :get-versammlungen                (handle-get-versammlungen! storage data user)
    :create-versammlung               (handle-create-versammlung! core storage data user)
    :update-versammlung               (handle-update-versammlung! core storage data user)
    :delete-versammlung               (handle-delete-versammlung! storage data user)
    :get-beschluesse                  (handle-get-beschluesse! storage data user)
    :create-beschluss                 (handle-create-beschluss! core storage data user)
    :update-beschluss                 (handle-update-beschluss! core storage data user)
    :delete-beschluss                 (handle-delete-beschluss! storage data user)
    :get-hausgeld-payments             (handle-get-hausgeld-payments! storage data user)
    :create-hausgeld-payment           (handle-create-hausgeld-payment! storage data user)
    :update-hausgeld-payment           (handle-update-hausgeld-payment! storage data user)
    :delete-hausgeld-payment           (handle-delete-hausgeld-payment! storage data user)
    :get-jahresabrechnung               (handle-get-jahresabrechnung! storage data user)
    :create-jahresabrechnung            (handle-create-jahresabrechnung! core storage data user)
    :update-jahresabrechnung            (handle-update-jahresabrechnung! core storage data user)
    :delete-jahresabrechnung            (handle-delete-jahresabrechnung! storage data user)
    :get-rent-payments               (handle-get-rent-payments! storage data user)
    :create-rent-payment             (handle-create-rent-payment! storage data user)
    :update-rent-payment             (handle-update-rent-payment! storage data user)
    :delete-rent-payment             (handle-delete-rent-payment! storage data user)
    :reassign-booking                (handle-reassign-booking! storage data user)
    :get-apartment-costs             (handle-get-apartment-costs! storage data user)
    :create-apartment-cost           (handle-create-apartment-cost! storage data user)
    :update-apartment-cost           (handle-update-apartment-cost! storage data user)
    :update-apartment-costs          (handle-update-apartment-costs! storage data user)
    :delete-apartment-cost           (handle-delete-apartment-cost! storage data user)
    :get-costs                       (handle-get-costs! storage data user)
    :create-cost                     (handle-create-cost! storage data user)
    :update-cost                     (handle-update-cost! storage data user)
    :delete-cost                     (handle-delete-cost! storage data user)
    :get-expense-types               (handle-get-expense-types! storage user)
    :create-expense-type             (handle-create-expense-type! storage data user)
    :update-expense-type             (handle-update-expense-type! storage data user)
    :delete-expense-type             (handle-delete-expense-type! storage data user)
    :get-mandatory-expense-configs    (handle-get-mandatory-expense-configs! storage data user)
    :get-all-mandatory-expense-configs (handle-get-all-mandatory-expense-configs! storage user)
    :set-mandatory-expense-configs    (handle-set-mandatory-expense-configs! storage data user)
    :get-all-costs                   (handle-get-all-costs! storage user)
    :get-all-apartment-costs         (handle-get-all-apartment-costs! storage user)
    :get-all-rent-payments           (handle-get-all-rent-payments! storage user)
    :get-all-residents-count-changes  (handle-get-all-residents-count-changes! storage user)
    :create-residents-count-change   (handle-create-residents-count-change! storage data user)
    :delete-residents-count-change   (handle-delete-residents-count-change! storage data user)
    :get-all-nebenkosten-settlements (handle-get-all-nebenkosten-settlements! storage user)
    :create-nebenkosten-settlement   (handle-create-nebenkosten-settlement! storage data user)
    :delete-nebenkosten-settlement   (handle-delete-nebenkosten-settlement! storage data user)
    :get-all-nk-outstandings         (handle-get-all-nk-outstandings! storage user)
    :upsert-nk-outstanding           (handle-upsert-nk-outstanding! storage data user)
    :delete-nk-outstanding           (handle-delete-nk-outstanding! storage data user)
    :get-all-nk-explanation-views    (handle-get-all-nk-explanation-views! storage user)
    :record-nk-explanation-view      (handle-record-nk-explanation-view! storage data user)
    :get-all-tax-incomes             (handle-get-all-tax-incomes! storage user)
    :create-tax-income               (handle-create-tax-income! storage data user)
    :delete-tax-income               (handle-delete-tax-income! storage data user)
    :get-all-tax-expenses            (handle-get-all-tax-expenses! storage user)
    :create-tax-expense              (handle-create-tax-expense! storage data user)
    :delete-tax-expense              (handle-delete-tax-expense! storage data user)
    :get-all-uk-rental-incomes       (handle-get-all-uk-rental-incomes! storage user)
    :create-uk-rental-income         (handle-create-uk-rental-income! storage data user)
    :update-uk-rental-income         (handle-update-uk-rental-income! storage data user)
    :delete-uk-rental-income         (handle-delete-uk-rental-income! storage data user)
    :get-all-uk-rental-expenses      (handle-get-all-uk-rental-expenses! storage user)
    :create-uk-rental-expense        (handle-create-uk-rental-expense! storage data user)
    :update-uk-rental-expense        (handle-update-uk-rental-expense! storage data user)
    :delete-uk-rental-expense        (handle-delete-uk-rental-expense! storage data user)
    :get-hmrc-connection             (handle-get-hmrc-connection! storage user)
    :set-hmrc-nino                   (handle-set-hmrc-nino! storage data user)
    :get-uk-obligations              (handle-get-uk-obligations! storage user)
    :get-uk-mtd-submissions          (handle-get-uk-mtd-submissions! storage user)
    :get-all-journal-entries         (handle-get-all-journal-entries! storage user)
    :create-journal-entry            (handle-create-journal-entry! storage data user)
    :storno-journal-entry            (handle-storno-journal-entry! storage data user)
    :get-accounting-onboarding       (handle-get-accounting-onboarding! storage user)
    :complete-accounting-onboarding  (handle-complete-accounting-onboarding! storage data user)
    :get-all-tenant-mieten           (handle-get-all-tenant-mieten! storage user)
    :upsert-tenant-miete             (handle-upsert-tenant-miete! storage data user)
    :delete-tenant-miete             (handle-delete-tenant-miete! storage data user)
    :get-all-garages                 (handle-get-all-garages! storage user)
    :create-garage                   (handle-create-garage! core storage data user)
    :update-garage                   (handle-update-garage! core storage data user)
    :delete-garage                   (handle-delete-garage! storage data user)
    :assign-tenant-to-garage         (handle-assign-tenant-to-garage! storage data user)
    :unassign-tenant-from-garage     (handle-unassign-tenant-from-garage! storage data user)
    :get-all-garage-payments         (handle-get-all-garage-payments! storage user)
    :create-garage-payment           (handle-create-garage-payment! storage data user)
    :delete-garage-payment           (handle-delete-garage-payment! storage data user)
    :activate-plan                   (handle-activate-plan! storage data user env)
    :list-org-users                  (handle-list-org-users! storage user)
    :create-org-user                 (handle-create-org-user! storage data user env)
    :update-org-user-sections        (handle-update-org-user-sections! storage data user)
    :delete-org-user                 (handle-delete-org-user! storage data user)
    :get-audit-log                   (handle-get-audit-log! storage data user)
    :admin-list-users                (handle-admin-list-users! storage user)
    :admin-set-plan                  (handle-admin-set-plan! storage data user)
    :admin-set-org-demo              (handle-admin-set-org-demo! storage data user)
    :admin-set-management-type       (handle-admin-set-management-type! storage data user)
    :admin-set-password              (handle-admin-set-password! storage data user env)
    :admin-create-question           (handle-admin-create-question! storage data user)
    :admin-update-question           (handle-admin-update-question! storage data user)
    :admin-delete-question           (handle-admin-delete-question! storage data user)
    :admin-impersonate               (handle-admin-impersonate! storage data user env)
    :admin-list-features             (handle-admin-list-features! storage user)
    :admin-create-feature            (handle-admin-create-feature! storage data user)
    :admin-update-feature            (handle-admin-update-feature! storage data user)
    :admin-delete-feature            (handle-admin-delete-feature! storage data user)
    :admin-list-org-features         (handle-admin-list-org-features! storage data user)
    :admin-set-org-feature           (handle-admin-set-org-feature! storage data user)
    :get-org-features                (handle-get-org-features! storage user)
    :get-public-features             (handle-get-public-features! storage)
    :get-my-features                 (handle-get-my-features! storage user)
    :admin-set-user-feature          (handle-admin-set-user-feature! storage data user)
    :admin-list-user-features        (handle-admin-list-user-features! storage data user)
    :observe                         (handle-observe! storage data user)
    :get-graph-definitions           (handle-get-graph-definitions! storage user)
    :get-process-evaluations         (handle-get-process-evaluations! storage data user)
    :get-process-history             (handle-get-process-history! storage data user)
    :check-process-access            (with-process storage (:process-id data) user (fn [] {:ok true}))
    :check-access                    (handle-check-access! storage data user)
    :list-processes                  (handle-list-processes! storage data user)
    :admin-diff-process-graphs       (handle-admin-diff-process-graphs! storage data user)
    :admin-export                    (handle-admin-export! storage data user)
    :admin-import                    (handle-admin-import! storage data user)
    :pause-trial                     (handle-pause-trial! storage user)
    :resume-trial                    (handle-resume-trial! storage user)
    :admin-pause-trial               (handle-admin-pause-trial! storage data user)
    :admin-resume-trial              (handle-admin-resume-trial! storage data user)
    :admin-extend-trial              (handle-admin-extend-trial! storage data user)
    :get-survey-questions            (handle-get-survey-questions! storage data)
    :submit-survey                   (handle-submit-survey! storage data)
    :submit-satisfaction-vote        (handle-submit-satisfaction-vote! storage data)
    :admin-list-satisfaction-votes   (handle-admin-list-satisfaction-votes! storage user)
    :create-app-feedback             (handle-create-app-feedback! storage data user)
    :admin-list-app-feedback         (handle-admin-list-app-feedback! storage user)
    :get-property-tax-configs        (handle-get-property-tax-configs! storage user)
    :upsert-property-tax-config      (handle-upsert-property-tax-config! storage data user)
    :get-property-recurring-expenses    (handle-get-property-recurring-expenses! storage data user)
    :create-property-recurring-expense  (handle-create-property-recurring-expense! storage data user)
    :update-property-recurring-expense  (handle-update-property-recurring-expense! storage data user)
    :delete-property-recurring-expense  (handle-delete-property-recurring-expense! storage data user)
    :get-property-cashflow-entries      (handle-get-property-cashflow-entries! storage data user)
    :create-property-cashflow-entry     (handle-create-property-cashflow-entry! storage data user)
    :delete-property-cashflow-entry     (handle-delete-property-cashflow-entry! storage data user)
    :get-property-loans              (handle-get-property-loans! storage user)
    :create-property-loan            (handle-create-property-loan! storage data user)
    :update-property-loan            (handle-update-property-loan! storage data user)
    :delete-property-loan            (handle-delete-property-loan! storage data user)
    :get-property-maintenances       (handle-get-property-maintenances! storage user)
    :create-property-maintenance     (handle-create-property-maintenance! storage data user)
    :update-property-maintenance     (handle-update-property-maintenance! storage data user)
    :delete-property-maintenance     (handle-delete-property-maintenance! storage data user)
    :get-bank-accounts               (handle-get-bank-accounts! storage user)
    :create-bank-account             (handle-create-bank-account! storage data user)
    :update-bank-account             (handle-update-bank-account! storage data user)
    :delete-bank-account             (handle-delete-bank-account! storage data user)
    :get-bank-statements             (handle-get-bank-statements! storage user)
    :register-bank-statement         (handle-register-bank-statement! storage data user)
    :update-bank-statement           (handle-update-bank-statement! storage data user)
    :delete-bank-statement           (handle-delete-bank-statement! storage data user)
    :ignore-bank-transaction         (handle-ignore-bank-transaction! storage data user)
    :get-org-mailbox                 (handle-get-org-mailbox! storage user)
    :find-org-by-mailbox-id          (handle-find-org-by-mailbox-id! storage data)
    :admin-list-leads                (handle-admin-list-leads! storage user)
    :admin-get-lead                  (handle-admin-get-lead! storage data user)
    :admin-create-lead               (handle-admin-create-lead! storage data user)
    :admin-update-lead               (handle-admin-update-lead! storage data user)
    :admin-delete-lead               (handle-admin-delete-lead! storage data user)
    :admin-send-lead-email           (handle-admin-send-lead-email! storage data user env)
    :find-lead-by-unique-id          (handle-find-lead-by-unique-id! storage data)
    :link-lead-to-account            (handle-link-lead-to-account! storage data user)
    :get-all-contract-templates           (handle-get-all-contract-templates! storage user)
    :create-contract-template             (handle-create-contract-template! storage data user)
    :update-contract-template             (handle-update-contract-template! storage data user)
    :delete-contract-template             (handle-delete-contract-template! storage data user)
    :get-all-contract-template-paragraphs (handle-get-all-contract-template-paragraphs! storage user)
    :create-contract-template-paragraph   (handle-create-contract-template-paragraph! storage data user)
    :update-contract-template-paragraph   (handle-update-contract-template-paragraph! storage data user)
    :delete-contract-template-paragraph   (handle-delete-contract-template-paragraph! storage data user)
    :assign-contract-template-to-tenant   (handle-assign-contract-template-to-tenant! storage data user)
    {:error :unknown-command})))

(defn- feature-gate
  "Runs f unless the command's mapped feature is disabled for the user's org,
  or restricted to a market other than the user's org's. Super admins and
  impersonation sessions bypass the gate."
  [storage command user f]
  (let [feature-key (features/command->feature command)]
    (if (or (nil? feature-key)
            (:superadmin user)
            (:impersonated-by user)
            (nil? (:org-id user)))
      (f)
      (js-await [blocked? (org-feature-blocked? storage (:org-id user) feature-key (:market user))]
                (if blocked?
                  {:error :feature-disabled :feature feature-key}
                  (f))))))

(defn- dispatch-command [{:keys [core storage command data env user]}]
  (cond
    (not (features/sections-allowed? (features/command->sections command) user))
    {:error :forbidden}

    (and (trial-gated-commands command) (not (trial-access? user)))
    ;; JWT says blocked — re-check DB to handle stale JWT (e.g. trial resumed after last login)
    (js-await [live? (trial-access-live? storage user)]
              (if live?
                (feature-gate storage command user
                              #(run-command! core storage command data env user))
                {:error :trial-expired}))

    :else
    (feature-gate storage command user
                  #(run-command! core storage command data env user))))

(defn- query-batch! [{:keys [storage data user] :as ctx}]
  (let [queries (:queries data)
        since   (revalidation/oldest-tx user queries)]
    (js-await [{:keys [version changed]} ((:changes-since storage) {:org-id (:org-id user) :since since})
               answers (js/Promise.all
                        (into-array
                         (map (fn [{:keys [command data known]}]
                                (cond
                                  (nil? command)
                                  {:result {:error :unknown-entity}}

                                  (revalidation/current? user known changed)
                                  {:result  {:not-modified true}
                                   :version (assoc known :tx version)}

                                  :else
                                  (let [reads (revalidation/new-reads)]
                                    (js-await [result (dispatch-command
                                                       (assoc ctx :command command :data data
                                                              :storage (revalidation/recording storage reads)))]
                                              {:result  result
                                               :version (revalidation/result-version
                                                         {:command command :user user :reads reads
                                                          :version version :result result})}))))
                              queries)))]
              (let [answers (array-seq answers)]
                {:results  (mapv :result answers)
                 :versions (mapv :version answers)}))))

(defn dispatch
  "`:query-batch` runs several reads, {:queries [{:command :data :known}]},
  and answers {:results [..] :versions [..]}; see app.controller.revalidation
  for what :known / :versions do."
  [{:keys [command] :as ctx}]
  (if (= command :query-batch)
    (query-batch! ctx)
    (dispatch-command ctx)))
