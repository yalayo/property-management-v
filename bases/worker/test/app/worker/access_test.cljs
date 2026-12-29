(ns app.worker.access-test
  "What the HTTP layer lets through: live sessions, public commands, rate
  limits, bank server addresses, HMRC state and lead attachments."
  (:require ["jsonwebtoken" :as jwt]
            [clojure.edn :as edn]
            [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.worker.async :refer [js-await]]
            [app.worker.core :as core]
            [app.worker.fints :as fints]
            [app.worker.hmrc :as hmrc]
            [app.worker.session :as session]))

(def ^:private secret "test-secret-123")

(defn- make-env [extra]
  (js/Object.assign #js {"JWT_SECRET" secret "SUPER_ADMIN_EMAIL" "owner@test.local"} (clj->js extra)))

(defn- fresh-storage []
  (ig/init-key ::storage-iface/memory
               {:tx-data [{:db/id "acc-0" :db/type "account" :account/email "owner@test.local"}
                          {:db/id "acc-1" :db/type "account" :account/email "a1@test.local"}
                          {:db/id "mem-1" :db/type "membership" :membership/account-id "acc-1"
                           :membership/organization-id "org-1" :membership/role "member"
                           :membership/sections "tenants"}]}))

(defn- token [claims]
  (jwt/sign (clj->js claims) secret #js {:expiresIn "1h"}))

(defn- finish [promise done]
  (-> promise
      (.catch (fn [e] (is false (str "threw: " e))))
      (.then (fn [_] (done)))))

(defn- user-of [storage claims] (session/user+ storage (make-env {}) (token claims)))

;; ── Sessions ────────────────────────────────────────────────────────────────

(deftest a-session-follows-the-database
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [user (user-of storage {:user-id "acc-1" :org-id "org-old" :role "admin" :superadmin true
                                         :email "owner@test.local"})
                  boss (user-of storage {:user-id "acc-0" :superadmin true})]
                 (is (= {:org-id "org-1" :role "member" :sections "tenants" :email "a1@test.local"}
                        (select-keys user [:org-id :role :sections :email])))
                 (is (nil? (:superadmin user)))
                 (is (true? (:superadmin boss))))
       done))))

