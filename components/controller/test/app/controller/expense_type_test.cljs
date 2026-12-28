(ns app.controller.expense-type-test
  "An expense type needs a German name; the English one is optional and can be
  removed again."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private org-user {:email "a@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})

(defn- dispatch! [storage command data]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command
                         :data data :env nil :user org-user})))

(deftest only-the-german-name-is-required
  (async done
    (let [storage (ig/init-key ::storage-iface/memory
                               {:tx-data [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}]})
          names   (fn [id] (.then ((:pull storage) id '[*])
                                  (juxt :expense-type/name-de :expense-type/name-en)))]
      (-> (js-await [no-german (dispatch! storage :create-expense-type {:key "x" :name-en "Garden" :name-de " "})
                     {id :expense-type-id} (dispatch! storage :create-expense-type {:key "garden" :name-en "" :name-de "Garten"})
                     created   (names id)
                     _         (dispatch! storage :update-expense-type {:id id :name-en "Garden" :name-de "Garten"})
                     both      (names id)
                     _         (dispatch! storage :update-expense-type {:id id :name-en "" :name-de ""})
                     removed   (names id)]
                    (is (= :missing-name (:error no-german)))
                    (is (= ["Garten" nil] created))
                    (is (= ["Garten" "Garden"] both))
                    (is (= ["Garten" ""] removed)))
          (.catch (fn [e] (is false (str "threw: " e))))
          (.then (fn [_] (done)))))))
