(ns app.load-test.seed
  "Fills the database with landlords who have been using the app for a few
  years. One is written out; the others are copies made inside SQLite, where §
  in ids and values stands for the landlord's number."
  (:require [app.worker.async :refer [js-await]]
            [clojure.string :as str]))

(defn- fact-name [k] (subs (str k) 1))

(defn- entity [kind n attrs]
  {:id (str kind "-" n "-§") :type kind
   :attrs (into {(str kind "/organization-id") "org-§"}
                (map (fn [[k v]] [(str kind "/" (name k)) v])) attrs)})

(defn landlord
  "All entities of one landlord."
  [{:keys [apartments years this-year]} password-hash]
  (let [year-range (range (- this-year (dec years)) (inc this-year))
        lines      ["water" "heating" "garbage" "insurance" "cleaning" "garden"
                    "elevator" "power" "tax" "chimney" "tv" "caretaker"]
        n          (atom 0)
        add        (fn [kind attrs] (entity kind (swap! n inc) attrs))
        apts       (range apartments)
        property   (fn [i] (str "property-p" (mod i 2) "-§"))
        apt        (fn [i] (str "apartment-a" i "-§"))
        tenant     (fn [i] (str "tenant-t" i "-§"))]
    (vec
     (concat
      [{:id "acc-§" :type "account"
        :attrs {"account/email" "user§@load.test" "account/name" "User §" "account/password" password-hash
                "account/verified" false "account/plan" nil}}
       {:id "org-§" :type "organization"
        :attrs {"organization/name" "User §" "organization/mailbox-id" "mail§" "organization/market" "DE"
                "organization/plan" "done_by_you"}}
       {:id "mem-§" :type "membership"
        :attrs {"membership/account-id" "acc-§" "membership/organization-id" "org-§" "membership/role" "admin"}}]
      (for [i (range 2)]
        (assoc (entity "property" "" {:name (str "House " i) :address "Street 1" :city "Berlin" :postal-code "10115"
                                      :country "DE" :units apartments :purchase-price 500000 :current-value 700000
                                      :iban "DE89370400440532013000" :living-area-m2 600})
               :id (property i)))
      (for [i apts]
        (assoc (entity "apartment" "" {:property-id (property i) :code (str "A" i) :occupied true :wohnflaeche 70.5
                                       :market-rent 900 :strom-zaehler-nr "S1" :wasser-zaehler-nrn ["W1"]})
               :id (apt i)))
      (for [i apts]
        (assoc (entity "tenant" "" {:apartment-id (apt i) :first-name "Ada" :last-name (str "Muster " i)
                                    :email "tenant@load.test" :phone "030 1234" :start-date "2022-01-01" :end-date ""
                                    :birthday "" :household-members "" :residents-count 2 :kaltmiete 700
                                    :nebenkosten-warm 200 :deposit 2100})
               :id (tenant i)))
      (for [i apts year year-range]
        (add "tenant-miete" {:tenant-id (tenant i) :year year :kaltmiete 700 :nebenkosten-warm 200}))
      (for [p (range 2) line lines]
        (add "mandatory-expense-config" {:property-id (property p) :expense-type-id line}))
      (for [p (range 2) line lines year year-range]
        (add "cost" {:property-id (property p) :line line :name line :year year :value 1200 :date (str year "-06-01")
                     :schluessel "Wohnfläche"}))
      (for [i apts line lines year year-range]
        (add "apartment-cost" {:apartment-id (apt i) :line line :name line :year year :value 300 :verteiler 600
                               :anteil 70.5 :schluessel "Wohnfläche" :tenant-id (tenant i)}))
      (for [i apts year year-range month (range 1 13)]
        (add "rent-payment" {:apartment-id (apt i) :tenant-id (tenant i) :year year :month month :value 900
                             :kaltmiete 700 :nebenkosten-warm 200 :date (str year "-01-03")
                             :description "Miete Muster" :source-file "konto.pdf"}))
      (for [i apts year year-range month (range 1 13)]
        (add "bank-transaction" {:date (str year "-01-0" (inc (mod month 9))) :value 900
                                 :description "Dauerauftrag Muster Miete" :iban "DE89370400440532013000"}))))))

(def ^:private statements-per-landlord
  ["INSERT INTO props_transactions (tx_id, tx_time, tx_meta)
    SELECT ?1 * seed.n + seed.i, ?2, json_object('org-id', 'org-' || ?1, 'actor-id', 'acc-' || ?1)
    FROM (SELECT DISTINCT n, i FROM seed_entities) seed"
   "INSERT INTO props_entities (entity_id, entity_type, created_tx)
    SELECT replace(entity_id, '§', ?1), entity_type, ?1 * n + i FROM seed_entities WHERE ?2 = ?2"
   "INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
    SELECT replace(e.entity_id, '§', ?1), f.attribute, replace(f.value, '§', ?1), ?1 * e.n + e.i, 1
    FROM seed_facts f JOIN seed_entities e ON e.i = f.i WHERE ?2 = ?2 ORDER BY f.rowid"])

(defn- run+ [^js db sql & params]
  (.run (.apply (.. db (prepare sql) -bind) (.prepare db sql) (into-array params))))

(defn- in-order+ [f xs]
  (reduce (fn [p x] (.then p #(f x))) (js/Promise.resolve nil) xs))

(defn fill+ [^js db entities users past]
  (let [n    (count entities)
        rows (fn [f chunk] (js/JSON.stringify (clj->js (mapcat f chunk))))]
    (js-await [_ (.exec db "CREATE TABLE seed_entities (i INTEGER PRIMARY KEY, n INTEGER, entity_id TEXT, entity_type TEXT)")
               _ (.exec db "CREATE TABLE seed_facts (i INTEGER, attribute TEXT, value TEXT)")
               _ (in-order+ (fn [chunk]
                              (js-await [_ (run+ db "INSERT INTO seed_entities SELECT value->>0, ?2, value->>1, value->>2 FROM json_each(?1)"
                                                 (rows (fn [[i e]] [[i (:id e) (:type e)]]) chunk) n)]
                                        (run+ db "INSERT INTO seed_facts SELECT value->>0, value->>1, value->>2 FROM json_each(?1)"
                                              (rows (fn [[i e]] (map (fn [[a v]] [i a (js/JSON.stringify (clj->js v))]) (:attrs e))) chunk))))
                            (partition-all 1000 (map-indexed vector entities)))
               _ (in-order+ (fn [u]
                              (.batch db (into-array (map (fn [sql] (.bind (.prepare db sql) (str u) past)) statements-per-landlord))))
                            (range 1 (inc users)))
               _ (.exec db "DROP TABLE seed_facts")
               _ (.exec db "DROP TABLE seed_entities")]
              nil)))
