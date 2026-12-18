(ns app.business-ui.db)

(def ls-key "business-ui-db")

(def default-db
  {:auth       {:token nil :user nil :logged-in? false}
   :login-form {:user "" :password "" :loading? false :error nil}
   :features   {:loaded? false :set #{}}
   :graphs     {:loaded? false :list []}
   :processes  {:loaded? false :list []}
   :processes-panel-open? true
   :history-panel-open? true
   :new-process-form {:open? false :process-id "" :graph-id nil :facts {} :error nil}
   :process-id ""
   :evaluations []
   :outbox      []
   :history     []
   :selected-node nil
   :selected-generation nil
   :stream-status :closed})

(defn db->local-store [db]
  (.setItem js/localStorage ls-key (str (select-keys db [:auth]))))
