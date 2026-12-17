(ns app.process-graph.core-test
  (:require [cljs.test :refer [deftest is testing]]
            [app.process-graph.core :as pg]))

(def simple-graph
  {:graph/id :simple :graph/version 1
   :nodes
   {:sum    {:in [:a :b] :fn (fn [{:keys [a b]}] (+ a b))}
    :double {:in [:sum]  :fn (fn [{:keys [sum]}] (* 2 sum))}}})

(deftest evaluates-dependent-nodes-in-order
  (let [{:keys [values]} (pg/evaluate simple-graph {:a 1 :b 2})]
    (is (= 3 (:sum values)))
    (is (= 6 (:double values)))
    (is (= 1 (:a values)))))

(deftest unused-inputs-pass-through
  (let [{:keys [values]} (pg/evaluate simple-graph {:a 1 :b 2 :unrelated "x"})]
    (is (= "x" (:unrelated values)))))

(deftest missing-input-is-nil-safe
  ;; :b missing from inputs and not a node -> select-keys just omits it, (+ 1 nil) throws in real
  ;; fns, but the engine itself must not throw resolving the graph structure.
  (let [graph {:graph/id :partial :graph/version 1
               :nodes {:has-a? {:in [:a] :fn (fn [{:keys [a]}] (some? a))}}}]
    (is (= {:a 1 :has-a? true} (:values (pg/evaluate graph {:a 1}))))))

(deftest detects-cycles
  (let [cyclic {:graph/id :cyclic :graph/version 1
                :nodes {:x {:in [:y] :fn (fn [{:keys [y]}] y)}
                        :y {:in [:x] :fn (fn [{:keys [x]}] x)}}}]
    (is (thrown-with-msg? js/Error #"Cycle detected"
                           (pg/evaluate cyclic {})))))

(deftest memoizes-shared-dependencies
  (let [calls (atom 0)
        graph {:graph/id :diamond :graph/version 1
               :nodes
               {:shared {:in [:a] :fn (fn [{:keys [a]}] (swap! calls inc) (* a 10))}
                :left   {:in [:shared] :fn (fn [{:keys [shared]}] (inc shared))}
                :right  {:in [:shared] :fn (fn [{:keys [shared]}] (dec shared))}
                :both   {:in [:left :right] :fn (fn [{:keys [left right]}] (+ left right))}}}]
    (pg/evaluate graph {:a 1})
    (is (= 1 @calls) "shared dependency computed exactly once across both branches")))

(deftest effects-and-acquire-default-to-empty
  (let [{:keys [effects acquire]} (pg/evaluate simple-graph {:a 1 :b 2})]
    (is (= [] effects))
    (is (= #{} acquire))))

(deftest effects-and-acquire-nodes-are-surfaced
  (let [graph {:graph/id :with-effects :graph/version 1
               :nodes
               {:ready?  {:in [:a] :fn (fn [{:keys [a]}] (boolean a))}
                :effects {:in [:ready?] :fn (fn [{:keys [ready?]}] (if ready? [{:type "go"}] []))}
                :acquire {:in [:ready?] :fn (fn [{:keys [ready?]}] (if ready? #{} #{:a}))}}}]
    (is (= [{:type "go"}] (:effects (pg/evaluate graph {:a true}))))
    (is (= #{:a} (:acquire (pg/evaluate graph {:a false}))))))

(deftest explain-matches-evaluate
  (is (= (pg/evaluate simple-graph {:a 1 :b 2})
         (pg/explain simple-graph {:a 1 :b 2}))))

(deftest diff-evaluations-reports-value-mismatches
  (let [graph-v2 (update-in simple-graph [:nodes :double :fn]
                            (constantly (fn [{:keys [sum]}] (* 3 sum))))
        {:keys [same? diffs]} (pg/diff-evaluations simple-graph graph-v2 {:a 1 :b 2})]
    (is (false? same?))
    (is (= {:a 6 :b 9} (:double diffs)))))

(deftest diff-evaluations-reports-agreement
  (let [{:keys [same? diffs]} (pg/diff-evaluations simple-graph simple-graph {:a 1 :b 2})]
    (is (true? same?))
    (is (empty? diffs))))

(deftest registry-register-and-lookup
  (pg/register! simple-graph)
  (is (= simple-graph (pg/graph-for :simple)))
  (pg/unregister! :simple)
  (is (nil? (pg/graph-for :simple))))
