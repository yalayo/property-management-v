(ns app.fire-engine.core-test
  (:require [cljs.test :refer [deftest is testing async]]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.process-graph.interface :as pg]
            [app.billing-graph.interface :as billing-graph]
            [app.fire-engine.interface :as fire]))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {}))

(deftest observe!-evaluates-registered-graph-and-records-outcome
  (billing-graph/register!)
  (async done
    (let [storage (fresh-storage)]
      (-> (fire/observe! storage
            {:process-id "proc-1"
             :graph-id   billing-graph/graph-id
             :facts      [[:db/add "proc-1" :has-tenant? true]
                          [:db/add "proc-1" :has-all-costs? true]
                          [:db/add "proc-1" :has-payments? true]
                          [:db/add "proc-1" :has-iban? true]]
             :extra-inputs {:property-id "prop-1"}})
          (.then (fn [result]
                   (is (= :ok (:status result)))
                   (is (= [{:type "billing/ready-for-letter" :property-id "prop-1"}]
                          (:effects result)))
                   ((:recent-evaluations storage) "proc-1" {})))
          (.then (fn [evaluations]
                   (is (= 1 (count evaluations)))
                   (is (= :billing-readiness (:graph-id (first evaluations))))
                   ((:recent-outbox storage) "proc-1" {})))
          (.then (fn [outbox]
                   (is (= 1 (count outbox)))
                   (is (= "pending" (:status (first outbox))))
                   (done)))
          (.catch (fn [err] (is false (str "unexpected rejection: " err)) (done)))))))

(deftest observe!-reports-unknown-graph
  (pg/unregister! :does-not-exist)
  (async done
    (let [storage (fresh-storage)]
      (-> (fire/observe! storage
            {:process-id "proc-2" :graph-id :does-not-exist :facts []})
          (.then (fn [result]
                   (is (= :unknown-graph (:error result)))
                   (done)))
          (.catch (fn [err] (is false (str "unexpected rejection: " err)) (done)))))))
