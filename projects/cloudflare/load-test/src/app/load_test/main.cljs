(ns app.load-test.main
  "A day with many landlords, measured in the database rows Cloudflare bills.
  See load-test/README.md."
  (:require ["node:fs" :as fs]
            ["node:path" :as path]
            [app.controller.passwords :as passwords]
            [app.load-test.client :as client]
            [app.load-test.seed :as seed]
            [app.worker.async :refer [js-await]]
            [cljs.reader :as reader]
            [clojure.string :as str]))

(defn- setting [k default] (js/parseInt (or (aget js/process.env k) default) 10))

(def ^:private users      (setting "USERS" 100))
(def ^:private apartments (setting "APARTMENTS" 8))
(def ^:private years      (setting "YEARS" 2))
(def ^:private visits     (setting "VISITS" 4))
(def ^:private saves      (setting "SAVES" 5))

(def ^:private free-plan {:read 5000000 :written 100000 :requests 100000})

(def ^:private minute 60000)
(def ^:private hour (* 60 minute))
(def ^:private password "load-test-password")
(def ^:private this-year (.getFullYear (js/Date.)))

(def ^:private dashboard
  "What app.main-ui.views loads when the app opens."
  (mapv (fn [entity] {:entity entity})
        [:property :apartment :onboarding :garage :tenant :expense-type :cost :apartment-cost :mandatory-expense-config
         :rent-payment :garage-payment :tenant-miete :contract-template :contract-template-paragraph
         :property-tax-config :property-loan :property-maintenance :bank-account :bank-statement :persons-change
         :nk-settlement :nk-outstanding :nk-explanation-view :tax-income :tax-expense :journal-entry
         :accounting-onboarding :org-features]))

;; ── Cloudflare on this computer ─────────────────────────────────────────────

(def ^:private project (path/resolve js/__dirname ".." ".."))
(def ^:private load-module (js* "require"))

