(ns app.storage.eav
  (:require [clojure.string :as str]
            [app.storage.core :as core]))

(defn- tbl [prefix tname]
  (if (seq prefix) (str prefix "_" tname) tname))

;; ---------------------------------------------------------------------------
;; PATTERN A — open a transaction, return its tx-id via last_row_id
;; ---------------------------------------------------------------------------

(defn begin-tx+ [^js db prefix tx-meta]
  (-> (.prepare db (str "INSERT INTO " (tbl prefix "transactions") " (tx_meta) VALUES (?)"))
      (.bind (core/encode-value (or tx-meta {})))
      .run
      (.then (fn [^js r] (.. r -meta -last_row_id)))))

;; ---------------------------------------------------------------------------
;; An entity's current state
;;
;; D1 bills every row a query looks at, so what an entity is now is not read
;; from its facts but from entities.state, a JSON object with all of them (see
;; migration 0007). Every write below changes facts and state together.
;; ---------------------------------------------------------------------------

;; SQLite accepts at most 100 bound parameters in D1.
(def ^:private max-in-params 100)

(defn- all+ [^js db sql params]
  (let [stmt (.prepare db sql)]
    (.then (.all (.apply (.-bind stmt) stmt (into-array params)))
           (fn [^js r] (vec (array-seq (.-results r)))))))

(defn- json-path [attr]
  (str "$." (.stringify js/JSON (core/attr->sql attr))))

(defn- sql-string [s] (str "'" (str/replace s "'" "''") "'"))

(defn- placeholders [n] (str/join "," (repeat n "?")))

(defn- row->entity [^js row]
  (into {:db/id (.-entity_id row)}
        (some-> (.-state row) core/decode-value)))

(defn pull-entities+
  "{entity-id -> entity-map} with an entry (even if just {:db/id eid}) for
  every requested id."
  [^js db prefix entity-ids]
  (let [ids (vec (distinct entity-ids))]
    (-> (js/Promise.all
         (into-array (map (fn [chunk]
                            (all+ db (str "SELECT entity_id, state FROM " (tbl prefix "entities")
                                          " WHERE entity_id IN (" (placeholders (count chunk)) ")")
                                  chunk))
                          (partition-all max-in-params ids))))
        (.then (fn [chunks]
                 (into (into {} (map (fn [eid] [eid {:db/id eid}])) ids)
                       (comp cat (map row->entity) (map (juxt :db/id identity)))
                       (array-seq chunks)))))))

(defn pull-entity+ [^js db prefix entity-id]
  (.then (all+ db (str "SELECT entity_id, state FROM " (tbl prefix "entities") " WHERE entity_id = ?") [entity-id])
         (fn [rows] (if-let [row (first rows)] (row->entity row) {:db/id entity-id}))))

;; ---------------------------------------------------------------------------
;; transact!+ — one atomic write
;;
;; tx-data accepts three datum forms (same as Datahike):
;;   {:db/id "eid" :db/type "user" :user/name "Alice"}  — map assertion
;;   [:db/add    "eid" :attr val]                        — explicit assert
;;   [:db/retract "eid" :attr val]                       — retraction
;;
;; Returns Promise<{:tx-id n, :entity-ids [...], :changes [...]}>, see
;; app.storage.core/plan-tx for :changes.
;; ---------------------------------------------------------------------------

;; What D1 takes as one parameter is limited to 2 MB.
(def ^:private max-param-chars 500000)

