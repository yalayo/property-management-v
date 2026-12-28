(ns app.controller.revalidation-test
  "Integration tests for :query-batch — a client keeps results with their
  version and is told whether they are still current."
  (:require [clojure.test :refer [deftest is testing async]]
            [integrant.core :as ig]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user   {:org-id "org-1" :email "a@test.local" :user-id "acc-1" :plan "done_by_you" :market "DE"})
(def ^:private other-user {:org-id "org-2" :email "b@test.local" :user-id "acc-2" :plan "done_by_you" :market "DE"})
(def ^:private superadmin {:org-id "org-3" :email "s@test.local" :user-id "acc-3" :superadmin true})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "org-2" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "acc-1" :db/type "account" :account/email "a@test.local"}
   {:db/id "mem-1" :db/type "membership" :membership/account-id "acc-1" :membership/organization-id "org-1"}
   {:db/id "ten-1" :db/type "tenant" :tenant/organization-id "org-1" :tenant/first-name "Ada"}
   {:db/id "cost-1" :db/type "cost" :cost/organization-id "org-1" :cost/line "water"}])

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {:tx-data seed-tx}))

(defn- dispatch! [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command :data data :env nil :user user})))

(defn- batch!
  "Runs `commands`, each with its version from an earlier batch, if any."
  ([storage user commands] (batch! storage user commands nil))
  ([storage user commands versions]
   (dispatch! storage :query-batch
              {:queries (map-indexed (fn [i c] {:command c :data {} :known (get versions i)}) commands)}
              user)))

(defn- unchanged [answer] (mapv #(boolean (:not-modified %)) (:results answer)))

(defn- run-async [done p]
  (-> p
      (.catch (fn [e] (is false (str "threw: " e "\n" (.-stack e)))))
      (.finally done)))

(def ^:private lists [:get-tenants :get-all-costs :get-org-features])

(deftest nothing-is-sent-again-until-it-changes
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (-> (batch! storage org-user lists)
            (.then (fn [_] (batch! storage org-user lists)))
            (.then (fn [{:keys [results versions]}]
                     (is (= ["Ada"] (map :tenant/first-name (:tenants (first results)))))
                     (is (every? some? versions))
                     (batch! storage org-user lists versions)))
            (.then (fn [{:keys [versions] :as answer}]
                     (is (= [true true true] (unchanged answer)))
                     (.then (dispatch! storage :update-tenant {:id "ten-1" :first-name "Grace"} org-user)
                            (fn [_] (batch! storage org-user lists versions)))))
            (.then (fn [{:keys [results versions] :as answer}]
                     (testing "only the list that was written to is sent"
                       (is (= [false true true] (unchanged answer)))
                       (is (= ["Grace"] (map :tenant/first-name (:tenants (first results))))))
                     (.then (dispatch! storage :delete-cost {:id "cost-1"} org-user)
                            (fn [_] (batch! storage org-user lists versions)))))
            (.then (fn [{:keys [results] :as answer}]
                     (testing "a deletion counts as a change"
                       (is (= [true false true] (unchanged answer)))
                       (is (empty? (:costs (second results))))))))))))

(deftest an-empty-list-is-kept-too-and-notices-its-first-entry
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (-> (batch! storage other-user [:get-tenants])
            (.then (fn [{:keys [versions]}]
                     (is (some? (first versions)))
                     (.then (dispatch! storage :create-cost {:property-id "p" :line "water" :name "W" :year 2026 :value 1} other-user)
                            (fn [_] (batch! storage other-user [:get-tenants] versions)))))
            (.then (fn [{:keys [versions] :as answer}]
                     (is (= [true] (unchanged answer)))
                     (.then (storage-iface/transact! [{:db/type "tenant" :tenant/organization-id "org-2"}] {:org-id "org-2"})
                            (fn [_] (batch! storage other-user [:get-tenants] versions)))))
            (.then (fn [answer]
                     (is (= [false] (unchanged answer)))
                     (is (= 1 (count (:tenants (first (:results answer)))))))))))))

(deftest whose-write-counts
  (async done
    (let [storage (fresh-storage)
          after   (fn [write]
                    (-> (batch! storage org-user [:get-tenants])
                        (.then (fn [{:keys [versions]}]
                                 (.then (write) (fn [_] (batch! storage org-user [:get-tenants] versions)))))
                        (.then (comp first unchanged))))
          write   (fn [meta] #(storage-iface/transact! [{:db/id "ten-x" :db/type "tenant" :tenant/organization-id "org-1"}] meta))]
      (run-async done
        (-> (after (write {:org-id "org-2"}))
            (.then (fn [same?] (is (true? same?) "another organization's write does not")
                     (after (write {}))))
            (.then (fn [same?] (is (false? same?) "a write without organization does")
                     (after (write {:org-id "org-3" :superadmin true}))))
            (.then (fn [same?] (is (false? same?) "a superadmin's write does"))))))))

(deftest switching-off-a-feature-is-noticed
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (-> (batch! storage org-user [:get-org-features])
            (.then (fn [_] (batch! storage org-user [:get-org-features :get-tenants])))
            (.then (fn [{:keys [versions]}]
                     (.then (dispatch! storage :admin-set-org-feature
                                       {:email "a@test.local" :feature-key "section-tenants" :enabled false} superadmin)
                            (fn [r]
                              (is (:ok r))
                              (batch! storage org-user [:get-org-features :get-tenants] versions)))))
            (.then (fn [answer]
                     (is (false? (first (unchanged answer)))))))))))

(deftest a-version-is-only-good-for-the-user-it-was-given-to
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (-> (batch! storage org-user [:get-tenants])
            (.then (fn [{:keys [versions]}]
                     (js/Promise.all #js [(batch! storage other-user [:get-tenants] versions)
                                          (batch! storage (assoc org-user :market "UK") [:get-tenants] versions)
                                          (batch! storage org-user [:get-tenants] ["nonsense"])
                                          (batch! storage org-user [:get-tenants] [{:tx 99}])])))
            (.then (fn [answers]
                     (is (= [[false] [false] [false] [false]] (mapv unchanged answers)))
                     (is (empty? (:tenants (first (:results (first answers)))))))))))))

(deftest what-must-not-be-kept-has-no-version
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (-> (batch! storage superadmin [:admin-list-users :admin-list-features])
            (.then (fn [{:keys [versions]}]
                     (is (= [nil nil] versions) "admin lists read other organizations")
                     (batch! storage (assoc org-user :role "admin") [:get-audit-log nil])))
            (.then (fn [{:keys [results versions]}]
                     (is (= [nil nil] versions))
                     (is (= :unknown-entity (:error (second results))))
                     (batch! storage nil [:get-tenants])))
            (.then (fn [{:keys [results versions]}]
                     (is (= [nil] versions))
                     (is (= :unauthorized (:error (first results)))))))))))