(deftest a-session-ends-when-it-should
  (async done
    (let [storage (fresh-storage)
          valid   {:user-id "acc-1"}
          soon    (+ (.now js/Date) 5000)]
      (finish
       (js-await [missing      (session/user+ storage (make-env {}) nil)
                  wrong-key    (session/user+ storage (make-env {}) (jwt/sign #js {:user-id "acc-1"} "other"))
                  unsigned     (session/user+ storage (make-env {}) (jwt/sign #js {:user-id "acc-1"} "" #js {:algorithm "none"}))
                  no-user-id   (user-of storage {:org-id "org-1"})
                  no-account   (user-of storage {:user-id "acc-gone"})
                  impersonated (user-of storage (assoc valid :impersonated-by "a1@test.local"))
                  by-owner     (user-of storage (assoc valid :impersonated-by "owner@test.local"))
                  changed      (js/Promise.resolve (fresh-storage))
                  _            ((:transact! changed) [{:db/id "acc-1" :account/password-changed-at soon}] nil)
                  old-password (user-of changed valid)]
                 (doseq [refused [missing wrong-key unsigned no-user-id no-account impersonated old-password]]
                   (is (nil? refused)))
                 (is (some? by-owner)))
       done))))

;; ── HTTP ────────────────────────────────────────────────────────────────────

(defn- call
  "Answer of the whole Worker to one request; `controller` records what
  reaches it."
  [{:keys [controller env path method body auth headers]
    :or   {method "POST" env (make-env {}) controller (fn [_] {:ok true})}}]
  (let [handler (core/init {:core nil :storage (fresh-storage) :controller controller})
        request (js/Request. (str "https://api.test" path)
                             #js {:method  method
                                  :headers (clj->js (cond-> (or headers {})
                                                      auth (assoc "Authorization" (str "Bearer " auth))))
                                  :body    (when body (pr-str body))})]
    (.fetch handler request env #js {})))

(defn- answer [^js response]
  (js-await [text (.text response)] (edn/read-string text)))

(deftest commands-need-a-sign-in-unless-public
  (async done
    (let [reached    (atom [])
          controller (fn [ctx] (swap! reached conj (:command ctx)) {:ok true})
          send       (fn [command auth]
                       (call {:controller controller :path "/api/command" :auth auth
                              :body {:command command :data {}}}))
          signed-in  (token {:user-id "acc-1"})]
      (finish
       (js-await [anonymous (send :get-properties nil)
                  unknown   (send :no-such-command nil)
                  internal  (send :find-org-by-mailbox-id signed-in)
                  batch     (send :query-batch signed-in)
                  _         (is (= [] @reached))
                  public    (send :user-sign-in nil)
                  normal    (send :get-properties signed-in)]
                 (is (= [401 401 400 400] (mapv #(.-status %) [anonymous unknown internal batch])))
                 (is (= [200 200] (mapv #(.-status %) [public normal])))
                 (is (= [:user-sign-in :get-properties] @reached)))
       done))))

(deftest too-many-sign-ins-are-refused
  (async done
    (let [limiter   (fn [allowed? keys]
                      #js {:limit (fn [^js o] (swap! keys conj (.-key o)) (js/Promise.resolve #js {:success allowed?}))})
          keys      (atom [])
          sign-in   (fn [ip? login?]
                      (call {:path "/api/command" :headers {"CF-Connecting-IP" "192.0.2.1"}
                             :env  (js/Object.assign (make-env {})
                                                     #js {"IP_RATE_LIMITER"    (limiter ip? keys)
                                                          "LOGIN_RATE_LIMITER" (limiter login? keys)})
                             :body {:command :user-sign-in :data {:user " A1@test.local"}}}))]
      (finish
       (js-await [ok         (sign-in true true)
                  by-ip      (sign-in false true)
                  by-account (sign-in true false)
                  survey     (call {:path "/api/survey/submit" :body {}
                                    :env  (js/Object.assign (make-env {}) #js {"IP_RATE_LIMITER" (limiter false keys)})})
                  error      (answer by-ip)]
                 (is (= [200 429 429 429] (mapv #(.-status %) [ok by-ip by-account survey])))
                 (is (= :rate-limited (:error error)))
                 (is (some #{"a1@test.local"} @keys)))
       done))))

(deftest errors-do-not-reveal-details
  (async done
    (finish
     (js-await [response (call {:path "/api/command" :body {:command :user-sign-in :data {}}
                                :headers {"Origin" "https://elsewhere.test"}
                                :controller (fn [_] (js/Promise.reject (js/Error. "table props_x at 10.0.0.1")))})
                body     (.text response)]
               (is (= 500 (.-status response)))
               (is (= {:error :internal-error} (edn/read-string body)))
               (is (nil? (.get (.-headers response) "Access-Control-Allow-Origin"))))
     done)))

(deftest routes-outside-the-command-dispatch-ask-for-access
  (async done
    (let [rules      (atom [])
          controller (fn [{:keys [command data]}]
                       (when (= :check-access command) (swap! rules conj data))
                       {:error :forbidden})
          auth       (token {:user-id "acc-1"})
          posts      ["/api/fints/connect" "/api/fints/tan" "/api/fints/select-account"
                      "/api/hmrc/connect" "/api/hmrc/disconnect" "/api/hmrc/submit-quarterly"
                      "/api/hmrc/submit-final" "/api/hmrc/obligations/refresh"]]
      (finish
       (js-await [responses (js/Promise.all (into-array (map #(call {:controller controller :path % :auth auth :body {}}) posts)))
                  inbox     (call {:controller controller :path "/api/inbox" :method "GET" :auth auth})]
                 (is (= [403] (distinct (map #(.-status %) responses))))
                 (is (= 400 (.-status inbox)))
                 (is (= 9 (count @rules)))
                 (is (= 2 (count (filter :admin? @rules)))))
       done))))

(deftest attachments-are-downloads-for-the-super-admin
  (async done
    (let [keys   (atom [])
          bucket #js {:get (fn [k] (swap! keys conj k) (js/Promise.resolve #js {:body "content" :httpMetadata #js {:contentType "text/html"}}))}
          env    (js/Object.assign (make-env {}) #js {"LEAD_ATTACHMENTS" bucket})
          path   "/api/admin/leads/attachments/leads/l1/e1/offer.html"
          boss   (token {:user-id "acc-0" :superadmin true})
          get+   (fn [path auth] (call {:env env :path path :method "GET" :auth auth}))]
      (finish
       (js-await [in-link   (get+ (str path "?token=" boss) nil)
                  no-boss   (get+ path (token {:user-id "acc-1" :superadmin true}))
                  elsewhere (get+ "/api/admin/leads/attachments/other/file" boss)
                  ok        (get+ path boss)
                  named     (get+ "/api/admin/leads/attachments/leads/l1/e1/offer%20%C3%BC%201.html" boss)]
                 (is (= "leads/l1/e1/offer ü 1.html" (last @keys)))
                 (is (= "attachment; filename*=UTF-8''offer%20%C3%BC%201.html"
                        (.get (.-headers named) "Content-Disposition")))
                 (is (= [401 403 404 200] (mapv #(.-status %) [in-link no-boss elsewhere ok])))
                 (is (= "application/octet-stream" (.get (.-headers ok) "Content-Type")))
                 (is (= "attachment; filename*=UTF-8''offer.html" (.get (.-headers ok) "Content-Disposition"))))
       done))))

;; ── Bank and HMRC ───────────────────────────────────────────────────────────

(deftest bank-server-must-be-a-public-https-host
  (doseq [url ["https://banking.example.de/fints30" "https://fints.bank-1.com/cgi-bin/hbciservlet"]]
    (is (true? (fints/bank-server-url? url)) url))
  (doseq [url [nil "" "bank.de" "http://bank.de/fints" "https://127.0.0.1/" "https://[::1]/" "https://2130706433/"
               "https://localhost/" "https://db.internal/" "https://bank.de:8080/" "https://a:b@bank.de/"
               "ftp://bank.de/"]]
    (is (false? (fints/bank-server-url? url)) (str url))))

(deftest bank-statements-are-read-as-the-library-delivers-them
  (let [day     (fn [d] (js/Date. 2025 0 d))
        result  (fints/statements->result
                 (clj->js [{:openingBalance {:value 1000} :closingBalance {:value 1600}
                            :transactions [{:entryDate (day 3) :valueDate (day 2) :amount 600 :remoteName "Müller" :purpose "Miete"}]}
                           {:openingBalance {:value 1600} :closingBalance {:value 1590}
                            :transactions [{:valueDate (day 31) :amount -10 :bookingText "ENTGELT"}]}])
                 #js {:iban "DE12" :holder1 "Max Muster"})]
    (is (= {:done true :iban "DE12" :owner "Max Muster" :opening-balance 1000 :closing-balance 1590
            :transactions [{:date "2025-01-03" :description "Müller Miete" :amount 600 :year 2025 :month 1}
                           {:date "2025-01-31" :description "ENTGELT" :amount -10 :year 2025 :month 1}]}
           result)))
  (is (= {:done true :iban nil :owner nil :opening-balance nil :closing-balance nil :transactions []}
         (fints/statements->result #js [] nil))))

(deftest hmrc-state-and-login-tokens-are-not-interchangeable
  (async done
    (let [state (hmrc/sign-state "org-1" secret)]
      (finish
       (js-await [user (session/user+ (fresh-storage) (make-env {}) state)]
                 (is (nil? user))
                 (is (= "org-1" (hmrc/verify-state state secret)))
                 (is (nil? (hmrc/verify-state (token {:user-id "acc-1" :org-id "org-1"}) secret)))
                 (is (nil? (hmrc/verify-state "nonsense" secret))))
       done))))