(defn- fact-stmts
  "All facts travel as JSON in one statement: a statement per fact would also
  be billed for looking up the next id each time."
  [^js db prefix tx-id facts]
  (let [rows   (map (fn [{:keys [id attr value added]}]
                      (str "[" (.stringify js/JSON id) "," (.stringify js/JSON (core/attr->sql attr)) "," value "," added "]"))
                    facts)
        chunks (:done (reduce (fn [{:keys [done size]} row]
                                (if (and (seq done) (< (+ size (count row)) max-param-chars))
                                  {:done (conj (pop done) (conj (peek done) row)) :size (+ size (count row))}
                                  {:done (conj done [row]) :size (count row)}))
                              {:done [] :size 0} rows))]
    (map (fn [chunk]
           (-> (.prepare db (str "INSERT INTO " (tbl prefix "facts") " (entity_id, attribute, value, tx_id, added)
                             SELECT value ->> 0, value ->> 1, value -> 2, ?, value ->> 3 FROM json_each(?) ORDER BY key"))
               (.bind tx-id (str "[" (str/join "," chunk) "]"))))
         chunks)))

(defn- org-key [attrs]
  (some (fn [[attr value]]
          (when (and (= "organization-id" (name attr)) (string? value))
            (str (core/attr->sql attr) "=" value)))
        attrs))

(defn- new-entity-stmt [^js db prefix tx-id {:keys [id type set]}]
  (let [state (.stringify js/JSON (reduce (fn [o [attr value]]
                                            (doto o (aset (core/attr->sql attr) (.parse js/JSON (core/encode-value value)))))
                                          #js {} set))]
    ;; The id may be that of a deleted entity, or be created twice at once.
    (-> (.prepare db (str "INSERT INTO " (tbl prefix "entities") " (entity_id, entity_type, created_tx, org_key, state)
                      VALUES (?1, ?2, ?3, ?4, ?5)
                      ON CONFLICT(entity_id) DO UPDATE SET
                        state        = CASE WHEN retracted_tx IS NULL AND coalesce(state, '{}') <> '{}'
                                            THEN json_patch(state, excluded.state) ELSE excluded.state END,
                        org_key      = CASE WHEN retracted_tx IS NULL
                                            THEN coalesce(excluded.org_key, org_key) ELSE excluded.org_key END,
                        retracted_tx = NULL"))
        (.bind id (or type "unknown") tx-id (org-key set) state))))

(defn- changed-entity-stmts [^js db prefix {:keys [id set unset]}]
  (let [table  (tbl prefix "entities")
        update (fn [assignment params]
                 (let [stmt (.prepare db (str "UPDATE " table " SET " assignment "
                                                    WHERE entity_id = ? AND retracted_tx IS NULL"))]
                   (.apply (.-bind stmt) stmt (into-array (conj (vec params) id)))))]
    (concat
     (map (fn [attrs]
            (update (str "state = json_set(coalesce(state, '{}'), "
                         (str/join ", " (map (fn [[attr _]] (str (sql-string (json-path attr)) ", json(?)")) attrs)) ")")
                    (map (comp core/encode-value val) attrs)))
          (partition-all 90 set))
     (when (seq unset)
       [(update (str "state = json_remove(coalesce(state, '{}'), "
                     (str/join ", " (map (comp sql-string json-path) unset)) ")") [])])
     (cond
       (org-key set)                                [(update "org_key = ?" [(org-key set)])]
       (some #(= "organization-id" (name %)) unset) [(update "org_key = NULL" [])]))))

(defn transact!+ [^js db prefix tx-data tx-meta]
  (core/check-tx-data! tx-data)
  (-> (pull-entities+ db prefix (core/known-ids tx-data))
      (.then
       (fn [current]
         (let [{:keys [facts changes]} (core/plan-tx current tx-data)
               answer (fn [tx-id] {:tx-id tx-id :entity-ids (mapv :id changes) :changes (mapv #(dissoc % :changed) changes)})]
           (-> (begin-tx+ db prefix tx-meta)
               (.then
                (fn [tx-id]
                  (let [stmts (concat (fact-stmts db prefix tx-id facts)
                                      (mapcat (fn [{:keys [new? changed] :as change}]
                                                (if new?
                                                  [(new-entity-stmt db prefix tx-id change)]
                                                  (changed-entity-stmts db prefix (update change :set select-keys changed))))
                                              changes))]
                    (if (seq stmts)
                      (.then (.batch db (into-array stmts)) (fn [_] (answer tx-id)))
                      (answer tx-id)))))))))))

;; ---------------------------------------------------------------------------
;; PATTERN D — current value of one attribute on one entity
;; ---------------------------------------------------------------------------

(defn lookup+ [^js db prefix entity-id attr]
  (.then (all+ db (str "SELECT state -> ? AS value FROM " (tbl prefix "entities") " WHERE entity_id = ?")
               [(json-path attr) entity-id])
         (fn [rows] (some-> ^js (first rows) .-value core/decode-value))))

;; ---------------------------------------------------------------------------
;; PATTERN E — time-travel: entity state as of a given tx-id
;; ---------------------------------------------------------------------------

(defn as-of+ [^js db prefix entity-id as-of-tx]
  (-> (.prepare db (str "SELECT attribute, value
                    FROM (
                      SELECT attribute, value, added,
                             ROW_NUMBER() OVER (PARTITION BY attribute ORDER BY tx_id DESC) AS rn
                      FROM " (tbl prefix "facts") "
                      WHERE entity_id   = ?
                        AND tx_id      <= ?
                        AND excised_at IS NULL
                    ) ranked
                    WHERE rn = 1 AND added = 1"))
      (.bind entity-id as-of-tx)
      .all
      (.then (fn [^js r]
               (into {:db/id entity-id}
                     (map (fn [^js row]
                            [(keyword (.-attribute row))
                             (core/decode-value (.-value row))])
                          (array-seq (.-results r))))))))

;; ---------------------------------------------------------------------------
;; PATTERN F — all entities of a given type
;; ---------------------------------------------------------------------------

(defn entities-by-type+ [^js db prefix entity-type]
  (.then (all+ db (str "SELECT entity_id, state FROM " (tbl prefix "entities") "
                        WHERE entity_type = ? AND retracted_tx IS NULL") [entity-type])
         #(mapv row->entity %)))

(defn find-by-type+ [^js db prefix entity-type]
  (.then (entities-by-type+ db prefix entity-type) #(mapv :db/id %)))

;; ---------------------------------------------------------------------------
;; PATTERN G — entities whose attributes currently have the given values,
;; oldest first
;; ---------------------------------------------------------------------------

(defn- selectivity
  "The lookup starts from one attribute and checks the others on what it finds.
  An id leads to few entities, an organization to all of its own, and a value
  like a year to those of every organization."
  [[attr _]]
  (cond
    (= "organization-id" (name attr))     1
    (str/ends-with? (name attr) "-id")    0
    :else                                 2))

(defn entities-where+
  "`attrs`: [[attr value] ...], all of which have to match."
  [^js db prefix attrs]
  (let [[[attr value] & others] (sort-by selectivity attrs)
        entities (tbl prefix "entities")
        checks   (apply str (repeat (count others) " AND e.state -> ? = json(?)"))
        params   (mapcat (fn [[a v]] [(json-path a) (core/encode-value v)]) others)]
    (.then (if (and (= "organization-id" (name attr)) (string? value))
             (all+ db (str "SELECT e.entity_id, e.state FROM " entities " e
                            WHERE e.org_key = ? AND e.retracted_tx IS NULL" checks "
                            ORDER BY e.created_tx")
                   (cons (org-key {attr value}) params))
             (all+ db (str "SELECT DISTINCT e.entity_id, e.state, e.created_tx
                            FROM " (tbl prefix "facts") " f
                            CROSS JOIN " entities " e ON e.entity_id = f.entity_id
                            WHERE f.attribute  = ?
                              AND f.value      = json(?)
                              AND f.excised_at IS NULL
                              AND f.added      = 1
                              AND e.state -> ? = f.value" checks "
                            ORDER BY e.created_tx")
                   (list* (core/attr->sql attr) (core/encode-value value) (json-path attr) params)))
           #(mapv row->entity %))))

;; ---------------------------------------------------------------------------
;; History — full timeline via the fact_history view
;; ---------------------------------------------------------------------------

(defn history+ [^js db prefix entity-id]
  (-> (.prepare db (str "SELECT attribute, value, added, tx_id, tx_time, tx_meta
                    FROM " (tbl prefix "fact_history") "
                    WHERE entity_id = ?
                    ORDER BY tx_id ASC"))
      (.bind entity-id)
      .all
      (.then (fn [^js r]
               (mapv (fn [^js row]
                       {:db/id     entity-id
                        :attribute (keyword (.-attribute row))
                        :value     (core/decode-value (.-value row))
                        :added     (= 1 (.-added row))
                        :tx-id     (.-tx_id row)
                        :tx-time   (.-tx_time row)
                        :tx-meta   (when (.-tx_meta row)
                                     (js->clj (.parse js/JSON (.-tx_meta row))
                                              :keywordize-keys true))})
                     (array-seq (.-results r)))))))

;; ---------------------------------------------------------------------------
;; Audit log — recent transactions (optionally org-scoped), each annotated
;; with the entities/attributes it touched. tx-meta already carries
;; actor-email/actor-id (see controller's with-audit-meta), so no join to
;; the accounts table is needed to show "who".
;; ---------------------------------------------------------------------------

;; Written exactly as in migration 0007, or SQLite does not use its indexes.
(def ^:private tx-org "CASE WHEN json_valid(tx_meta) THEN json_extract(tx_meta, '$.org-id') END")
(def ^:private tx-for-everyone "CASE WHEN json_valid(tx_meta) THEN json_extract(tx_meta, '$.superadmin') END = 1")

(defn- facts-for-tx-ids+ [^js db prefix tx-ids]
  (if (empty? tx-ids)
    (js/Promise.resolve [])
    (let [placeholders (str/join "," (repeat (count tx-ids) "?"))
          stmt         (.prepare db (str "SELECT f.tx_id, f.entity_id, f.attribute, f.added, e.entity_type
                                     FROM " (tbl prefix "facts") " f
                                     JOIN " (tbl prefix "entities") " e ON e.entity_id = f.entity_id
                                     WHERE f.tx_id IN (" placeholders ")"))]
      (-> (.apply (.-bind stmt) stmt (into-array tx-ids))
          .all
          (.then (fn [^js r]
                   (mapv (fn [^js row]
                           {:tx-id       (.-tx_id row)
                            :entity-id   (.-entity_id row)
                            :attribute   (keyword (.-attribute row))
                            :added       (= 1 (.-added row))
                            :entity-type (.-entity_type row)})
                         (array-seq (.-results r)))))))))

(defn recent-transactions+ [^js db prefix {:keys [org-id limit before-tx-id]}]
  (let [limit  (or limit 50)
        where  (cond-> []
                 org-id       (conj [(str tx-org " = ?") org-id])
                 before-tx-id (conj ["tx_id < ?" before-tx-id]))
        stmt   (.prepare db (str "SELECT tx_id, tx_time, tx_meta FROM " (tbl prefix "transactions")
                                 (when (seq where) (str " WHERE " (str/join " AND " (map first where))))
                                 " ORDER BY tx_id DESC LIMIT ?"))]
    (-> (.apply (.-bind stmt) stmt (into-array (conj (mapv second where) limit)))
        .all
        (.then (fn [^js r]
                 (mapv (fn [^js row]
                         {:tx-id   (.-tx_id row)
                          :tx-time (.-tx_time row)
                          :tx-meta (when (.-tx_meta row)
                                     (js->clj (.parse js/JSON (.-tx_meta row)) :keywordize-keys true))})
                       (array-seq (.-results r)))))
        (.then (fn [txns]
                 (-> (facts-for-tx-ids+ db prefix (mapv :tx-id txns))
                     (.then (fn [facts]
                              (let [facts-by-tx (group-by :tx-id facts)]
                                (mapv (fn [tx] (assoc tx :facts (get facts-by-tx (:tx-id tx) [])))
                                      txns))))))))))

;; ---------------------------------------------------------------------------
;; Changes since a transaction — which entities an org may see differently now.
;; Writes without an org (e.g. the HMRC callback) and superadmin commands can
;; concern any org, so they count for everyone. An excision keeps its facts'
;; old tx-ids; the entity's retracted_tx is what dates it.
;;
;; :version lags a few seconds behind: a transaction gets its id before its
;; facts are written, so the newest ones may not be visible in full yet.
;;
;; CROSS JOIN keeps SQLite from reordering the joins into a scan of all facts.
;; ---------------------------------------------------------------------------

(defn changes-since+ [^js db prefix {:keys [org-id since]}]
  (let [transactions (tbl prefix "transactions")
        facts        (tbl prefix "facts")
        kind         "substr(f.attribute, 1, instr(f.attribute, '/') - 1)"
        version-stmt (.prepare db (str "SELECT tx_id FROM " transactions "
                                        WHERE tx_time < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 seconds')
                                        ORDER BY tx_id DESC LIMIT 1"))
        changed-stmt (when since
                       (-> (.prepare db (str "WITH tx AS (
                                                SELECT tx_id FROM " transactions " WHERE " tx-org " = ?2 AND tx_id > ?1
                                                UNION
                                                SELECT tx_id FROM " transactions " WHERE " tx-org " IS NULL AND tx_id > ?1
                                                UNION
                                                SELECT tx_id FROM " transactions " WHERE " tx-for-everyone " AND tx_id > ?1)
                                              SELECT f.entity_id AS id, " kind " AS kind, MAX(f.tx_id) AS tx_id, 0 AS removed
                                              FROM tx CROSS JOIN " facts " f ON f.tx_id = tx.tx_id
                                              WHERE f.excised_at IS NULL
                                              GROUP BY f.entity_id, kind
                                              UNION ALL
                                              SELECT e.entity_id,
                                                     (SELECT " kind " FROM " facts " f
                                                      WHERE f.entity_id = e.entity_id AND f.excised_at IS NOT NULL LIMIT 1),
                                                     tx.tx_id, 1
                                              FROM tx CROSS JOIN " (tbl prefix "entities") " e ON e.retracted_tx = tx.tx_id"))
                           (.bind since org-id)))]
    (-> (.batch db (into-array (cond-> [version-stmt] changed-stmt (conj changed-stmt))))
        (.then (fn [^js results]
                 (let [rows (fn [i] (some-> (aget results i) .-results array-seq))]
                   {:version (or (some-> ^js (first (rows 0)) .-tx_id) 0)
                    :changed (into []
                                   (comp (map (fn [^js row]
                                                {:id (.-id row) :kind (.-kind row) :tx (.-tx_id row) :removed? (= 1 (.-removed row))}))
                                         (filter (comp seq :kind)))
                                   (when changed-stmt (rows 1)))}))))))

;; ---------------------------------------------------------------------------
;; PATTERN H — GDPR excision (right to forget)
;; ---------------------------------------------------------------------------

(defn excise!+
  "Resolves to {:success true :kind k}, k being the attribute namespace of an
  entity that belonged to an organization."
  [^js db prefix entity-id tx-id]
  (-> (.batch db
        (into-array
         [(-> (.prepare db (str "UPDATE " (tbl prefix "facts") "
                            SET excised_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                            WHERE entity_id = ? AND excised_at IS NULL"))
              (.bind entity-id))
          (-> (.prepare db (str "UPDATE " (tbl prefix "entities") " SET retracted_tx = ?, state = NULL
                            WHERE entity_id = ? RETURNING org_key"))
              (.bind tx-id entity-id))]))
      (.then (fn [^js results]
               (let [^js row (some-> (aget results 1) .-results (aget 0))]
                 {:success true
                  :kind    (some-> row .-org_key (str/split #"/" 2) first)})))))

;; ---------------------------------------------------------------------------
;; Schema registration — insert attribute definitions into db_schema
;; ---------------------------------------------------------------------------

(defn register-attrs!+ [^js db prefix attrs tx-id]
  (let [sql   (str "INSERT INTO " (tbl prefix "db_schema") "
                 (ident, value_type, cardinality, doc, unique_val, is_component, created_tx)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(ident) DO NOTHING")
        stmts (mapv (fn [{:keys [ident value-type cardinality doc unique? component?]}]
                      (-> (.prepare db sql)
                          (.bind ident
                                 (or value-type "string")
                                 (or cardinality "one")
                                 (or doc "")
                                 (if unique? 1 0)
                                 (if component? 1 0)
                                 tx-id)))
                    attrs)]
    (if (seq stmts)
      (.batch db (into-array stmts))
      (js/Promise.resolve []))))

;; ---------------------------------------------------------------------------
;; FIRE — evaluations + outbox (process-graph evaluation results/effects).
;; Separate from transact!+'s batch on purpose: an evaluation is derived from
;; facts already committed by a prior transact!+ call, not part of the same
;; atomic write.
;; ---------------------------------------------------------------------------

(defn record-evaluation!+
  [^js db prefix {:keys [process-id tx-id graph-id graph-version node-values effects]}]
  (let [eval-stmt (-> (.prepare db (str "INSERT INTO " (tbl prefix "evaluations") "
                                    (process_id, tx_id, graph_id, graph_version, node_values, effects)
                                    VALUES (?, ?, ?, ?, ?, ?)"))
                      (.bind process-id tx-id (core/attr->sql graph-id) graph-version
                             (core/encode-value node-values) (core/encode-value effects)))
        outbox-stmts (mapv (fn [effect]
                             (-> (.prepare db (str "INSERT INTO " (tbl prefix "outbox") "
                                               (tx_id, process_id, effect_type, payload)
                                               VALUES (?, ?, ?, ?)"))
                                 (.bind tx-id process-id (str (:type effect)) (core/encode-value effect))))
                           effects)]
    (-> (.batch db (into-array (cons eval-stmt outbox-stmts)))
        (.then (fn [_] {:success true})))))

(defn recent-evaluations+ [^js db prefix process-id {:keys [limit]}]
  (-> (.prepare db (str "SELECT process_id, tx_id, graph_id, graph_version, node_values, effects, created_at
                    FROM " (tbl prefix "evaluations") "
                    WHERE process_id = ?
                    ORDER BY tx_id DESC
                    LIMIT ?"))
      (.bind process-id (or limit 50))
      .all
      (.then (fn [^js r]
               (mapv (fn [^js row]
                       {:process-id    (.-process_id row)
                        :tx-id         (.-tx_id row)
                        :graph-id      (keyword (.-graph_id row))
                        :graph-version (.-graph_version row)
                        :node-values   (core/decode-value (.-node_values row))
                        :effects       (core/decode-value (.-effects row))
                        :created-at    (.-created_at row)})
                     (array-seq (.-results r)))))))

(defn recent-outbox+ [^js db prefix process-id {:keys [status limit]}]
  (-> (.prepare db (str "SELECT id, tx_id, process_id, effect_type, payload, status, attempts, created_at
                    FROM " (tbl prefix "outbox") "
                    WHERE process_id = ? AND (? IS NULL OR status = ?)
                    ORDER BY id DESC
                    LIMIT ?"))
      (.bind process-id status status (or limit 50))
      .all
      (.then (fn [^js r]
               (mapv (fn [^js row]
                       {:id          (.-id row)
                        :tx-id       (.-tx_id row)
                        :process-id  (.-process_id row)
                        :effect-type (.-effect_type row)
                        :payload     (core/decode-value (.-payload row))
                        :status      (.-status row)
                        :attempts    (.-attempts row)
                        :created-at  (.-created_at row)})
                     (array-seq (.-results r)))))))

(defn list-processes+
  "One row per distinct process-id that has ever had an evaluation recorded,
  taken from that process-id's most recent evaluation row, newest first —
  lets a caller (the business-ui visualizer) offer a pick list of known
  process-ids instead of requiring one to already be known."
  [^js db prefix {:keys [limit]}]
  (-> (.prepare db (str "SELECT e.process_id AS process_id, e.graph_id AS graph_id,
                           e.tx_id AS tx_id, e.created_at AS created_at
                    FROM " (tbl prefix "evaluations") " e
                    WHERE e.tx_id = (SELECT MAX(tx_id) FROM " (tbl prefix "evaluations") " e2
                                     WHERE e2.process_id = e.process_id)
                    ORDER BY e.tx_id DESC
                    LIMIT ?"))
      (.bind (or limit 100))
      .all
      (.then (fn [^js r]
               (mapv (fn [^js row]
                       {:process-id (.-process_id row)
                        :graph-id   (keyword (.-graph_id row))
                        :tx-id      (.-tx_id row)
                        :created-at (.-created_at row)})
                     (array-seq (.-results r)))))))

(defn mark-outbox-status!+ [^js db prefix id status]
  (-> (.prepare db (str "UPDATE " (tbl prefix "outbox") "
                    SET status = ?, attempts = attempts + 1
                    WHERE id = ?"))
      (.bind status id)
      .run
      (.then (fn [_] {:success true}))))

;; ---------------------------------------------------------------------------
;; Admin export / import — raw row dump and restore
;; ---------------------------------------------------------------------------

(defn- raw-query+ [^js db sql params]
  (let [stmt (.prepare db sql)]
    (-> (.apply (.-bind stmt) stmt (into-array params))
        .all
        (.then (fn [^js r]
                 (mapv (fn [^js row] (js->clj row :keywordize-keys true))
                       (array-seq (.-results r))))))))

(defn- batch-rows!+ [^js db sql rows col-keys]
  (if (empty? rows)
    (js/Promise.resolve nil)
    (let [stmts  (mapv (fn [row]
                         (let [vals (mapv #(get row %) col-keys)
                               stmt (.prepare db sql)]
                           (.apply (.-bind stmt) stmt (into-array vals))))
                       rows)
          chunks (partition-all 50 stmts)]
      (reduce (fn [p chunk]
                (.then p (fn [_] (.batch db (into-array chunk)))))
              (js/Promise.resolve nil)
              chunks))))

(defn dump-org+ [^js db prefix org-id account-eid membership-eid]
  (let [encoded-oid (str "\"" org-id "\"")]
    (-> (raw-query+ db
                    (str "SELECT DISTINCT entity_id FROM " (tbl prefix "facts")
                         " WHERE value = ? AND excised_at IS NULL")
                    [encoded-oid])
        (.then
         (fn [ref-rows]
           (let [all-eids (->> ref-rows
                               (map :entity_id)
                               (concat [org-id account-eid membership-eid])
                               distinct
                               vec)
                 in-ph    (str "(" (str/join "," (repeat (count all-eids) "?")) ")")]
             (-> (raw-query+ db (str "SELECT * FROM " (tbl prefix "entities") " WHERE entity_id IN " in-ph) all-eids)
                 (.then (fn [entities]
                          (-> (raw-query+ db (str "SELECT * FROM " (tbl prefix "facts") " WHERE entity_id IN " in-ph) all-eids)
                              (.then (fn [facts]
                                       (let [tx-ids (->> facts (map :tx_id) distinct vec)]
                                         (if (empty? tx-ids)
                                           {:entities entities :facts facts :transactions []}
                                           (let [tx-ph (str "(" (str/join "," (repeat (count tx-ids) "?")) ")")]
                                             (-> (raw-query+ db (str "SELECT * FROM " (tbl prefix "transactions") " WHERE tx_id IN " tx-ph) tx-ids)
                                                 (.then (fn [transactions]
                                                          {:entities     entities
                                                           :facts        facts
                                                           :transactions transactions}))))))))))))))))))

(defn- rebuild-state!+
  "Derives entities.state and org_key from the facts, as migration 0007 does."
  [^js db prefix entity-ids]
  (let [table (tbl prefix "entities")]
    (batch-rows!+ db
                  (str "UPDATE " table " SET (state, org_key) = (
                          SELECT CASE WHEN " table ".retracted_tx IS NULL THEN json_group_object(c.attribute, json(c.value)) END,
                                 MAX(CASE WHEN c.attribute LIKE '%/organization-id' AND json_type(c.value) = 'text'
                                          THEN c.attribute || '=' || (c.value ->> '$') END)
                          FROM " (tbl prefix "current_facts") " c WHERE c.entity_id = " table ".entity_id)
                        WHERE entity_id = ?")
                  (map (fn [id] {:id id}) entity-ids) [:id])))

(defn restore-org!+ [^js db prefix {:keys [entities facts transactions]}]
  (let [tx-sql   (str "INSERT OR REPLACE INTO " (tbl prefix "transactions") " (tx_id,tx_meta,tx_time) VALUES (?,?,?)")
        ent-sql  (str "INSERT OR REPLACE INTO " (tbl prefix "entities") " (entity_id,entity_type,created_tx,retracted_tx) VALUES (?,?,?,?)")
        fact-sql (str "INSERT OR REPLACE INTO " (tbl prefix "facts") " (id,entity_id,attribute,value,tx_id,added,excised_at) VALUES (?,?,?,?,?,?,?)")]
    (-> (batch-rows!+ db tx-sql   transactions [:tx_id :tx_meta :tx_time])
        (.then (fn [_] (batch-rows!+ db ent-sql  entities     [:entity_id :entity_type :created_tx :retracted_tx])))
        (.then (fn [_] (batch-rows!+ db fact-sql facts        [:id :entity_id :attribute :value :tx_id :added :excised_at])))
        (.then (fn [_] (rebuild-state!+ db prefix (keep :entity_id entities))))
        (.then (fn [_] {:ok true})))))
