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
;; PATTERN B / C — prepared statement builders (used inside transact!+)
;; ---------------------------------------------------------------------------

(defn- assert-fact-stmt [^js db prefix entity-id attr value tx-id]
  (-> (.prepare db (str "INSERT INTO " (tbl prefix "facts") " (entity_id, attribute, value, tx_id, added)
                    VALUES (?, ?, json(?), ?, 1)"))
      (.bind entity-id (core/attr->sql attr) (core/encode-value value) tx-id)))

(defn- retract-fact-stmt [^js db prefix entity-id attr value tx-id]
  (-> (.prepare db (str "INSERT INTO " (tbl prefix "facts") " (entity_id, attribute, value, tx_id, added)
                    VALUES (?, ?, json(?), ?, 0)"))
      (.bind entity-id (core/attr->sql attr) (core/encode-value value) tx-id)))

(defn- upsert-entity-stmt [^js db prefix entity-id entity-type tx-id]
  (-> (.prepare db (str "INSERT INTO " (tbl prefix "entities") " (entity_id, entity_type, created_tx)
                    VALUES (?, ?, ?)
                    ON CONFLICT(entity_id) DO NOTHING"))
      (.bind entity-id (or entity-type "unknown") tx-id)))

;; ---------------------------------------------------------------------------
;; transact!+ — orchestrates A + B/C into one atomic write
;;
;; tx-data accepts three datum forms (same as Datahike):
;;   {:db/id "eid" :db/type "user" :user/name "Alice"}  — map assertion
;;   [:db/add    "eid" :attr val]                        — explicit assert
;;   [:db/retract "eid" :attr val]                       — retraction
;;
;; Returns Promise<{:tx-id n, :entity-ids [...]}>
;; ---------------------------------------------------------------------------

(defn transact!+ [^js db prefix tx-data tx-meta]
  (core/check-tx-data! tx-data)
  (-> (begin-tx+ db prefix tx-meta)
      (.then
       (fn [tx-id]
         (let [stmts      (volatile! [])
               entity-ids (volatile! #{})]
           (doseq [datum tx-data]
             (cond
               (map? datum)
               (let [eid   (or (:db/id datum) (str (random-uuid)))
                     etype (or (some-> (:db/type datum) name) "unknown")
                     attrs (dissoc datum :db/id :db/type)]
                 (vswap! entity-ids conj eid)
                 (vswap! stmts conj (upsert-entity-stmt db prefix eid etype tx-id))
                 (doseq [[attr val] attrs]
                   (vswap! stmts conj (assert-fact-stmt db prefix eid attr val tx-id))))

               (and (vector? datum) (= :db/add (first datum)))
               (let [[_ eid attr val] datum]
                 (vswap! entity-ids conj eid)
                 (vswap! stmts conj (assert-fact-stmt db prefix eid attr val tx-id)))

               (and (vector? datum) (= :db/retract (first datum)))
               (let [[_ eid attr val] datum]
                 (vswap! stmts conj (retract-fact-stmt db prefix eid attr val tx-id)))))

           (if (seq @stmts)
             (-> (.batch db (into-array @stmts))
                 (.then (fn [_] {:tx-id tx-id :entity-ids (vec @entity-ids)})))
             (js/Promise.resolve {:tx-id tx-id :entity-ids []})))))))

;; ---------------------------------------------------------------------------
;; PATTERN D — current value of one attribute on one entity
;; ---------------------------------------------------------------------------

(defn lookup+ [^js db prefix entity-id attr]
  (-> (.prepare db (str "SELECT value FROM " (tbl prefix "facts") "
                    WHERE entity_id = ?
                      AND attribute = ?
                      AND excised_at IS NULL
                    ORDER BY tx_id DESC
                    LIMIT 1"))
      (.bind entity-id (core/attr->sql attr))
      .all
      (.then (fn [^js r]
               (when-let [^js row (first (array-seq (.-results r)))]
                 (core/decode-value (.-value row)))))))

;; Pull all current facts for one entity via the current_facts view
(defn pull-entity+ [^js db prefix entity-id]
  (-> (.prepare db (str "SELECT attribute, value FROM " (tbl prefix "current_facts") " WHERE entity_id = ?"))
      (.bind entity-id)
      .all
      (.then (fn [^js r]
               (into {:db/id entity-id}
                     (map (fn [^js row]
                            [(keyword (.-attribute row))
                             (core/decode-value (.-value row))])
                          (array-seq (.-results r))))))))

;; ---------------------------------------------------------------------------
;; Batched pull — current facts for many entities in as few queries as
;; possible (chunked to stay under SQLite's bound-parameter limit), instead
;; of the N individual single-entity queries a caller looping over
;; pull-entity+ used to issue. Returns {entity-id -> entity-map}, with an
;; entry (even if just {:db/id eid}) for every requested id, matching
;; pull-entity+'s shape for entities with no current facts.
;; ---------------------------------------------------------------------------

(def ^:private max-in-params 100)

(defn- pull-entities-chunk+ [^js db prefix ids]
  (let [placeholders (str/join "," (repeat (count ids) "?"))
        stmt (.prepare db (str "SELECT entity_id, attribute, value FROM " (tbl prefix "current_facts")
                                " WHERE entity_id IN (" placeholders ")"))]
    (-> (.apply (.-bind stmt) stmt (into-array ids))
        .all
        (.then (fn [^js r] (array-seq (.-results r)))))))

(defn pull-entities+ [^js db prefix entity-ids]
  (let [ids (vec (distinct entity-ids))]
    (if (empty? ids)
      (js/Promise.resolve {})
      (-> (js/Promise.all
           (into-array (map #(pull-entities-chunk+ db prefix %) (partition-all max-in-params ids))))
          (.then (fn [chunk-results]
                   (let [rows   (apply concat (array-seq chunk-results))
                         by-eid (group-by (fn [^js row] (.-entity_id row)) rows)]
                     (into {}
                           (map (fn [eid]
                                  [eid (into {:db/id eid}
                                             (map (fn [^js row]
                                                    [(keyword (.-attribute row))
                                                     (core/decode-value (.-value row))])
                                                  (get by-eid eid)))]))
                           ids))))))))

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

(defn find-by-type+ [^js db prefix entity-type]
  (-> (.prepare db (str "SELECT entity_id FROM " (tbl prefix "entities") "
                    WHERE entity_type = ?
                      AND retracted_tx IS NULL"))
      (.bind entity-type)
      .all
      (.then (fn [^js r]
               (mapv (fn [^js row] (.-entity_id row))
                     (array-seq (.-results r)))))))

;; ---------------------------------------------------------------------------
;; PATTERN G — AVET lookup: entities where attribute currently equals value
;; ---------------------------------------------------------------------------

(defn find-by-attr+ [^js db prefix attr value]
  (let [attr-sql (core/attr->sql attr)
        val-sql  (core/encode-value value)]
    (-> (.prepare db (str "SELECT f.entity_id
                      FROM " (tbl prefix "facts") " f
                      JOIN " (tbl prefix "entities") " e ON e.entity_id = f.entity_id
                      WHERE f.attribute  = ?
                        AND f.value      = json(?)
                        AND f.excised_at IS NULL
                        AND f.added      = 1
                        AND f.tx_id = (
                          SELECT MAX(tx_id) FROM " (tbl prefix "facts") " f2
                          WHERE f2.entity_id = f.entity_id
                            AND f2.attribute = f.attribute
                            AND f2.excised_at IS NULL
                        )
                      ORDER BY e.created_tx ASC"))
        (.bind attr-sql val-sql)
        .all
        (.then (fn [^js r]
                 (let [rows (array-seq (.-results r))]
                   (mapv (fn [^js row] (.-entity_id row)) rows)))))))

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
  (let [limit (or limit 50)]
    (-> (.prepare db (str "SELECT tx_id, tx_time, tx_meta FROM " (tbl prefix "transactions") "
                      WHERE (? IS NULL OR json_extract(tx_meta, '$.org-id') = ?)
                        AND (? IS NULL OR tx_id < ?)
                      ORDER BY tx_id DESC
                      LIMIT ?"))
        (.bind org-id org-id before-tx-id before-tx-id limit)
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
;; Changes since a transaction — which kinds of entities (attribute
;; namespaces) an org may see differently now. Writes without an org (e.g. the
;; HMRC callback) and superadmin writes can concern any org, so they count for
;; everyone. An excision keeps its facts' old tx-ids; the entity's
;; retracted_tx is what dates it.
;;
;; :version lags a few seconds behind: a transaction gets its id before its
;; facts are written, so the newest ones may not be visible in full yet.
;;
;; CROSS JOIN keeps SQLite from reordering the joins into a scan of all facts.
;; ---------------------------------------------------------------------------

(defn changes-since+ [^js db prefix {:keys [org-id since]}]
  (let [version-stmt (.prepare db (str "SELECT tx_id FROM " (tbl prefix "transactions") "
                                        WHERE tx_time < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 seconds')
                                        ORDER BY tx_id DESC LIMIT 1"))
        changed-stmt (when since
                       (-> (.prepare db (str "WITH tx AS (
                                                SELECT tx_id FROM (
                                                  SELECT tx_id, CASE WHEN json_valid(tx_meta) THEN tx_meta END AS meta
                                                  FROM " (tbl prefix "transactions") " WHERE tx_id > ?)
                                                WHERE json_extract(meta, '$.org-id') IS NULL
                                                   OR json_extract(meta, '$.org-id') = ?
                                                   OR json_extract(meta, '$.superadmin') = 1)
                                              SELECT kind, MAX(tx_id) AS tx_id FROM (
                                                SELECT substr(f.attribute, 1, instr(f.attribute, '/') - 1) AS kind, f.tx_id
                                                FROM tx CROSS JOIN " (tbl prefix "facts") " f ON f.tx_id = tx.tx_id
                                                UNION ALL
                                                SELECT substr(f.attribute, 1, instr(f.attribute, '/') - 1), tx.tx_id
                                                FROM tx
                                                CROSS JOIN " (tbl prefix "entities") " e ON e.retracted_tx = tx.tx_id
                                                CROSS JOIN " (tbl prefix "facts") " f ON f.entity_id = e.entity_id AND f.excised_at IS NOT NULL)
                                              GROUP BY kind"))
                           (.bind since org-id)))]
    (-> (.batch db (into-array (cond-> [version-stmt] changed-stmt (conj changed-stmt))))
        (.then (fn [^js results]
                 (let [rows (fn [i] (some-> (aget results i) .-results array-seq))]
                   {:version (or (some-> ^js (first (rows 0)) .-tx_id) 0)
                    :changed (into {} (map (fn [^js row] [(.-kind row) (.-tx_id row)]))
                                   (when changed-stmt (rows 1)))}))))))

;; ---------------------------------------------------------------------------
;; PATTERN H — GDPR excision (right to forget)
;; ---------------------------------------------------------------------------

(defn excise!+ [^js db prefix entity-id tx-id]
  (.batch db
    (into-array
     [(-> (.prepare db (str "UPDATE " (tbl prefix "facts") "
                        SET excised_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                        WHERE entity_id = ?"))
          (.bind entity-id))
      (-> (.prepare db (str "UPDATE " (tbl prefix "entities") " SET retracted_tx = ? WHERE entity_id = ?"))
          (.bind tx-id entity-id))])))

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

(defn restore-org!+ [^js db prefix {:keys [entities facts transactions]}]
  (let [tx-sql   (str "INSERT OR REPLACE INTO " (tbl prefix "transactions") " (tx_id,tx_meta,tx_time) VALUES (?,?,?)")
        ent-sql  (str "INSERT OR REPLACE INTO " (tbl prefix "entities") " (entity_id,entity_type,created_tx,retracted_tx) VALUES (?,?,?,?)")
        fact-sql (str "INSERT OR REPLACE INTO " (tbl prefix "facts") " (id,entity_id,attribute,value,tx_id,added,excised_at) VALUES (?,?,?,?,?,?,?)")]
    (-> (batch-rows!+ db tx-sql   transactions [:tx_id :tx_meta :tx_time])
        (.then (fn [_] (batch-rows!+ db ent-sql  entities     [:entity_id :entity_type :created_tx :retracted_tx])))
        (.then (fn [_] (batch-rows!+ db fact-sql facts        [:id :entity_id :attribute :value :tx_id :added :excised_at])))
        (.then (fn [_] {:ok true})))))
