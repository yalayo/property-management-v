(ns app.worker.session
  "Turns the claims of a valid token into the user a request acts as. A token
  is valid for a day, so what it says about the account may be outdated: the
  e-mail, organization, role and sections are read from the database, and a
  removed account or a changed password ends the session."
  (:require [app.worker.async :refer [js-await]]
            [app.worker.auth :as auth]))

(def ^:private cache-ms 30000)
(def ^:private cache-limit 1000)

;; Per storage, so that nothing is shared between databases.
(defonce ^:private caches (js/WeakMap.))

(defn- cache-for [storage]
  (or (.get caches storage)
      (let [cache (atom {})]
        (.set caches storage cache)
        cache)))

(defn- load-account+ [storage user-id]
  (js-await [account        ((:pull storage) user-id '[*])
             membership-ids ((:find-by-attr storage) :membership/account-id user-id)
             membership     (when-let [eid (first membership-ids)]
                              ((:pull storage) eid '[*]))]
            (when (:account/email account)
              {:email               (:account/email account)
               :password-changed-at (:account/password-changed-at account)
               :org-id              (:membership/organization-id membership)
               :role                (:membership/role membership)
               :sections            (:membership/sections membership)})))

(defn- account+ [storage user-id]
  (let [cache (cache-for storage)
        now   (.now js/Date)
        entry (get @cache user-id)]
    (if (and entry (< now (:until entry)))
      (js/Promise.resolve (:account entry))
      (js-await [account (load-account+ storage user-id)]
                (when (>= (count @cache) cache-limit) (reset! cache {}))
                (swap! cache assoc user-id {:account account :until (+ now cache-ms)})
                account))))

(defn- issued-before-password-change? [{:keys [iat]} {:keys [password-changed-at]}]
  (and password-changed-at
       (<= (* 1000 (inc (or iat 0))) password-changed-at)))

(defn- current-user [claims account super-admin-email]
  (let [super-admin?  (fn [email] (and (some? super-admin-email) (= email super-admin-email)))
        impersonator  (:impersonated-by claims)]
    (when (and account
               (not (issued-before-password-change? claims account))
               (or (nil? impersonator) (super-admin? impersonator)))
      (cond-> (merge (dissoc claims :sections :superadmin)
                     (select-keys account [:email :org-id :role]))
        (some? (:sections account))
        (assoc :sections (:sections account))

        (and (:superadmin claims) (super-admin? (:email account)))
        (assoc :superadmin true)))))

(defn user+
  "Promise of the user behind `token`, or nil if the token is missing, invalid
  or no longer accepted."
  [storage env token]
  (let [claims  (some-> token (auth/verify-jwt (aget env "JWT_SECRET")) (js->clj :keywordize-keys true))
        user-id (:user-id claims)]
    (if (nil? user-id)
      (js/Promise.resolve nil)
      (js-await [account (account+ storage user-id)]
                (current-user claims account (aget env "SUPER_ADMIN_EMAIL"))))))
