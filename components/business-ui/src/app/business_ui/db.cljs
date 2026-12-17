(ns app.business-ui.db)

(def ls-key "business-ui-db")

(def default-db
  {:auth       {:token nil :user nil :logged-in? false}
   :login-form {:user "" :password "" :loading? false :error nil}
   :features   {:loaded? false :set #{}}
   :graphs     {:loaded? false :list []}
   :process-id ""
   :evaluations []
   :outbox      []
   :history     []
   :selected-node nil
   :stream-status :closed})

(defn db->local-store [db]
  (.setItem js/localStorage ls-key (str (select-keys db [:auth]))))
