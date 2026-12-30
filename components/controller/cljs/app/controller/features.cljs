(ns app.controller.features
  "Pure feature-flag logic — no storage, no promises. Kept side-effect free so
  it can be unit- and property-tested (test.check/fugato) directly."
  (:require [clojure.string :as str]))

(def canonical-features
  "The feature catalog extracted from the app's existing capabilities. Seeded into
  the DB on first access; the super admin can add more later via the admin panel.
  Section keys mirror the dashboard nav/permission section ids as `section-<id>`."
  [{:key "section-overview"    :name "Übersicht"            :category "section" :description "Dashboard-Übersicht"}
   {:key "section-properties"  :name "Immobilien"           :category "section" :description "Immobilienverwaltung"}
   {:key "section-apartments"  :name "Wohnungen"            :category "section" :description "Wohnungsverwaltung"}
   {:key "section-tenants"     :name "Mieter"               :category "section" :description "Mieterverwaltung"}
   {:key "section-bank"        :name "Kontoauszug"          :category "section" :description "Bankkonten & Kontoauszüge"}
   {:key "section-abrechnung"  :name "Abrechnung"           :category "section" :description "Nebenkostenabrechnung"}
   {:key "section-expenses"    :name "Kostenarten"          :category "section" :description "Kostenarten"}
   {:key "section-documents"   :name "Dokumente"            :category "section" :description "Dokumentenverwaltung"}
   {:key "section-analytics"   :name "Analysen"             :category "section" :description "Auswertungen & Analysen"}
   {:key "section-tax"         :name "Steuer (Anlage V)"    :category "section" :description "Steuer / Anlage V"}
   {:key "section-finances"    :name "Einnahmen & Ausgaben" :category "section" :description "Sonstige Einnahmen & Ausgaben"}
   {:key "section-accounting"  :name "Buchhaltung"          :category "section" :description "Buchhaltung"}
   {:key "section-inbox"       :name "Postfach"             :category "section" :description "E-Mail-Posteingang"}
   {:key "section-mtd"         :name "Making Tax Digital"   :category "section" :description "UK Making Tax Digital for Income Tax (HMRC)"}
   {:key "section-controlling" :name "Objekt-Controlling"   :category "section" :description "Monatliche Liquiditätsübersicht je Immobilie + Soll-/Ist-Check wiederkehrender Zahlungen"}
   {:key "landing-page"        :name "Landing-Page"         :category "module"  :description "Öffentliche Landing-Page. Deaktiviert: Besucher sehen zuerst den Login."}
   {:key "team-management"     :name "Teamverwaltung"       :category "module"  :description "Teammitglieder einladen und verwalten"}
   {:key "trial-system"        :name "Testphase"            :category "module"  :description "Kostenlose Testphase (Pausieren/Fortsetzen)"}
   {:key "survey"              :name "Umfrage"              :category "module"  :description "Landing-Page-Umfrage"}
   {:key "data-export-import"  :name "Datenexport/-import"  :category "module"  :description "EDN-Export und -Import"}
   {:key "impersonation"       :name "Nutzer-Ansicht"       :category "module"  :description "Als Nutzer anmelden (View as)"}
   {:key "fire-architecture"   :name "FIRE / Business-Tools" :category "module" :description "Interner Prozessgraph-Visualizer (Hydrant-artig). Standardmäßig für niemanden aktiv — per Nutzer freigeschaltet." :default-on false}
   {:key "section-weg"         :name "WEG-Verwaltung"      :category "section" :description "Eigentümer, Wirtschaftsplan, Beschlüsse, Hausgeld, Jahresabrechnung" :default-on false}])

