(ns app.controller.fire-test
  "Integration tests for the FIRE per-user feature gate (fire-architecture)
  and the :observe/:get-my-features/:admin-set-user-feature commands, driven
  through the real controller/dispatch against the in-memory storage."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]
            [app.billing-graph.interface :as billing-graph]))

;; Registry is a shared defonce atom — register the pilot graph once so
;; :observe has something to evaluate.
(billing-graph/register!)

(def ^:private super-admin {:superadmin true :email "super@test.local" :user-id "acct-0"})
(def ^:private plain-user  {:email "member@test.local" :user-id "acct-1"})
;; :plan bypasses the unrelated trial-access gate (create-apartment-cost,
;; create-rent-payment and update-property's trial-gated siblings all check
;; it) — nothing to do with fire-architecture, just a prerequisite to reach
;; the handlers under test here at all.
(def ^:private org-user    {:email "org@test.local" :user-id "acct-3" :org-id "org-1" :plan "done_by_you"})

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command
                         :data data :env nil :user user})))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {}))

(defn- fresh-storage-with-account []
  (ig/init-key ::storage-iface/memory
               {:tx-data [{:db/id (:user-id plain-user) :db/type "account"
                           :account/email (:email plain-user) :account/name "Member"}]}))

;; A property/apartment with a tenant, a matching rent-payment and an iban —
;; everything billing-readiness needs except the one apartment-cost line the
;; test below creates through the real :create-apartment-cost command, so
;; that write is the one thing that tips has-all-costs? to true and readiness
;; to :ready? true.
(defn- fresh-storage-ready-to-bill []
  (ig/init-key ::storage-iface/memory
               {:tx-data [{:db/id "prop-1" :db/type "property"
                           :property/organization-id "org-1" :property/iban "DE00TEST"}
                          {:db/id "apt-1" :db/type "apartment"
                           :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
                          {:db/id "tenant-1" :db/type "tenant"
                           :tenant/organization-id "org-1" :tenant/apartment-id "apt-1"
                           :tenant/start-date "2026-01-01"}
                          {:db/id "cost-1" :db/type "cost"
                           :cost/organization-id "org-1" :cost/property-id "prop-1"
                           :cost/year 2026 :cost/line "heating"}
                          {:db/id "rp-1" :db/type "rent-payment"
                           :rent-payment/organization-id "org-1" :rent-payment/apartment-id "apt-1"
                           :rent-payment/year 2026 :rent-payment/month 1 :rent-payment/value 500}]}))

(deftest observe-is-blocked-without-a-user-override
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :observe
                     {:process-id "proc-1" :graph-id billing-graph/graph-id :facts []}
                     plain-user)
          (.then (fn [result]
                   (is (= :feature-disabled (:error result)))
                   (is (= "fire-architecture" (:feature result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest superadmin-bypasses-the-gate
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :observe
                     {:process-id "proc-1" :graph-id billing-graph/graph-id
                      :facts [[:db/add "proc-1" :has-tenant? true]
                              [:db/add "proc-1" :has-all-costs? true]
                              [:db/add "proc-1" :has-payments? true]
                              [:db/add "proc-1" :has-iban? true]]}
                     super-admin)
          (.then (fn [result]
                   (is (= :ok (:status result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-grant-unblocks-observe-for-that-user-only
  (async done
    (let [storage (fresh-storage)
          other-user (assoc plain-user :user-id "acct-2" :email "other@test.local")]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :get-my-features {} plain-user)))
          (.then (fn [{:keys [features]}]
                   (is (= ["fire-architecture"] features))
                   (dispatch! storage :observe
                              {:process-id "proc-2" :graph-id billing-graph/graph-id :facts []}
                              plain-user)))
          (.then (fn [result]
                   (is (= :ok (:status result)) "granted user can now observe")
                   (dispatch! storage :get-my-features {} other-user)))
          (.then (fn [{:keys [features]}]
                   (is (= [] features) "grant does not leak to a different user")
                   (dispatch! storage :observe
                              {:process-id "proc-3" :graph-id billing-graph/graph-id :facts []}
                              other-user)))
          (.then (fn [result]
                   (is (= :feature-disabled (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-revoke-reblocks-the-user
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :admin-set-user-feature
                                    {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled false}
                                    super-admin)))
          (.then (fn [_] (dispatch! storage :observe
                                    {:process-id "proc-4" :graph-id billing-graph/graph-id :facts []}
                                    plain-user)))
          (.then (fn [result]
                   (is (= :feature-disabled (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-diff-process-graphs-is-superadmin-only
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-diff-process-graphs
                     {:process-ids ["proc-1"] :graph-id-a billing-graph/graph-id :graph-id-b billing-graph/graph-id}
                     plain-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-diff-process-graphs-compares-two-registered-graphs
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :observe
                     {:process-id "proc-diff"
                      :graph-id   billing-graph/graph-id
                      :facts      [[:db/add "proc-diff" :has-tenant? true]
                                   [:db/add "proc-diff" :has-all-costs? true]
                                   [:db/add "proc-diff" :has-payments? true]
                                   [:db/add "proc-diff" :has-iban? true]]}
                     super-admin)
          (.then (fn [_] (dispatch! storage :admin-diff-process-graphs
                                    {:process-ids ["proc-diff"]
                                     :graph-id-a  billing-graph/graph-id
                                     :graph-id-b  billing-graph/graph-id}
                                    super-admin)))
          (.then (fn [result]
                   (is (true? (get-in result ["proc-diff" :same?]))
                       "a graph compared against itself always agrees")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-user-feature-nil-clears-the-override
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :observe
                                    {:process-id "proc-clear" :graph-id billing-graph/graph-id :facts []}
                                    plain-user)))
          (.then (fn [result]
                   (is (= :ok (:status result)) "granted before clearing")
                   (dispatch! storage :admin-set-user-feature
                              {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled nil}
                              super-admin)))
          (.then (fn [_] (dispatch! storage :observe
                                    {:process-id "proc-clear-2" :graph-id billing-graph/graph-id :facts []}
                                    plain-user)))
          (.then (fn [result]
                   (is (= :feature-disabled (:error result))
                       "clearing the override (not just setting false) reverts to default-off")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-user-feature-by-email-grants-access
  (async done
    (let [storage (fresh-storage-with-account)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:email (:email plain-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [result]
                   (is (= {:ok true} result))
                   (dispatch! storage :observe
                              {:process-id "proc-email" :graph-id billing-graph/graph-id :facts []}
                              plain-user)))
          (.then (fn [result]
                   (is (= :ok (:status result)) "email-granted user can now observe")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-user-feature-reports-not-found-for-an-unknown-email
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:email "nobody@test.local" :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [result]
                   (is (= :not-found (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-list-user-features-reflects-the-override
  (async done
    (let [storage (fresh-storage-with-account)]
      (-> (dispatch! storage :admin-list-user-features {:email (:email plain-user)} super-admin)
          (.then (fn [result]
                   (let [f (->> (:features result) (some #(when (= "fire-architecture" (:key %)) %)))]
                     (is (= (:user-id plain-user) (:user-id result)))
                     (is (some? f))
                     (is (false? (:effective f)) "no override yet, default-on false")
                     (dispatch! storage :admin-set-user-feature
                                {:email (:email plain-user) :feature-key "fire-architecture" :enabled true}
                                super-admin))))
          (.then (fn [_] (dispatch! storage :admin-list-user-features {:email (:email plain-user)} super-admin)))
          (.then (fn [result]
                   (let [f (->> (:features result) (some #(when (= "fire-architecture" (:key %)) %)))]
                     (is (true? (:effective f)) "override now makes it effective")
                     (done))))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-list-user-features-is-superadmin-only
  (async done
    (let [storage (fresh-storage-with-account)]
      (-> (dispatch! storage :admin-list-user-features {:email (:email plain-user)} plain-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

;; ── Domain-triggered observations (not the :observe command itself) ────────
;; Covers app.controller.core/observe-nk-readiness! and its six call sites:
;; creating a tenant/apartment-cost/rent-payment, or updating a property's
;; iban, should feed the billing-readiness graph inline and attach the
;; result to the command's own response under :fire — the only way
;; app.worker.handler/command's generic kick/notify branch learns an outbox
;; row needs draining (see that fn's kick-fire-results!, and
;; app.worker.process's alarm, which only ever retries, never performs the
;; first drain on its own).

(deftest create-apartment-cost-attaches-fire-results-when-enabled
  (async done
    (let [storage (fresh-storage-ready-to-bill)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id org-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :create-apartment-cost
                                    {:apartment-id "apt-1" :line "heating" :name "Heating"
                                     :year 2026 :value 100}
                                    org-user)))
          (.then (fn [result]
                   (is (some? (:cost-id result)) "the real write still happened")
                   (is (= 1 (count (:fire result))) "one fire-result for the one apartment touched")
                   (let [fire-result (first (:fire result))]
                     (is (= "nk-readiness:apt-1:2026" (:process-id fire-result)))
                     (is (= :ok (:status fire-result)))
                     (is (true? (get-in fire-result [:values :readiness :ready?]))
                         "every readiness input was satisfied by the fixture + this write")
                     (is (= [{:type "billing/readiness-changed" :property-id "prop-1"
                              :ready? true :missing #{}}]
                            (:effects fire-result))
                         "ready? true, with no missing requirements, for the kick/notify branch to drain"))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-apartment-cost-omits-fire-when-flag-is-off
  (async done
    (let [storage (fresh-storage-ready-to-bill)]
      (-> (dispatch! storage :create-apartment-cost
                     {:apartment-id "apt-1" :line "heating" :name "Heating" :year 2026 :value 100}
                     org-user)
          (.then (fn [result]
                   (is (some? (:cost-id result)) "the real write still happens without the flag")
                   (is (not (contains? result :fire))
                       "no FIRE side-observation at all for a user without the per-user override")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-rent-payment-attaches-fire-results-when-enabled
  (async done
    (let [storage (fresh-storage-ready-to-bill)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id org-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :create-rent-payment
                                    {:apartment-id "apt-1" :year 2026 :month 2 :value 500}
                                    org-user)))
          (.then (fn [result]
                   (is (some? (:rent-payment-id result)))
                   (is (= 1 (count (:fire result))))
                   (is (= "nk-readiness:apt-1:2026" (:process-id (first (:fire result)))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest update-property-iban-fans-out-fire-results-to-every-apartment
  (async done
    (let [storage (fresh-storage-ready-to-bill)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id org-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :update-property
                                    {:id "prop-1" :iban "DE00NEWIBAN"}
                                    org-user)))
          (.then (fn [result]
                   (is (= 1 (count (:fire result)))
                       "one fire-result per apartment on that property, re-observed on the IBAN change")
                   (is (= "nk-readiness:apt-1:2026" (:process-id (first (:fire result)))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-user-feature-is-superadmin-only
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     plain-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
