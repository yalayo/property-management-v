(ns app.controller.persons-change-test
  "The number of persons per day, and the shares of all apartments that follow it."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user {:email "a@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})

(defn- share [id org-id]
  {:db/id id :db/type "apartment-cost" :apartment-cost/organization-id org-id :apartment-cost/apartment-id "apt-1"
   :apartment-cost/line "waste" :apartment-cost/year 2024 :apartment-cost/value 300
   :apartment-cost/verteiler 4 :apartment-cost/anteil 1 :apartment-cost/schluessel "Anzahl Personen"})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "org-2" :db/type "organization" :organization/plan "done_by_you"}
   (share "s-1" "org-1") (share "s-2" "org-1") (share "s-foreign" "org-2")])

(defn- dispatch! [storage command data]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command :data data :env nil :user org-user})))

(defn- run-async [done f]
  (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
    (-> (f storage)
        (.catch (fn [e] (is false (str "threw: " e))))
        (.then (fn [_] (done))))))

(defn- change [tenant-id from-date n]
  {:tenant-id tenant-id :apartment-id "apt-1" :year 2025 :from-date from-date :count n})

(deftest one-number-of-persons-per-day
  (async done
    (run-async done
      (fn [storage]
        (js-await [{first-id :change-id}  (dispatch! storage :create-residents-count-change (change "t-1" "2025-06-01" 2))
                   {second-id :change-id} (dispatch! storage :create-residents-count-change (change "t-1" "2025-06-01" 3))
                   _                      (dispatch! storage :create-residents-count-change (change "t-1" "2025-09-01" 4))
                   _                      (dispatch! storage :create-residents-count-change (change "t-2" "2025-06-01" 5))
                   {:keys [residents-count-changes]} (dispatch! storage :get-all-residents-count-changes {})]
          (is (= first-id second-id))
          (is (= #{["t-1" "2025-06-01" 3] ["t-1" "2025-09-01" 4] ["t-2" "2025-06-01" 5]}
                 (into #{} (map (juxt :persons-change/tenant-id :persons-change/from-date :persons-change/count))
                       residents-count-changes)))
          (is (= 3 (count residents-count-changes))))))))

(deftest all-shares-are-updated-together
  (async done
    (run-async done
      (fn [storage]
        (js-await [result  (dispatch! storage :update-apartment-costs
                                      {:updates [{:id "s-1" :value 200 :verteiler 1098 :anteil 366}
                                                 {:id "s-2" :value 400 :verteiler 1098 :anteil 732}
                                                 {:id "s-foreign" :value 1 :verteiler 1 :anteil 1}]})
                   shares  (js/Promise.all (into-array (map #((:pull storage) % '[*]) ["s-1" "s-2" "s-foreign"])))
                   nothing (dispatch! storage :update-apartment-costs {:updates [{:id "s-foreign" :value 1}]})]
          (is (= 2 (:updated result)))
          (is (= [[200 1098 366] [400 1098 732] [300 4 1]]
                 (mapv (juxt :apartment-cost/value :apartment-cost/verteiler :apartment-cost/anteil) shares))
              "another organization's share stays as it is")
          (is (= {:error :not-found} nothing)))))))
