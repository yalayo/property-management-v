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
