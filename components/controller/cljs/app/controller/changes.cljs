(ns app.controller.changes
  "Notes what a command writes, so its answer can tell the client what to
  change in the lists it keeps; reading them again would be billed row by row."
  (:require [clojure.string :as str]
            [app.controller.lists :as lists]))

(defn new-log [] (atom {:order [] :entities {} :removed #{} :kinds #{} :complete? true}))

(defn- kinds-of [{:keys [set unset]}]
  (into #{} (keep namespace) (concat (keys set) unset)))

(defn- note-write [log {:keys [id] :as change}]
  (let [earlier (get-in log [:entities id])
        merged  {:set   (merge (apply dissoc (:set earlier) (:unset change)) (:set change))
                 :unset (into (reduce disj (or (:unset earlier) #{}) (keys (:set change))) (:unset change))
                 :new?  (boolean (or (:new? earlier) (:new? change)))}]
    (cond-> (-> log
                (assoc-in [:entities id] merged)
                (update :kinds into (kinds-of change)))
      (nil? earlier) (update :order conj id))))

(defn- note-removal [log id kind]
  (let [known (kinds-of (get-in log [:entities id]))]
    (-> log
        (update :entities dissoc id)
        (update :order (partial filterv #(not= id %)))
        (update :removed conj id)
        (update :kinds into (if kind [kind] known))
        (update :complete? #(and % (or (some? kind) (some? (seq known))))))))

(defn recording [storage log]
  (-> storage
      (update :transact! (fn [f] (fn [tx-data tx-meta]
                                   (.then (js/Promise.resolve (f tx-data tx-meta))
                                          (fn [result]
                                            (swap! log #(reduce note-write % (:changes result)))
                                            result)))))
      (update :excise! (fn [f] (fn [eid tx-meta]
                                 (.then (js/Promise.resolve (f eid tx-meta))
                                        (fn [result]
                                          (swap! log note-removal eid (:kind result))
                                          result)))))))

(defn described
  "{:entities [{:db/id :set :unset :new?}] :removed [ids] :kinds #{..}
    :untold #{..}}, or nil if it is not known what was written.
  :kinds are all that were written to; of the :untold ones the entities are
  left out, as `user` can't see them in any list. Removals come first."
  [log {:keys [command user]}]
  (let [{:keys [order entities removed kinds complete?]} @log
        readable (lists/readable-kinds user)
        told?    (fn [id] (every? readable (map namespace (let [{:keys [set unset]} (entities id)] (concat (keys set) unset)))))]
    (when (and complete? (:org-id user) (not (str/starts-with? (name command) "admin-")))
      {:entities (into [] (comp (filter told?) (map #(assoc (entities %) :db/id %))) order)
       :removed  (vec removed)
       :kinds    kinds
       :untold   (into #{} (comp (remove told?) (mapcat (comp kinds-of entities))) order)})))
