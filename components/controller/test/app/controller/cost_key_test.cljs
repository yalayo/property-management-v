(ns app.controller.cost-key-test
  "A property cost can say how it is split between the apartments
  (:cost/schluessel). Amount, key and the stored shares are saved together, and
  only this property's shares of that line and year are touched."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user {:email "a@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})

(defn- share [id apartment-id year]
  {:db/id id :db/type "apartment-cost" :apartment-cost/organization-id "org-1"
   :apartment-cost/apartment-id apartment-id :apartment-cost/line "tax" :apartment-cost/year year
   :apartment-cost/value 300 :apartment-cost/verteiler 200 :apartment-cost/anteil 60
   :apartment-cost/schluessel "Wohnfläche"})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "prop-1" :db/type "property" :property/organization-id "org-1"}
   {:db/id "prop-2" :db/type "property" :property/organization-id "org-1"}
   {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
   {:db/id "apt-2" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
   {:db/id "apt-x" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-2"}
   {:db/id "cost-1" :db/type "cost" :cost/organization-id "org-1" :cost/property-id "prop-1"
    :cost/line "tax" :cost/year 2025 :cost/value 1000}
   (share "s1" "apt-1" 2025) (share "s2" "apt-2" 2025) (share "s3" "apt-1" 2024) (share "sx" "apt-x" 2025)])

(defn- dispatch! [storage command data]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command :data data :env nil :user org-user})))

(defn- run-async [done f]
  (let [storage (ig/init-key ::storage-iface/memory {:tx-data seed-tx})]
    (-> (f storage)
        (.catch (fn [e] (is false (str "threw: " e))))
        (.then (fn [_] (done))))))

(defn- split [storage id]
  (.then ((:pull storage) id '[*])
         (juxt :apartment-cost/value :apartment-cost/verteiler :apartment-cost/anteil :apartment-cost/schluessel)))

(def ^:private untouched [300 200 60 "Wohnfläche"])

(deftest key-and-shares-are-saved-together
  (async done
    (run-async done
      (fn [storage]
        (js-await [_    (dispatch! storage :update-cost
                                   {:id "cost-1" :value 1200 :schluessel "Wohneinheiten"
                                    :allocations [{:id "s1" :value 600 :verteiler 2 :anteil 1 :schluessel "Wohneinheiten"}
                                                  {:id "s3" :value 1 :verteiler 1 :anteil 1}
                                                  {:id "sx" :value 1 :verteiler 1 :anteil 1}]
                                    :removed-allocations ["s2" "sx" "prop-2"]})
                   cost ((:pull storage) "cost-1" '[*])
                   s1   (split storage "s1")
                   s2   (split storage "s2")
                   s3   (split storage "s3")
                   sx   (split storage "sx")
                   p2   ((:pull storage) "prop-2" '[*])]
                  (is (= [1200 "Wohneinheiten"] ((juxt :cost/value :cost/schluessel) cost)))
                  (is (= [600 2 1 "Wohneinheiten"] s1))
                  (is (= [nil nil nil nil] s2) "removed, consumption has to be entered")
                  (is (= untouched s3) "another year is left alone")
                  (is (= untouched sx) "another property is left alone")
                  (is (= "org-1" (:property/organization-id p2))))))))

(deftest only-an-amount-recalculates-this-propertys-shares
  (async done
    (run-async done
      (fn [storage]
        (js-await [_    (dispatch! storage :update-cost {:id "cost-1" :value 2000})
                   cost ((:pull storage) "cost-1" '[*])
                   s1   (split storage "s1")
                   sx   (split storage "sx")]
                  (is (nil? (:cost/schluessel cost)))
                  (is (= [600 200 60 "Wohnfläche"] s1))
                  (is (= untouched sx) "the same line in another property keeps its share"))))))

(deftest a-new-year-keeps-the-key
  (async done
    (run-async done
      (fn [storage]
        (let [create (fn [data]
                       (js-await [{:keys [cost-id]} (dispatch! storage :create-cost
                                                               (merge {:property-id "prop-1" :line "tax" :name "T" :value 1000} data))
                                  cost ((:pull storage) cost-id '[*])]
                                 (:cost/schluessel cost)))]
          (js-await [before  (create {:year 2026})
                     _       (dispatch! storage :update-cost {:id "cost-1" :value 1000 :schluessel "Wohneinheiten"})
                     kept    (create {:year 2027 :line "tax"})
                     chosen  (create {:year 2028 :schluessel "Verbraucht"})
                     next    (create {:year 2029})
                     other   (create {:year 2029 :property-id "prop-2"})
                     invalid (dispatch! storage :create-cost {:property-id "prop-1" :line "tax" :year 2030 :value 1 :schluessel "x"})
                     changed (dispatch! storage :update-cost {:id "cost-1" :value 1 :schluessel "x"})]
                    (is (nil? before))
                    (is (nil? kept) "the latest earlier cost, 2026, has none")
                    (is (= "Verbraucht" chosen next))
                    (is (nil? other))
                    (is (= :invalid-schluessel (:error invalid) (:error changed)))))))))
