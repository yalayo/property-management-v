(ns app.storage.mem
  (:require [app.storage.core :as core]))

;; ---------------------------------------------------------------------------
;; State shape
;;   :next-tx-id  — monotonic counter
;;   :transactions — {tx-id {:tx-id n :tx-time "ISO" :tx-meta {}}}
;;   :facts        — [{:id n :entity-id s :attribute s :value v :tx-id n
;;                     :added 0|1 :excised-at nil|"ISO"}]
;;   :entities     — {"eid" {:entity-id s :entity-type s :created-tx n
;;                            :retracted-tx nil|n}}
;;   :schema       — {"user/name" {:ident s :value-type s ...}}
;; ---------------------------------------------------------------------------

(defn make-store []
  (atom {:next-tx-id   0
         :transactions {}
         :facts        []
         :entities     {}
         :schema       {}
         :evaluations  []
         :outbox       []
         :next-outbox-id 0}))

;; ---------------------------------------------------------------------------
;; Internal helpers
;; ---------------------------------------------------------------------------

(defn- begin-tx! [state tx-meta]
  (let [new-state (swap! state update :next-tx-id inc)
        tx-id     (:next-tx-id new-state)
        tx        {:tx-id   tx-id
                   :tx-time (.toISOString (js/Date.))
                   :tx-meta (or tx-meta {})}]
    (swap! state assoc-in [:transactions tx-id] tx)
    tx-id))

(defn- assert-fact! [state entity-id attr value tx-id added]
  (swap! state
         (fn [s]
           (update s :facts conj
                   {:id         (count (:facts s))
                    :entity-id  entity-id
                    :attribute  (core/attr->sql attr)
                    :value      (core/encode-value value)
                    :tx-id      tx-id
                    :added      added
                    :excised-at nil}))))

(defn- current-facts-for [state entity-id]
  (->> (:facts @state)
       (filter #(and (= (:entity-id %) entity-id) (nil? (:excised-at %))))
       (group-by :attribute)
       (map (fn [[attr rows]] [attr (first (sort-by :tx-id > rows))]))
       (filter (fn [[_ row]] (= 1 (:added row))))))

;; ---------------------------------------------------------------------------
;; Patterns — mirrors eav.cljs, all return Promise.resolve
;; ---------------------------------------------------------------------------

(defn transact!+ [state tx-data tx-meta]
  (core/check-tx-data! tx-data)
  (let [tx-id      (begin-tx! state tx-meta)
        entity-ids (volatile! #{})]
    (doseq [datum tx-data]
      (cond
        (map? datum)
        (let [eid   (or (:db/id datum) (str (random-uuid)))
              etype (or (some-> (:db/type datum) name) "unknown")
              attrs (dissoc datum :db/id :db/type)]
          (vswap! entity-ids conj eid)
          (when-not (get-in @state [:entities eid])
            (swap! state assoc-in [:entities eid]
                   {:entity-id eid :entity-type etype :created-tx tx-id :retracted-tx nil}))
          (doseq [[attr val] attrs]
            (assert-fact! state eid attr val tx-id 1)))

        (and (vector? datum) (= :db/add (first datum)))
        (let [[_ eid attr val] datum]
          (vswap! entity-ids conj eid)
          (assert-fact! state eid attr val tx-id 1))

        (and (vector? datum) (= :db/retract (first datum)))
        (let [[_ eid attr val] datum]
          (assert-fact! state eid attr val tx-id 0))))

    (js/Promise.resolve {:tx-id tx-id :entity-ids (vec @entity-ids)})))

(defn- pull-entity-sync [state entity-id]
  (into {:db/id entity-id}
        (map (fn [[attr {:keys [value]}]]
               [(keyword attr) (core/decode-value value)])
             (current-facts-for state entity-id))))

(defn pull-entity+ [state entity-id]
  (js/Promise.resolve (pull-entity-sync state entity-id)))

;; Mirrors eav.cljs's pull-entities+ — no real batching benefit in-memory,
;; but keeps the two storage backends' interfaces symmetric.
(defn pull-entities+ [state entity-ids]
  (js/Promise.resolve
   (into {} (map (fn [eid] [eid (pull-entity-sync state eid)])) entity-ids)))

(defn lookup+ [state entity-id attr]
  (let [attr-sql (core/attr->sql attr)
        latest   (->> (:facts @state)
                      (filter #(and (= (:entity-id %) entity-id)
                                    (= (:attribute %) attr-sql)
                                    (nil? (:excised-at %))))
                      (sort-by :tx-id >)
                      first)]
    (js/Promise.resolve
     (when (and latest (= 1 (:added latest)))
       (core/decode-value (:value latest))))))

(defn as-of+ [state entity-id as-of-tx]
  (let [facts (->> (:facts @state)
                   (filter #(and (= (:entity-id %) entity-id)
                                 (<= (:tx-id %) as-of-tx)
                                 (nil? (:excised-at %))))
                   (group-by :attribute)
                   (map (fn [[attr rows]] [attr (first (sort-by :tx-id > rows))]))
                   (filter (fn [[_ row]] (= 1 (:added row)))))]
    (js/Promise.resolve
     (into {:db/id entity-id}
           (map (fn [[attr {:keys [value]}]] [(keyword attr) (core/decode-value value)]) facts)))))

(defn find-by-type+ [state entity-type]
  (js/Promise.resolve
   (->> (:entities @state)
        vals
        (filter #(and (= (:entity-type %) entity-type)
                      (nil? (:retracted-tx %))))
        (mapv :entity-id))))

