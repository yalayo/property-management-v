(ns app.controller.weg-test
  "Integration tests for the WEG-Verwaltung module (German condominium-
  association management — see FIRE.md's WEG section for the legal rules
  this follows), driven through the real controller/dispatch against the
  in-memory storage. Starts with Phase 0: the admin management-type control
  and its section-weg feature-flag side effect."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private super-admin {:superadmin true :email "admin@test.local"})
(def ^:private org-user    {:email "org@test.local" :org-id "org-1" :plan "done_by_you"})
(def ^:private other-org-user {:email "other@test.local" :org-id "org-2" :plan "done_by_you"})

(def ^:private seed-tx
  [{:db/id "acc-1" :db/type "account" :account/email "org@test.local" :account/name "Org Owner"}
   {:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "mem-1" :db/type "membership"
    :membership/account-id      "acc-1"
    :membership/organization-id "org-1"
    :membership/role            "admin"}
   {:db/id "prop-1" :db/type "property"
    :property/organization-id "org-1" :property/name "Musterstraße 1"}
   {:db/id "apt-1" :db/type "apartment"
    :apartment/organization-id "org-1"
    :apartment/property-id     "prop-1"
    :apartment/code            "01-EG-01"}
   {:db/id "apt-2" :db/type "apartment"
    :apartment/organization-id "org-2"
    :apartment/property-id     "prop-2"
    :apartment/code            "99-OG-01"}])

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command
                         :data data :env nil :user user})))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {:tx-data seed-tx}))

