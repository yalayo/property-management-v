(ns app.controller.feedback-test
  "Integration tests for in-app user feedback: a logged-in user leaving
  free-text feedback from any section of the app, tracked by org/account and
  UI section, with a superadmin-only listing view."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private super-admin {:superadmin true :email "admin@test.local"})
(def ^:private org-user    {:email "org@test.local" :user-id "acc-1" :org-id "org-1" :plan "done_by_you"})
(def ^:private anon-user   {:email "nobody@test.local"})

(def ^:private seed-tx
  [{:db/id "acc-1" :db/type "account" :account/email "org@test.local" :account/name "Org Owner"}
   {:db/id "org-1" :db/type "organization" :organization/plan "done_by_you" :organization/name "Musterverwaltung GmbH"}
   {:db/id "mem-1" :db/type "membership"
    :membership/account-id      "acc-1"
    :membership/organization-id "org-1"
    :membership/role            "admin"}])

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command
                         :data data :env nil :user user})))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {:tx-data seed-tx}))

(deftest create-app-feedback-requires-a-message
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-app-feedback {:section "properties"} org-user)
          (.then (fn [result]
                   (is (= :missing-message (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-app-feedback-requires-an-org
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-app-feedback {:message "Love the app!" :section "overview"} anon-user)
          (.then (fn [result]
                   (is (= :unauthorized (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-app-feedback-is-not-trial-gated
  ;; org-user above carries no trial/plan access markers beyond :plan, which
  ;; already grants access — this instead checks the command is never
  ;; blocked even for a user with no plan and an expired/absent trial.
  (async done
    (let [storage    (fresh-storage)
          no-trial-user {:email "org@test.local" :user-id "acc-1" :org-id "org-1"}]
      (-> (dispatch! storage :create-app-feedback {:message "Still works" :section "weg"} no-trial-user)
          (.then (fn [result]
                   (is (true? (:ok result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-list-app-feedback-is-superadmin-only
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-list-app-feedback {} org-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-app-feedback-stamps-org-account-and-section-for-admin-listing
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-app-feedback
                     {:message "The Wirtschaftsplan export is confusing." :section "weg" :category "idea"}
                     org-user)
          (.then (fn [_] (dispatch! storage :admin-list-app-feedback {} super-admin)))
          (.then (fn [{:keys [feedback]}]
                   (is (= 1 (count feedback)))
                   (let [entry (first feedback)]
                     (is (= "org-1" (:org-id entry)))
                     (is (= "Musterverwaltung GmbH" (:org-name entry)))
                     (is (= "acc-1" (:account-id entry)))
                     (is (= "org@test.local" (:account-email entry)))
                     (is (= "weg" (:section entry)))
                     (is (= "idea" (:category entry)))
                     (is (= "The Wirtschaftsplan export is confusing." (:message entry))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest create-app-feedback-defaults-section-and-drops-unknown-category
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :create-app-feedback {:message "Just saying hi." :category "not-a-real-category"} org-user)
          (.then (fn [_] (dispatch! storage :admin-list-app-feedback {} super-admin)))
          (.then (fn [{:keys [feedback]}]
                   (let [entry (first feedback)]
                     (is (= "unknown" (:section entry)))
                     (is (nil? (:category entry))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
