(ns app.billing-graph.interface-test
  (:require [cljs.test :refer [deftest is testing]]
            [clojure.test.check.generators :as gen]
            [clojure.test.check.properties :as prop]
            [clojure.test.check.clojure-test :refer [defspec]]
            [app.billing-graph.interface :as bg]
            [app.letter.interface :as letter]))

;; Raw leaf facts (what app.controller.core/compute-nk-readiness-inputs!
;; actually emits since v2) for a fully-ready apartment/year: one tenant
;; active, every required cost line present, at least one payment, a
;; non-blank IBAN. Cost lines are plain strings, not keywords — see
;; billing-graph's docstring for why.
(def ^:private ready-leaf-facts
  {:active-tenant-count 1
   :required-cost-lines ["heating" "water"]
   :present-cost-lines  ["heating" "water"]
   :payment-count       1
   :iban                "DE00TEST"})

(deftest aggregation-nodes-derive-booleans-from-leaf-facts
  (testing "has-tenant? — any active tenant at all"
    (is (true?  (:has-tenant? (:values (bg/evaluate (assoc ready-leaf-facts :active-tenant-count 1))))))
    (is (false? (:has-tenant? (:values (bg/evaluate (assoc ready-leaf-facts :active-tenant-count 0)))))))
  (testing "has-all-costs? — every required line must be present, not just some"
    (is (true?  (:has-all-costs? (:values (bg/evaluate ready-leaf-facts)))))
    (is (false? (:has-all-costs? (:values (bg/evaluate (assoc ready-leaf-facts :present-cost-lines ["heating"]))))))
    (is (false? (:has-all-costs? (:values (bg/evaluate (assoc ready-leaf-facts :required-cost-lines [])))))
        "no required lines at all is not vacuously ready — nothing has been configured yet"))
  (testing "has-payments? — at least one payment record"
    (is (true?  (:has-payments? (:values (bg/evaluate (assoc ready-leaf-facts :payment-count 1))))))
    (is (false? (:has-payments? (:values (bg/evaluate (assoc ready-leaf-facts :payment-count 0)))))))
  (testing "has-iban? — non-blank IBAN"
    (is (true?  (:has-iban? (:values (bg/evaluate (assoc ready-leaf-facts :iban "DE00TEST"))))))
    (is (false? (:has-iban? (:values (bg/evaluate (assoc ready-leaf-facts :iban ""))))))
    (is (false? (:has-iban? (:values (bg/evaluate (dissoc ready-leaf-facts :iban))))))))

(deftest readiness-node-wraps-letter-check-readiness
  (testing "a few concrete combinations, expressed as leaf facts the aggregation nodes reduce"
    (doseq [active-tenant-count [0 1]
            required-cost-lines [[] ["heating"]]
            present-cost-lines  [[] ["heating"]]
            payment-count       [0 1]
            iban                ["" "DE00TEST"]]
      (let [leaf-facts {:active-tenant-count active-tenant-count
                         :required-cost-lines required-cost-lines
                         :present-cost-lines  present-cost-lines
                         :payment-count       payment-count
                         :iban                iban}
            {:keys [values]} (bg/evaluate leaf-facts)
            booleans (select-keys values [:has-tenant? :has-all-costs? :has-payments? :has-iban?])]
        (is (= (letter/check-readiness booleans) (:readiness values)))))))

(defspec graph-readiness-matches-letter-check-readiness 100
  (prop/for-all [has-tenant?    gen/boolean
                 has-all-costs? gen/boolean
                 has-payments?  gen/boolean
                 has-iban?      gen/boolean]
    ;; Exercises :readiness directly with already-reduced booleans (bypassing
    ;; the aggregation nodes, same as pre-v2) — process-graph resolves a node
    ;; key straight from `inputs` without recomputing it when the caller
    ;; already supplies a value for it, so this still validates the
    ;; readiness/letter equivalence across the full boolean space without
    ;; needing a leaf-fact generator for every aggregation path.
    (let [inputs {:has-tenant? has-tenant? :has-all-costs? has-all-costs?
                  :has-payments? has-payments? :has-iban? has-iban?}
          {:keys [values]} (bg/evaluate inputs)]
      (= (letter/check-readiness inputs) (:readiness values)))))

(deftest effects-always-reflect-current-readiness
  (let [ready-inputs (assoc ready-leaf-facts :property-id "prop-1")
        not-ready-inputs (assoc ready-inputs :iban "")]
    (is (= [{:type "billing/readiness-changed" :property-id "prop-1"
             :ready? true :missing #{}}]
           (:effects (bg/evaluate ready-inputs)))
        "ready — one effect, carrying ready? true and no missing requirements")
    (is (= [{:type "billing/readiness-changed" :property-id "prop-1"
             :ready? false :missing #{:iban}}]
           (:effects (bg/evaluate not-ready-inputs)))
        "not ready — still exactly one effect, so a regression from ready to
        not-ready is never silently dropped, carrying ready? false and what's missing")
    (is (= #{:iban} (:acquire (bg/evaluate not-ready-inputs))))))
