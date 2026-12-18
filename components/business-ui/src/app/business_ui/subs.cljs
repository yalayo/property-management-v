(ns app.business-ui.subs
  (:require [re-frame.core :as re-frame]))

(re-frame/reg-sub ::logged-in?
  (fn [db _] (get-in db [:auth :logged-in?])))

(re-frame/reg-sub ::user
  (fn [db _] (get-in db [:auth :user])))

(re-frame/reg-sub ::login-form
  (fn [db _] (:login-form db)))

(re-frame/reg-sub ::features-loaded?
  (fn [db _] (get-in db [:features :loaded?])))

(re-frame/reg-sub ::fire-enabled?
  (fn [db _] (contains? (get-in db [:features :set]) "fire-architecture")))

(re-frame/reg-sub ::graphs-loaded?
  (fn [db _] (get-in db [:graphs :loaded?])))

(re-frame/reg-sub ::graphs
  (fn [db _] (get-in db [:graphs :list])))

(re-frame/reg-sub ::processes-loaded?
  (fn [db _] (get-in db [:processes :loaded?])))

(re-frame/reg-sub ::processes
  (fn [db _] (get-in db [:processes :list])))

(re-frame/reg-sub ::processes-panel-open?
  (fn [db _] (get db :processes-panel-open? true)))

(re-frame/reg-sub ::history-panel-open?
  (fn [db _] (get db :history-panel-open? true)))

(re-frame/reg-sub ::new-process-form
  (fn [db _] (:new-process-form db)))

;; Leaf inputs for the form's currently-chosen graph: every key any node
;; declares in :in that isn't itself a node key in this graph — i.e. a value
;; the graph expects to be observed/transacted rather than computed.
(re-frame/reg-sub ::selected-graph-leaves
  :<- [::graphs]
  :<- [::new-process-form]
  (fn [[graphs form] _]
    (when-let [graph (first (filter #(= (:graph/id %) (:graph-id form)) graphs))]
      (let [nodes (:nodes graph)]
        (->> (vals nodes)
             (mapcat :in)
             distinct
             (remove (set (keys nodes)))
             sort)))))

(re-frame/reg-sub ::process-id
  (fn [db _] (:process-id db)))

(re-frame/reg-sub ::evaluations
  (fn [db _] (:evaluations db)))

(re-frame/reg-sub ::outbox
  (fn [db _] (:outbox db)))

(re-frame/reg-sub ::history
  (fn [db _] (:history db)))

(re-frame/reg-sub ::stream-status
  (fn [db _] (:stream-status db)))

(re-frame/reg-sub ::latest-evaluation
  :<- [::evaluations]
  (fn [evaluations _] (first evaluations)))

;; The generation (tx-id) the "History" grid has been clicked into — a column
;; header, not a row, per the Hydrant-style matrix (app.business-ui.views/
;; generations-panel). nil means "show the latest" (no generation pinned).
(re-frame/reg-sub ::selected-generation
  (fn [db _] (:selected-generation db)))

;; Reconstructs leaf-level node-values AS OF a generation from the process's
;; full attribute history, picking each attribute's most recent *asserted*
;; (:added true) value at or before that tx-id. Needed because most
;; generations have no recorded FIRE evaluation at all (an evaluation is only
;; recorded when an observation also triggers one) — this is what lets every
;; column in the History grid be inspected, not only the rare ones that
;; happen to coincide with a recorded evaluation.
(defn- as-of-values [history tx-id]
  (->> history
       (filter #(and (:added %) (<= (:tx-id %) tx-id)))
       (group-by :attribute)
       (reduce-kv (fn [acc attr entries]
                    (assoc acc attr (:value (apply max-key :tx-id entries))))
                  {})))

;; The node-values the graph/inspector actually show: when a generation is
;; pinned, prefer an exact recorded evaluation at that tx-id (it carries the
;; full picture — computed nodes, effects — not just raw facts); otherwise
;; fall back to the as-of reconstruction from history, and absent any pinned
;; generation, the latest evaluation, same as before this feature existed.
(re-frame/reg-sub ::displayed-node-values
  :<- [::evaluations]
  :<- [::history]
  :<- [::selected-generation]
  (fn [[evaluations history tx-id] _]
    (if tx-id
      (if-let [exact (first (filter #(= (:tx-id %) tx-id) evaluations))]
        (:node-values exact)
        (as-of-values history tx-id))
      (:node-values (first evaluations) {}))))

(re-frame/reg-sub ::selected-node
  (fn [db _] (:selected-node db)))

(re-frame/reg-sub ::selected-node-value
  :<- [::displayed-node-values]
  :<- [::selected-node]
  (fn [[node-values node-key] _]
    (when node-key
      (get node-values node-key))))
