(ns app.controller.property-controlling-test
  "Integration tests for Objekt-Controlling (property-level current-month
  liquidity dashboard + Soll/Ist recurring-payment check), driven through
  the real controller/dispatch against the in-memory storage. Exercises
  handle-get-property-monthly-overview! and its Soll/Ist logic together
  since they're private helpers inside core.cljs rather than a separate
  pure-logic namespace (unlike app.controller.features)."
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

(deftest monthly-overview-derives-rent-income-and-sums-expenses
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-property-cashflow-entry
                     {:property-id "prop-1" :type "expense" :category "heating-operating-costs"
                      :amount 200 :year 2026 :month 11}
                     org-user)
          (.then (fn [_] (dispatch! storage :get-property-monthly-overview
                                     {:property-id "prop-1" :year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   (is (= 900 (get-in overview [:income :from-kaltmiete])))
                   (is (= 150 (get-in overview [:income :from-nebenkosten])))
                   (is (= 1050 (get-in overview [:income :total])))
                   (is (= 200 (get-in overview [:expenses "heating-operating-costs"])))
                   (is (= 200 (get-in overview [:expenses :total])))
                   (is (= 850 (:surplus overview)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest soll-ist-flags-recurring-payment-missing-two-months
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-property-recurring-expense
                     {:property-id "prop-1" :label "Stadtwerke München" :category "utility-provider-costs"}
                     org-user)
          (.then (fn [{:keys [id]}]
                   ;; Last paid in August; viewed month is November, so
                   ;; September and October are fully-elapsed and missing.
                   (dispatch! storage :create-property-cashflow-entry
                              {:property-id "prop-1" :type "expense" :category "utility-provider-costs"
                               :amount 95 :year 2026 :month 8 :recurring-expense-id id}
                              org-user)))
          (.then (fn [_] (dispatch! storage :get-property-monthly-overview
                                     {:property-id "prop-1" :year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   (let [issues (:soll-ist-issues overview)]
                     (is (= 1 (count issues)))
                     (is (= 2 (:months-missing (first issues))))
                     (is (= "Stadtwerke München" (:label (first issues)))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest soll-ist-does-not-flag-recently-paid-recurring-expense
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-property-recurring-expense
                     {:property-id "prop-1" :label "Gebäudeversicherung" :category "heating-operating-costs"}
                     org-user)
          (.then (fn [{:keys [id]}]
                   ;; Paid last month (October) — November (viewed) itself
                   ;; is never counted as missing, so this is 0 months behind.
                   (dispatch! storage :create-property-cashflow-entry
                              {:property-id "prop-1" :type "expense" :category "heating-operating-costs"
                               :amount 60 :year 2026 :month 10 :recurring-expense-id id}
                              org-user)))
          (.then (fn [_] (dispatch! storage :get-property-monthly-overview
                                     {:property-id "prop-1" :year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   (is (empty? (:soll-ist-issues overview)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest monthly-overview-includes-apartment-nebenkosten-share
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "heizkosten" :name "Heizkosten" :year 2026 :value 1200}
                     org-user)
          (.then (fn [_] (dispatch! storage :create-apartment-cost
                                     {:apartment-id "apt-1" :line "heizkosten" :name "Heizkosten"
                                      :year 2026 :value 0 :verteiler 1000 :anteil 50}
                                     org-user)))
          (.then (fn [_] (dispatch! storage :get-property-monthly-overview
                                     {:property-id "prop-1" :year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   ;; Apartment's annual share: 1200 * 50/1000 = 60 -> spread over 12 months = 5.
                   (is (= 5 (get-in overview [:expenses :nebenkosten-share])))
                   (is (= 5 (get-in overview [:expenses :total])))
                   (is (= 1045 (:surplus overview)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest deleting-a-cost-removes-its-apartment-cost-allocations-and-its-nk-share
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
                   (dispatch! storage :get-property-monthly-overview
                              {:property-id "prop-1" :year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   (is (nil? (get-in overview [:expenses :nebenkosten-share]))
                       "with the cost line and its allocation both gone, no share is left to fold in")
                   (is (= 0 (get-in overview [:expenses :total])))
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

(def ^:private multi-property-seed-tx
  (conj seed-tx
        {:db/id "prop-2" :db/type "property"
         :property/organization-id "org-1" :property/name "Birkenallee 2"}
        {:db/id "apt-2" :db/type "apartment"
         :apartment/organization-id "org-1" :apartment/property-id "prop-2" :apartment/code "WE1"}
        {:db/id "rp-2" :db/type "rent-payment"
         :rent-payment/organization-id "org-1" :rent-payment/apartment-id "apt-2"
         :rent-payment/year 2026 :rent-payment/month 11
         :rent-payment/kaltmiete 700 :rent-payment/nebenkosten-warm 100}))

(deftest org-monthly-controlling-overview-sums-across-properties
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data multi-property-seed-tx})]
      (-> (dispatch! storage :create-property-recurring-expense
                     {:property-id "prop-2" :label "Gebäudeversicherung" :category "heating-operating-costs"}
                     org-user)
          (.then (fn [{:keys [id]}]
                   ;; Last paid in August for prop-2; by November that's 2 fully-elapsed months missing.
                   (dispatch! storage :create-property-cashflow-entry
                              {:property-id "prop-2" :type "expense" :category "heating-operating-costs"
                               :amount 50 :year 2026 :month 8 :recurring-expense-id id}
                              org-user)))
          (.then (fn [_] (dispatch! storage :create-property-cashflow-entry
                                     {:property-id "prop-1" :type "expense" :category "heating-operating-costs"
                                      :amount 200 :year 2026 :month 11}
                                     org-user)))
          (.then (fn [_] (dispatch! storage :get-org-monthly-controlling-overview
                                     {:year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   ;; prop-1: 900+150 income, 200 expense -> surplus 850
                   ;; prop-2: 700+100 income, 0 expense this month -> surplus 800
                   (is (= 1850 (:total-income overview)))
                   (is (= 200 (:total-expenses overview)))
                   (is (= 1650 (:surplus overview)))
                   (is (= 2 (count (:by-property overview))))
                   (let [issues (:soll-ist-issues overview)]
                     (is (= 1 (count issues)))
                     (is (= "Birkenallee 2" (:property-name (first issues))))
                     (is (= 2 (:months-missing (first issues)))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest org-monthly-controlling-overview-includes-nebenkosten-share
  (async done
    (let [storage (ig/init-key ::storage-iface/memory {:tx-data multi-property-seed-tx})]
      (-> (dispatch! storage :create-cost
                     {:property-id "prop-1" :line "heizkosten" :name "Heizkosten" :year 2026 :value 1200}
                     org-user)
          (.then (fn [_] (dispatch! storage :create-apartment-cost
                                     {:apartment-id "apt-1" :line "heizkosten" :name "Heizkosten"
                                      :year 2026 :value 0 :verteiler 1000 :anteil 50}
                                     org-user)))
          (.then (fn [_] (dispatch! storage :get-org-monthly-controlling-overview
                                     {:year 2026 :month 11} org-user)))
          (.then (fn [overview]
                   ;; prop-1 gets the 1200*50/1000=60 annual share -> 5/month on top of its
                   ;; (zero, here) manual cashflow expenses; prop-2 is untouched.
                   (let [prop-1 (first (filter #(= "prop-1" (:property-id %)) (:by-property overview)))
                         prop-2 (first (filter #(= "prop-2" (:property-id %)) (:by-property overview)))]
                     (is (= 5 (:expenses prop-1)))
                     (is (= 0 (:expenses prop-2)))
                     (is (= 5 (:total-expenses overview))))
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
