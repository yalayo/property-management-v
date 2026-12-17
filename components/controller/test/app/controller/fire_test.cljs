(ns app.controller.fire-test
  "Integration tests for the FIRE per-user feature gate (fire-architecture)
  and the :observe/:get-my-features/:admin-set-user-feature commands, driven
  through the real controller/dispatch against the in-memory storage."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]
            [app.billing-graph.interface :as billing-graph]))

;; Registry is a shared defonce atom — register the pilot graph once so
;; :observe has something to evaluate.
(billing-graph/register!)

(def ^:private super-admin {:superadmin true :email "super@test.local" :user-id "acct-0"})
(def ^:private plain-user  {:email "member@test.local" :user-id "acct-1"})

(defn- dispatch!
  [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core nil :storage storage :command command
                         :data data :env nil :user user})))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {}))

(deftest observe-is-blocked-without-a-user-override
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :observe
                     {:process-id "proc-1" :graph-id billing-graph/graph-id :facts []}
                     plain-user)
          (.then (fn [result]
                   (is (= :feature-disabled (:error result)))
                   (is (= "fire-architecture" (:feature result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest superadmin-bypasses-the-gate
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :observe
                     {:process-id "proc-1" :graph-id billing-graph/graph-id
                      :facts [[:db/add "proc-1" :has-tenant? true]
                              [:db/add "proc-1" :has-all-costs? true]
                              [:db/add "proc-1" :has-payments? true]
                              [:db/add "proc-1" :has-iban? true]]}
                     super-admin)
          (.then (fn [result]
                   (is (= :ok (:status result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-grant-unblocks-observe-for-that-user-only
  (async done
    (let [storage (fresh-storage)
          other-user (assoc plain-user :user-id "acct-2" :email "other@test.local")]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :get-my-features {} plain-user)))
          (.then (fn [{:keys [features]}]
                   (is (= ["fire-architecture"] features))
                   (dispatch! storage :observe
                              {:process-id "proc-2" :graph-id billing-graph/graph-id :facts []}
                              plain-user)))
          (.then (fn [result]
                   (is (= :ok (:status result)) "granted user can now observe")
                   (dispatch! storage :get-my-features {} other-user)))
          (.then (fn [{:keys [features]}]
                   (is (= [] features) "grant does not leak to a different user")
                   (dispatch! storage :observe
                              {:process-id "proc-3" :graph-id billing-graph/graph-id :facts []}
                              other-user)))
          (.then (fn [result]
                   (is (= :feature-disabled (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-revoke-reblocks-the-user
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     super-admin)
          (.then (fn [_] (dispatch! storage :admin-set-user-feature
                                    {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled false}
                                    super-admin)))
          (.then (fn [_] (dispatch! storage :observe
                                    {:process-id "proc-4" :graph-id billing-graph/graph-id :facts []}
                                    plain-user)))
          (.then (fn [result]
                   (is (= :feature-disabled (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-diff-process-graphs-is-superadmin-only
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-diff-process-graphs
                     {:process-ids ["proc-1"] :graph-id-a billing-graph/graph-id :graph-id-b billing-graph/graph-id}
                     plain-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-diff-process-graphs-compares-two-registered-graphs
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :observe
                     {:process-id "proc-diff"
                      :graph-id   billing-graph/graph-id
                      :facts      [[:db/add "proc-diff" :has-tenant? true]
                                   [:db/add "proc-diff" :has-all-costs? true]
                                   [:db/add "proc-diff" :has-payments? true]
                                   [:db/add "proc-diff" :has-iban? true]]}
                     super-admin)
          (.then (fn [_] (dispatch! storage :admin-diff-process-graphs
                                    {:process-ids ["proc-diff"]
                                     :graph-id-a  billing-graph/graph-id
                                     :graph-id-b  billing-graph/graph-id}
                                    super-admin)))
          (.then (fn [result]
                   (is (true? (get-in result ["proc-diff" :same?]))
                       "a graph compared against itself always agrees")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest admin-set-user-feature-is-superadmin-only
  (async done
    (let [storage (fresh-storage)]
      (-> (dispatch! storage :admin-set-user-feature
                     {:user-id (:user-id plain-user) :feature-key "fire-architecture" :enabled true}
                     plain-user)
          (.then (fn [result]
                   (is (= :forbidden (:error result)))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
