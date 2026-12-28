(ns app.controller.access-control-test
  "Who may do what: sign-up and sign-in, organizations kept apart, admin-only
  and section-restricted commands, payment checks and FIRE process ownership."
  (:require [clojure.string :as str]
            [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.worker.async :refer [js-await]]
            [app.core.system :as core-system]
            [app.storage.interface :as storage-iface]
            [app.billing-graph.interface :as billing-graph]
            [app.controller.core :as controller]))

(billing-graph/register!)

(def ^:private env #js {"JWT_SECRET"        "test-secret-123"
                        "STRIPE_SECRET_KEY" "sk_test"
                        "SUPER_ADMIN_EMAIL" "owner@test.local"})

(def ^:private admin-1  {:email "a1@test.local" :user-id "acc-1" :org-id "org-1" :role "admin" :plan "done_by_you"})
(def ^:private member-1 {:email "m1@test.local" :user-id "acc-2" :org-id "org-1" :role "member" :plan "done_by_you"
                         :sections "tenants"})
(def ^:private super-admin {:email "owner@test.local" :user-id "acc-0" :superadmin true})

(def ^:private seed-tx
  [{:db/id "org-1" :db/type "organization" :organization/plan "done_by_you"}
   {:db/id "org-2" :db/type "organization" :organization/name "Other"}
   {:db/id "acc-1" :db/type "account" :account/email "a1@test.local" :account/name "A1"}
   {:db/id "mem-1" :db/type "membership" :membership/account-id "acc-1"
    :membership/organization-id "org-1" :membership/role "admin"}
   {:db/id "acc-2" :db/type "account" :account/email "m1@test.local" :account/name "M1"}
   {:db/id "mem-2" :db/type "membership" :membership/account-id "acc-2"
    :membership/organization-id "org-1" :membership/role "member"}
   {:db/id "acc-9" :db/type "account" :account/email "x9@test.local" :account/name "X9"}
   {:db/id "mem-9" :db/type "membership" :membership/account-id "acc-9"
    :membership/organization-id "org-2" :membership/role "member"}
   {:db/id "prop-1" :db/type "property" :property/organization-id "org-1" :property/name "Ours"}
   {:db/id "prop-2" :db/type "property" :property/organization-id "org-2" :property/name "Theirs"}
   {:db/id "apt-1" :db/type "apartment" :apartment/organization-id "org-1" :apartment/property-id "prop-1"}
   {:db/id "apt-2" :db/type "apartment" :apartment/organization-id "org-2" :apartment/property-id "prop-2"}
   {:db/id "type-sys" :db/type "expense-type" :expense-type/organization-id "system" :expense-type/name "Wasser"}
   {:db/id "fo-1" :db/type "feature-user-override" :feature-user-override/user-id "acc-1"
    :feature-user-override/feature-key "fire-architecture" :feature-user-override/enabled true}])

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {:tx-data seed-tx}))

(defn- dispatch! [storage command data user]
  (js/Promise.resolve
   (controller/dispatch {:core (core-system/init) :storage storage :command command
                         :data data :env env :user user})))

(defn- entity [storage id] ((:pull storage) id '[*]))

(defn- finish [promise done]
  (-> promise
      (.catch (fn [e] (is false (str "threw: " e))))
      (.then (fn [_] (done)))))

;; ── Accounts ────────────────────────────────────────────────────────────────

(defn- sign-up [storage email password]
  (dispatch! storage :user-sign-up {:email email :password password :full-name "New" :name "New"} nil))

(deftest sign-up-refuses-weak-or-reserved-logins
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [short-pw (sign-up storage "new@test.local" "seven77")
                  no-email (sign-up storage "not-an-address" "long-enough")
                  reserved (sign-up storage " Owner@Test.Local " "long-enough")
                  taken    (sign-up storage "A1@test.local" "long-enough")]
                 (is (= :password-too-short (:error short-pw)))
                 (is (= :invalid-email (:error no-email)))
                 (is (some? (:error reserved)) "the super admin's address can't be claimed")
                 (is (some? (:error taken)) "capital letters don't make a new account"))
       done))))

