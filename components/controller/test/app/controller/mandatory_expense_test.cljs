(ns app.controller.mandatory-expense-test
  "Integration tests for mandatory-expense-config, driven through the real
  controller/dispatch against the in-memory storage."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user       {:org-id "org-1" :email "user@test.local" :plan "done_by_you"})
(def ^:private other-org-user {:org-id "org-2" :email "other@test.local" :plan "done_by_you"})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "org-2" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "prop-1" :db/type "property"
    :property/organization-id "org-1" :property/name "Viehauser Berg"}])

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command
                         :data data :env nil :user user})))

(deftest set-mandatory-expense-configs-creates-rows
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :set-mandatory-expense-configs
                     {:property-id "prop-1" :expense-type-keys ["property-tax" "insurance"]}
                     org-user)
          (.then (fn [res]
                   (is (:ok res))
                   (dispatch! storage :get-mandatory-expense-configs {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [mandatory-expense-configs]}]
                   (is (= #{"property-tax" "insurance"}
                          (set (map :mandatory-expense-config/expense-type-key mandatory-expense-configs))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest set-mandatory-expense-configs-diffs-against-existing
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :set-mandatory-expense-configs
                     {:property-id "prop-1" :expense-type-keys ["property-tax" "insurance"]}
                     org-user)
          ;; drop insurance, add heating — property-tax should be left untouched
          (.then (fn [_] (dispatch! storage :set-mandatory-expense-configs
                                     {:property-id "prop-1" :expense-type-keys ["property-tax" "heating"]}
                                     org-user)))
          (.then (fn [res]
                   (is (:ok res))
                   (dispatch! storage :get-mandatory-expense-configs {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [mandatory-expense-configs]}]
                   (is (= #{"property-tax" "heating"}
                          (set (map :mandatory-expense-config/expense-type-key mandatory-expense-configs))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest mandatory-expense-configs-are-org-scoped
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :set-mandatory-expense-configs
                     {:property-id "prop-1" :expense-type-keys ["property-tax"]}
                     org-user)
          (.then (fn [_] (dispatch! storage :get-mandatory-expense-configs {:property-id "prop-1"} other-org-user)))
          (.then (fn [{:keys [mandatory-expense-configs]}]
                   (is (empty? mandatory-expense-configs) "other org sees no configs")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
