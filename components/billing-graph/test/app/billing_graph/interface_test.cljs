(ns app.billing-graph.interface-test
  (:require [cljs.test :refer [deftest is testing]]
            [clojure.test.check.generators :as gen]
            [clojure.test.check.properties :as prop]
            [clojure.test.check.clojure-test :refer [defspec]]
            [app.billing-graph.interface :as bg]
            [app.letter.interface :as letter]))

(deftest readiness-node-wraps-letter-check-readiness
  (testing "a few concrete combinations"
    (doseq [has-tenant? [true false]
            has-all-costs? [true false]
            has-payments? [true false]
            has-iban? [true false]]
      (let [inputs {:has-tenant? has-tenant? :has-all-costs? has-all-costs?
                    :has-payments? has-payments? :has-iban? has-iban?}
            {:keys [values]} (bg/evaluate inputs)]
        (is (= (letter/check-readiness inputs) (:readiness values)))))))

(defspec graph-readiness-matches-letter-check-readiness 100
  (prop/for-all [has-tenant?    gen/boolean
                 has-all-costs? gen/boolean
                 has-payments?  gen/boolean
                 has-iban?      gen/boolean]
    (let [inputs {:has-tenant? has-tenant? :has-all-costs? has-all-costs?
                  :has-payments? has-payments? :has-iban? has-iban?}
          {:keys [values]} (bg/evaluate inputs)]
      (= (letter/check-readiness inputs) (:readiness values)))))

(deftest effects-fire-only-when-ready
  (let [ready-inputs {:has-tenant? true :has-all-costs? true :has-payments? true
                      :has-iban? true :property-id "prop-1"}
        not-ready-inputs (assoc ready-inputs :has-iban? false)]
    (is (= [{:type "billing/ready-for-letter" :property-id "prop-1"}]
           (:effects (bg/evaluate ready-inputs))))
    (is (= [] (:effects (bg/evaluate not-ready-inputs))))
    (is (= #{:iban} (:acquire (bg/evaluate not-ready-inputs))))))
