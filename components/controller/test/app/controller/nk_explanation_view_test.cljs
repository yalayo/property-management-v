(ns app.controller.nk-explanation-view-test
  "Integration tests for recording that a landlord opened the explanation of a
  tenant's Nebenkostenabrechnung."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

;; No plan and no trial: such a user is read-only, but can open an explanation.
(def ^:private org-user   {:email "org@test.local" :user-id "acc-1" :org-id "org-1"})
(def ^:private other-user {:email "other@test.local" :user-id "acc-2" :org-id "org-2"})

(def ^:private seed-tx
  [{:db/id "acc-1" :db/type "account" :account/email "org@test.local" :account/name "Olivia Org"}
   {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/code "1"}
   {:db/id "ten-1" :db/type "tenant" :tenant/organization-id "org-1" :tenant/apartment-id "apt-1"}
   {:db/id "ten-2" :db/type "tenant" :tenant/organization-id "org-2"}])

(def ^:private view {:apartment-id "apt-1" :tenant-id "ten-1" :year 2025})

(defn- dispatch! [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command
                         :data data :env nil :user user})))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {:tx-data seed-tx}))

(defn- finish [p done]
  (-> p
      (.catch (fn [e] (is false (str "threw: " e))))
      (.then (fn [_] (done)))))

(deftest every-opening-is-recorded-with-who-and-when
  (async done
    (let [storage (fresh-storage)]
      (finish
       (-> (dispatch! storage :record-nk-explanation-view view org-user)
           (.then (fn [result]
                    (is (nil? (:error result)))
                    (dispatch! storage :record-nk-explanation-view view org-user)))
           (.then (fn [_] (dispatch! storage :get-all-nk-explanation-views {} org-user)))
           (.then (fn [{:keys [nk-explanation-views]}]
                    (is (= 2 (count nk-explanation-views)))
                    (let [v (first nk-explanation-views)]
                      (is (= "apt-1" (:nk-explanation-view/apartment-id v)))
                      (is (= "ten-1" (:nk-explanation-view/tenant-id v)))
                      (is (= 2025 (:nk-explanation-view/year v)))
                      (is (= "org@test.local" (:nk-explanation-view/account-email v)))
                      (is (= "Olivia Org" (:nk-explanation-view/account-name v)))
                      (is (number? (:nk-explanation-view/viewed-at v)))))))
       done))))

(deftest other-organizations-can-neither-record-nor-see
  (async done
    (let [storage (fresh-storage)]
      (finish
       (-> (dispatch! storage :record-nk-explanation-view view org-user)
           (.then (fn [_] (dispatch! storage :record-nk-explanation-view view other-user)))
           (.then (fn [result]
                    (is (= :not-found (:error result)))
                    (dispatch! storage :record-nk-explanation-view (assoc view :tenant-id "ten-2") org-user)))
           (.then (fn [result]
                    (is (= :not-found (:error result)))
                    (dispatch! storage :get-all-nk-explanation-views {} other-user)))
           (.then (fn [result] (is (= [] (vec (:nk-explanation-views result)))))))
       done))))

(deftest recording-requires-an-org
  (async done
    (finish
     (-> (dispatch! (fresh-storage) :record-nk-explanation-view view {:email "nobody@test.local"})
         (.then (fn [result] (is (= :unauthorized (:error result))))))
     done)))