(defn- statements [file]
  (->> (.split (fs/readFileSync file "utf8") #"\r?\n")
       (map #(.replace % #"--.*$" ""))
       (reduce (fn [[done current] line]
                 (let [current (str current line "\n")]
                   (if (re-find #";\s*$" line) [(conj done current) ""] [done current])))
               [[] ""])
       first
       (remove str/blank?)))

(defn- migrate+ [^js db files]
  (reduce (fn [p file]
            (.then p (fn [_] (.batch db (into-array (map #(.prepare db %) (statements (path/join project "migrations" file))))))))
          (js/Promise.resolve nil) files))

(defn- start+ []
  (let [^js miniflare (load-module (path/join project "node_modules" "miniflare"))
        Miniflare (.-Miniflare miniflare)
        mf        (Miniflare. (clj->js {:modules            [{:type "ESModule" :path (path/join js/__dirname "worker.js")}]
                                        :modulesRoot        js/__dirname
                                        :compatibilityDate  "2025-02-04"
                                        :compatibilityFlags ["nodejs_compat"]
                                        :d1Databases        {:DB "load-test"}
                                        ;; A throwaway database, never the one `wrangler dev` uses.
                                        :d1Persist          false
                                        :durableObjects     {:PROCESS {:className "ProcessDurableObject" :useSQLite true}}
                                        :bindings           {:JWT_SECRET "load-test" :TABLE_PREFIX "props"
                                                             :SUPER_ADMIN_EMAIL "nobody@load.test"}}))]
    (.then (.getD1Database mf "DB") (fn [db] {:mf mf :db db}))))

;; ── Measuring ───────────────────────────────────────────────────────────────

(defonce ^:private measured (atom {}))

(defn- note! [label {:keys [read written worst]} ms]
  (swap! measured update label
         (fn [m] (-> (merge-with + (dissoc (or m {}) :worst :times) {:requests 1 :read read :written written})
                     (assoc :worst (if (> (first worst) (first (:worst m [-1]))) worst (:worst m))
                            :times (conj (:times m []) ms))))))

(defn- sender [^js mf now]
  (fn [label path body token]
    (let [started (js/performance.now)]
      (js-await [^js response (.dispatchFetch mf (str "http://load.test" path)
                                              (clj->js {:method  (if body "POST" "GET")
                                                        :headers (cond-> {"x-now" (str @now)}
                                                                   token (assoc "Authorization" (str "Bearer " token)))
                                                        :body    (if body (pr-str body) js/undefined)}))
                 text (.text response)]
                (note! label (js->clj (js/JSON.parse (.get (.-headers response) "x-usage")) :keywordize-keys true)
                       (- (js/performance.now) started))
                (let [answer (reader/read-string text)]
                  (when (<= 500 (.-status response)) (throw (js/Error. (str path " answered " text))))
                  answer)))))

;; ── What users do ───────────────────────────────────────────────────────────

(defn- random [seed]
  (let [state (atom seed)]
    (fn [n] (mod (quot (swap! state #(mod (+ (* % 1103515245) 12345) 2147483648)) 65536) n))))

(def ^:private a-save
  "The things landlords save, each with the lists the app then shows again."
  [(fn [n r] [:create-rent-payment {:apartment-id (str "apartment-a" (r apartments) "-" n) :year this-year :month (inc (r 12))
                                    :value 900 :kaltmiete 700 :nebenkosten-warm 200}
              [{:entity :rent-payment}]])
   (fn [n r] [:update-tenant {:id (str "tenant-t" (r apartments) "-" n) :first-name "Ada" :last-name (str "Neu " (r 1000))
                              :email "tenant@load.test" :phone (str (r 100000)) :start-date "2022-01-01" :end-date ""
                              :birthday "" :household-members "" :residents-count (inc (r 5)) :kaltmiete 700
                              :nebenkosten-warm 200}
              [{:entity :tenant}]])
   (fn [n r] [:create-cost {:property-id (str "property-p" (r 2) "-" n) :line (str "line" (r 100000)) :name "Reparatur"
                            :year this-year :value (r 500)}
              [{:entity :cost} {:entity :apartment-cost}]])
   (fn [n r] [:update-apartment {:id (str "apartment-a" (r apartments) "-" n) :market-rent (+ 800 (r 200)) :occupied true}
              [{:entity :apartment} {:entity :onboarding}]])
   (fn [n r] [:upsert-tenant-miete {:tenant-id (str "tenant-t" (r apartments) "-" n) :year this-year
                                    :kaltmiete (+ 700 (r 100)) :nebenkosten-warm 200}
              [{:entity :tenant-miete}]])])

(defn- visit
  "[minutes after opening the page, what happens]"
  [client r first?]
  (let [n (:n @client)]
    (concat
     [[0 #(js-await [_ (when first? (client/sign-in+ client password))]
                    (client/open-page! client)
                    (run! (partial client/ask! client) dashboard)
                    (client/flush+ client (if first? "first load of the day" "opening the app again")))]]
     (for [i (range saves)]
       [(* 3 (inc i))
        #(let [[command data reload] ((nth a-save (r (count a-save))) n r)]
           (client/command+ client command data reload))])
     [[(* 3 (+ 4 saves))
       #(do (.recheck ^js (:cache @client) minute)
            (client/flush+ client "returning to the tab"))]])))

(defn- day
  "Everything that happens, as {minute [action ...]}."
  [clients]
  (reduce (fn [plan client]
            (let [r (random (* 7919 (:n @client)))]
              (reduce (fn [plan i]
                        (let [start (+ (* i 200) (r 120))]
                          (reduce (fn [plan [after action]] (update plan (+ start after) (fnil conj []) action))
                                  plan (visit client r (zero? i)))))
                      plan (range visits))))
          (sorted-map) clients))

(defn- all+ [f xs] (js/Promise.all (into-array (map f xs))))

(defn- live+ [now start plan]
  (reduce (fn [p [at actions]]
            (.then p (fn [_]
                       (reset! now (+ start (* at minute)))
                       (all+ #(%) actions))))
          (js/Promise.resolve nil) plan))

;; ── Is what users see right? ────────────────────────────────────────────────

(defn- by-id [result]
  (into {} (map (fn [[k v]] [k (if (and (vector? v) (map? (first v))) (set v) v)])) result))

(defn- differences+
  "Lists that a client shows differently from what the server has."
  [now client]
  (js-await [fresh (js/Promise.resolve (atom (dissoc @client :cache :shown)))
             _     (js/Promise.resolve (swap! now + minute))]
            (swap! fresh assoc :storage nil)
            (client/open-page! fresh)
            (run! (partial client/ask! fresh) dashboard)
            (js-await [_ (client/flush+ fresh "check of the result")]
                      (vec (for [q dashboard
                                 :when (not= (by-id (client/shown client q)) (by-id (client/shown fresh q)))]
                             [(:n @client) (:entity q)])))))

;; ── Report ──────────────────────────────────────────────────────────────────

(defn- number [n] (.toLocaleString (js/Math.round n) "en-US"))
(defn- percentile [xs p] (nth (vec (sort xs)) (int (* p (dec (count xs))))))

(defn- report! [ignored]
  (let [rows   (sort-by (comp - :read val) (remove (comp ignored key) @measured))
        total  (apply merge-with + (map #(select-keys (val %) [:read :written :requests]) rows))
        line   (fn [cells] (println (str (.padEnd (first cells) 38) (str/join (map #(.padStart (str %) 13) (rest cells))))))]
    (line ["" "requests" "rows read" "per request" "rows written" "95% within"])
    (doseq [[label {:keys [requests read written times]}] rows]
      (line [label (number requests) (number read) (number (/ read requests)) (number written) (str (number (percentile times 0.95)) " ms")]))
    (line ["TOTAL" (number (:requests total)) (number (:read total)) "" (number (:written total))])
    (doseq [[label k] [["rows read" :read] ["rows written" :written] ["requests" :requests]]]
      (println (str (.padEnd label 13) (.toFixed (/ (* 100 (k total)) (k free-plan)) 1) "% of the free plan's " (number (k free-plan)) " per day")))
    (when (aget js/process.env "VERBOSE")
      (doseq [[label {:keys [worst]}] rows] (println label "→" (pr-str worst))))
    total))

(defn- main+ []
  (let [now     (atom (.parse js/Date (str (subs (.toISOString (js/Date.)) 0 10) "T05:00:00Z")))
        started (js/performance.now)
        lap!    (fn [text] (println (str (.toFixed (/ (- (js/performance.now) started) 1000) 1) "s " text)))
        files   (vec (sort (fs/readdirSync (path/join project "migrations"))))
        ^js cache-module (load-module (path/join js/__dirname "queryCache.cjs"))]
    (js-await [{:keys [^js mf ^js db]} (start+)
               hash     (passwords/hash+ password)
               entities (js/Promise.resolve (seed/landlord {:apartments apartments :years years :this-year this-year} hash))
               _        (migrate+ db (filter #(neg? (compare % "0007")) files))
               _        (seed/fill+ db entities users (.toISOString (js/Date. (- @now (* 48 hour)))))
               _        (js/Promise.resolve (lap! (str users " landlords with " (count entities) " entries each")))
               _        (migrate+ db (remove #(neg? (compare % "0007")) files))
               ^js size (.run (.prepare db "SELECT 1"))
               _        (js/Promise.resolve (lap! (str "database ready, " (number (/ (.. size -meta -size_after) 1e6)) " MB of the free plan's 500")))
               send+    (js/Promise.resolve (sender mf now))
               _        (all+ (fn [_] (send+ "public features (landing page)" "/api/public-features" nil nil)) (range users))
               clients  (js/Promise.resolve
                         (mapv #(client/browser {:QueryCache (.-QueryCache cache-module) :now (fn [] @now) :send+ send+} %)
                               (range 1 (inc users))))
               _        (live+ now @now (day clients))
               wrong    (all+ (partial differences+ now) (take 10 clients))]
              (lap! (str "a day with " visits " visits of " saves " saves each\n"))
              (let [total (report! #{"check of the result"})
                    wrong (into [] cat (array-seq wrong))
                    over  (filter #(> (% total) (% free-plan)) (keys free-plan))]
                (println (if (seq wrong) (str "\nWRONG: lists differ from the server: " (pr-str (take 10 wrong)))
                             "\nEvery list shown equals the server's."))
                (when (seq over) (println "OVER THE FREE PLAN:" (str/join ", " (map name over))))
                (js-await [_ (.dispose mf)]
                          (js/process.exit (if (or (seq wrong) (seq over)) 1 0)))))))

(defn -main []
  (.catch (main+) (fn [e] (js/console.error e) (js/process.exit 1))))
