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

(re-frame/reg-sub ::selected-evaluation-tx-id
  (fn [db _] (:selected-evaluation-tx-id db)))

;; The evaluation the graph/inspector actually show: the one the "History"
;; list has been clicked into, else the latest — lets a past evaluation be
;; replayed/inspected instead of always showing only the newest, which is
;; what this console's accuracy was missing for debugging a regression.
(re-frame/reg-sub ::displayed-evaluation
  :<- [::evaluations]
  :<- [::selected-evaluation-tx-id]
  (fn [[evaluations tx-id] _]
    (if tx-id
      (or (first (filter #(= (:tx-id %) tx-id) evaluations)) (first evaluations))
      (first evaluations))))

(re-frame/reg-sub ::selected-node
  (fn [db _] (:selected-node db)))

(re-frame/reg-sub ::selected-node-value
  :<- [::displayed-evaluation]
  :<- [::selected-node]
  (fn [[evaluation node-key] _]
    (when (and evaluation node-key)
      (get-in evaluation [:node-values node-key]))))
