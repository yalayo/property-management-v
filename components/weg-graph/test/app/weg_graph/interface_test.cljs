(ns app.weg-graph.interface-test
  (:require [cljs.test :refer [deftest is testing]]
            [clojure.test.check.generators :as gen]
            [clojure.test.check.properties :as prop]
            [clojure.test.check.clojure-test :refer [defspec]]
            [app.weg-graph.interface :as wg]))

(def ^:private ready-leaf-facts
  {:owner-count             2
   :miteigentumsanteile-sum 1000
   :cost-allocation-method  "miteigentumsanteile"
   :ruecklage-target-set?   true
   :ruecklage-balance       500
   :beschluss-status        "angenommen"})

(deftest aggregation-nodes-derive-booleans-from-leaf-facts
  (testing "has-owners-assigned? — owners present AND Miteigentumsanteile sum to the whole (§16 Abs. 1 WEG)"
    (is (true?  (:has-owners-assigned? (:values (wg/evaluate-wirtschaftsplan ready-leaf-facts)))))
    (is (false? (:has-owners-assigned? (:values (wg/evaluate-wirtschaftsplan (assoc ready-leaf-facts :owner-count 0))))))
    (is (false? (:has-owners-assigned? (:values (wg/evaluate-wirtschaftsplan (assoc ready-leaf-facts :miteigentumsanteile-sum 900)))))
        "MEA must sum to exactly 1000, not merely be present"))
  (testing "allocation-method-set? — a cost-allocation policy fact has been chosen"
    (is (true?  (:allocation-method-set? (:values (wg/evaluate-wirtschaftsplan ready-leaf-facts)))))
    (is (false? (:allocation-method-set? (:values (wg/evaluate-wirtschaftsplan (assoc ready-leaf-facts :cost-allocation-method ""))))))
    (is (false? (:allocation-method-set? (:values (wg/evaluate-wirtschaftsplan (dissoc ready-leaf-facts :cost-allocation-method)))))))
  (testing "beschluss-angenommen? — the budget Beschluss has passed"
    (is (true?  (:beschluss-angenommen? (:values (wg/evaluate-wirtschaftsplan ready-leaf-facts)))))
    (is (false? (:beschluss-angenommen? (:values (wg/evaluate-wirtschaftsplan (assoc ready-leaf-facts :beschluss-status "entwurf")))))))
  (testing "ruecklage-on-track? — advisory only, never blocks :ready?"
    (is (true?  (:ruecklage-on-track? (:values (wg/evaluate-wirtschaftsplan ready-leaf-facts)))))
    (let [{:keys [values]} (wg/evaluate-wirtschaftsplan (assoc ready-leaf-facts :ruecklage-balance 0))]
      (is (false? (:ruecklage-on-track? values)))
      (is (true? (:ready? (:readiness values)))
          "a stalled reserve fund is surfaced in :missing but must not block overall readiness"))))

(deftest readiness-is-ready-iff-owners-allocation-and-beschluss-all-hold
  (doseq [owners?     [true false]
          allocation? [true false]
          beschluss?  [true false]]
    (let [leaf (cond-> ready-leaf-facts
                 (not owners?)     (assoc :owner-count 0)
                 (not allocation?) (assoc :cost-allocation-method "")
                 (not beschluss?)  (assoc :beschluss-status "entwurf"))
          {:keys [values]} (wg/evaluate-wirtschaftsplan leaf)]
      (is (= (and owners? allocation? beschluss?) (:ready? (:readiness values)))
          (pr-str {:owners? owners? :allocation? allocation? :beschluss? beschluss?})))))

(deftest effects-always-reflect-current-readiness
  (let [ready-inputs     (assoc ready-leaf-facts :property-id "prop-1")
        not-ready-inputs (assoc ready-inputs :beschluss-status "entwurf")]
    (is (= [{:type "weg/wirtschaftsplan-readiness-changed" :property-id "prop-1"
             :ready? true :missing #{}}]
           (:effects (wg/evaluate-wirtschaftsplan ready-inputs))))
    (is (= [{:type "weg/wirtschaftsplan-readiness-changed" :property-id "prop-1"
             :ready? false :missing #{:beschluss}}]
           (:effects (wg/evaluate-wirtschaftsplan not-ready-inputs)))
        "a regression from ready to not-ready is never silently dropped")))

;; ─── Beschluss voting graph ─────────────────────────────────────────────────

(deftest majority-excludes-abstentions-from-the-base
  (testing "§25 Abs. 1 WEG — simple majority of votes CAST, abstentions excluded from the base"
    (is (= "angenommen" (:ergebnis (:values (wg/evaluate-beschluss {:votes-for 5 :votes-against 3 :votes-abstain 20})))))
    (is (= "abgelehnt"  (:ergebnis (:values (wg/evaluate-beschluss {:votes-for 3 :votes-against 5 :votes-abstain 0})))))
    (is (= "abgelehnt"  (:ergebnis (:values (wg/evaluate-beschluss {:votes-for 3 :votes-against 3 :votes-abstain 0}))))
        "a tie does not pass")))

(defspec beschluss-passes-iff-votes-for-exceeds-votes-against 100
  (prop/for-all [votes-for     (gen/choose 0 50)
                 votes-against (gen/choose 0 50)]
    (let [{:keys [values]} (wg/evaluate-beschluss {:votes-for votes-for :votes-against votes-against})]
      (= (> votes-for votes-against) (:majority-reached? values)))))
