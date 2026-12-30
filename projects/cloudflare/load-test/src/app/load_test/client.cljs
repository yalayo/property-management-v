(ns app.load-test.client
  "One browser: the app's own query cache in front of the Worker, used the way
  app.core-ui.events does."
  (:require [app.worker.async :refer [js-await]]
            [app.core-ui.list-patch :as list-patch]
            [cljs.reader :as reader]))

(defn- fake-storage []
  (let [data (js/Map.)]
    (js-obj "getItem"    (fn [k] (or (.get data k) nil))
            "setItem"    (fn [k v] (.set data k v))
            "removeItem" (fn [k] (.delete data k))
            "key"        (fn [i] (or (aget (js/Array.from (.keys data)) i) nil))
            "size"       (fn [] (.-size data)))))

(defn- web-storage [storage]
  (js/Object.defineProperty storage "length" #js {:get (fn [] ((aget storage "size")))}))

(defn- new-cache [{:keys [QueryCache now storage]}]
  (QueryCache. (js/Object.assign #js {:store         storage
                                      :encode        pr-str
                                      :decode        reader/read-string
                                      :isError       #(some? (:error %))
                                      :isNotModified #(true? (:not-modified %))
                                      :now           now}
                                 list-patch/cache-options)))

(defn browser [ctx n]
  (let [ctx (assoc ctx :storage (web-storage (fake-storage)))]
    (atom (assoc ctx :n n :email (str "user" n "@load.test") :shown {}))))

(defn- post+ [client label path body]
  (let [{:keys [send+ token]} @client]
    (send+ label path body token)))

(defn- show! [client deliveries]
  (doseq [^js d deliveries]
    (swap! client assoc-in [:shown (.. d -subscriber -id)] (.-result d))))

(defn flush+
  "Sends what the cache needs, until it needs nothing."
  [client label]
  (let [^js cache (:cache @client)
        requests  (.take cache)]
    (if (zero? (alength requests))
      (js/Promise.resolve nil)
      (js-await [{:keys [results versions]}
                 (post+ client label "/api/query-batch"
                        {:deltas? true
                         :queries (mapv (fn [^js r] (cond-> (.-query r)
                                                      (.-version r) (assoc :if-changed-since (.-version r))))
                                        requests)})]
                (show! client (.receive cache requests (into-array results) (into-array versions)))
                (flush+ client label)))))

(defn ask! [client params]
  (let [^js cache (:cache @client)
        id        (pr-str params)]
    (when-let [^js kept (.ask cache id params #js {:id id})]
      (swap! client assoc-in [:shown id] (.-result kept)))))

(defn open-page! [client]
  (let [cache (new-cache @client)]
    (.open cache (:email @client))
    (swap! client assoc :cache cache :shown {})))

(defn sign-in+ [client password]
  (js-await [answer (post+ client "sign in" "/api/command"
                           {:command :user-sign-in :data {:user (:email @client) :password password}})]
            (when-not (:token answer) (throw (js/Error. (str "sign-in failed: " (pr-str answer)))))
            (swap! client assoc :token (:token answer))))

(defn command+ [client command data reload]
  (let [^js cache (:cache @client)]
    (.writeStarted cache)
    (js-await [answer (post+ client (str "save: " (name command)) "/api/command" {:command command :data data})]
              (when (:error answer) (throw (js/Error. (str command " failed: " (pr-str answer)))))
              (show! client (or (.writeFinished cache (:changes answer)) []))
              (doseq [params reload] (ask! client params))
              (js-await [_ (flush+ client "read after saving")] answer))))

(defn shown [client params] (get-in @client [:shown (pr-str params)]))
