(ns app.worker.fints
  "Live bank connection via FinTS (PIN/TAN), run inside a Durable Object so the
  multi-step TAN challenge/response can hold an in-memory FinTSClient session
  between separate HTTP requests.

  Credentials (online-banking login name + PIN) are only ever held in that
  Durable Object instance's JS memory for the lifetime of one connection
  attempt — nothing here is written to `ctx.storage`, D1, or any other
  persistent store. If the Durable Object is evicted mid-flow (e.g. the user
  took too long entering a TAN), the session is simply gone and the user has
  to reconnect; that's an accepted trade-off for not persisting credentials.

  Uses the `lib-fints` npm package (pure TS/JS FinTS 3.0 client) — this runs
  directly in the Cloudflare Worker, unlike the original HBCI4Java (JVM-only)
  proof of concept this was adapted from."
  (:require ["cloudflare:workers" :refer [DurableObject]]
            ["lib-fints" :refer [FinTSConfig FinTSClient]]
            [clojure.string :as str]
            [app.worker.async :refer [js-await]]
            [app.worker.cf :as cf :refer [defclass]]))

;; ── Response shaping ─────────────────────────────────────────────────────────

(defn- ->transaction
  "Normalizes one FinTS statement entry into the shape the existing bank
  statement reconciliation UI expects (see BankStatement.tsx `Transaction`:
  {date, description, amount, year, month}). Field names as in lib-fints's
  dist/types/statement.d.ts; not yet tried against a live bank."
  [^js line]
  (let [^js date (or (.-entryDate line) (.-valueDate line))
        year     (.getFullYear date)
        month    (inc (.getMonth date))
        pad      #(.padStart (str %) 2 "0")
        texts    (remove str/blank? [(.-remoteName line) (.-purpose line)])]
    {:date        (str year "-" (pad month) "-" (pad (.getDate date)))
     :description (str/trim (if (seq texts)
                              (str/join " " texts)
                              (str (or (.-bookingText line) (.-additionalInformation line)))))
     :amount      (.-amount line)
     :year        year
     :month       month}))

(defn statements->result
  "All entries of an account's statements (usually one per booking day), and
  the balances before the first and after the last of them."
  [^js statements ^js account]
  (let [all (array-seq statements)]
    {:done            true
     :iban            (some-> account .-iban)
     :owner           (some-> account .-holder1)
     :transactions    (into [] (mapcat (fn [^js s] (map ->transaction (array-seq (.-transactions s))))) all)
     :opening-balance (some-> ^js (first all) .-openingBalance .-value)
     :closing-balance (some-> ^js (last all) .-closingBalance .-value)}))

(defn- account-info [^js acc]
  {:iban (or (.-iban acc) (.-accountNumber acc))
   :name (or (.-accountNumber acc) (.-iban acc))})

(defn- fints-error [^js resp]
  {:error (str (or (some-> (.-bankAnswers resp) cf/js->clj pr-str)
                    "FinTS-Anfrage fehlgeschlagen"))})

;; ── Server address ───────────────────────────────────────────────────────────

