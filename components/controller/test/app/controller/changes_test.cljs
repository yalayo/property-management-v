(ns app.controller.changes-test
  "A command's answer says what it wrote, and applying that to the lists a
  client keeps gives what the server would answer."
  (:require [clojure.test :refer [deftest is testing async]]
            [integrant.core :as ig]
            [app.core.system :as core-system]
            [app.core-ui.list-patch :as list-patch]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private user {:org-id "org-1" :email "a@test.local" :user-id "acc-1" :plan "done_by_you" :market "DE" :role "admin"})

(defn- fresh-storage []
  (ig/init-key ::storage-iface/memory
               {:tx-data [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
                          {:db/id "acc-1" :db/type "account" :account/email "a@test.local" :account/password "hash"}
                          {:db/id "mem-1" :db/type "membership" :membership/account-id "acc-1" :membership/organization-id "org-1"}
                          {:db/id "prop-1" :db/type "property" :property/organization-id "org-1" :property/name "House"}
                          {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"
                           :apartment/code "WE1" :apartment/living-area 50}
                          {:db/id "ten-1" :db/type "tenant" :tenant/organization-id "org-1" :tenant/apartment-id "apt-1"
                           :tenant/first-name "Ada" :tenant/last-name "L" :tenant/start-date "2020-01-01"}]}))

(defn- dispatch! [storage user command data]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command :data data :env nil :user user
                         :with-changes? true})))

(defn- run-async [done p]
  (-> p (.catch (fn [e] (is false (str "threw: " e "\n" (.-stack e))))) (.finally done)))

(def ^:private lists
  [[:get-properties {}] [:get-apartments {}] [:get-tenants {}] [:get-tenants-by-apartment {:apartment-id "apt-1"}]
   [:get-all-costs {}] [:get-costs {:property-id "prop-1"}] [:get-all-apartment-costs {}] [:get-all-rent-payments {}]
   [:get-all-tenant-mieten {}] [:get-expense-types {}] [:get-onboardings {}] [:get-all-residents-count-changes {}]
   [:get-all-garages {}] [:get-all-garage-payments {}] [:get-all-nk-outstandings {}] [:get-all-journal-entries {}]
   [:get-bank-statements {}] [:get-accounting-onboarding {}]])

(defn- load+ [storage]
  (dispatch! storage user :query-batch {:queries (map (fn [[command data]] {:command command :data data}) lists)}))

(defn- as-sets [result] (update-vals result #(if (sequential? %) (set %) %)))

(def ^:private a-day
  "[command, data given the ids created so far]"
  [[:create-cost (fn [_] {:property-id "prop-1" :line "water" :name "Water" :year 2026 :value 100})]
   [:create-rent-payment (fn [_] {:apartment-id "apt-1" :year 2026 :month 1 :value 900 :kaltmiete 700 :nebenkosten-warm 200})]
   [:update-tenant (fn [_] {:id "ten-1" :first-name "Grace" :residents-count 2})]
   [:create-tenant (fn [_] {:first-name "Bo" :last-name "K" :email "b@test.local" :start-date "2026-01-01"})]
   [:upsert-tenant-miete (fn [_] {:tenant-id "ten-1" :year 2026 :kaltmiete 700 :nebenkosten-warm 200})]
   [:upsert-tenant-miete (fn [_] {:tenant-id "ten-1" :year 2026 :kaltmiete 750 :nebenkosten-warm 200})]
   [:create-expense-type (fn [_] {:key "x" :name-de "X"})]
   [:create-garage (fn [_] {:property-id "prop-1" :code "G1"})]
   [:create-apartment-cost (fn [_] {:apartment-id "apt-1" :line "water" :name "Water" :year 2026 :value 50})]
   [:update-property (fn [_] {:id "prop-1" :name "Villa" :iban "DE02120300000000202051"})]
   [:update-cost (fn [ids] {:id (:cost-id ids) :value 120})]
   [:update-tenant (fn [_] {:id "ten-1" :archived true})]
   [:delete-cost (fn [ids] {:id (:cost-id ids)})]
   [:delete-rent-payment (fn [ids] {:id (or (:rent-payment-id ids) (:payment-id ids) (:rent-id ids))})]])

(deftest applying-the-changes-gives-what-the-server-has
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (reduce
         (fn [p [command data]]
           (.then p (fn [{:keys [results versions ids]}]
                      (-> (dispatch! storage user command (data ids))
                          (.then (fn [answer]
                                   (is (nil? (:error answer)) (pr-str command answer))
                                   (is (some? (:changes answer)) (str command))
                                   (let [patched (mapv #(some-> %1 (list-patch/apply-changes %2 (:changes answer))) results versions)]
                                     (.then (load+ storage)
                                            (fn [fresh]
                                              (doseq [[l mine theirs] (map vector lists patched (:results fresh))]
                                                (is (= (as-sets theirs) (as-sets mine)) (str command " " l)))
                                              (assoc fresh :ids (merge (dissoc answer :changes) (when (:cost-id ids) (select-keys ids [:cost-id]))
                                                                       ids (when (= command :create-cost) (select-keys answer [:cost-id])))))))))))))
         (load+ storage) a-day)))))

(deftest what-an-answer-does-not-tell
  (async done
    (let [storage (fresh-storage)]
      (run-async done
        (-> (dispatch! storage user :create-org-user {:email "new@test.local" :name "New" :password "long-enough-1" :role "member" :sections "costs"})
            (.then (fn [answer]
                     (is (:ok answer) (pr-str answer))
                     (testing "accounts are named as a kind, but their contents stay on the server"
                       (is (= #{"account" "membership"} (get-in answer [:changes :kinds]) (get-in answer [:changes :untold])))
                       (is (empty? (get-in answer [:changes :entities]))))
                     (dispatch! storage (assoc user :role "member" :sections "costs") :update-tenant {:id "ten-1" :first-name "X"})))
            (.then (fn [answer] (is (nil? (:changes answer)) "nothing after an error")
                     (dispatch! storage (assoc user :superadmin true) :admin-set-plan {:email "a@test.local" :plan "done_for_you"})))
            (.then (fn [answer] (is (not (contains? answer :changes)) "admin commands write into other organizations"))))))))
