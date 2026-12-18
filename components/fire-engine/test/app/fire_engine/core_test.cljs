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
                   (is (= [{:type "billing/readiness-changed" :property-id "prop-1"
                            :ready? true :missing #{}}]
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

(deftest diff-process-graphs!-detects-agreement-and-mismatch
  (billing-graph/register!)
  ;; A "v2" candidate that disagrees with v1 only when :has-iban? is false —
  ;; registered under its own id so the real :billing-readiness traffic path
  ;; is untouched.
  (pg/register! {:graph/id :billing-readiness-v2
                  :graph/version 2
                  ;; Mirrors billing-graph's full node set (readiness/effects/
                  ;; acquire) so diff-evaluations' :values comparison isolates
                  ;; just the readiness regression below, instead of also
                  ;; flagging :effects/:acquire as "different" merely because
                  ;; this candidate graph doesn't define them at all.
                  :nodes {:readiness
                          {:in [:has-tenant? :has-all-costs? :has-payments? :has-iban?]
                           :fn (fn [{:keys [has-tenant? has-all-costs? has-payments?]}]
                                 ;; Deliberately ignores :has-iban? — a
                                 ;; plausible "simplify the rule" regression.
                                 {:ready? (and has-tenant? has-all-costs? has-payments?)
                                  :missing #{}})}

                          :effects
                          {:in [:readiness :property-id]
                           :fn (fn [{:keys [readiness property-id]}]
                                 [{:type "billing/readiness-changed" :property-id property-id
                                   :ready? (:ready? readiness) :missing (:missing readiness)}])}

                          :acquire
                          {:in [:readiness]
                           :fn (fn [{:keys [readiness]}] (set (:missing readiness)))}}})
  (async done
    (let [storage (fresh-storage)]
      (-> (fire/observe! storage
            {:process-id "proc-agree"
             :graph-id   billing-graph/graph-id
             :facts      [[:db/add "proc-agree" :has-tenant? true]
                          [:db/add "proc-agree" :has-all-costs? true]
                          [:db/add "proc-agree" :has-payments? true]
                          [:db/add "proc-agree" :has-iban? true]]})
          (.then (fn [_]
                   (fire/observe! storage
                     {:process-id "proc-disagree"
                      :graph-id   billing-graph/graph-id
                      :facts      [[:db/add "proc-disagree" :has-tenant? true]
                                   [:db/add "proc-disagree" :has-all-costs? true]
                                   [:db/add "proc-disagree" :has-payments? true]
                                   [:db/add "proc-disagree" :has-iban? false]]})))
          (.then (fn [_]
                   (fire/diff-process-graphs! storage
                     {:process-ids ["proc-agree" "proc-disagree"]
                      :graph-id-a  :billing-readiness
                      :graph-id-b  :billing-readiness-v2})))
          (.then (fn [result]
                   (is (true?  (get-in result ["proc-agree" :same?])))
                   (is (false? (get-in result ["proc-disagree" :same?])))
                   (is (contains? (get-in result ["proc-disagree" :diffs]) :readiness))
                   (done)))
          (.catch (fn [err] (is false (str "unexpected rejection: " err)) (done)))))))

(deftest diff-process-graphs!-reports-unknown-graph
  (async done
    (-> (fire/diff-process-graphs! (fresh-storage)
          {:process-ids ["proc-x"] :graph-id-a :billing-readiness :graph-id-b :nope})
        (.then (fn [result]
                 (is (= :unknown-graph (:error result)))
                 (is (= :nope (:graph-id result)))
                 (done)))
        (.catch (fn [err] (is false (str "unexpected rejection: " err)) (done))))))
