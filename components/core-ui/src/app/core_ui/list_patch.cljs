(ns app.core-ui.list-patch
  "Applies changes to a kept query result, so that it need not be loaded
  again. The result's version tells which lists it consists of, see
  app.controller.lists: {:key where-in-the-result :kind :where {attr value}
  :hide attr}.")

(defn- unless-equal [old new] (if (= old new) old new))

(defn- of-kind? [kind {:keys [set unset]}]
  (some #(= kind (namespace %)) (concat (keys set) unset)))

(defn- in-list? [{:keys [where hide]} entity]
  (and (every? (fn [[attr value]] (= value (get entity attr))) where)
       (not (and hide (get entity hide)))))

(defn- may-have-joined?
  "Whether a change to an entity that is not in the list can have put it there."
  [{:keys [where hide] :as l} {:keys [set unset]}]
  (let [decisive (cond-> (vec (keys where)) hide (conj hide))]
    (and (some #(or (contains? set %) (contains? unset %)) decisive)
         (in-list? l (merge where set)))))

(defn- patch-list
  "nil if an entity belongs into the list now, but only part of it is known."
  [{:keys [kind] :as l} items {:keys [entities removed]}]
  (let [removed (set removed)
        items   (into [] (remove (comp removed :db/id)) items)
        index   (into {} (map-indexed (fn [i item] [(:db/id item) i])) items)]
    (some->> (filter #(of-kind? kind %) entities)
             (reduce (fn [items {:keys [set unset new?] :as change}]
                       (let [id (:db/id change)]
                         (cond
                           (index id)                   (update items (index id) #(merge (apply dissoc % unset) set))
                           new?                         (conj items (assoc set :db/id id))
                           (may-have-joined? l change)  (reduced nil)
                           :else                        items)))
                     items)
             (filterv #(in-list? l %)))))

(defn apply-changes
  "The result after the user's own `changes`, as a command's answer describes
  them (see app.controller.changes); the same object if it is not concerned,
  nil if it has to be loaded again."
  [result {:keys [kinds lists]} {:keys [untold] :as changes}]
  (let [concerned (filter #(contains? kinds %) (:kinds changes))]
    (cond
      (empty? concerned)
      result

      (every? #(and (some (comp #{%} :kind) lists) (not (contains? untold %))) concerned)
      (some->> lists
               (reduce (fn [acc {:keys [key] :as l}]
                         (if-let [items (patch-list l (get acc key) changes)]
                           (assoc acc key items)
                           (reduced nil)))
                       result)
               (unless-equal result)))))

(defn apply-delta
  "The result after what the server says has changed: {:put {key [entities]}
  :removed [ids]}."
  [result {{:keys [put removed]} :delta}]
  (let [removed (set removed)]
    (unless-equal
     result
     (reduce-kv (fn [acc key entities]
                  (let [new-by-id (into {} (map (juxt :db/id identity)) entities)
                        kept      (into [] (comp (remove (comp removed :db/id))
                                                 (map #(get new-by-id (:db/id %) %)))
                                        (get acc key))
                        known     (into #{} (map :db/id) kept)]
                    (assoc acc key (into kept (remove (comp known :db/id)) entities))))
                result put))))

(def cache-options
  "For the QueryCache in /lib/queryCache."
  #js {:isDelta      #(some? (:delta %))
       :applyDelta   apply-delta
       :applyChanges apply-changes})