(defn bank-server-url?
  "The user types in their bank's address, and the Worker then calls it. Only a
  public https host name is accepted, so this can't be used to reach anything
  that isn't a bank on the internet."
  [url]
  (let [^js parsed (try (js/URL. (str url)) (catch :default _ nil))
        host       (when parsed (str/lower-case (.-hostname parsed)))]
    (boolean
     (and parsed
          (= "https:" (.-protocol parsed))
          (= "" (.-username parsed) (.-password parsed) (.-port parsed))
          (re-matches #"([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]" host)
          (not (re-find #"(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|arpa|test|invalid|example)$" host))))))

(def ^:private session-over
  {:error "Die Bankverbindung ist abgelaufen. Bitte neu verbinden."})

(defn- owned-session? [^js this ^js payload]
  (and (some? (.-client this))
       (some? (.-owner this))
       (= (.-owner this) (.-owner payload))))

;; ── Dialog driver ─────────────────────────────────────────────────────────────
;; Chains automatically through any step that doesn't need a TAN; pauses
;; (returns a :requires-tan map) on the first one that does. `this` is the
;; Durable Object instance — session state lives on it as plain JS properties.

(defn- advance+ [^js this ^js resp]
  (cond
    (not (.-success resp))
    (fints-error resp)

    (.-requiresTan resp)
    (do (set! (.-tanReference this) (.-tanReference resp))
        {:requires-tan  true
         :tan-challenge (.-tanChallenge resp)
         :phase         (.-phase this)})

    :else
    (let [^js client (.-client this)]
      (case (.-phase this)
        "sync1"
        (js-await [_      (.selectTanMethod client
                                             (aget (.. resp -bankingInformation -bpd -availableTanMethodIds) 0))
                   resp2  (do (set! (.-phase this) "sync2") (.synchronize client))
                   result (advance+ this resp2)]
                  result)

        "sync2"
        (let [^js accounts (.. resp -bankingInformation -upd -bankAccounts)]
          (set! (.-accounts this) accounts)
          (if (= 1 (.-length accounts))
            (js-await [_      (do (set! (.-selectedAccount this) (aget accounts 0))
                                   (set! (.-phase this) "balance"))
                       resp2  (.getAccountBalance client (.-selectedAccount this))
                       result (advance+ this resp2)]
                      result)
            {:accounts-to-choose (mapv account-info (array-seq accounts))}))

        "balance"
        (js-await [_      (do (set! (.-balanceResult this) resp)
                               (set! (.-phase this) "statements"))
                   resp2  (.getAccountStatements client (.-selectedAccount this)
                                                  (.-fromDate this) (.-toDate this))
                   result (advance+ this resp2)]
                  result)

        "statements"
        (statements->result (or (.-statements resp) #js [])
                            (.-selectedAccount this))))))

;; ── Durable Object ──────────────────────────────────────────────────────────

(defclass ^{:extends DurableObject} FintsDurableObject [ctx env]
  Object
  (constructor [this ctx env]
               (super ctx env))

  ;; Single RPC entry point, called directly on the DO stub from the Worker's
  ;; HTTP handlers (`app.worker.fints/handle-connect` etc.). `payload` is a
  ;; plain JS object; the method always returns a plain JS object (never
  ;; throws across the RPC boundary) so the caller can respond without a
  ;; second try/catch.
  (step [this ^js payload]
        (try
          (case (if (or (= "connect" (.-action payload)) (owned-session? this payload))
                  (.-action payload)
                  "not-owned")
            "not-owned"
            (clj->js session-over)

            "connect"
            (js-await [_      (let [product-id      (aget env "FINTS_PRODUCT_ID")
                                     product-version (or (aget env "FINTS_PRODUCT_VERSION") "1.0")
                                     config (.forFirstTimeUse FinTSConfig
                                                               product-id product-version
                                                               (.-bankUrl payload) (.-blz payload)
                                                               (.-userId payload) (.-pin payload))
                                     client (FinTSClient. config)]
                                 (set! (.-client this) client)
                                 (set! (.-owner this) (.-owner payload))
                                 (set! (.-phase this) "sync1")
                                 (set! (.-fromDate this) (.-fromDate payload))
                                 (set! (.-toDate this) (.-toDate payload)))
                       resp   (let [^js client (.-client this)] (.synchronize client))
                       result (advance+ this resp)]
                      (clj->js result))

            "tan"
            (js-await [resp   (let [^js client (.-client this)
                                     tan        (.-tan payload)
                                     tan-ref    (.-tanReference this)]
                                 (case (.-phase this)
                                   "sync1"      (.synchronizeWithTan client tan-ref tan)
                                   "sync2"      (.synchronizeWithTan client tan-ref tan)
                                   "balance"    (.getAccountBalanceWithTan client tan-ref tan)
                                   "statements" (.getAccountStatementsWithTan client tan-ref tan)))
                       result (advance+ this resp)]
                      (clj->js result))

            "select-account"
            (js-await [resp   (let [^js client (.-client this)
                                     accounts   (.-accounts this)
                                     wanted     (.-iban payload)
                                     chosen     (or (first (filter (fn [^js acc]
                                                                      (= wanted (or (.-iban acc) (.-accountNumber acc))))
                                                                    (array-seq accounts)))
                                                     (aget accounts 0))]
                                 (set! (.-selectedAccount this) chosen)
                                 (set! (.-phase this) "balance")
                                 (.getAccountBalance client chosen))
                       result (advance+ this resp)]
                      (clj->js result))

            (clj->js {:error (str "Unknown FinTS action: " (.-action payload))}))
          (catch :default e
            (clj->js {:error (or (.-message e) (str e))})))))

;; ── Worker-side glue (called from app.worker.handler) ───────────────────────

(defn- with-stub+ [env id-str f]
  (let [^js binding (aget env "FINTS_SESSION")
        ^js id      (if id-str
                      (.idFromString binding id-str)
                      (.newUniqueId binding))
        stub        (.get binding id)]
    (js-await [result (f stub)]
              (assoc (cf/js->clj result :keywordize-keys true)
                     :session-id (.toString id)))))

(defn- resume+
  "Continues the session `owner` (an account id) started earlier."
  [env session-id f]
  (if (re-matches #"[0-9a-f]{64}" (str session-id))
    (with-stub+ env session-id f)
    (js/Promise.resolve session-over)))

(defn handle-connect [env owner {:keys [blz bank-url user-id pin from-date to-date]}]
  (if-not (bank-server-url? bank-url)
    (js/Promise.resolve {:error "Die Server-Adresse der Bank ist ungültig. Sie muss mit https:// beginnen."})
    (with-stub+ env nil
      (fn [^js stub]
        (.step stub (clj->js {:action    "connect"
                               :owner     owner
                               :blz       blz
                               :bankUrl   bank-url
                               :userId    user-id
                               :pin       pin
                               :fromDate  from-date
                               :toDate    to-date}))))))

(defn handle-tan [env owner {:keys [session-id tan]}]
  (resume+ env session-id
    (fn [^js stub]
      (.step stub (clj->js {:action "tan" :owner owner :tan tan})))))

(defn handle-select-account [env owner {:keys [session-id iban]}]
  (resume+ env session-id
    (fn [^js stub]
      (.step stub (clj->js {:action "select-account" :owner owner :iban iban})))))
