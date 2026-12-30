(ns app.storage.backends-test
  "Runs the same random writes against the D1 backend (on Node's SQLite, with
  the real migrations) and the in-memory one that the other tests use, and
  expects the same answers. Needs Node 22 or newer."
  (:require ["fs" :as fs]
            [cljs.test :refer [deftest is testing async]]
            [clojure.string :as str]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.worker.async :refer [js-await]]))

(def ^:private sqlite (try (js/require "node:sqlite") (catch :default _ nil)))

(defn- migration-files []
  (sort (filter #(str/ends-with? % ".sql") (fs/readdirSync "migrations"))))

(defn- read-migration [file] (fs/readFileSync (str "migrations/" file) "utf8"))

(defn- d1
  "The part of D1's API the storage uses."
  [^js sqlite-db]
  (letfn [(rows [sql params]
            (let [stmt (.prepare sqlite-db sql)]
              (.map (.apply (.-all stmt) stmt params) #(js/Object.assign #js {} %))))
          (statement [sql params]
            #js {:sql    sql
                 :params params
                 :bind   (fn [& args] (statement sql (into-array args)))
                 :all    (fn [] (js/Promise.resolve #js {:results (rows sql params)}))
                 :run    (fn [] (let [stmt (.prepare sqlite-db sql)
                                      ^js r (.apply (.-run stmt) stmt params)]
                                  (js/Promise.resolve #js {:meta #js {:last_row_id (.-lastInsertRowid r)}})))})]
    #js {:prepare #(statement % #js [])
         :batch   (fn [stmts]
                    (.exec sqlite-db "BEGIN")
                    (try
                      (let [results (.map stmts (fn [^js s] #js {:results (rows (.-sql s) (.-params s))}))]
                        (.exec sqlite-db "COMMIT")
                        (js/Promise.resolve results))
                      (catch :default e
                        (.exec sqlite-db "ROLLBACK")
                        (js/Promise.reject e))))}))

(defn- database []
  (let [db (new (.-DatabaseSync ^js sqlite) ":memory:")]
    (doseq [f (migration-files)] (.exec db (read-migration f)))
    db))

(defn- random [seed]
  (let [state (atom seed)]
    (fn [n] (mod (quot (swap! state #(mod (+ (* % 1103515245) 12345) 2147483648)) 65536) n))))

(def ^:private ids (mapv #(str "e" %) (range 6)))
(def ^:private orgs ["org-a" "org-b"])

(defn- random-value [r]
  (nth ["Ada" "O'Neil \"x\" ü€" 3 3.5 0 true false nil {:year {:a 1 :b nil}} ["x" 1] ""] (r 11)))

(defn- random-write
  "[op argument]"
  [r]
  (let [id   (ids (r 6))
        attr (nth [:tenant/name :tenant/note :tenant/nk-readiness :tenant/year] (r 4))]
    (case (r 8)
      0 [:excise! id]
      1 [:transact! [[:db/retract id attr nil]]]
      2 [:transact! [[:db/add id attr (random-value r)]]]
      3 [:transact! [{:db/id id attr (random-value r)} {:db/id (ids (r 6)) :tenant/name "second"}]]
      [:transact! [{:db/id id :db/type "tenant" :tenant/organization-id (orgs (r 2)) attr (random-value r)}]])))

(defn- answers+
  "Everything the storage can be asked, in a form that does not depend on row
  order or on the transactions that came with the migrations."
  [storage first-tx]
  (let [call  (fn [k & args] (apply (get storage k) args))
        by-id (fn [entities] (into {} (map (juxt :db/id identity)) entities))
        since (fn [org n] (.then (call :changes-since {:org-id org :since (+ first-tx n)})
                                 (fn [{:keys [changed]}] (set (map #(update % :tx - first-tx) changed)))))]
    (js-await [pulled   (call :pull-many ids '[*])
               one      (call :pull "e1" '[*])
               of-a     (call :entities-where [[:tenant/organization-id "org-a"]])
               of-a-ada (call :entities-where [[:tenant/name "Ada"] [:tenant/organization-id "org-a"]])
               quoted   (call :entities-where [[:tenant/name "O'Neil \"x\" ü€"]])
               three    (call :q {:where [['?e :tenant/note 3] ['?e :tenant/name '?n]]})
               typed    (call :entities-by-type "tenant")
               looked   (call :lookup "e2" :tenant/name)
               history  (call :history "e3")
               as-of    (call :as-of "e4" (+ first-tx 10))
               since-0  (since "org-a" 0)
               since-9  (since "org-b" 9)
               log      (call :recent-transactions {:org-id "org-a" :limit 5})]
              {:pulled pulled :one one :of-a (by-id of-a) :of-a-ada (by-id of-a-ada) :quoted (by-id quoted) :three three
               :typed (by-id typed) :looked looked :as-of as-of :since-0 since-0 :since-9 since-9
               :history (set (map #(select-keys % [:attribute :value :added]) history))
               :log (mapv (fn [tx] [(- (:tx-id tx) first-tx) (:tx-meta tx) (set (map #(dissoc % :tx-id) (:facts tx)))]) log)})))

(defn- run-writes+ [storage first-tx writes]
  (reduce (fn [p [i [op arg]]]
            (.then p (fn [results]
                       (let [meta (nth [{:org-id "org-a"} {:org-id "org-b"} {} {:org-id "org-b" :superadmin true}] (mod i 4))]
                         (js-await [result ((get storage op) arg meta)
                                    answer (answers+ storage first-tx)]
                                   (conj results [(dissoc result :tx-id) answer]))))))
          (js/Promise.resolve [])
          (map-indexed vector writes)))

(defn- states [^js db]
  (into {} (map (fn [^js row] [(.-entity_id row) [(js->clj (js/JSON.parse (or (.-state row) "null"))) (.-org_key row)]]))
        (.all (.prepare db "SELECT entity_id, state, org_key FROM props_entities WHERE retracted_tx IS NULL"))))

(deftest both-backends-give-the-same-answers
  (if-not sqlite
    (js/console.warn "SKIPPED app.storage.backends-test: needs Node 22 or newer")
    (async done
      (-> (js/Promise.all
           (into-array
            (for [seed (range 1 9)]
              (let [^js db   (database)
                    r        (random (* 7919 seed))
                    writes   (vec (repeatedly 40 #(random-write r)))
                    first-tx (or (.-t ^js (.get (.prepare db "SELECT max(tx_id) AS t FROM props_transactions"))) 0)
                    on-d1    (ig/init-key ::storage-iface/d1 {:db (d1 db) :prefix "props"})
                    memory   (ig/init-key ::storage-iface/memory {})]
                (js-await [in-d1     (run-writes+ on-d1 first-tx writes)
                           in-memory (run-writes+ memory 0 writes)]
                          (let [differs (first (keep-indexed (fn [i [a b]] (when (not= a b) i)) (map vector in-d1 in-memory)))]
                            (is (nil? differs)
                                (when differs
                                  (let [[[r1 a1] [r2 a2]] [(in-d1 differs) (in-memory differs)]]
                                    (str "seed " seed ", write " differs " " (pr-str (writes differs)) "\nd1     "
                                         (pr-str [(when (not= r1 r2) r1) (into {} (filter (fn [[k v]] (not= v (a2 k)))) a1)])
                                         "\nmemory "
                                         (pr-str [(when (not= r1 r2) r2) (into {} (filter (fn [[k v]] (not= v (a1 k)))) a2)]))))))
                          (let [kept   (states db)
                                same?  (fn [derived]
                                         (is (= {} (into {} (remove (fn [[id state]] (= state (derived id)))) kept)))
                                         (is (= (count kept) (count derived))))
                                forget #(.exec db "UPDATE props_entities SET state = NULL, org_key = NULL")]
                            (testing "migration 0007 derives the same state from the facts"
                              (forget)
                              (doseq [sql (filter #(str/starts-with? (str/trim %) "UPDATE")
                                                  (str/split (str/replace (read-migration "0007_entity_state.sql") #"--[^\n]*" "") #";"))]
                                (.exec db sql))
                              (same? (states db)))
                            (testing "the script run after deploying does too"
                              (forget)
                              (.exec db (fs/readFileSync "scripts/refresh-entity-state.sql" "utf8"))
                              (same? (states db)))
                            (testing "an organization's export can be imported"
                              (let [other   (database)
                                    of-a?   (fn [[_ [_ org-key]]] (= "tenant/organization-id=org-a" org-key))
                                    restore (ig/init-key ::storage-iface/d1 {:db (d1 other) :prefix "props"})]
                                (js-await [dump ((:dump-org on-d1) "org-a" "no-account" "no-membership")
                                           _    ((:restore-org! restore) dump)]
                                          (is (= (into {} (filter of-a?) kept) (into {} (filter of-a?) (states other)))))))))))))
          (.catch (fn [e] (is false (str "threw: " e "\n" (.-stack e)))))
          (.finally done)))))