(deftest sign-up-then-sign-in
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [created (sign-up storage "New@Test.Local" "long-enough")
                  account (entity storage (:account-id created))
                  ok      (dispatch! storage :user-sign-in {:user "new@test.local" :password "long-enough"} nil)
                  wrong   (dispatch! storage :user-sign-in {:user "new@test.local" :password "long-enougH"} nil)
                  unknown (dispatch! storage :user-sign-in {:user "who@test.local" :password "long-enough"} nil)]
                 (is (:ok created))
                 (is (= "new@test.local" (:account/email account)))
                 (is (str/starts-with? (:account/password account) "pbkdf2$"))
                 (is (string? (:token ok)))
                 (is (some? (:error wrong)))
                 (is (= (:error wrong) (:error unknown)) "doesn't reveal which addresses exist"))
       done))))

(defn- sha256-hex [s]
  (js-await [buffer (.digest js/crypto.subtle "SHA-256" (.encode (js/TextEncoder.) s))]
            (.toString (js/Buffer.from buffer) "hex")))

(deftest an-old-password-hash-still-works-and-is-replaced
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [old    (sha256-hex "test-secret-123:old-password")
                  _      ((:transact! storage) [{:db/id "acc-1" :account/password old}] nil)
                  wrong  (dispatch! storage :user-sign-in {:user "a1@test.local" :password "nope-nope"} nil)
                  kept   (entity storage "acc-1")
                  first+ (dispatch! storage :user-sign-in {:user "a1@test.local" :password "old-password"} nil)
                  after  (entity storage "acc-1")
                  again  (dispatch! storage :user-sign-in {:user "a1@test.local" :password "old-password"} nil)]
                 (is (some? (:error wrong)))
                 (is (= old (:account/password kept)) "a failed sign-in changes nothing")
                 (is (string? (:token first+)))
                 (is (str/starts-with? (:account/password after) "pbkdf2$"))
                 (is (string? (:token again))))
       done))))

;; ── Team ────────────────────────────────────────────────────────────────────

(deftest removing-a-team-member-really-removes-them
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [result     (dispatch! storage :delete-org-user {:account-id "acc-2" :membership-id "mem-2"} admin-1)
                  account    (entity storage "acc-2")
                  membership (entity storage "mem-2")]
                 (is (:ok result))
                 (is (nil? (:account/email account)))
                 (is (nil? (:membership/account-id membership))))
       done))))

(deftest removing-a-team-member-is-limited-to-the-own-team
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [foreign  (dispatch! storage :delete-org-user {:account-id "acc-9" :membership-id "mem-9"} admin-1)
                  mixed    (dispatch! storage :delete-org-user {:account-id "acc-9" :membership-id "mem-2"} admin-1)
                  self     (dispatch! storage :delete-org-user {:account-id "acc-2" :membership-id "mem-1"} admin-1)
                  member   (dispatch! storage :delete-org-user {:membership-id "mem-1"} member-1)
                  other    (entity storage "acc-9")
                  own      (entity storage "acc-1")]
                 (is (= :forbidden (:error foreign)))
                 (is (:ok mixed) "only the membership decides who is removed")
                 (is (= :cannot-delete-self (:error self)))
                 (is (some? (:error member)))
                 (is (= "x9@test.local" (:account/email other)))
                 (is (= "a1@test.local" (:account/email own))))
       done))))

(deftest only-admins-see-the-team
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [member (dispatch! storage :list-org-users {} member-1)
                  admin  (dispatch! storage :list-org-users {} admin-1)]
                 (is (some? (:error member)))
                 (is (nil? (:error admin))))
       done))))

(deftest an-empty-section-list-is-stored-as-no-sections
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [created (dispatch! storage :create-org-user
                                     {:email "n@test.local" :name "N" :password "long-enough" :sections []} admin-1)
                  eids    ((:find-by-attr storage) :account/email "n@test.local")
                  mids    ((:find-by-attr storage) :membership/account-id (first eids))
                  member  (entity storage (first mids))]
                 (is (nil? (:error created)))
                 (is (= "" (:membership/sections member))))
       done))))

(deftest sections-are-enforced-on-the-server
  (async done
    (let [storage (fresh-storage)
          bank    {:db/id "bank-1" :iban "DE00" :name "Konto"}]
      (finish
       (js-await [refused   (dispatch! storage :create-bank-account bank member-1)
                  none      (dispatch! storage :update-tenant {:id "t"} (assoc member-1 :sections ""))
                  permitted (dispatch! storage :create-contract-template {:name "T"} member-1)
                  unlimited (dispatch! storage :create-bank-account bank (dissoc member-1 :sections))
                  admin     (dispatch! storage :create-bank-account bank (assoc admin-1 :sections "tenants"))]
                 (is (= :forbidden (:error refused)))
                 (is (= :forbidden (:error none)))
                 (is (not= :forbidden (:error permitted)))
                 (is (not= :forbidden (:error unlimited)))
                 (is (not= :forbidden (:error admin))))
       done))))

