(ns app.controller.audit-meta-test
  "Integration tests for the generalized audit-stamping wrapper
  (with-audit-meta) and the :get-audit-log read, driven through the real
  controller/dispatch against the in-memory storage."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private admin-user {:org-id "org-1" :email "admin@test.local" :user-id "acct-1" :role "admin" :plan "done_by_you"})
(def ^:private member-user {:org-id "org-1" :email "member@test.local" :user-id "acct-2" :role "member" :plan "done_by_you"})
(def ^:private other-org-admin {:org-id "org-2" :email "otheradmin@test.local" :user-id "acct-3" :role "admin" :plan "done_by_you"})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "org-2" :db/type "organization" :organization/plan "done_by_you"}])

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command
                         :data data :env nil :user user})))

(deftest writes-are-stamped-with-the-acting-user
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "insurance" :name "Insurance" :year 2026 :value 100}
                     member-user)
          (.then (fn [{:keys [cost-id]}]
                   (-> (storage-iface/history cost-id)
                       (.then (fn [facts]
                                (let [meta (:tx-meta (first facts))]
                                  (is (= "member@test.local" (:actor-email meta)))
                                  (is (= "acct-2" (:actor-id meta)))
                                  (is (= "org-1" (:org-id meta)))
                                  (is (nil? (:impersonated-by meta)))
                                  (done)))))))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest impersonation-is-preserved-alongside-actor-info
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})
          impersonating-admin (assoc admin-user :impersonated-by "super@test.local")]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "insurance" :name "Insurance" :year 2026 :value 100}
                     impersonating-admin)
          (.then (fn [{:keys [cost-id]}]
                   (-> (storage-iface/history cost-id)
                       (.then (fn [facts]
                                (let [meta (:tx-meta (first facts))]
                                  (is (= "admin@test.local" (:actor-email meta)))
                                  (is (= "super@test.local" (:impersonated-by meta)))
                                  (done)))))))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest audit-log-is-org-scoped-and-admin-only
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "insurance" :name "Insurance" :year 2026 :value 100}
                     member-user)
          (.then (fn [_] (dispatch! storage :get-audit-log {} admin-user)))
          (.then (fn [res]
                   (is (some? (:transactions res)) "org admin can read the log")
                   (is (some #(= "member@test.local" (get-in % [:tx-meta :actor-email])) (:transactions res))
                       "the member's write shows up")
                   (dispatch! storage :get-audit-log {} other-org-admin)))
          (.then (fn [res]
                   (is (empty? (:transactions res)) "other org sees none of org-1's activity")
                   (dispatch! storage :get-audit-log {} member-user)))
          (.then (fn [res]
                   (is (= :forbidden (:error res)) "non-admin cannot read the audit log")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
