(ns app.storage.core
  #?(:clj (:require [clojure.data.json :as json])))

(defn check-tx-data!
  "Throws on a datum no store knows how to write. Skipping it silently would
  make a write look successful that never happened."
  [tx-data]
  (doseq [datum tx-data]
    (when-not (or (map? datum)
                  (and (vector? datum) (#{:db/add :db/retract} (first datum))))
      (throw (ex-info "Unsupported transaction datum" {:datum-type (when (vector? datum) (first datum))})))))

(defn encode-value
  "Serialize a Clojure value to a JSON string for storage in the facts table.
   Keywords are converted to their qualified-name string before encoding."
  [v]
  (let [v' (cond
              (keyword? v) (str (when (namespace v) (str (namespace v) "/")) (name v))
              :else        #?(:cljs (clj->js v) :clj v))]
    #?(:cljs (.stringify js/JSON v')
       :clj  (json/write-str v'))))

(defn decode-value
  "Deserialize a JSON string from the facts table back to a Clojure value."
  [s]
  #?(:cljs (js->clj (.parse js/JSON s) :keywordize-keys true)
     :clj  (json/read-str s :key-fn keyword)))

(defn attr->sql
  "Convert a keyword like :user/name to the canonical SQL string 'user/name'."
  [kw]
  (if (keyword? kw)
    (str (when (namespace kw) (str (namespace kw) "/")) (name kw))
    (str kw)))

;; ---------------------------------------------------------------------------
;; What a transaction means for the entities it touches
;; ---------------------------------------------------------------------------

(defn known-ids
  "The ids that `tx-data` names itself; other entities are new."
  [tx-data]
  (into [] (comp (keep #(if (map? %) (:db/id %) (second %))) (distinct)) tx-data))

(defn- stored [value] (decode-value (encode-value value)))

(defn- last-of-each
  "Facts of one transaction have no order in time, so only one per field counts."
  [facts]
  (->> (rseq facts)
       (reduce (fn [[kept seen] {:keys [id attr] :as fact}]
                 (if (seen [id attr]) [kept seen] [(cons fact kept) (conj seen [id attr])]))
               [() #{}])
       first))

(defn plan-tx
  "What to write, given `current`, {id entity-map} for `known-ids`.
  {:facts   [{:id :attr :value <JSON> :added 0|1}]
   :changes [{:id :type :new? :set {attr value} :unset #{attr} :changed #{attr}}]}

  A field of a map datum that already has this value needs no new fact: forms
  send all their fields, and every fact written is billed several times. It is
  in :set all the same, since the caller's own copy may be older. :changed says
  what differs from `current`."
  [current tx-data]
  (let [note  (fn [acc id type]
                (-> acc
                    (update :order #(if (contains? (:by-id acc) id) % (conj % id)))
                    (update-in [:by-id id]
                               #(cond-> (or % {:id id :new? (empty? (dissoc (get current id) :db/id))
                                               :set {} :unset #{} :changed #{}})
                                  type (assoc :type type)))))
        write (fn [acc id attr value added always?]
                (let [json (encode-value value)
                      now  (get-in acc [:now id])
                      same (and (= 1 added) (contains? now attr) (= json (encode-value (get now attr))))]
                  (cond-> acc
                    (or always? (not same))
                    (update :facts conj {:id id :attr attr :value json :added added})

                    (= 1 added)
                    (-> (assoc-in [:now id attr] (stored value))
                        (update-in [:by-id id] #(-> % (assoc-in [:set attr] (stored value)) (update :unset disj attr))))

                    (= 0 added)
                    (-> (update-in [:now id] dissoc attr)
                        (update-in [:by-id id] #(-> % (update :set dissoc attr) (update :unset conj attr))))

                    (not same)
                    (update-in [:by-id id :changed] conj attr))))
        {:keys [order by-id facts]}
        (reduce (fn [acc datum]
                  (if (map? datum)
                    (let [id (or (:db/id datum) (str (random-uuid)))]
                      (reduce-kv (fn [acc attr value] (write acc id attr value 1 false))
                                 (note acc id (some-> (:db/type datum) name))
                                 (dissoc datum :db/id :db/type)))
                    (let [[op id attr value] datum]
                      (write (note acc id nil) id attr value (if (= :db/add op) 1 0) true))))
                {:order [] :by-id {} :facts [] :now current}
                tx-data)]
    {:facts (if (seq facts) (last-of-each facts) []) :changes (mapv by-id order)}))
