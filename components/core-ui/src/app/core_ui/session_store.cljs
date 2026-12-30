(ns app.core-ui.session-store
  "What the app keeps in the browser: the session (who is signed in and where
  they are in the app) and the query cache. Everything about the user goes
  through here so that `clear!` can remove it."
  (:require [cljs.reader :as reader]
            [cognitect.transit :as transit]
            [app.core-ui.list-patch :as list-patch]
            ["/lib/queryCache" :refer [QueryCache]]
            ["/lib/userData" :refer [SESSION_KEY browserStorage clearUserData]]))

(def ls-key SESSION_KEY)

;; Only these survive a page reload. Lists come from the query cache, and form
;; input (passwords!) must not be stored.
(def ^:private kept-paths
  [[:current-section]
   [:user :token] [:user :info] [:user :logged-in?] [:user :user-loged-in?]
   [:impersonation]
   [:ui]
   [:features :enabled]
   [:apartments :selected-id] [:apartments :detail-id] [:apartments :initial-tab]
   [:apartments :current-year] [:apartments :property-filter]
   [:garages :selected-id]
   [:tenants :selected-id]
   [:survey :market] [:survey :questions] [:survey :answers] [:survey :email]
   [:survey :current-question-index] [:survey :show-email-form?]
   [:payment :step] [:payment :tier-id] [:payment :client-secret]
   [:payment :intent-type] [:payment :intent-id]])

(defn- kept [db]
  (reduce (fn [acc path]
            (let [v (get-in db path ::none)]
              (if (= v ::none) acc (assoc-in acc path v))))
          {} kept-paths))

(defn save! [db]
  (try
    (some-> (browserStorage) (.setItem ls-key (pr-str (kept db))))
    (catch :default e
      (js/console.warn "Session could not be stored:" e))))

(defn restore []
  (try
    (some-> (browserStorage) (.getItem ls-key) reader/read-string kept)
    (catch :default _
      (.removeItem (browserStorage) ls-key)
      nil)))

(defonce query-cache
  (let [writer (transit/writer :json)
        json   (transit/reader :json)]
    (QueryCache. (js/Object.assign #js {:store         (browserStorage)
                                        :encode        #(transit/write writer %)
                                        :decode        #(transit/read json %)
                                        :isError       #(some? (:error %))
                                        :isNotModified #(true? (:not-modified %))}
                                   list-patch/cache-options))))

;; Counts the sessions of this page. A request remembers it, so that an answer
;; arriving after logout is not written into the next session.
(defonce ^:private generation (atom 0))

(defn current-generation [] @generation)

(defn clear!
  "Removes everything about the user from memory and the browser.
  `keep-session?` is for switching users (impersonation), where the new
  session has just been saved."
  [keep-session?]
  (swap! generation inc)
  (.reset query-cache)
  (clearUserData (browserStorage) #js {:keepSession (boolean keep-session?)}))
