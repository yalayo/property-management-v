(ns app.controller.property-controlling-test
  "Integration tests for the records behind Objekt-Controlling (recurring
  expenses, cashflow entries, cost allocations), driven through the real
  controller/dispatch against the in-memory storage. The monthly overview and
  Soll/Ist check are computed by the client and tested in
  projects/frontend/ui/lib/controlling.test.ts."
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
    :property/organization-id "org-1" :property/name "Holunderweg 4"}
   {:db/id "apt-1" :db/type "apartment"
    :apartment/organization-id "org-1" :apartment/property-id "prop-1" :apartment/code "WE1"}
   {:db/id "rp-1" :db/type "rent-payment"
    :rent-payment/organization-id "org-1" :rent-payment/apartment-id "apt-1"
    :rent-payment/year 2026 :rent-payment/month 11
    :rent-payment/kaltmiete 900 :rent-payment/nebenkosten-warm 150}])

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command
                         :data data :env nil :user user})))

(deftest deleting-a-cost-removes-its-apartment-cost-allocations
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "heizkosten" :name "Heizkosten" :year 2026 :value 1200}
                     org-user)
          (.then (fn [{:keys [cost-id]}]
                   (dispatch! storage :create-apartment-cost
                              {:apartment-id "apt-1" :line "heizkosten" :name "Heizkosten"
                               :year 2026 :value 0 :verteiler 1000 :anteil 50}
                              org-user)
                   (js/Promise.resolve cost-id)))
          (.then (fn [cost-id] (dispatch! storage :delete-cost {:id cost-id} org-user)))
          (.then (fn [_] (dispatch! storage :get-apartment-costs {:apartment-id "apt-1"} org-user)))
          (.then (fn [{:keys [costs]}]
                   (is (empty? costs) "the stale apartment-cost allocation was excised along with its cost line")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest deleting-a-cost-does-not-touch-another-propertys-allocations-for-the-same-line
  (async done
    (let [storage (ig/init-key ::storage-iface/memory
                    {:tx-data (conj seed-tx
                                     {:db/id "prop-2" :db/type "property"
                                      :property/organization-id "org-1" :property/name "Birkenallee 2"}
                                     {:db/id "apt-2" :db/type "apartment"
                                      :apartment/organization-id "org-1" :apartment/property-id "prop-2"
                                      :apartment/code "WE1"})})]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "heizkosten" :name "Heizkosten" :year 2026 :value 1200}
                     org-user)
          (.then (fn [_] (dispatch! storage :create-cost
                                     {:property-id "prop-2" :line "heizkosten" :name "Heizkosten" :year 2026 :value 600}
                                     org-user)))
          (.then (fn [_] (dispatch! storage :create-apartment-cost
                                     {:apartment-id "apt-2" :line "heizkosten" :name "Heizkosten"
                                      :year 2026 :value 0 :verteiler 1000 :anteil 50}
                                     org-user)))
          (.then (fn [_] (dispatch! storage :get-costs {:property-id "prop-1"} org-user)))
          (.then (fn [{:keys [costs]}]
                   (dispatch! storage :delete-cost {:id (:db/id (first costs))} org-user)))
          (.then (fn [_] (dispatch! storage :get-apartment-costs {:apartment-id "apt-2"} org-user)))
          (.then (fn [{:keys [costs]}]
                   (is (= 1 (count costs)) "prop-2's own apartment-cost allocation for the same line/year survives")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest controlling-lists-cover-the-whole-org-unless-a-property-is-given
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})
          entry   (fn [property-id year]
                    (dispatch! storage :create-property-cashflow-entry
                               {:property-id property-id :type "expense" :category "other-expense"
                                :amount 10 :year year :month 1} org-user))
          listed  (fn [data user]
                    (.then (dispatch! storage :get-property-cashflow-entries data user)
                           (fn [r] (set (map (juxt :property-id :year) (:property-cashflow-entries r))))))]
      (-> (js/Promise.all #js [(entry "prop-1" 2025) (entry "prop-1" 2026) (entry "prop-2" 2026)])
          (.then (fn [_] (js/Promise.all #js [(listed {} org-user)
                                              (listed {:property-id "prop-1" :year 2026} org-user)
                                              (listed {} other-org-user)])))
          (.then (fn [[all scoped other]]
                   (is (= #{["prop-1" 2025] ["prop-1" 2026] ["prop-2" 2026]} all))
                   (is (= #{["prop-1" 2026]} scoped))
                   (is (empty? other))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest property-controlling-is-org-scoped
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-property-recurring-expense
                     {:property-id "prop-1" :label "Stadtwerke München" :category "utility-provider-costs"}
                     org-user)
          (.then (fn [_] (dispatch! storage :get-property-recurring-expenses {:property-id "prop-1"} other-org-user)))
          (.then (fn [{:keys [property-recurring-expenses]}]
                   (is (empty? property-recurring-expenses) "other org sees no recurring expenses")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
