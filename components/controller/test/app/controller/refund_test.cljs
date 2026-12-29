(ns app.controller.refund-test
  "Money back from a supplier lowers the cost it belongs to, for the property
  and for every apartment's share of it."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user {:email "a@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})

(defn- transaction [id value]
  {:db/id id :db/type "bank-transaction" :bank-transaction/organization-id "org-1"
   :bank-transaction/date "2025-05-02" :bank-transaction/value value :bank-transaction/description "Stadtwerke"})

(defn- share [id value more]
  (merge {:db/id id :db/type "apartment-cost" :apartment-cost/organization-id "org-1"
          :apartment-cost/apartment-id "apt-1" :apartment-cost/line "water" :apartment-cost/year 2025
          :apartment-cost/value value} more))

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "prop-1" :db/type "property" :property/organization-id "org-1"}
   {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
   {:db/id "water" :db/type "cost" :cost/organization-id "org-1" :cost/property-id "prop-1"
    :cost/line "water" :cost/year 2025 :cost/value 1000 :cost/name "Wasser"}
   ;; 30 % of the cost, one of them only for half of the year
   (share "s-full" 300 {:apartment-cost/verteiler 200 :apartment-cost/anteil 60})
   (share "s-half" 150 {:apartment-cost/verteiler 200 :apartment-cost/anteil 60 :apartment-cost/tenant-id "t-1"})
   (share "s-fixed" 77 {})
   (transaction "tx-in" 100) (transaction "tx-out" -100)])

(def ^:private refund {:property-id "prop-1" :line "water" :name "Stadtwerke" :year 2025 :value -100})

(defn- dispatch! [storage command data]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command :data data :env nil :user org-user})))

(defn- run-async [done f]
  (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
    (-> (f storage)
        (.catch (fn [e] (is false (str "threw: " e))))
        (.then (fn [_] (done))))))

(defn- shares [storage]
  (js-await [all (js/Promise.all (into-array (map #((:pull storage) % '[*]) ["s-full" "s-half" "s-fixed"])))]
            (mapv :apartment-cost/value all)))

(deftest a-refund-lowers-the-shares-until-it-is-removed
  (async done
    (run-async done
      (fn [storage]
        (js-await [{id :cost-id} (dispatch! storage :create-cost
                                            (assoc refund :allocations [{:id "s-full" :value 270} {:id "s-half" :value 135}]))
                   lowered  (shares storage)
                   water    ((:pull storage) "water" '[*])
                   _        (dispatch! storage :create-cost (assoc refund :value 400))
                   further  (shares storage)
                   _        (dispatch! storage :delete-cost {:id id})
                   restored (shares storage)]
          (is (= [270 135 77] lowered))
          (is (= 1000 (:cost/value water)) "the invoice itself stays as it was")
          (is (= [270 135 77] further) "a further expense is not added")
          (is (= [300 150 77] restored) "half a year stays half a year"))))))

(deftest a-corrected-cost-keeps-its-refund-deducted
  (async done
    (run-async done
      (fn [storage]
        (js-await [_       (dispatch! storage :create-cost refund)
                   _       (dispatch! storage :update-cost {:id "water" :value 1100})
                   changed ((:pull storage) "s-full" '[*])
                   _       (dispatch! storage :delete-cost {:id "water"})
                   gone    (shares storage)]
          (is (= 300 (:apartment-cost/value changed)) "30 % of 1100 - 100")
          (is (= [nil nil nil] gone) "a refund alone is nothing to divide"))))))

(deftest a-refund-may-come-before-its-cost
  (async done
    (run-async done
      (fn [storage]
        (js-await [_      (dispatch! storage :create-cost (assoc refund :year 2024))
                   before (shares storage)
                   _      (dispatch! storage :create-cost (assoc refund :year 2024 :value 500))
                   _      ((:transact! storage) [{:db/id "s-full" :apartment-cost/year 2024}] nil)
                   costs  (dispatch! storage :get-all-costs {})
                   id     (js/Promise.resolve (:db/id (first (filter #(= 500 (:cost/value %)) (:costs costs)))))
                   _      (dispatch! storage :update-cost {:id id :value 600})
                   s      ((:pull storage) "s-full" '[*])]
          (is (= [300 150 77] before))
          (is (= 150 (:apartment-cost/value s)) "30 % of 600 - 100"))))))

(deftest the-bank-entry-decides-between-cost-and-refund
  (async done
    (run-async done
      (fn [storage]
        (js-await [;; As it was stored before refunds were known
                   {in :cost-id}  (dispatch! storage :create-cost (assoc refund :value 100 :bank-transaction-id "tx-in"))
                   {out :cost-id} (dispatch! storage :create-cost (assoc refund :value 100 :line "tax" :bank-transaction-id "tx-out"))
                   place  (js/Promise.resolve {:to "expense" :property-id "prop-1" :line "water" :year 2025})
                   wrong  (shares storage)
                   _      (dispatch! storage :reassign-booking
                                     (assoc place :id in :allocations [{:id "s-full" :value 270} {:id "s-half" :value 135}]))
                   fixed  (shares storage)
                   _      (dispatch! storage :reassign-booking (assoc place :id out))
                   costs  (dispatch! storage :get-all-costs {})
                   value  (js/Promise.resolve (into {} (map (juxt :db/id :cost/value)) (:costs costs)))
                   _      (dispatch! storage :reassign-booking {:id in :to "rent" :apartment-id "apt-1" :year 2025 :month 5})
                   rents  (dispatch! storage :get-all-rent-payments {})
                   after  (shares storage)]
          (is (= [300 150 77] wrong))
          (is (= [270 135 77] fixed) "saving it again at the same place is enough")
          (is (= [-100 100] (map value [in out])))
          (is (= [100] (map :rent-payment/value (:rent-payments rents))))
          (is (= 300 (first after))))))))
