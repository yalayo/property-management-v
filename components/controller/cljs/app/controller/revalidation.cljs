(ns app.controller.revalidation
  "Lets a client keep query results and ask only whether they are still
  current. While a query runs, `recording` notes which kinds of entities (the
  attribute namespaces, e.g. \"tenant\") it read; together with the
  transaction id at that moment they form the result's version. The result is
  still current when none of those kinds was written since. If it consists of
  plain lists (see app.controller.lists), the client is sent just the entities
  that changed."
  (:require [clojure.string :as str]))

;; Bump when the shape of query results changes, so clients drop what they kept.
(def ^:private result-format 2)

(def ^:private max-delta 300)

(defn- viewer
  "Everything about the user that query results depend on."
  [user]
  [(:org-id user) (:user-id user) (:email user) (:role user) (:sections user) (:market user)
   (:plan user) (boolean (:superadmin user)) (some? (:impersonated-by user))])

(defn- attr-kinds [attrs]
  (keep #(when (keyword? %) (namespace %)) attrs))

(defn- entity-kinds [entity]
  (remove #{"db"} (attr-kinds (keys entity))))

(defn new-reads [] (atom {:kinds #{} :complete? true}))

(defn- note! [reads kinds] (swap! reads update :kinds into kinds))

(defn- note-pulled!
  "An entity without attributes leaves no trace of its kind, so its later
  creation could not be noticed."
  [reads entity]
  (let [kinds (entity-kinds entity)]
    (if (seq kinds)
      (note! reads kinds)
      (swap! reads assoc :complete? false))))

(defn recording [storage reads]
  (let [untracked (fn [f] (fn [& args] (swap! reads assoc :complete? false) (apply f args)))
        tracked   {:pull         (fn [f] (fn [eid pattern]
                                           (.then (js/Promise.resolve (f eid pattern))
                                                  (fn [e] (note-pulled! reads e) e))))
                   :pull-many    (fn [f] (fn [eids pattern]
                                           (.then (js/Promise.resolve (f eids pattern))
                                                  (fn [es] (run! #(note-pulled! reads %) es) es))))
                   :find-by-type (fn [f] (fn [etype] (note! reads [(name etype)]) (f etype)))
                   :find-by-attr (fn [f] (fn [attr v] (note! reads (attr-kinds [attr])) (f attr v)))
                   :entities-by-type (fn [f] (fn [etype]
                                               (note! reads [(name etype)])
                                               (.then (js/Promise.resolve (f etype))
                                                      (fn [es] (note! reads (mapcat entity-kinds es)) es))))
                   :entities-where (fn [f] (fn [attrs]
                                             (note! reads (attr-kinds (map first attrs)))
                                             (.then (js/Promise.resolve (f attrs))
                                                    (fn [es] (note! reads (mapcat entity-kinds es)) es))))
                   :lookup       (fn [f] (fn [eid attr] (note! reads (attr-kinds [attr])) (f eid attr)))
                   :q            (fn [f] (fn [query]
                                           (note! reads (attr-kinds (map second (:where query))))
                                           (f query)))}
        writes    #{:transact! :transact-schema! :excise! :changes-since}]
    (reduce-kv (fn [s k f]
                 (cond
                   (not (fn? f)) s
                   (writes k)    s
                   :else         (assoc s k ((get tracked k untracked) f))))
               storage storage)))

(defn result-version
  "nil when the result must not be kept: an error, an admin query (it reads
  other organizations, whose writes are not looked at here), or a read whose
  sources are unknown."
  [{:keys [command user reads version result lists]}]
  (let [{:keys [kinds complete?]} @reads]
    (when (and (:org-id user) (number? version) complete? (seq kinds)
               (not (:error result))
               (not (str/starts-with? (name command) "admin-")))
      (cond-> {:format result-format :viewer (viewer user) :tx version :kinds kinds}
        lists (assoc :lists lists)))))

(defn- usable? [user known]
  (and (map? known)
       (= result-format (:format known))
       (= (viewer user) (:viewer known))
       (number? (:tx known))
       (set? (:kinds known))
       (seq (:kinds known))))

(defn oldest-tx [user queries]
  (when-let [txs (seq (keep #(when (usable? user (:known %)) (:tx (:known %))) queries))]
    (apply min txs)))

(defn changes-to
  "Which of the `changed` entities may concern a result of version `known`; nil
  if that can't be said."
  [user known changed]
  (when (usable? user known)
    (filterv (fn [{:keys [kind tx]}] (and (contains? (:kinds known) kind) (> tx (:tx known)))) changed)))

(defn delta? [lists changes]
  (and (seq lists)
       (seq changes)
       (<= (count changes) max-delta)
       (every? (into #{} (map :kind) lists) (map :kind changes))))
