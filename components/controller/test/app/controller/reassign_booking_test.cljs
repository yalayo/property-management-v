(ns app.controller.reassign-booking-test
  "A booking assigned to the wrong place can be moved, also between rent
  payment and property cost, without losing where it came from."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user {:email "a@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})

(defn- share [id apartment-id line year]
  {:db/id id :db/type "apartment-cost" :apartment-cost/organization-id "org-1"
   :apartment-cost/apartment-id apartment-id :apartment-cost/line line :apartment-cost/year year
   :apartment-cost/value 300 :apartment-cost/verteiler 200 :apartment-cost/anteil 60
   :apartment-cost/schluessel "Wohnfläche"})

(defn- cost [id org property line year value]
  {:db/id id :db/type "cost" :cost/organization-id org :cost/property-id property
   :cost/line line :cost/year year :cost/value value :cost/name "Stadtwerke" :cost/date "2025-05-02"
   :cost/source-file "mai.pdf" :cost/recorded-at "2025-06-01" :cost/bank-account-id "ba-1"})

(defn- rent [id org apartment month]
  {:db/id id :db/type "rent-payment" :rent-payment/organization-id org :rent-payment/apartment-id apartment
   :rent-payment/year 2025 :rent-payment/month month :rent-payment/value 600
   :rent-payment/kaltmiete 500 :rent-payment/nebenkosten-warm 100
   :rent-payment/date "2025-05-02" :rent-payment/description "Miete Mai" :rent-payment/source-file "mai.pdf"})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "prop-1" :db/type "property" :property/organization-id "org-1"}
   {:db/id "prop-2" :db/type "property" :property/organization-id "org-1"}
   {:db/id "prop-o" :db/type "property" :property/organization-id "org-2"}
   {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
   {:db/id "apt-2" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-2"}
   {:db/id "apt-o" :db/type "apartment" :apartment/organization-id "org-2" :apartment/property-id "prop-o"}
   (cost "water" "org-1" "prop-1" "water" 2025 1000)
   (cost "cost-o" "org-2" "prop-o" "water" 2025 1000)
   (rent "r1" "org-1" "apt-1" 5) (rent "r2" "org-1" "apt-2" 6) (rent "r-o" "org-2" "apt-o" 5)
   (share "s-water" "apt-1" "water" 2025) (share "s-tax" "apt-1" "tax" 2025) (share "s-p2" "apt-2" "water" 2025)])

(defn- dispatch! [storage command data]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command :data data :env nil :user org-user})))

(defn- run-async [done f]
  (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
    (-> (f storage)
        (.catch (fn [e] (is false (str "threw: " e))))
        (.then (fn [_] (done))))))

