(ns app.storage.interface
  (:require [integrant.core :as ig]
            [app.storage.eav :as eav]
            [app.storage.mem :as mem]))

;; ---------------------------------------------------------------------------
;; Module-level implementation atom.
;; Set once by the Integrant init-key (::d1 or ::memory).
;; All public functions delegate here — no `storage` arg needed by callers.
;; ---------------------------------------------------------------------------

(defonce ^:private impl (atom nil))

;; ---------------------------------------------------------------------------
;; Shared helpers
;; ---------------------------------------------------------------------------

(defn- apply-pattern [entity pattern]
  (cond
    (or (= pattern '*)
        (= pattern ['*])
        (= pattern [:*])) entity
    (vector? pattern)     (select-keys entity (conj (set pattern) :db/id))
    :else                 entity))

;; Clause form: [?e :attr val] — symbol in position 3 means "any value", skipped.
(defn- q-impl [entities-where+ {:keys [where]}]
  (let [attrs (into [] (comp (remove (fn [[_ _ v]] (symbol? v))) (map (fn [[_ attr v]] [attr v]))) where)]
    (if (empty? attrs)
      (js/Promise.resolve #{})
      (.then (entities-where+ attrs) #(into #{} (map :db/id) %)))))

;; ---------------------------------------------------------------------------
;; Integrant — ::d1  (live Cloudflare D1 binding)
;; The returned map is also stored in `impl` for direct public-fn access.
;; ---------------------------------------------------------------------------

(defmethod ig/init-key ::d1 [_ {:keys [db prefix]}]
  (let [open-tx (fn [tx-meta f]
                  (-> (eav/begin-tx+ db prefix tx-meta) (.then f)))
        s {:transact!
           (fn [tx-data tx-meta] (eav/transact!+ db prefix tx-data tx-meta))

           :transact-schema!
           (fn [attrs tx-meta]
             (open-tx tx-meta
                      (fn [tx-id]
                        (-> (eav/register-attrs!+ db prefix attrs tx-id)
                            (.then (fn [_] {:tx-id tx-id}))))))

           :pull
           (fn [eid pattern]
             (-> (eav/pull-entity+ db prefix eid)
                 (.then #(apply-pattern % pattern))))

           :pull-many
           (fn [eids pattern]
             (-> (eav/pull-entities+ db prefix eids)
                 (.then (fn [by-eid] (mapv #(apply-pattern (get by-eid % {:db/id %}) pattern) eids)))))

           :lookup        (fn [eid attr]   (eav/lookup+       db prefix eid attr))
           :as-of         (fn [eid tx-id]  (eav/as-of+        db prefix eid tx-id))
           :history       (fn [eid]        (eav/history+       db prefix eid))
           :find-by-type  (fn [etype]      (eav/find-by-type+  db prefix etype))
           :entities-by-type (fn [etype] (eav/entities-by-type+ db prefix etype))
           :entities-where   (fn [attrs] (eav/entities-where+ db prefix attrs))
           :find-by-attr  (fn [attr val]   (.then (eav/entities-where+ db prefix [[attr val]]) #(mapv :db/id %)))
           :q             (fn [query]      (q-impl (partial eav/entities-where+ db prefix) query))
           :recent-transactions (fn [opts] (eav/recent-transactions+ db prefix opts))
           :changes-since (fn [opts] (eav/changes-since+ db prefix opts))
           :excise!       (fn [eid tx-meta]
                            (open-tx tx-meta
                                     (fn [tx-id] (eav/excise!+ db prefix eid tx-id))))
           :dump-org      (fn [org-id account-eid membership-eid]
                            (eav/dump-org+ db prefix org-id account-eid membership-eid))
           :restore-org!  (fn [data] (eav/restore-org!+ db prefix data))
           :record-evaluation!  (fn [evaluation] (eav/record-evaluation!+ db prefix evaluation))
           :recent-evaluations  (fn [process-id opts] (eav/recent-evaluations+ db prefix process-id opts))
           :recent-outbox       (fn [process-id opts] (eav/recent-outbox+ db prefix process-id opts))
           :list-processes      (fn [opts] (eav/list-processes+ db prefix opts))
           :mark-outbox-status! (fn [id status] (eav/mark-outbox-status!+ db prefix id status))}]
    (reset! impl s)
    s))

;; ---------------------------------------------------------------------------
;; Integrant — ::memory  (in-process atom, for tests / local dev)
;; Optional :tx-data key pre-seeds facts at construction time.
;; ---------------------------------------------------------------------------

(defmethod ig/init-key ::memory [_ {:keys [tx-data]}]
  (let [state (mem/make-store)]
    ;; mem/transact!+ mutates state synchronously before returning the Promise
    (when (seq tx-data)
      (mem/transact!+ state tx-data nil))
    (let [open-tx (fn [tx-meta f]
                    (-> (mem/transact!+ state [] tx-meta) (.then (fn [{:keys [tx-id]}] (f tx-id)))))
          s {:transact!
             (fn [tx-data tx-meta] (mem/transact!+ state tx-data tx-meta))

             :transact-schema!
             (fn [attrs tx-meta]
               (open-tx tx-meta
                        (fn [tx-id]
                          (-> (mem/register-attrs!+ state attrs tx-id)
                              (.then (fn [_] {:tx-id tx-id}))))))

             :pull
             (fn [eid pattern]
               (-> (mem/pull-entity+ state eid)
                   (.then #(apply-pattern % pattern))))

             :pull-many
             (fn [eids pattern]
               (-> (mem/pull-entities+ state eids)
                   (.then (fn [by-eid] (mapv #(apply-pattern (get by-eid % {:db/id %}) pattern) eids)))))

             :lookup        (fn [eid attr]   (mem/lookup+       state eid attr))
             :as-of         (fn [eid tx-id]  (mem/as-of+        state eid tx-id))
             :history       (fn [eid]        (mem/history+       state eid))
             :find-by-type  (fn [etype]      (mem/find-by-type+  state etype))
             :entities-by-type (fn [etype] (mem/entities-by-type+ state etype))
             :entities-where   (fn [attrs] (mem/entities-where+ state attrs))
             :find-by-attr  (fn [attr val]   (.then (mem/entities-where+ state [[attr val]]) #(mapv :db/id %)))
             :q             (fn [query]      (q-impl (partial mem/entities-where+ state) query))
             :recent-transactions (fn [opts] (mem/recent-transactions+ state opts))
             :changes-since (fn [opts] (mem/changes-since+ state opts))
             :excise!       (fn [eid tx-meta]
                              (open-tx tx-meta
                                       (fn [tx-id] (mem/excise!+ state eid tx-id))))
             :dump-org      (fn [_org-id _account-eid _membership-eid]
                              (js/Promise.resolve {:error :not-supported}))
             :restore-org!  (fn [_data]
                              (js/Promise.resolve {:error :not-supported}))
             :record-evaluation!  (fn [evaluation] (mem/record-evaluation!+ state evaluation))
             :recent-evaluations  (fn [process-id opts] (mem/recent-evaluations+ state process-id opts))
             :recent-outbox       (fn [process-id opts] (mem/recent-outbox+ state process-id opts))
             :list-processes      (fn [opts] (mem/list-processes+ state opts))
             :mark-outbox-status! (fn [id status] (mem/mark-outbox-status!+ state id status))}]
      (reset! impl s)
      s)))

;; ---------------------------------------------------------------------------
;; Public API — Datahike-shaped, no `storage` parameter.
;; Callers just (require [app.storage.interface :as storage]) and call directly.
;;
;; Write
;;   (storage/transact!        tx-data)
;;   (storage/transact!        tx-data tx-meta)
;;   (storage/transact-schema! attrs)
;;   (storage/transact-schema! attrs tx-meta)
;;   (storage/excise!          entity-id)
;;   (storage/excise!          entity-id tx-meta)
;;
;; Read
;;   (storage/pull         eid pattern)   => Promise<entity-map>
;;   (storage/pull-many    eids pattern)  => Promise<[entity-map ...]>
;;   (storage/entity       eid)           => Promise<entity-map> (all attrs)
;;   (storage/lookup       eid attr)      => Promise<value | nil>
;;   (storage/as-of        eid tx-id)     => Promise<entity-map>
;;   (storage/history      eid)           => Promise<[datom ...]>
;;   (storage/find-by-type entity-type)   => Promise<[eid ...]>
;;   (storage/find-by-attr attr value)    => Promise<[eid ...]>
;;   (storage/entities-by-type entity-type)    => Promise<[entity-map ...]>
;;   (storage/entities-where [[attr value] ...]) => Promise<[entity-map ...]>
;;   (storage/q            query)         => Promise<#{eid ...}>
;;   (storage/changes-since {:org-id :since})
;;     => Promise<{:version tx-id :changed [{:id :kind :tx :removed?} ...]}>
;; ---------------------------------------------------------------------------

(defn transact!
  ([tx-data]         ((:transact! @impl) tx-data nil))
  ([tx-data tx-meta] ((:transact! @impl) tx-data tx-meta)))

(defn transact-schema!
  ([attrs]           ((:transact-schema! @impl) attrs nil))
  ([attrs tx-meta]   ((:transact-schema! @impl) attrs tx-meta)))

(defn pull       [eid pattern]  ((:pull         @impl) eid pattern))
(defn pull-many  [eids pattern] ((:pull-many    @impl) eids pattern))

(defn entity     [eid]          ((:pull         @impl) eid '*))
(defn lookup     [eid attr]     ((:lookup        @impl) eid attr))
(defn as-of      [eid tx-id]    ((:as-of         @impl) eid tx-id))
(defn history    [eid]          ((:history        @impl) eid))
(defn find-by-type [etype]      ((:find-by-type   @impl) etype))
(defn find-by-attr [attr val]   ((:find-by-attr   @impl) attr val))
(defn entities-by-type [etype]  ((:entities-by-type @impl) etype))
(defn entities-where [attrs]    ((:entities-where @impl) attrs))
(defn q          [query]        ((:q              @impl) query))
(defn recent-transactions [opts] ((:recent-transactions @impl) opts))
(defn changes-since [opts] ((:changes-since @impl) opts))

(defn record-evaluation!  [evaluation]          ((:record-evaluation!  @impl) evaluation))
(defn recent-evaluations  [process-id opts]     ((:recent-evaluations  @impl) process-id opts))
(defn recent-outbox       [process-id opts]     ((:recent-outbox       @impl) process-id opts))
(defn list-processes      [opts]                ((:list-processes      @impl) opts))
(defn mark-outbox-status! [id status]           ((:mark-outbox-status! @impl) id status))

(defn excise!
  ([eid]           ((:excise! @impl) eid nil))
  ([eid tx-meta]   ((:excise! @impl) eid tx-meta)))