(defn find-by-attr+ [state attr value]
  (let [attr-sql   (core/attr->sql attr)
        enc-value  (core/encode-value value)]
    (js/Promise.resolve
     (->> (:facts @state)
          (filter #(and (= (:attribute %) attr-sql) (nil? (:excised-at %))))
          (group-by :entity-id)
          (filter (fn [[_ rows]]
                    (let [latest (first (sort-by :tx-id > rows))]
                      (and (= (:value latest) enc-value)
                           (= 1 (:added latest))))))
          (mapv first)))))

(defn history+ [state entity-id]
  (let [txns (:transactions @state)]
    (js/Promise.resolve
     (->> (:facts @state)
          (filter #(and (= (:entity-id %) entity-id) (nil? (:excised-at %))))
          (sort-by :tx-id)
          (mapv (fn [{:keys [attribute value added tx-id]}]
                  (let [tx (get txns tx-id)]
                    {:db/id     entity-id
                     :attribute (keyword attribute)
                     :value     (core/decode-value value)
                     :added     (= 1 added)
                     :tx-id     tx-id
                     :tx-time   (:tx-time tx)
                     :tx-meta   (:tx-meta tx)})))))))

(defn recent-transactions+ [state {:keys [org-id limit before-tx-id]}]
  (let [limit       (or limit 50)
        txns        (->> (vals (:transactions @state))
                         (filter (fn [tx]
                                   (and (or (nil? org-id) (= org-id (:org-id (:tx-meta tx))))
                                        (or (nil? before-tx-id) (< (:tx-id tx) before-tx-id)))))
                         (sort-by :tx-id >)
                         (take limit))
        tx-ids      (set (map :tx-id txns))
        entities    (:entities @state)
        facts-by-tx (->> (:facts @state)
                         (filter #(contains? tx-ids (:tx-id %)))
                         (group-by :tx-id))]
    (js/Promise.resolve
     (mapv (fn [tx]
             (assoc tx :facts
                    (mapv (fn [f]
                            {:tx-id       (:tx-id f)
                             :entity-id   (:entity-id f)
                             :attribute   (keyword (:attribute f))
                             :added       (= 1 (:added f))
                             :entity-type (:entity-type (get entities (:entity-id f)))})
                          (get facts-by-tx (:tx-id tx) []))))
           txns))))

;; Mirrors eav/changes-since+; writes here are never half done, so :version
;; needs no safety margin.
(defn changes-since+ [state {:keys [org-id since]}]
  (let [{:keys [transactions facts entities next-tx-id]} @state
        seen?   (fn [tx-id]
                  (let [meta (:tx-meta (get transactions tx-id))]
                    (and since tx-id (> tx-id since)
                         (or (nil? (:org-id meta)) (= org-id (:org-id meta)) (:superadmin meta)))))
        kind    (fn [fact] (namespace (keyword (:attribute fact))))]
    (js/Promise.resolve
     {:version next-tx-id
      :changed (reduce (fn [acc fact]
                         (reduce (fn [acc tx-id] (update acc (kind fact) (fnil max 0) tx-id))
                                 acc
                                 (filter seen? [(:tx-id fact)
                                                (get-in entities [(:entity-id fact) :retracted-tx])])))
                       {} facts)})))

(defn excise!+ [state entity-id tx-id]
  (swap! state
         (fn [s]
           (-> s
               (update :facts
                       (fn [facts]
                         (mapv (fn [f]
                                 (if (= (:entity-id f) entity-id)
                                   (assoc f :excised-at (.toISOString (js/Date.)))
                                   f))
                               facts)))
               (assoc-in [:entities entity-id :retracted-tx] tx-id))))
  (js/Promise.resolve {:success true}))

(defn register-attrs!+ [state attrs tx-id]
  (doseq [{:keys [ident] :as attr} attrs]
    (when-not (get-in @state [:schema ident])
      (swap! state assoc-in [:schema ident] (merge {:created-tx tx-id} attr))))
  (js/Promise.resolve {:success true}))

;; ---------------------------------------------------------------------------
;; FIRE — evaluations + outbox (mirrors eav.cljs's record-evaluation!+/
;; recent-evaluations+/recent-outbox+/mark-outbox-status!+)
;; ---------------------------------------------------------------------------

(defn record-evaluation!+
  [state {:keys [process-id tx-id graph-id graph-version node-values effects]}]
  (swap! state
         (fn [s]
           (let [s1 (update s :evaluations conj
                             {:process-id process-id :tx-id tx-id :graph-id graph-id
                              :graph-version graph-version :node-values node-values
                              :effects effects :created-at (.toISOString (js/Date.))})]
             (reduce (fn [acc effect]
                       (let [id (:next-outbox-id acc)]
                         (-> acc
                             (update :next-outbox-id inc)
                             (update :outbox conj
                                     {:id id :tx-id tx-id :process-id process-id
                                      :effect-type (str (:type effect)) :payload effect
                                      :status "pending" :attempts 0
                                      :created-at (.toISOString (js/Date.))}))))
                     s1 effects))))
  (js/Promise.resolve {:success true}))

(defn recent-evaluations+ [state process-id {:keys [limit]}]
  (js/Promise.resolve
   (->> (:evaluations @state)
        (filter #(= (:process-id %) process-id))
        (sort-by :tx-id >)
        (take (or limit 50))
        vec)))

(defn recent-outbox+ [state process-id {:keys [status limit]}]
  (js/Promise.resolve
   (->> (:outbox @state)
        (filter #(and (= (:process-id %) process-id)
                      (or (nil? status) (= (:status %) status))))
        (sort-by :id >)
        (take (or limit 50))
        vec)))

(defn list-processes+
  "Mirrors eav.cljs's list-processes+: one row per distinct process-id,
  taken from its most recent evaluation, newest first."
  [state {:keys [limit]}]
  (js/Promise.resolve
   (->> (:evaluations @state)
        (group-by :process-id)
        (map (fn [[_ rows]]
               (select-keys (apply max-key :tx-id rows)
                             [:process-id :graph-id :tx-id :created-at])))
        (sort-by :tx-id >)
        (take (or limit 100))
        vec)))

(defn mark-outbox-status!+ [state id status]
  (swap! state update :outbox
         (fn [rows]
           (mapv (fn [row]
                   (if (= (:id row) id)
                     (-> row (assoc :status status) (update :attempts inc))
                     row))
                 rows)))
  (js/Promise.resolve {:success true}))