(deftest check-access-applies-sections-role-and-trial
  (async done
    (let [storage (fresh-storage)
          check   (fn [rule user] (dispatch! storage :check-access rule user))]
      (finish
       (js-await [no-section (check {:feature "section-bank" :sections #{"bank"}} member-1)
                  no-admin   (check {:feature "section-x" :sections #{"tenants"} :admin? true} member-1)
                  no-org     (check {:feature "section-x"} {:user-id "acc-3"})
                  no-trial   (check {:feature "section-x" :trial? true} {:user-id "acc-9" :org-id "org-2" :role "member"})
                  ok         (check {:feature "section-x" :sections #{"tenants"} :trial? true} member-1)]
                 (is (= :forbidden (:error no-section)))
                 (is (= :forbidden (:error no-admin)))
                 (is (some? (:error no-org)))
                 (is (= :trial-expired (:error no-trial)))
                 (is (:ok ok)))
       done))))

;; ── Organizations kept apart ────────────────────────────────────────────────

(deftest sync-push-cannot-touch-another-organization
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [result (dispatch! storage :sync-push
                                    {:entities [{:db/id "prop-1" :db/type "property" :property/name "Changed"}
                                                {:db/id "prop-2" :db/type "property" :property/name "Changed"}]}
                                    admin-1)
                  other-type (dispatch! storage :sync-push
                                        {:entities [{:db/id "org-2" :db/type "property" :property/name "Changed"}]}
                                        admin-1)
                  ours   (entity storage "prop-1")
                  theirs (entity storage "prop-2")]
                 (is (= :forbidden (:error result)))
                 (is (= :forbidden (:error other-type)))
                 (is (= "Ours" (:property/name ours)) "nothing of a refused push is stored")
                 (is (= "Theirs" (:property/name theirs)))
                 (is (= "org-2" (:property/organization-id theirs))))
       done))))

(deftest sync-push-stores-own-entities-only-with-their-own-attributes
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [result (dispatch! storage :sync-push
                                    {:entities [{:db/id "prop-1" :db/type "property" :property/name "Changed"
                                                 :property/organization-id "org-2" :account/email "z@test.local"}
                                                {:db/id "prop-new" :db/type "property" :property/name "New"}]}
                                    admin-1)
                  ours   (entity storage "prop-1")
                  added  (entity storage "prop-new")]
                 (is (:ok result))
                 (is (= "Changed" (:property/name ours)))
                 (is (= "org-1" (:property/organization-id ours)))
                 (is (nil? (:account/email ours)))
                 (is (= "org-1" (:property/organization-id added))))
       done))))

(deftest shared-expense-types-are-changed-by-the-super-admin-only
  (async done
    (let [storage (fresh-storage)
          change  {:db/id "type-sys" :id "type-sys" :name "Changed" :expense-type/name "Changed"}]
      (finish
       (js-await [refused (dispatch! storage :update-expense-type change admin-1)
                  after   (entity storage "type-sys")]
                 (is (some? (:error refused)))
                 (is (= "Wasser" (:expense-type/name after))))
       done))))

;; ── Payment ─────────────────────────────────────────────────────────────────