(deftest admin-set-management-type-is-superadmin-only
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-management-type
                     {:email "org@test.local" :management-type "weg-verwaltung"}
                     org-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-management-type-to-weg-grants-section-weg
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-management-type
                     {:email "org@test.local" :management-type "weg-verwaltung"}
                     super-admin)
          (.then (fn [result]
                   (is (= "weg-verwaltung" (:management-type result)))
                   (dispatch! storage :admin-list-users {} super-admin)))
          (.then (fn [{:keys [users]}]
                   (let [u (first (filter #(= "org@test.local" (:email %)) users))]
                     (is (= "weg-verwaltung" (:management-type u))))
                   (dispatch! storage :get-org-features {} org-user)))
          (.then (fn [{:keys [features]}]
                   (is (contains? (set features) "section-weg")
                       "switching the org to weg-verwaltung also grants section-weg")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-management-type-back-to-miete-clears-section-weg
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-management-type
                     {:email "org@test.local" :management-type "weg-verwaltung"}
                     super-admin)
          (.then (fn [_] (dispatch! storage :admin-set-management-type
                                    {:email "org@test.local" :management-type "mietverwaltung"}
                                    super-admin)))
          (.then (fn [result]
                   (is (= "mietverwaltung" (:management-type result)))
                   (dispatch! storage :get-org-features {} org-user)))
          (.then (fn [{:keys [features]}]
                   (is (not (contains? (set features) "section-weg"))
                       "switching back to mietverwaltung clears the override, reverting to the catalog default (off)")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-list-users-defaults-management-type-to-mietverwaltung
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-list-users {} super-admin)
          (.then (fn [{:keys [users]}]
                   (let [u (first (filter #(= "org@test.local" (:email %)) users))]
                     (is (= "mietverwaltung" (:management-type u))
                         "an org with no management-type set yet defaults to mietverwaltung"))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

;; ---------------------------------------------------------------------------
;; Phase 1: Eigentümer (owner) CRUD + apartment/miteigentumsanteile
;; ---------------------------------------------------------------------------

(deftest create-owner-requires-apartment-and-name
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner {:name "Maria Schmidt"} org-user)
          (.then (fn [result]
                   (is (= :missing-required-fields (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-owner-persists-and-is-org-scoped
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner
                     {:apartment-id "apt-1" :name "Maria Schmidt" :email "maria@example.com"}
                     org-user)
          (.then (fn [result]
                   (is (nil? (:error result)))
                   (is (some? (:owner-id result)))
                   (dispatch! storage :get-owners-by-apartment {:apartment-id "apt-1"} org-user)))
          (.then (fn [{:keys [owners]}]
                   (is (= 1 (count owners)))
                   (is (= "Maria Schmidt" (:owner/name (first owners))))
                   ;; an owner created on another org's apartment must not leak through
                   (dispatch! storage :create-owner
                              {:apartment-id "apt-1" :name "Intruder"}
                              other-org-user)))
          (.then (fn [result]
                   (is (= :not-found (:error result))
                       "an apartment from a different org is not found")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest update-owner-is-org-scoped
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [{:keys [owner-id]}]
                   (dispatch! storage :update-owner {:id owner-id :phone "+49 123"} other-org-user)))
          (.then (fn [result]
                   (is (= :not-found (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest delete-owner-removes-it
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [{:keys [owner-id]}]
                   (dispatch! storage :delete-owner {:id owner-id} org-user)))
          (.then (fn [result]
                   (is (true? (:ok result)))
                   (dispatch! storage :get-owners-by-apartment {:apartment-id "apt-1"} org-user)))
          (.then (fn [{:keys [owners]}]
                   (is (zero? (count owners)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest update-apartment-persists-miteigentumsanteile
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :update-apartment {:id "apt-1" :miteigentumsanteile 500} org-user)
          (.then (fn [res]
                   (is (nil? (:error res)))
                   ((:pull storage) "apt-1" '[*])))
          (.then (fn [apt]
                   (is (= 500 (:apartment/miteigentumsanteile apt))
                       "Miteigentumsanteile (§16 Abs. 2 WEG) must persist")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

;; ---------------------------------------------------------------------------
;; Phase 2: Wirtschaftsplan + the :weg-wirtschaftsplan-readiness graph
;; ---------------------------------------------------------------------------

(deftest create-wirtschaftsplan-requires-property-and-year
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-wirtschaftsplan {:property-id "prop-1"} org-user)
          (.then (fn [result]
                   (is (= :missing-required-fields (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest wirtschaftsplan-defaults-allocation-method-and-status
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-wirtschaftsplan {:property-id "prop-1" :year 2026} org-user)
          (.then (fn [result]
                   (is (nil? (:error result)))
                   (dispatch! storage :get-wirtschaftsplan {:property-id "prop-1" :year 2026} org-user)))
          (.then (fn [{:keys [wirtschaftsplan]}]
                   (is (= "miteigentumsanteile" (:wirtschaftsplan/cost-allocation-method wirtschaftsplan))
                       "§16 Abs. 2 WEG default")
                   (is (= "entwurf" (:wirtschaftsplan/status wirtschaftsplan)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest wirtschaftsplan-readiness-becomes-ready-once-owners-allocation-and-beschluss-all-hold
  ;; Checks the :fire result's own :values (what app.fire-engine.interface/observe!
  ;; resolves to) rather than a persisted property fact — writing that fact is
  ;; app.worker.process/handle-effect!'s job, which only runs once something
  ;; drains the outbox (see bases/worker/test/app/worker/process_test.cljs for
  ;; that half, covered there for the billing-readiness pilot already).
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [_] (dispatch! storage :update-apartment {:id "apt-1" :miteigentumsanteile 1000} org-user)))
          (.then (fn [_] (dispatch! storage :create-wirtschaftsplan {:property-id "prop-1" :year 2026} org-user)))
          (.then (fn [result]
                   (is (false? (get-in result [:fire 0 :values :readiness :ready?]))
                       "not ready yet — the budget Beschluss hasn't passed")
                   (dispatch! storage :get-wirtschaftsplan {:property-id "prop-1" :year 2026} org-user)))
          (.then (fn [{:keys [wirtschaftsplan]}]
                   (dispatch! storage :update-wirtschaftsplan {:id (:db/id wirtschaftsplan) :status "beschlossen"} org-user)))
          (.then (fn [result]
                   (is (true? (get-in result [:fire 0 :values :readiness :ready?]))
                       "owners assigned with MEA summing to 1000, allocation method set, Beschluss angenommen ⇒ ready")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest owner-commands-are-feature-gated-to-section-weg
  (async done
    (let [storage (fresh-storage)]
      ;; feature-gate only consults a per-org override once the catalog's
      ;; own :feature row exists (see core.cljs's org-feature-blocked? —
      ;; missing catalog data can never lock anyone out), so seed one here,
      ;; default-on false, exactly like the real catalog entry in features.cljs.
      (-> ((:transact! storage)
           [{:db/type "feature" :feature/key "section-weg"
             :feature/enabled true :feature/default-on false}] nil)
          (.then (fn [_] (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)))
          (.then (fn [result]
                   (is (= :feature-disabled (:error result))
                       "section-weg defaults off, so create-owner must be blocked")
                   (dispatch! storage :admin-set-management-type
                              {:email "org@test.local" :management-type "weg-verwaltung"}
                              super-admin)))
          (.then (fn [_]
                   (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)))
          (.then (fn [result]
                   (is (nil? (:error result))
                       "once the org is switched to weg-verwaltung, section-weg is granted and create-owner succeeds")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

;; ---------------------------------------------------------------------------
;; Phase 3: Eigentümerversammlung + Beschluss + the :weg-beschluss-ergebnis
;; voting graph. As with Phase 2, the vote outcome is checked on the :fire
;; result's own :values (what observe! resolved to), not a persisted fact.
;; ---------------------------------------------------------------------------

(deftest create-versammlung-requires-property-and-date
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-versammlung {:property-id "prop-1"} org-user)
          (.then (fn [result]
                   (is (= :missing-required-fields (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest versammlung-crud-is-org-scoped
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-versammlung {:property-id "prop-1" :date "2026-05-01"} org-user)
          (.then (fn [result]
                   (is (some? (:versammlung-id result)))
                   (dispatch! storage :get-versammlungen {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [versammlungen]}]
                   (is (= 1 (count versammlungen)))
                   (is (= "geplant" (:eigentuemerversammlung/status (first versammlungen)))
                       "defaults to geplant")
                   (dispatch! storage :create-versammlung {:property-id "prop-1" :date "2026-05-01"} org-user)))
          (.then (fn [{:keys [versammlung-id]}]
                   (dispatch! storage :update-versammlung {:id versammlung-id :status "durchgeführt"} other-org-user)))
          (.then (fn [result]
                   (is (= :not-found (:error result))
                       "a versammlung from a different org is not found")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest delete-versammlung-removes-it
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-versammlung {:property-id "prop-1" :date "2026-05-01"} org-user)
          (.then (fn [{:keys [versammlung-id]}]
                   (dispatch! storage :delete-versammlung {:id versammlung-id} org-user)))
          (.then (fn [result]
                   (is (true? (:ok result)))
                   (dispatch! storage :get-versammlungen {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [versammlungen]}]
                   (is (zero? (count versammlungen)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-beschluss-requires-property-and-title
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss {:property-id "prop-1"} org-user)
          (.then (fn [result]
                   (is (= :missing-required-fields (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest beschluss-defaults-voting-method-and-is-umlaufbeschluss-capable
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss {:property-id "prop-1" :title "Budget 2026"} org-user)
          (.then (fn [result]
                   (is (nil? (:error result)))
                   (dispatch! storage :get-beschluesse {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [beschluesse]}]
                   (let [b (first beschluesse)]
                     (is (= "kopfprinzip" (:beschluss/voting-method b)))
                     (is (= "offen" (:beschluss/status b)))
                     (is (nil? (:beschluss/versammlung-id b))
                         "§23 Abs. 3 WEG — a Beschluss needs no versammlung-id (Umlaufbeschluss)"))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest beschluss-ergebnis-angenommen-when-votes-for-exceeds-against
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss
                     {:property-id "prop-1" :title "Budget 2026" :votes-for 6 :votes-against 3}
                     org-user)
          (.then (fn [result]
                   (is (= "angenommen" (get-in result [:fire 0 :values :ergebnis])))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest beschluss-ergebnis-abgelehnt-on-a-tie
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss
                     {:property-id "prop-1" :title "Budget 2026" :votes-for 5 :votes-against 5}
                     org-user)
          (.then (fn [result]
                   (is (= "abgelehnt" (get-in result [:fire 0 :values :ergebnis]))
                       "a tie does not pass — §25 Abs. 1 WEG requires exceeding the against-votes")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest beschluss-ergebnis-excludes-abstentions-from-the-base
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss
                     {:property-id "prop-1" :title "Budget 2026"
                      :votes-for 3 :votes-against 2 :votes-abstain 10}
                     org-user)
          (.then (fn [result]
                   (is (= "angenommen" (get-in result [:fire 0 :values :ergebnis]))
                       "10 abstentions don't change the outcome — majority is of votes cast, not all owners")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest updating-votes-on-a-beschluss-recomputes-its-ergebnis
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss
                     {:property-id "prop-1" :title "Budget 2026" :votes-for 2 :votes-against 5}
                     org-user)
          (.then (fn [result]
                   (is (= "abgelehnt" (get-in result [:fire 0 :values :ergebnis])))
                   (dispatch! storage :get-beschluesse {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [beschluesse]}]
                   (dispatch! storage :update-beschluss
                              {:id (:db/id (first beschluesse)) :votes-for 8} org-user)))
          (.then (fn [result]
                   (is (= "angenommen" (get-in result [:fire 0 :values :ergebnis]))
                       "raising votes-for past votes-against flips the result")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest beschluss-crud-is-org-scoped
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss {:property-id "prop-1" :title "Budget 2026"} org-user)
          (.then (fn [{:keys [beschluss-id]}]
                   (dispatch! storage :update-beschluss {:id beschluss-id :votes-for 1} other-org-user)))
          (.then (fn [result]
                   (is (= :not-found (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest delete-beschluss-removes-it
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-beschluss {:property-id "prop-1" :title "Budget 2026"} org-user)
          (.then (fn [{:keys [beschluss-id]}]
                   (dispatch! storage :delete-beschluss {:id beschluss-id} org-user)))
          (.then (fn [result]
                   (is (true? (:ok result)))
                   (dispatch! storage :get-beschluesse {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [beschluesse]}]
                   (is (zero? (count beschluesse)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

;; ---------------------------------------------------------------------------
;; Phase 4: Hausgeld payments + the Rücklage-balance fed into the
;; :weg-wirtschaftsplan-readiness graph's :ruecklage-balance leaf fact.
;; ---------------------------------------------------------------------------

(deftest hausgeld-payment-crud-is-org-scoped
  (async done
    (let [storage      (fresh-storage)
          owner-id-box (atom nil)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [{:keys [owner-id]}]
                   (reset! owner-id-box owner-id)
                   (dispatch! storage :create-hausgeld-payment
                              {:owner-id owner-id :year 2026 :month 1 :value 350} org-user)))
          (.then (fn [result]
                   (is (some? (:hausgeld-payment-id result)))
                   (dispatch! storage :get-hausgeld-payments {:owner-id @owner-id-box} other-org-user)))
          (.then (fn [{:keys [hausgeld-payments]}]
                   (is (zero? (count hausgeld-payments))
                       "another org never sees this owner's payments")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest hausgeld-payment-crud-roundtrip
  (async done
    (let [storage      (fresh-storage)
          owner-id-box (atom nil)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [{:keys [owner-id]}]
                   (reset! owner-id-box owner-id)
                   (dispatch! storage :create-hausgeld-payment
                              {:owner-id owner-id :year 2026 :month 1 :value 350 :ruecklage-portion 50} org-user)))
          (.then (fn [{:keys [hausgeld-payment-id]}]
                   (dispatch! storage :update-hausgeld-payment {:id hausgeld-payment-id :paid true} org-user)))
          (.then (fn [result]
                   (is (nil? (:error result)))
                   (dispatch! storage :get-hausgeld-payments {:owner-id @owner-id-box} org-user)))
          (.then (fn [{:keys [hausgeld-payments]}]
                   (is (= 1 (count hausgeld-payments)))
                   (is (true? (:hausgeld-payment/paid (first hausgeld-payments))))
                   (is (= 50 (:hausgeld-payment/ruecklage-portion (first hausgeld-payments))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest hausgeld-ruecklage-portion-feeds-the-wirtschaftsplan-readiness-balance
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [_] (dispatch! storage :update-apartment {:id "apt-1" :miteigentumsanteile 1000} org-user)))
          (.then (fn [_] (dispatch! storage :create-wirtschaftsplan {:property-id "prop-1" :year 2026 :ruecklage-target 2000} org-user)))
          (.then (fn [_] (dispatch! storage :get-owners-by-apartment {:apartment-id "apt-1"} org-user)))
          (.then (fn [{:keys [owners]}]
                   (dispatch! storage :create-hausgeld-payment
                              {:owner-id (:db/id (first owners)) :year 2026 :month 1 :value 350 :ruecklage-portion 50} org-user)))
          (.then (fn [result]
                   (is (true? (get-in result [:fire 0 :values :ruecklage-on-track?]))
                       "a positive ruecklage-balance summed from Hausgeld-payments marks the reserve fund on-track")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest delete-hausgeld-payment-removes-it-and-is-org-scoped
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-owner {:apartment-id "apt-1" :name "Maria Schmidt"} org-user)
          (.then (fn [{:keys [owner-id]}]
                   (dispatch! storage :create-hausgeld-payment
                              {:owner-id owner-id :year 2026 :month 1 :value 350} org-user)))
          (.then (fn [{:keys [hausgeld-payment-id]}]
                   (dispatch! storage :delete-hausgeld-payment {:id hausgeld-payment-id} other-org-user)))
          (.then (fn [result]
                   (is (= :not-found (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

;; ---------------------------------------------------------------------------
;; Phase 5: Jahresabrechnung (annual settlement, §28 WEG). Per-owner
;; Nachzahlung/Guthaben is computed client-side (see WEG/Jahresabrechnung.tsx),
;; so only entity CRUD is tested here.
;; ---------------------------------------------------------------------------

(deftest create-jahresabrechnung-requires-property-and-year
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-jahresabrechnung {:property-id "prop-1"} org-user)
          (.then (fn [result]
                   (is (= :missing-required-fields (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest jahresabrechnung-defaults-status-and-costs
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)
          (.then (fn [result]
                   (is (nil? (:error result)))
                   (dispatch! storage :get-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)))
          (.then (fn [{:keys [jahresabrechnung]}]
                   (is (= "entwurf" (:jahresabrechnung/status jahresabrechnung)))
                   (is (= 0 (:jahresabrechnung/actual-total-costs jahresabrechnung)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest update-jahresabrechnung-persists-actual-costs-and-is-org-scoped
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)
          (.then (fn [{:keys [jahresabrechnung-id]}]
                   (dispatch! storage :update-jahresabrechnung
                              {:id jahresabrechnung-id :actual-total-costs 12000 :status "versendet"} other-org-user)))
          (.then (fn [result]
                   (is (= :not-found (:error result))
                       "a Jahresabrechnung from a different org is not found")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest update-jahresabrechnung-persists-actual-costs
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)
          (.then (fn [{:keys [jahresabrechnung-id]}]
                   (dispatch! storage :update-jahresabrechnung
                              {:id jahresabrechnung-id :actual-total-costs 12000 :status "versendet"} org-user)))
          (.then (fn [_] (dispatch! storage :get-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)))
          (.then (fn [{:keys [jahresabrechnung]}]
                   (is (= 12000 (:jahresabrechnung/actual-total-costs jahresabrechnung)))
                   (is (= "versendet" (:jahresabrechnung/status jahresabrechnung)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest delete-jahresabrechnung-removes-it
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)
          (.then (fn [{:keys [jahresabrechnung-id]}]
                   (dispatch! storage :delete-jahresabrechnung {:id jahresabrechnung-id} org-user)))
          (.then (fn [result]
                   (is (true? (:ok result)))
                   (dispatch! storage :get-jahresabrechnung {:property-id "prop-1" :year 2026} org-user)))
          (.then (fn [{:keys [jahresabrechnung]}]
                   (is (nil? jahresabrechnung))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
