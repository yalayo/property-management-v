(ns app.controller.bank-statements
  "What was read from a bank statement, kept independently of what becomes of
  it in the accounting: a \"bank-statement\" with its period and balances, and
  one \"bank-transaction\" per entry. A rent payment or property cost booked
  for an entry points at it with :rent-payment/bank-transaction-id or
  :cost/bank-transaction-id.

  Both ids are derived from the content, so importing the same document again,
  or another one that covers some of the same days, finds what is there
  instead of adding it twice."
  (:require [app.worker.async :refer [js-await]]
            [clojure.string :as str]))

(def ^:private max-transactions 3000)
(def ^:private max-text 2000)

;; ── Identity ────────────────────────────────────────────────────────────────

(defn- derived-id+ [prefix parts]
  (-> (.digest js/crypto.subtle "SHA-256" (.encode (js/TextEncoder.) (pr-str (vec parts))))
      (.then (fn [buffer]
               (->> (array-seq (js/Uint8Array. buffer))
                    (take 20)
                    (map #(.padStart (.toString % 16) 2 "0"))
                    (apply str prefix "-"))))))

(defn- cents [amount] (js/Math.round (* 100 amount)))

(defn- letters-and-digits
  "Spacing and punctuation can differ between two copies of one statement."
  [text]
  (.replace (str/lower-case (str text)) (js/RegExp. "[^\\p{L}\\p{N}]+" "gu") ""))

(defn- transaction-ids+
  "One id per transaction. Entries that are equal in every respect are told
  apart by counting them, in the order they appear."
  [org-id iban transactions]
  (let [contents (map (fn [{:keys [date amount description]}]
                        [org-id iban date (cents amount) (letters-and-digits description)])
                      transactions)
        numbered (:out (reduce (fn [{:keys [seen out]} content]
                                 (let [n (inc (get seen content 0))]
                                   {:seen (assoc seen content n) :out (conj out (conj content n))}))
                               {:seen {} :out []} contents))]
    (.then (js/Promise.all (into-array (map #(derived-id+ "bank-transaction" %) numbered))) vec)))

;; ── Reading ─────────────────────────────────────────────────────────────────

(defn- of-org+ [storage org-id kind]
  (js-await [eids     ((:find-by-attr storage) (keyword kind "organization-id") org-id)
             entities ((:pull-many storage) (vec eids) '[*])]
            (vec entities)))

(defn all+ [storage org-id]
  (js-await [statements   (of-org+ storage org-id "bank-statement")
             transactions (of-org+ storage org-id "bank-transaction")]
            {:bank-statements statements :bank-transactions transactions}))

(defn- booked-for+
  "Ids of the payments and costs booked for a transaction."
  [storage transaction-id]
  (js-await [rents ((:find-by-attr storage) :rent-payment/bank-transaction-id transaction-id)
             costs ((:find-by-attr storage) :cost/bank-transaction-id transaction-id)]
            (vec (concat rents costs))))

(defn booking-error+
  "Why nothing may be booked for this transaction, or nil. A transaction can
  only be in the accounting once."
  [storage org-id transaction-id]
  (if (nil? transaction-id)
    (js/Promise.resolve nil)
    (js-await [transaction ((:pull storage) transaction-id '*)
               booked      (booked-for+ storage transaction-id)]
              (cond
                (not= org-id (:bank-transaction/organization-id transaction)) :unknown-bank-transaction
                (seq booked)                                                  :already-booked))))

;; ── Accounts ────────────────────────────────────────────────────────────────

(defn- normalize-iban [iban]
  (not-empty (str/upper-case (str/replace (str iban) #"\s" ""))))

(defn- valid-iban?
  "Checks the two check digits (ISO 7064, mod 97), so a misread IBAN is noticed."
  [iban]
  (and (some? (re-matches #"[A-Z]{2}\d{2}[A-Z0-9]{11,30}" (str iban)))
       (= 1 (reduce (fn [rest digit] (mod (+ (* 10 rest) (js/parseInt digit 10)) 97)) 0
                    (mapcat #(str (js/parseInt % 36)) (str (subs iban 4) (subs iban 0 4)))))))

(defn accounts-with-iban+ [storage org-id iban]
  (js-await [accounts (of-org+ storage org-id "bank-account")]
            (let [wanted (normalize-iban iban)]
              (filterv #(and wanted (= wanted (normalize-iban (:bank-account/iban %)))) accounts))))

;; ── Bookings from before transactions were kept ─────────────────────────────

(defn- booking-info [entity]
  (if (:rent-payment/organization-id entity)
    (let [{:rent-payment/keys [value date description source-file bank-account-id bank-transaction-id year]} entity]
      {:id (:db/id entity) :link :rent-payment/bank-transaction-id :value value :date date :text description :year year
       :source-file source-file :bank-account-id bank-account-id :transaction-id bank-transaction-id})
    (let [{:cost/keys [value date name source-file bank-account-id bank-transaction-id year]} entity]
      {:id (:db/id entity) :link :cost/bank-transaction-id :value value :date date :text name :year year
       :source-file source-file :bank-account-id bank-account-id :transaction-id bank-transaction-id})))

(defn- bank-of [source-file] (second (re-find #"^fints:([^:]*):" (str source-file))))

(defn- missing-links+
  "Connects earlier imports to the transactions they were made from: same day,
  amount and text, and the same file or the same account."
  [storage org-id file-name accounts transactions]
  (js-await [rents (of-org+ storage org-id "rent-payment")
             costs (of-org+ storage org-id "cost")]
            (let [bookings (map booking-info (concat rents costs))
                  own?     (into #{} (map :db/id) accounts)
                  taken    (into #{} (keep :transaction-id) bookings)
                  source?  (fn [{:keys [source-file bank-account-id]}]
                             (or (= source-file file-name)
                                 (and (bank-of source-file) (= (bank-of source-file) (bank-of file-name)))
                                 (contains? own? bank-account-id)))
                  same?    (fn [b {:keys [date amount description]}]
                             (and (number? (:value b))
                                  (= (js/Math.abs (cents (:value b))) (js/Math.abs (cents amount)))
                                  (= (letters-and-digits (:text b)) (letters-and-digits description))
                                  (if (str/blank? (:date b))
                                    (= (str (:year b)) (subs date 0 4))
                                    (= (:date b) date))))]
              (:links
               (reduce (fn [{:keys [free] :as acc} {:keys [id] :as transaction}]
                         (if-let [b (when-not (taken id) (first (filter #(same? % transaction) free)))]
                           (-> acc
                               (update :links conj {:db/id (:id b) (:link b) id})
                               (assoc :free (remove #(= (:id b) (:id %)) free)))
                           acc))
                       {:links [] :free (filterv #(and (nil? (:transaction-id %)) (not (str/blank? (:source-file %))) (source? %))
                                                 bookings)}
                       transactions)))))

;; ── Writing ─────────────────────────────────────────────────────────────────

(defn- iso-date? [s]
  (and (string? s) (some? (re-matches #"\d{4}-\d{2}-\d{2}" s))
       (not (js/isNaN (.getTime (js/Date. s))))))

(defn- amount? [n] (and (number? n) (js/isFinite n)))
(defn- text? [s] (and (string? s) (<= (count s) max-text)))
(defn- optional [valid? v] (or (nil? v) (valid? v)))
(defn- month? [m] (and (int? m) (<= 1 m 12)))

(defn- valid? [{:keys [file-name file-hash iban bank-name owner period-from period-to year month
                       opening-balance closing-balance transactions]}]
  (and (text? file-name) (not (str/blank? file-name))
       (every? #(optional text? %) [file-hash iban bank-name owner])
       (iso-date? period-from) (iso-date? period-to) (<= (compare period-from period-to) 0)
       (int? year) (month? month)
       (optional amount? opening-balance) (optional amount? closing-balance)
       (sequential? transactions) (<= (count transactions) max-transactions)
       (every? (fn [{:keys [date amount description]}]
                 (and (iso-date? date) (amount? amount) (text? description)))
               transactions)))

(defn- without-nils [m] (into {} (filter (comp some? val)) m))

(defn- same-file+ [storage org-id file-hash]
  (if (nil? file-hash)
    (js/Promise.resolve nil)
    (js-await [eids  ((:find-by-attr storage) :bank-statement/file-hash file-hash)
               found ((:pull-many storage) (vec eids) '[*])]
              (first (filter #(= org-id (:bank-statement/organization-id %)) found)))))

(defn- in-use+
  "Which of these transactions the user has already decided about."
  [storage transaction-ids]
  (js-await [entities ((:pull-many storage) (vec transaction-ids) '[*])
             booked   (js/Promise.all (into-array (map #(booked-for+ storage %) transaction-ids)))]
            (into #{} (keep (fn [[entity bookings]]
                              (when (or (:bank-transaction/ignored entity) (seq bookings)) (:db/id entity))))
                  (map vector entities (array-seq booked)))))

(defn register!+
  "Keeps a statement as it was read. For one that was processed before only the
  time of the upload is noted, along with anything that was not read last time.
  Its account is added too, unless there is one with that IBAN. `own-account`
  says that the IBAN is certainly that of the statement's account and not of
  someone who was paid."
  [storage org-id {:keys [file-name file-hash bank-name owner source period-from period-to year month
                          opening-balance closing-balance own-account] :as data}]
  (if-not (valid? data)
    (js/Promise.resolve {:error :invalid-statement})
    (let [now (.toISOString (js/Date.))]
      (js-await [same-file    (same-file+ storage org-id file-hash)
                 ;; The ids of its transactions contain the IBAN it was kept with.
                 iban         (js/Promise.resolve
                               (if same-file (:bank-statement/iban same-file) (normalize-iban (:iban data))))
                 ids          (transaction-ids+ org-id iban (:transactions data))
                 content-id   (derived-id+ "bank-statement" [org-id iban period-from period-to ids])
                 same-content ((:pull storage) content-id '*)
                 known        (js/Promise.resolve
                               (or same-file (when (:bank-statement/organization-id same-content) same-content)))
                 accounts     (accounts-with-iban+ storage org-id iban)
                 account-id   (derived-id+ "bank-account" [org-id iban])
                 new-account  (when (and own-account (= iban (normalize-iban (:iban data))) (empty? accounts) (valid-iban? iban))
                                {:db/id                        account-id
                                 :db/type                      "bank-account"
                                 :bank-account/organization-id org-id
                                 :bank-account/iban            iban
                                 :bank-account/owner           (or owner "")
                                 :bank-account/bank-name       (or bank-name "")})
                 found        ((:pull-many storage) ids '[*])
                 transactions (map #(assoc %1 :id %2) (:transactions data) ids)
                 existing?    (into #{} (comp (filter :bank-transaction/organization-id) (map :db/id)) found)
                 earlier      (:bank-statement/transaction-ids known)
                 dropped      (in-use+ storage (remove (set ids) earlier))
                 links        (missing-links+ storage org-id file-name accounts transactions)
                 added        (remove #(existing? (:id %)) transactions)
                 balances     (without-nils {:bank-statement/opening-balance opening-balance
                                             :bank-statement/closing-balance closing-balance})
                 statement    (if known
                                (merge balances
                                       (without-nils (select-keys known [:bank-statement/opening-balance :bank-statement/closing-balance]))
                                       {:db/id                            (:db/id known)
                                        :bank-statement/last-uploaded-at now
                                        :bank-statement/uploads          (inc (or (:bank-statement/uploads known) 1))
                                        :bank-statement/transaction-ids  (into ids (filter dropped) earlier)})
                                (merge balances
                                       (without-nils {:bank-statement/file-hash file-hash
                                                      :bank-statement/iban      iban
                                                      :bank-statement/bank-name (not-empty bank-name)
                                                      :bank-statement/owner     (not-empty owner)})
                                       {:db/id                            content-id
                                        :db/type                          "bank-statement"
                                        :bank-statement/organization-id   org-id
                                        :bank-statement/source            (if (= "fints" source) "fints" "pdf")
                                        :bank-statement/file-name         file-name
                                        :bank-statement/period-from       period-from
                                        :bank-statement/period-to         period-to
                                        :bank-statement/year              year
                                        :bank-statement/month             month
                                        :bank-statement/uploaded-at       now
                                        :bank-statement/last-uploaded-at  now
                                        :bank-statement/uploads           1
                                        :bank-statement/transaction-ids   ids}))
                 _ ((:transact! storage)
                    (-> [statement]
                        (into (map (fn [{:keys [id date amount description]}]
                                     (cond-> {:db/id                             id
                                              :db/type                           "bank-transaction"
                                              :bank-transaction/organization-id  org-id
                                              :bank-transaction/date             date
                                              :bank-transaction/value            amount
                                              :bank-transaction/description      description}
                                       iban (assoc :bank-transaction/iban iban))))
                              added)
                        (into links)
                        (cond-> new-account (conj new-account)))
                    nil)]
                {:statement-id       (:db/id statement)
                 :already-processed  (some? known)
                 :uploaded-at        (or (:bank-statement/uploaded-at known) now)
                 :known-transactions (count existing?)
                 :new-transactions   (count added)
                 :account-added      (some? new-account)}))))

(defn- own+
  "Runs `f` with the entity if it is this organization's."
  [storage org-id kind eid f]
  (js-await [entity ((:pull storage) eid '*)]
            (if (= org-id (get entity (keyword kind "organization-id")))
              (f entity)
              {:error :not-found})))

(defn update!+
  "Corrects what the user sees was read wrongly or not at all."
  [storage org-id {:keys [id opening-balance closing-balance year month]}]
  (own+ storage org-id "bank-statement" id
    (fn [_]
      (if-not (and (amount? opening-balance) (amount? closing-balance) (int? year) (month? month))
        {:error :invalid-statement}
        (js-await [{:keys [tx-id]} ((:transact! storage)
                                    [{:db/id id
                                      :bank-statement/opening-balance opening-balance
                                      :bank-statement/closing-balance closing-balance
                                      :bank-statement/year            year
                                      :bank-statement/month           month}] nil)]
                  {:tx-id tx-id})))))

(defn ignore-transaction!+
  "Notes that a transaction deliberately stays out of the accounting."
  [storage org-id {:keys [id ignored]}]
  (own+ storage org-id "bank-transaction" id
    (fn [_]
      (js-await [booked (booked-for+ storage id)]
                (if (and ignored (seq booked))
                  {:error :already-booked}
                  (js-await [{:keys [tx-id]} ((:transact! storage)
                                              [{:db/id id :bank-transaction/ignored (boolean ignored)}] nil)]
                            {:tx-id tx-id}))))))

(defn delete!+
  "Removes a statement with the transactions no other statement contains.
  Refused while one of those is in the accounting."
  [storage org-id {:keys [id]}]
  (own+ storage org-id "bank-statement" id
    (fn [statement]
      (js-await [statements (of-org+ storage org-id "bank-statement")
                 elsewhere  (into #{} (comp (remove #(= id (:db/id %))) (mapcat :bank-statement/transaction-ids)) statements)
                 only-here  (remove elsewhere (:bank-statement/transaction-ids statement))
                 booked     (js/Promise.all (into-array (map #(booked-for+ storage %) only-here)))]
                (if (some seq (array-seq booked))
                  {:error :has-bookings}
                  (js-await [_ (js/Promise.all (into-array (map #((:excise! storage) % nil) (cons id only-here))))]
                            {:ok true}))))))
