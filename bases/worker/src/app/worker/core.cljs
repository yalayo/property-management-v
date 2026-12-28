(ns app.worker.core
  (:require [integrant.core :as ig]
            [reitit.core :as r]
            [app.worker.async :refer [js-await]]
            [app.worker.cf :as cf]
            [app.worker.ratelimit :as ratelimit]
            [app.worker.routes :as routes]
            [app.worker.session :as session]
            [app.payment.interface :as payment]))

(def allowed-origins
  ;; http://localhost:8082 is the `backoffice` FIRE console
  ;; (projects/backoffice) — its production origin isn't added yet, pending
  ;; a domain decision.
  #{"http://localhost:8081"
    "http://localhost:8082"
    "https://miete.busqandote.com"})

(defn cors-headers-for [origin]
  (if (allowed-origins origin)
    {"Access-Control-Allow-Origin" origin
     "Vary" "Origin"
     "Access-Control-Allow-Methods" "GET, POST, PUT, PATCH, DELETE, OPTIONS"
     "Access-Control-Allow-Headers" "Content-Type, Authorization"
     "Access-Control-Max-Age" "86400"}
    {"Vary" "Origin"}))

(defn ensure-js-response [resp]
  (if (instance? js/Response resp)
    ;; `js/Response.redirect` (and some other Response instances) come back
    ;; with an immutable Headers guard, so re-wrap in a fresh mutable Headers
    ;; object before add-cors-response tries to .set CORS headers onto it.
    (js/Response. (.-body resp)
                  #js {:status     (.-status resp)
                       :statusText (.-statusText resp)
                       :headers    (js/Headers. (.-headers resp))})
    (let [{:keys [status headers body]} resp
          js-headers (if (map? headers)
                       (clj->js headers)
                       #js {})]
      (js/Response. (or body "") #js {:status (or status 200)
                                      :headers js-headers}))))

(defn add-cors-response [resp origin]
  (let [response (ensure-js-response resp)
        hdrs (.-headers response)]
    (doseq [[k v] (cors-headers-for origin)]
      (.set hdrs k v))
    response))

(defn extract-bearer-token [request]
  (when-let [auth (.get (.-headers request) "Authorization")]
    (let [[scheme token] (.split auth " ")]
      (when (= scheme "Bearer")
        token))))

(defn- over-limit?+ [route-data method-k request env]
  (if (get-in route-data [method-k :rate-limit?])
    (js-await [allowed? (ratelimit/allowed?+ env ratelimit/ip-limiter
                                             (str (:template route-data) ":" (ratelimit/client-ip request)))]
              (not allowed?))
    (js/Promise.resolve false)))

(defn- error-response
  "What went wrong is logged; the client only learns that something did."
  [err]
  (js/console.error "Handler error:" err)
  (if (= "schema-missing" (aget err "code"))
    (cf/response-edn {:error :unavailable} {:status 503})
    (cf/response-edn {:error :internal-error} {:status 500})))

(def base-routes
  ["/api"])

(defn handle-route [storage route request env ctx]
  (let [origin (.get (.-headers request) "Origin")
        method (.-method request)]
    (if (= method "OPTIONS") ;; Preflight
      (add-cors-response (cf/response nil {:status 204}) origin)
      (let [method-k        (keyword (.toLowerCase method))
            route-data      (:data route)
            handler         (get-in route-data [method-k :handler])]
        (if (some? handler)
          (-> (js-await
               [over-limit? (over-limit?+ (assoc route-data :template (:template route)) method-k request env)
                user        (when-not over-limit?
                              (session/user+ storage env (extract-bearer-token request)))]
               (cond
                 over-limit?
                 (ratelimit/too-many-requests)

                 (and (get-in route-data [method-k :auth-required?]) (nil? user))
                 (cf/response-edn {:error :unauthenticated} {:status 401})

                 :else
                 (handler {:route route :request request :env env :execution-ctx ctx :user user})))
              (.catch error-response)
              (.then (fn [resp]
                       ;; A WebSocket-upgrade Response (status 101) carries
                       ;; a special .webSocket pair that add-cors-response's
                       ;; Response reconstruction would silently drop —
                       ;; return it untouched instead (see
                       ;; app.worker.handler/process-stream).
                       (if (and (instance? js/Response resp) (= 101 (.-status resp)))
                         resp
                         (add-cors-response resp origin)))))
          (add-cors-response (cf/response-error {:error "Not found"} {:status 404}) origin))))))


(defn init [{:keys [core storage controller]}]
  (let [routes (into base-routes (concat (routes/create-routes core storage controller)
                                         (payment/get-routes)))
        router (r/router routes {:conflicts nil})
        handler #js {:fetch (cf/with-handler router (partial handle-route storage))}]
    handler))

(defmethod integrant.core/init-key ::handler
  [_ dependencies]
  (init dependencies))