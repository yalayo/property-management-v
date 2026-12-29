(ns app.controller.bank-statements-test
  "Bank statements are kept as they were read, whatever is imported twice is
  recognized, and every transaction gets into the accounting at most once."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.storage.interface :as storage-iface]
            [app.controller.core :as controller]))

(def ^:private user-1 {:email "a@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})
(def ^:private user-2 (assoc user-1 :user-id "acc-2" :org-id "org-2"))

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "org-2" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "prop-1" :db/type "property" :property/organization-id "org-1"}
   {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
   {:db/id "ba-1" :db/type "bank-account" :bank-account/organization-id "org-1" :bank-account/iban "DE12 3456"}])

(defn- tx [date amount description] {:date date :amount amount :description description})

(def ^:private rent-a (tx "2025-01-03" 600 "Miete Müller"))
(def ^:private water (tx "2025-01-10" -80.5 "Stadtwerke"))

(def ^:private january
  {:file-name "januar.pdf" :file-hash "hash-1" :source "pdf" :iban "DE12 3456" :bank-name "HVB"
   :period-from "2025-01-01" :period-to "2025-01-31" :year 2025 :month 1
   :opening-balance 1000 :closing-balance 2119.5
   :transactions [rent-a rent-a water]})

(defn- dispatch!
  ([storage command data] (dispatch! storage command data user-1))
  ([storage command data user]
   (js/Promise.resolve
    (controller/dispatch {:core nil :storage storage :command command :data data :env nil :user user}))))