(defn- with-stripe
  "Runs `f` while Stripe answers every request with `intent`."
  [intent f]
  (let [original js/globalThis.fetch]
    (set! js/globalThis.fetch
          (fn [& _] (js/Promise.resolve (js/Response. (js/JSON.stringify (clj->js intent)) #js {:status 200}))))
    (.finally (js/Promise.resolve (f)) (fn [] (set! js/globalThis.fetch original)))))

(def ^:private paid
  {:status "succeeded" :currency "eur" :amount_received 95000 :metadata {:tier "done_by_you"}})

(defn- activate [storage intent data user]
  (with-stripe intent #(dispatch! storage :activate-plan data user)))

(deftest a-plan-needs-a-confirmed-payment
  (async done
    (let [storage (fresh-storage)
          buyer   {:email "b@test.local" :user-id "acc-9" :org-id "org-2" :role "admin"}
          request {:tier "done_by_you" :intent-id "pi_1"}]
      (finish
       (js-await [no-intent (activate storage paid {:tier "done_by_you"} buyer)
                  unpaid    (activate storage (assoc paid :status "requires_payment_method") request buyer)
                  too-little (activate storage (assoc paid :amount_received 100) request buyer)
                  other-tier (activate storage paid {:tier "done_with_you" :intent-id "pi_1"} buyer)
                  other-org (activate storage (assoc-in paid [:metadata :org_id] "org-1") request buyer)
                  member    (activate storage paid request (assoc buyer :role "member"))
                  before    (entity storage "org-2")
                  ok        (activate storage paid request buyer)
                  after     (entity storage "org-2")
                  repeated  (activate storage paid request buyer)
                  reused    (activate storage paid request admin-1)]
                 (doseq [refused [no-intent unpaid too-little other-tier other-org]]
                   (is (= :payment-not-verified (:error refused))))
                 (is (some? (:error member)))
                 (is (nil? (:organization/plan before)))
                 (is (:ok ok))
                 (is (= "done_by_you" (:organization/plan after)))
                 (is (:ok repeated))
                 (is (= :payment-already-used (:error reused))))
       done))))

;; ── FIRE processes ──────────────────────────────────────────────────────────

(defn- observe [storage process-id facts user]
  (dispatch! storage :observe {:process-id process-id :graph-id billing-graph/graph-id :facts facts} user))

(deftest a-process-is-visible-to-its-organization-only
  (async done
    (let [storage (fresh-storage)]
      (finish
       (js-await [ours    (observe storage "nk-readiness:apt-1:2026" [] admin-1)
                  theirs  (observe storage "nk-readiness:apt-2:2026" [] admin-1)
                  _       (observe storage "nk-readiness:apt-2:2026" [] super-admin)
                  history (dispatch! storage :get-process-history {:process-id "nk-readiness:apt-2:2026"} admin-1)
                  evals   (dispatch! storage :get-process-evaluations {:process-id "nk-readiness:apt-2:2026"} admin-1)
                  stream  (dispatch! storage :check-process-access {:process-id "nk-readiness:apt-2:2026"} admin-1)
                  own     (dispatch! storage :check-process-access {:process-id "nk-readiness:apt-1:2026"} admin-1)
                  listed  (dispatch! storage :list-processes {} admin-1)
                  all     (dispatch! storage :list-processes {} super-admin)]
                 (is (nil? (:error ours)))
                 (doseq [refused [theirs history evals stream]]
                   (is (= :not-found (:error refused))))
                 (is (:ok own))
                 (is (= ["nk-readiness:apt-1:2026"] (mapv :process-id (:processes listed))))
                 (is (= 2 (count (:processes all)))))
       done))))

(deftest a-process-can-only-record-its-own-plain-facts
  (async done
    (let [storage (fresh-storage)
          pid     "my-process"]
      (finish
       (js-await [app-entity  (observe storage "prop-2" [] admin-1)
                  other-id    (observe storage pid [[:db/add "prop-1" :iban "X"]] admin-1)
                  entity-attr (observe storage pid [[:db/add pid :account/email "X"]] admin-1)
                  as-map      (observe storage pid [{:db/id "prop-1" :property/name "X"}] admin-1)
                  owner       (observe storage pid [[:db/add pid :process/owner "org-2"]] admin-1)
                  plain       (observe storage pid [[:db/add pid :iban "X"]] admin-1)
                  stored      (entity storage pid)
                  untouched   (entity storage "prop-1")]
                 (is (= :not-found (:error app-entity)))
                 (doseq [refused [other-id entity-attr as-map owner]]
                   (is (= :invalid-observation (:error refused))))
                 (is (nil? (:error plain)))
                 (is (= "org-1" (:process/owner stored)))
                 (is (= "Ours" (:property/name untouched))))
       done))))

;; ── Catalogue ───────────────────────────────────────────────────────────────

(deftest every-command-over-http-is-public-only-when-listed
  (is (= #{:user-sign-up :user-sign-in :get-survey-questions :submit-survey
           :submit-satisfaction-vote :get-public-features}
         controller/public-commands))
  (is (empty? (filter controller/internal-commands controller/public-commands))))
