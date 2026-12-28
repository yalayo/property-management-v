(ns app.controller.passwords
  "Password storage. Current format: \"pbkdf2$<iterations>$<salt>$<hash>\",
  with a random salt per account. Accounts from before that format hold a bare
  SHA-256 of JWT_SECRET and password; signing in replaces it."
  (:require [clojure.string :as str]))

(def min-length 8)

;; The most Cloudflare Workers' WebCrypto accepts.
(def ^:private iterations 100000)

(defn- bytes->hex [buffer]
  (->> (js/Uint8Array. buffer)
       (map (fn [b] (.padStart (.toString b 16) 2 "0")))
       (apply str)))

(defn- hex->bytes [hex]
  (js/Uint8Array. (into-array (map #(js/parseInt (apply str %) 16) (partition 2 hex)))))

(defn- derive+ [password salt-hex rounds]
  (let [subtle (.-subtle js/crypto)]
    (-> (.importKey subtle "raw" (.encode (js/TextEncoder.) (str password)) "PBKDF2" false #js ["deriveBits"])
        (.then (fn [key]
                 (.deriveBits subtle
                              #js {:name "PBKDF2" :hash "SHA-256" :salt (hex->bytes salt-hex) :iterations rounds}
                              key 256)))
        (.then (fn [bits] (str/join "$" ["pbkdf2" rounds salt-hex (bytes->hex bits)]))))))

(defn- legacy-hash+ [password secret]
  (-> (.digest (.-subtle js/crypto) "SHA-256" (.encode (js/TextEncoder.) (str secret ":" password)))
      (.then bytes->hex)))

(defn hash+ [password]
  (derive+ password (bytes->hex (js/crypto.getRandomValues (js/Uint8Array. 16))) iterations))

(defn legacy? [stored]
  (not (str/starts-with? (str stored) "pbkdf2$")))

(defn hash-like+
  "Hashes `password` the way `stored` was, so that the two can be compared.
  Without a stored hash it does the same amount of work, so that the response
  time does not tell whether an account exists."
  [password stored secret]
  (cond
    (nil? stored)    (hash+ password)
    (legacy? stored) (legacy-hash+ password secret)
    :else            (let [[_ rounds salt] (str/split stored #"\$")]
                       (derive+ password salt (js/parseInt rounds 10)))))