(defn- pull [storage id] ((:pull storage) id '[*]))
(defn- gone? [entity] (= [:db/id] (keys entity)))
(defn- all-rents [storage] (.then (dispatch! storage :get-all-rent-payments {}) #(:rent-payments %)))
(defn- all-costs [storage] (.then (dispatch! storage :get-all-costs {}) #(:costs %)))

(deftest rent-payment-moves-to-another-apartment
  (async done
    (run-async done
      (fn [storage]
        (js-await [_ (dispatch! storage :reassign-booking
                                {:id "r1" :to "rent" :apartment-id "apt-2" :year 2024 :month 12
                                 :payment-type "miete" :kaltmiete nil :nebenkosten-warm nil})
                   r (pull storage "r1")]
          (is (= ["apt-2" 2024 12 600 "Miete Mai" "2025-05-02" "mai.pdf"]
                 ((juxt :rent-payment/apartment-id :rent-payment/year :rent-payment/month :rent-payment/value
                        :rent-payment/description :rent-payment/date :rent-payment/source-file) r)))
          (is (nil? (:rent-payment/kaltmiete r)) "the split of the other tenant's rent is not kept"))))))

(deftest an-existing-payment-is-only-replaced-in-the-same-month
  (async done
    (run-async done
      (fn [storage]
        (js-await [wrong (dispatch! storage :reassign-booking {:id "r1" :to "rent" :apartment-id "apt-2" :year 2025 :month 7 :replaces "r2"})
                   own   (dispatch! storage :reassign-booking {:id "r1" :to "rent" :apartment-id "apt-1" :year 2025 :month 5 :replaces "r1"})
                   other (dispatch! storage :create-rent-payment {:apartment-id "apt-o" :year 2025 :month 5 :value 1 :replaces "r-o"})
                   _     (dispatch! storage :reassign-booking {:id "r1" :to "rent" :apartment-id "apt-2" :year 2025 :month 6 :replaces "r2"})
                   after (all-rents storage)
                   _     (dispatch! storage :create-rent-payment {:apartment-id "apt-2" :year 2025 :month 6 :value 650 :replaces "r1"})
                   final (all-rents storage)
                   r-o   (pull storage "r-o")]
          (is (= [:invalid-replacement] (distinct (map :error [wrong own other]))))
          (is (= ["r1"] (map :db/id after)))
          (is (= [650] (map :rent-payment/value final)))
          (is (not (gone? r-o))))))))

(deftest expense-moves-with-its-shares
  (async done
    (run-async done
      (fn [storage]
        (js-await [_     (dispatch! storage :reassign-booking
                                    {:id "water" :to "expense" :property-id "prop-1" :line "tax" :year 2025 :name "Grundsteuer"
                                     :allocations [{:id "s-tax" :value 123 :verteiler 100 :anteil 12.3} {:id "s-p2" :value 1}]})
                   c     (pull storage "water")
                   old   (pull storage "s-water")
                   new   (pull storage "s-tax")
                   other (pull storage "s-p2")]
          (is (= ["prop-1" "tax" 2025 1000 "Grundsteuer" "mai.pdf"]
                 ((juxt :cost/property-id :cost/line :cost/year :cost/value :cost/name :cost/source-file) c)))
          (is (gone? old))
          (is (= 123 (:apartment-cost/value new)))
          (is (= 300 (:apartment-cost/value other)) "another property's share is left alone"))))))

(deftest a-second-cost-of-the-line-keeps-the-shares
  (async done
    (run-async done
      (fn [storage]
        (js-await [{:keys [cost-id]} (dispatch! storage :create-cost {:property-id "prop-1" :line "water" :name "W" :year 2025 :value 50})
                   _ (dispatch! storage :delete-cost {:id cost-id})
                   s (pull storage "s-water")
                   {b :cost-id} (dispatch! storage :create-cost {:property-id "prop-1" :line "tax" :name "T" :year 2025 :value 200})
                   _ (dispatch! storage :reassign-booking {:id b :to "expense" :property-id "prop-1" :line "water" :year 2025})
                   arrived (pull storage "s-water")
                   _ (dispatch! storage :delete-cost {:id "water"})
                   left (pull storage "s-water")
                   _ (dispatch! storage :delete-cost {:id b})
                   none (pull storage "s-water")]
          (is (= 300 (:apartment-cost/value s) (:apartment-cost/value arrived)) "still the share of the first cost")
          (is (= 60 (:apartment-cost/value left)) "now of the remaining one")
          (is (gone? none)))))))

(deftest between-rent-and-expense
  (async done
    (run-async done
      (fn [storage]
        (js-await [_     (dispatch! storage :reassign-booking {:id "water" :to "rent" :apartment-id "apt-2" :year 2025 :month 5 :payment-type "nebenkosten"})
                   rents (all-rents storage)
                   r     (first (filter #(= 1000 (:rent-payment/value %)) rents))
                   old   (pull storage "water")
                   s     (pull storage "s-water")
                   _     (dispatch! storage :reassign-booking {:id "r1" :to "expense" :property-id "prop-2" :line "water" :year 2025})
                   costs (all-costs storage)
                   r1    (pull storage "r1")
                   s2    (pull storage "s-p2")]
          (is (= ["apt-2" 5 "nebenkosten" "Stadtwerke" "2025-05-02" "mai.pdf" "2025-06-01" "ba-1"]
                 ((juxt :rent-payment/apartment-id :rent-payment/month :rent-payment/payment-type :rent-payment/description
                        :rent-payment/date :rent-payment/source-file :rent-payment/recorded-at :rent-payment/bank-account-id) r)))
          (is (gone? old))
          (is (gone? s))
          (is (= [["prop-2" "water" -600 "Miete Mai" "2025-05-02" "mai.pdf"]]
                 (map (juxt :cost/property-id :cost/line :cost/value :cost/name :cost/date :cost/source-file) costs))
              "money that came in is a refund")
          (is (gone? r1))
          (is (= 300 (:apartment-cost/value s2)) "without an expense there is nothing to deduct it from"))))))

(deftest only-within-the-own-organization
  (async done
    (run-async done
      (fn [storage]
        (let [try! (fn [data] (.then (dispatch! storage :reassign-booking data) #(:error %)))
              rent {:to "rent" :apartment-id "apt-1" :year 2025 :month 1}]
          (js-await [foreign-rent (try! (assoc rent :id "r-o"))
                     foreign-cost (try! (assoc rent :id "cost-o"))
                     no-booking   (try! (assoc rent :id "prop-1"))
                     apartment    (try! (assoc rent :id "r1" :apartment-id "apt-o"))
                     property     (try! {:id "r1" :to "expense" :property-id "prop-o" :line "water" :year 2025})
                     month        (try! (assoc rent :id "r1" :month 13))
                     line         (try! {:id "r1" :to "expense" :property-id "prop-1" :line "" :year 2025})
                     kind         (try! {:id "r1" :to "x"})
                     r1           (pull storage "r1")]
            (is (= [:not-found] (distinct [foreign-rent foreign-cost no-booking])))
            (is (= [:invalid-target] (distinct [apartment property month line kind])))
            (is (= ["apt-1" 5] ((juxt :rent-payment/apartment-id :rent-payment/month) r1)))))))))