(defn- register! [storage changes] (dispatch! storage :register-bank-statement (merge january changes)))
(defn- kept [storage] (dispatch! storage :get-bank-statements {}))
(defn- pull [storage id] ((:pull storage) id '[*]))

(defn- run-async
  ([done f] (run-async done [] f))
  ([done more f]
   (let [storage (ig/init-key ::storage-iface/memory {:tx-data (into seed-tx more)})]
     (-> (f storage)
         (.catch (fn [e] (is false (str "threw: " e))))
         (.then (fn [_] (done)))))))

(deftest a-statement-is-kept-as-it-was-read
  (async done
    (run-async done
      (fn [storage]
        (js-await [answer (register! storage {})
                   {:keys [bank-statements bank-transactions]} (kept storage)
                   others (dispatch! storage :get-bank-statements {} user-2)
                   s (first bank-statements)]
          (is (= [false 0 3] ((juxt :already-processed :known-transactions :new-transactions) answer)))
          (is (= [(:statement-id answer) "januar.pdf" 2025 1 1000 2119.5 1 "DE123456"]
                 ((juxt :db/id :bank-statement/file-name :bank-statement/year :bank-statement/month
                        :bank-statement/opening-balance :bank-statement/closing-balance
                        :bank-statement/uploads :bank-statement/iban) s)))
          (is (some? (:bank-statement/uploaded-at s)))
          (is (= 3 (count (set (:bank-statement/transaction-ids s)))) "equal entries of one day stay separate")
          (is (= (set (:bank-statement/transaction-ids s)) (set (map :db/id bank-transactions))))
          (is (= [-80.5 600 600] (sort (map :bank-transaction/value bank-transactions))))
          (is (= {:bank-statements [] :bank-transactions []} others)))))))

(deftest importing-again-adds-nothing
  (async done
    (run-async done
      (fn [storage]
        (js-await [first-time (register! storage {})
                   same-file  (register! storage {})
                   renamed    (register! storage {:file-name "kopie.pdf"})
                   new-copy   (register! storage {:file-name "januar (1).pdf" :file-hash "hash-2"
                                                  :transactions [(assoc rent-a :description "Miete  Müller.") rent-a water]})
                   {:keys [bank-statements bank-transactions]} (kept storage)]
          (doseq [again [same-file renamed new-copy]]
            (is (= [(:statement-id first-time) true (:uploaded-at first-time) 0]
                   ((juxt :statement-id :already-processed :uploaded-at :new-transactions) again))))
          (is (= 1 (count bank-statements)))
          (is (= [4 "januar.pdf"] ((juxt :bank-statement/uploads :bank-statement/file-name) (first bank-statements))))
          (is (= 3 (count bank-transactions))))))))

(deftest an-overlapping-statement-shares-the-transactions
  (async done
    (run-async done
      (fn [storage]
        (js-await [jan     (register! storage {})
                   quarter (register! storage {:file-name "q1.pdf" :file-hash "hash-q" :period-to "2025-03-31" :month 2
                                               :transactions [rent-a rent-a water (tx "2025-02-03" 600 "Miete Müller")]})
                   other   (register! storage {:file-name "anderes.pdf" :file-hash "hash-o" :iban "DE99"})
                   other-org (dispatch! storage :register-bank-statement january user-2)
                   _       (dispatch! storage :delete-bank-statement {:id (:statement-id jan)})
                   left    (kept storage)]
          (is (= [false 3 1] ((juxt :already-processed :known-transactions :new-transactions) quarter)))
          (is (= [false 0] ((juxt :already-processed :known-transactions) other)) "another account")
          (is (= [false 0] ((juxt :already-processed :known-transactions) other-org)))
          (is (= [2 7] [(count (:bank-statements left)) (count (:bank-transactions left))])
              "transactions of the quarter stay when January is deleted"))))))

(deftest a-transaction-is-booked-once
  (async done
    (run-async done
      (fn [storage]
        (js-await [_ (register! storage {:transactions [rent-a water]})
                   {[s] :bank-statements} (kept storage)
                   [rent-tx cost-tx] (js/Promise.resolve (:bank-statement/transaction-ids s))
                   rent   {:apartment-id "apt-1" :year 2025 :month 1 :value 600 :date "2025-01-03" :bank-transaction-id rent-tx}
                   cost   {:property-id "prop-1" :line "water" :name "Stadtwerke" :year 2025 :value 80.5 :bank-transaction-id cost-tx}
                   booked (dispatch! storage :create-rent-payment rent)
                   _      (dispatch! storage :create-cost cost)
                   again  (js/Promise.all #js [(dispatch! storage :create-rent-payment rent)
                                               (dispatch! storage :create-cost cost)
                                               (dispatch! storage :create-cost (assoc cost :bank-transaction-id rent-tx))
                                               (dispatch! storage :ignore-bank-transaction {:id rent-tx :ignored true})])
                   unknown (dispatch! storage :create-cost (assoc cost :bank-transaction-id "prop-1"))
                   foreign (dispatch! storage :create-cost (assoc cost :bank-transaction-id cost-tx) user-2)
                   refused (dispatch! storage :delete-bank-statement {:id (:db/id s)})
                   _       (dispatch! storage :reassign-booking {:id (:rent-payment-id booked) :to "expense" :property-id "prop-1"
                                                                 :line "sonstige" :year 2025})
                   costs   (dispatch! storage :get-all-costs {})
                   moved   (js/Promise.resolve (first (filter #(= rent-tx (:cost/bank-transaction-id %)) (:costs costs))))
                   _       (dispatch! storage :delete-cost {:id (:db/id moved)})
                   later   (dispatch! storage :create-rent-payment rent)]
          (is (= [:already-booked] (distinct (map :error (array-seq again)))))
          (is (= [:unknown-bank-transaction :unknown-bank-transaction] (map :error [unknown foreign])))
          (is (= :has-bookings (:error refused)))
          (is (some? moved) "a booking keeps its transaction when it is reassigned")
          (is (nil? (:error later)) "a removed booking can be made again"))))))

(deftest earlier-imports-are-connected
  (async done
    (run-async done
      [{:db/id "r-old" :db/type "rent-payment" :rent-payment/organization-id "org-1" :rent-payment/apartment-id "apt-1"
        :rent-payment/year 2025 :rent-payment/month 1 :rent-payment/value 600 :rent-payment/date "2025-01-03"
        :rent-payment/description "Miete Müller" :rent-payment/source-file "januar.pdf"}
       {:db/id "r-hand" :db/type "rent-payment" :rent-payment/organization-id "org-1" :rent-payment/apartment-id "apt-1"
        :rent-payment/year 2025 :rent-payment/month 1 :rent-payment/value 600 :rent-payment/date "2025-01-03"
        :rent-payment/description "Miete Müller"}
       {:db/id "c-old" :db/type "cost" :cost/organization-id "org-1" :cost/property-id "prop-1" :cost/line "water"
        :cost/year 2025 :cost/value 80.5 :cost/name "Stadtwerke" :cost/source-file "alter name.pdf" :cost/bank-account-id "ba-1"}
       {:db/id "r-live" :db/type "rent-payment" :rent-payment/organization-id "org-1" :rent-payment/apartment-id "apt-1"
        :rent-payment/year 2025 :rent-payment/month 2 :rent-payment/value 600 :rent-payment/date "2025-02-03"
        :rent-payment/description "Miete Müller" :rent-payment/source-file "fints:123:2025-01-01_2025-02-10"}]
      (fn [storage]
        (js-await [_ (register! storage {})
                   _ (register! storage {})
                   {[s] :bank-statements} (kept storage)
                   old  (pull storage "r-old")
                   hand (pull storage "r-hand")
                   c    (pull storage "c-old")
                   ids  (js/Promise.resolve (:bank-statement/transaction-ids s))
                   live (register! storage {:file-name "fints:123:2025-02-01_2025-02-28" :file-hash nil :iban nil
                                            :transactions [(tx "2025-02-03" 600 "Miete Müller")]})
                   live-tx (pull storage (:statement-id live))
                   february (pull storage "r-live")]
          (is (= (:bank-statement/transaction-ids live-tx) [(:rent-payment/bank-transaction-id february)])
              "another fetch from the same bank")
          (is (= (first ids) (:rent-payment/bank-transaction-id old)))
          (is (nil? (:rent-payment/bank-transaction-id hand)) "typed in, not imported")
          (is (= (last ids) (:cost/bank-transaction-id c)) "found by its account although the file was renamed"))))))

(deftest the-account-of-a-statement-is-added-once
  (async done
    (run-async done
      (fn [storage]
        (let [iban     "DE89 3704 0044 0532 0130 00"
              own      {:iban iban :own-account true :owner "Max Muster"}
              accounts (fn [user] (js-await [r (dispatch! storage :get-bank-accounts {} user)]
                                            (->> (:bank-accounts r) (map (juxt :bank-account/iban :bank-account/owner :bank-account/bank-name)) sort)))
              before   ["DE12 3456" nil nil]
              added    ["DE89370400440532013000" "Max Muster" "HVB"]]
          (js-await [unsure  (register! storage {:file-name "a.pdf" :file-hash "a" :iban iban})
                     misread (register! storage {:file-name "b.pdf" :file-hash "b" :iban "DE88 3704 0044 0532 0130 00" :own-account true})
                     none    (register! storage {:file-name "c.pdf" :file-hash "c" :iban nil :own-account true})
                     at-first (accounts user-1)
                     first-one (register! storage (assoc own :file-name "d.pdf" :file-hash "d" :period-from "2025-01-02"))
                     again   (register! storage (assoc own :file-name "d.pdf" :file-hash "d" :period-from "2025-01-02"))
                     next-month (register! storage (assoc own :file-name "e.pdf" :file-hash "e" :period-to "2025-02-28"))
                     by-hand (dispatch! storage :create-bank-account {:iban "de89370400440532013000" :owner "X" :bank-name "Y"})
                     ours    (accounts user-1)
                     _       (dispatch! storage :register-bank-statement (merge january own) user-2)
                     theirs  (accounts user-2)
                     {all :bank-accounts} (dispatch! storage :get-bank-accounts {})
                     _       (dispatch! storage :delete-bank-account {:id (:db/id (first (filter #(= "Max Muster" (:bank-account/owner %)) all)))})
                     deleted (accounts user-1)
                     back    (register! storage (assoc own :file-name "e.pdf" :file-hash "e" :period-to "2025-02-28"))
                     finally (accounts user-1)]
            (is (= [false false false true false false true] (map :account-added [unsure misread none first-one again next-month back])))
            (is (= [before] at-first deleted))
            (is (= [before added] ours finally))
            (is (= [added] theirs))
            (is (= :bank-account-exists (:error by-hand)))))))))

(deftest a-known-file-keeps-the-iban-it-was-read-with
  (async done
    (run-async done
      (fn [storage]
        (js-await [_     (register! storage {:iban "AT611904300234573201"})
                   again (register! storage {:iban "DE89370400440532013000" :own-account true})
                   {:keys [bank-statements bank-transactions]} (kept storage)]
          (is (= [true 0 false] ((juxt :already-processed :new-transactions :account-added) again)))
          (is (= ["AT611904300234573201"] (map :bank-statement/iban bank-statements)))
          (is (= 3 (count bank-transactions))))))))

(deftest balances-can-be-corrected-and-transactions-skipped
  (async done
    (run-async done
      (fn [storage]
        (js-await [{id :statement-id} (register! storage {:opening-balance nil :closing-balance nil})
                   invalid (dispatch! storage :update-bank-statement {:id id :opening-balance "1" :closing-balance 2 :year 2025 :month 1})
                   foreign (dispatch! storage :update-bank-statement {:id id :opening-balance 1 :closing-balance 2 :year 2025 :month 1} user-2)
                   _       (dispatch! storage :update-bank-statement {:id id :opening-balance 5 :closing-balance 6 :year 2024 :month 12})
                   s       (pull storage id)
                   tx-id   (js/Promise.resolve (first (:bank-statement/transaction-ids s)))
                   not-own (dispatch! storage :ignore-bank-transaction {:id tx-id :ignored true} user-2)
                   _       (dispatch! storage :ignore-bank-transaction {:id tx-id :ignored true})
                   t       (pull storage tx-id)
                   _       (register! storage {})
                   after   (pull storage id)]
          (is (= [:invalid-statement :not-found :not-found] (map :error [invalid foreign not-own])))
          (is (true? (:bank-transaction/ignored t)))
          (is (= [5 6 2024 12] ((juxt :bank-statement/opening-balance :bank-statement/closing-balance
                                      :bank-statement/year :bank-statement/month) after))
              "a new upload does not undo the correction"))))))

(deftest nonsense-is-not-stored
  (async done
    (run-async done
      (fn [storage]
        (js-await [answers (js/Promise.all
                            (into-array (map #(register! storage %)
                                             [{:file-name " "} {:period-from "01.01.2025"} {:period-to "2024-12-31"} {:month 13}
                                              {:closing-balance "x"} {:transactions nil}
                                              {:transactions [(assoc rent-a :amount js/NaN)]}
                                              {:transactions [(dissoc rent-a :date)]}])))
                   member (dispatch! storage :get-bank-statements {} (assoc user-1 :role "member" :sections "tenants"))
                   all    (kept storage)]
          (is (= [:invalid-statement] (distinct (map :error (array-seq answers)))))
          (is (= :forbidden (:error member)))
          (is (empty? (:bank-statements all))))))))
