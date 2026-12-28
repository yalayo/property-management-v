(ns app.worker.ratelimit
  "Limits how often something can be tried, using Cloudflare's rate limiting
  bindings (see `ratelimits` in projects/cloudflare/wrangler.toml)."
  (:require [app.worker.async :refer [js-await]]
            [app.worker.cf :as cf]))

(def ip-limiter "IP_RATE_LIMITER")
(def login-limiter "LOGIN_RATE_LIMITER")

(defn client-ip [^js request]
  (or (.get (.-headers request) "CF-Connecting-IP") "unknown"))

(defn allowed?+
  "Without the binding (e.g. in tests), or if the limiter itself fails,
  everything is allowed: a broken limiter must not lock users out."
  [env limiter-name key]
  (if-let [^js limiter (when env (aget env limiter-name))]
    (-> (js-await [^js outcome (.limit limiter #js {:key key})]
                  (.-success outcome))
        (.catch (fn [e]
                  (js/console.error "rate limiter failed:" e)
                  true)))
    (js/Promise.resolve true)))

(defn too-many-requests []
  (cf/response-edn {:error :rate-limited} {:status 429 :headers {"Retry-After" "60"}}))
