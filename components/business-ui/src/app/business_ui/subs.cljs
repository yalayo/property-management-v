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

(re-frame/reg-sub ::selected-node
  (fn [db _] (:selected-node db)))

(re-frame/reg-sub ::selected-node-value
  :<- [::latest-evaluation]
  :<- [::selected-node]
  (fn [[evaluation node-key] _]
    (when (and evaluation node-key)
      (get-in evaluation [:node-values node-key]))))