(def feature->markets
  "Feature keys restricted to specific markets — an org's `:organization/market`
  (\"DE\" or \"UK\", chosen at signup). A key absent from this map is available
  to every market. Germany-only: Nebenkosten/SEPA billing, Anlage V tax.
  UK-only: Making Tax Digital. Accounting (section-accounting) is deliberately
  NOT market-restricted — both markets get bookkeeping/journal entries."
  {"section-abrechnung" #{"DE"}
   "section-tax"        #{"DE"}
   "section-mtd"        #{"UK"}
   "section-weg"        #{"DE"}})

(defn market-allowed?
  "True when `feature-key` has no market restriction, or `market` is in its
  allowed set. A nil market (no org yet, e.g. unauthenticated) is never
  restricted — market-gating only applies once an org exists."
  [feature-key market]
  (let [markets (get feature->markets feature-key)]
    (or (nil? markets) (nil? market) (contains? markets market))))

(defn feature-effective?
  "A feature is on for an org iff the global master switch is on AND the per-org
  override says on (or, absent an override, the feature's default)."
  [feature override]
  (boolean
   (and (:feature/enabled feature)
        (if override
          (:feature-override/enabled override)
          (:feature/default-on feature)))))

(defn overrides-by-key
  "Index a seq of feature-override entities by their feature key."
  [overrides]
  (into {} (map (fn [o] [(:feature-override/feature-key o) o]) overrides)))

(defn resolve-enabled
  "Given the feature entities and the org's override entities, return the vector
  of feature keys that are effectively enabled for that org. With `market`,
  also drops any feature key restricted to a different market (see
  `feature->markets`)."
  ([features overrides] (resolve-enabled features overrides nil))
  ([features overrides market]
   (let [ov (overrides-by-key overrides)]
     (->> features
          (filter (fn [f] (and (feature-effective? f (get ov (:feature/key f)))
                                (market-allowed? (:feature/key f) market))))
          (mapv :feature/key)))))

(def command->feature
  "Mutation commands gated by an org-level feature. Reads stay open (the UI hides
  disabled sections; cross-section views may still need reads), mirroring how
  trial gating only guards creates. Absent mapping ⇒ command is never gated."
  {;; section-properties
   :create-property                "section-properties"
   :update-property                "section-properties"
   :delete-property                "section-properties"
   :create-cost                    "section-properties"
   :update-cost                    "section-properties"
   :delete-cost                    "section-properties"
   ;; section-apartments
   :create-apartment               "section-apartments"
   :update-apartment               "section-apartments"
   :delete-apartment               "section-apartments"
   :create-garage                  "section-apartments"
   :update-garage                  "section-apartments"
   :delete-garage                  "section-apartments"
   :assign-tenant-to-garage        "section-apartments"
   :unassign-tenant-from-garage    "section-apartments"
   :create-garage-payment          "section-apartments"
   :delete-garage-payment          "section-apartments"
   :create-rent-payment            "section-apartments"
   :update-rent-payment            "section-apartments"
   :delete-rent-payment            "section-apartments"
   :create-apartment-cost          "section-apartments"
   :update-apartment-cost          "section-apartments"
   :update-apartment-costs         "section-apartments"
   :delete-apartment-cost          "section-apartments"
   ;; section-tenants
   :create-tenant                  "section-tenants"
   :update-tenant                  "section-tenants"
   :delete-tenant                  "section-tenants"
   :assign-tenant-to-apartment     "section-tenants"
   :upsert-tenant-miete            "section-tenants"
   :delete-tenant-miete            "section-tenants"
   :create-residents-count-change  "section-tenants"
   :delete-residents-count-change  "section-tenants"
   :start-onboarding               "section-tenants"
   :create-contract-template             "section-tenants"
   :update-contract-template             "section-tenants"
   :delete-contract-template             "section-tenants"
   :create-contract-template-paragraph   "section-tenants"
   :update-contract-template-paragraph   "section-tenants"
   :delete-contract-template-paragraph   "section-tenants"
   :assign-contract-template-to-tenant   "section-tenants"
   ;; section-abrechnung
   :create-nebenkosten-settlement  "section-abrechnung"
   :delete-nebenkosten-settlement  "section-abrechnung"
   :upsert-nk-outstanding          "section-abrechnung"
   :delete-nk-outstanding          "section-abrechnung"
   ;; section-expenses
   :create-expense-type            "section-expenses"
   :update-expense-type            "section-expenses"
   :delete-expense-type            "section-expenses"
   ;; section-tax
   :upsert-property-tax-config     "section-tax"
   :create-property-loan           "section-tax"
   :update-property-loan           "section-tax"
   :delete-property-loan           "section-tax"
   :create-property-maintenance    "section-tax"
   :update-property-maintenance    "section-tax"
   :delete-property-maintenance    "section-tax"
   ;; section-finances
   :create-tax-income              "section-finances"
   :delete-tax-income              "section-finances"
   :create-tax-expense             "section-finances"
   :delete-tax-expense             "section-finances"
   ;; section-mtd (UK Making Tax Digital — see feature->markets below)
   :set-hmrc-nino                  "section-mtd"
   :create-uk-rental-income        "section-mtd"
   :update-uk-rental-income        "section-mtd"
   :delete-uk-rental-income        "section-mtd"
   :create-uk-rental-expense       "section-mtd"
   :update-uk-rental-expense       "section-mtd"
   :delete-uk-rental-expense       "section-mtd"
   ;; section-accounting
   :create-journal-entry           "section-accounting"
   :storno-journal-entry           "section-accounting"
   :complete-accounting-onboarding "section-accounting"
   ;; section-controlling (property-level liquidity dashboard — current
   ;; status only, deliberately separate from the annual Nebenkosten `cost`
   ;; entity; the overview itself is computed by the client, ui/lib/controlling.ts)
   :create-property-recurring-expense "section-controlling"
   :update-property-recurring-expense "section-controlling"
   :delete-property-recurring-expense "section-controlling"
   :create-property-cashflow-entry    "section-controlling"
   :delete-property-cashflow-entry    "section-controlling"
   ;; section-bank
   :reassign-booking               "section-bank"
   :create-bank-account            "section-bank"
   :update-bank-account            "section-bank"
   :delete-bank-account            "section-bank"
   :register-bank-statement        "section-bank"
   :update-bank-statement          "section-bank"
   :delete-bank-statement          "section-bank"
   :ignore-bank-transaction        "section-bank"
   ;; section-weg (German WEG/condominium-association management — see FIRE.md)
   :create-owner                   "section-weg"
   :update-owner                   "section-weg"
   :delete-owner                   "section-weg"
   :create-wirtschaftsplan         "section-weg"
   :update-wirtschaftsplan         "section-weg"
   :delete-wirtschaftsplan         "section-weg"
   :create-wirtschaftsplan-line    "section-weg"
   :update-wirtschaftsplan-line    "section-weg"
   :delete-wirtschaftsplan-line    "section-weg"
   :create-versammlung             "section-weg"
   :update-versammlung             "section-weg"
   :delete-versammlung             "section-weg"
   :create-beschluss               "section-weg"
   :update-beschluss               "section-weg"
   :delete-beschluss               "section-weg"
   :create-hausgeld-payment        "section-weg"
   :update-hausgeld-payment        "section-weg"
   :delete-hausgeld-payment        "section-weg"
   :create-jahresabrechnung        "section-weg"
   :update-jahresabrechnung        "section-weg"
   :delete-jahresabrechnung        "section-weg"
   ;; modules
   :create-org-user                "team-management"
   :update-org-user-sections       "team-management"
   :delete-org-user                "team-management"
   :pause-trial                    "trial-system"
   :resume-trial                   "trial-system"})

(def ^:private day-to-day #{"overview" "properties" "apartments" "tenants" "abrechnung" "bank"})
(def ^:private buildings  #{"overview" "properties" "apartments"})
(def ^:private people     #{"overview" "properties" "apartments" "tenants"})

(def command->sections
  "The dashboard sections a command can be used from. A team member restricted
  to certain sections (:membership/sections) needs at least one of them.
  Broader than command->feature, because several screens edit the same data
  (e.g. costs from the property, the billing and the bank statement screen).
  Reads the whole dashboard relies on are not listed and stay open."
  (merge
   (zipmap [:create-cost :update-cost :delete-cost
            :create-apartment-cost :update-apartment-cost :update-apartment-costs :delete-apartment-cost
            :create-rent-payment :update-rent-payment :delete-rent-payment :reassign-booking
            :create-garage-payment :delete-garage-payment
            :create-residents-count-change :delete-residents-count-change
            :upsert-tenant-miete :delete-tenant-miete
            :create-nebenkosten-settlement :delete-nebenkosten-settlement
            :upsert-nk-outstanding :delete-nk-outstanding
            :set-mandatory-expense-configs
            :update-property :update-apartment :update-tenant
            :create-property-recurring-expense :update-property-recurring-expense
            :delete-property-recurring-expense
            :create-property-cashflow-entry :delete-property-cashflow-entry]
           (repeat day-to-day))
   (zipmap [:create-property :delete-property] (repeat #{"overview" "properties"}))
   (zipmap [:create-apartment :delete-apartment :create-garage :update-garage :delete-garage]
           (repeat buildings))
   (zipmap [:create-tenant :delete-tenant :assign-tenant-to-apartment :assign-tenant-to-garage
            :unassign-tenant-from-garage :start-onboarding :assign-contract-template-to-tenant]
           (repeat people))
   (zipmap [:create-contract-template :update-contract-template :delete-contract-template
            :create-contract-template-paragraph :update-contract-template-paragraph
            :delete-contract-template-paragraph]
           (repeat #{"tenants"}))
   (zipmap [:create-bank-account :update-bank-account :delete-bank-account
            :get-bank-statements :register-bank-statement :update-bank-statement
            :delete-bank-statement :ignore-bank-transaction]
           (repeat #{"bank"}))
   {:create-expense-type (conj day-to-day "expenses")
    :sync-push           #{"properties"}}
   (zipmap [:update-expense-type :delete-expense-type] (repeat #{"expenses"}))
   (zipmap [:upsert-property-tax-config :create-property-loan :update-property-loan
            :delete-property-loan :create-property-maintenance :update-property-maintenance
            :delete-property-maintenance]
           (repeat #{"tax"}))
   (zipmap [:create-tax-income :delete-tax-income :create-tax-expense :delete-tax-expense]
           (repeat #{"finances" "tax"}))
   (zipmap [:get-all-journal-entries :create-journal-entry :storno-journal-entry
            :get-accounting-onboarding :complete-accounting-onboarding]
           (repeat #{"accounting"}))
   (zipmap [:create-uk-rental-income :update-uk-rental-income :delete-uk-rental-income
            :create-uk-rental-expense :update-uk-rental-expense :delete-uk-rental-expense
            :get-hmrc-connection :set-hmrc-nino :get-uk-obligations :get-uk-mtd-submissions]
           (repeat #{"mtd"}))
   {:get-org-mailbox #{"inbox"}}
   (zipmap (keep (fn [[command feature]] (when (= "section-weg" feature) command)) command->feature)
           (repeat #{"weg"}))))

(defn sections-allowed?
  "True when `user` may use something offered in any of `sections`. Org admins
  and members without a section list are unrestricted; an empty list means no
  section at all."
  [sections user]
  (or (empty? sections)
      (:superadmin user)
      (some? (:impersonated-by user))
      (= "admin" (:role user))
      (nil? (:sections user))
      (boolean (some sections (map str/trim (str/split (:sections user) #","))))))

(defn resolve-public
  "Effective feature keys for UNAUTHENTICATED visitors (no org → no overrides):
  a stored feature is on iff master switch AND default-on. Canonical features
  missing from storage count as ON, so an unseeded database keeps the default
  behaviour (e.g. the landing page stays visible)."
  [stored-features]
  (let [stored-keys (set (map :feature/key stored-features))
        from-db     (resolve-enabled stored-features [])
        missing     (->> canonical-features
                         (map :key)
                         (remove stored-keys))]
    (vec (concat from-db missing))))

(defn user-feature-effective?
  "Like feature-effective?, but for a feature gated per-INDIVIDUAL-USER rather
  than per-org (e.g. \"fire-architecture\"): a feature-user-override entity
  instead of an org-scoped feature-override. Same logic otherwise — master
  switch AND (the user's override if present, else the feature's default)."
  [feature user-override]
  (boolean
   (and (:feature/enabled feature)
        (if user-override
          (:feature-user-override/enabled user-override)
          (:feature/default-on feature)))))

(def user-scoped-feature-keys
  "Feature keys gated per-individual-user rather than per-org (see
  user-feature-effective?). Currently just the internal FIRE/business
  tooling — org-scoped features never go through this path."
  #{"fire-architecture"})

(defn user-overrides-by-key
  "Index a seq of feature-user-override entities by their feature key."
  [overrides]
  (into {} (map (fn [o] [(:feature-user-override/feature-key o) o])) overrides))

(defn resolve-user-enabled
  "Given the feature entities and one user's feature-user-override entities,
  return the vector of user-scoped feature keys effectively enabled for that
  user. Only keys in user-scoped-feature-keys are considered."
  [features user-overrides]
  (let [ov     (user-overrides-by-key user-overrides)
        by-key (into {} (map (fn [f] [(:feature/key f) f])) features)]
    (->> user-scoped-feature-keys
         (filter (fn [k] (user-feature-effective? (get by-key k) (get ov k))))
         vec)))

(defn user-feature-blocked?
  "Pure resolution used by fire-feature-guard. Deliberately FAIL-CLOSED,
  unlike feature-blocked? (which fails open for org features whose default
  is on): missing catalog data ⇒ blocked, not enabled, since a per-user
  internal-tool flag must default to off for everyone until the catalog is
  seeded and an explicit user-override grants access. The guard's own
  handler calls ensure-features-seeded! first, so in practice `feature` is
  nil only in the brief window before the very first seed."
  [feature user-override]
  (if (nil? feature)
    true
    (not (user-feature-effective? feature user-override))))

(defn feature-blocked?
  "Pure resolution used by the dispatch gate: true only when the feature entity
  exists and resolves to off for this org. Missing catalog data ⇒ enabled, so an
  unseeded database can never lock users out."
  [feature override]
  (if (nil? feature)
    false
    (not (feature-effective? feature override))))
