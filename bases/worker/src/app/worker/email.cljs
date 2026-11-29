(ns app.worker.email
  "Cloudflare Email Routing → Durable Object storage.

  Each organization has a random `:organization/mailbox-id` (see
  app.controller.core/generate-mailbox-id) used as the local part of its
  inbound address (<mailbox-id>@busqandote.com). Cloudflare Email Routing's
  catch-all rule for the zone points at this Worker's `email` export (see
  app.cloudflare.core); `handle-inbound!` resolves the recipient's org via the
  controller's internal `:find-org-by-mailbox-id` command (no auth — never
  exposed over HTTP) and stores the parsed message in that org's own
  EmailInboxDurableObject instance (named by mailbox-id), the same way
  app.worker.fints keeps live bank sessions off D1."
  (:require ["cloudflare:workers" :refer [DurableObject]]
            ["postal-mime" :default PostalMime]
            [clojure.string :as str]
            [app.worker.async :refer [js-await]]
            [app.worker.durable-objects :as do]
            [app.worker.cf :as cf :refer [defclass]]))

(def ^:private max-index 300)

;; ── Durable Object ──────────────────────────────────────────────────────────

(defclass ^{:extends DurableObject} EmailInboxDurableObject [ctx env]
  Object
  (constructor [this ctx env]
               (super ctx env))

  ;; Single RPC entry point, mirroring app.worker.fints/FintsDurableObject.
  ;; `payload` is a plain JS object; always returns a plain JS object.
  (step [this ^js payload]
        (try
          (case (.-action payload)
            "receive"
            (let [record (clj->js {:id         (.-id payload)
                                    :from       (.-from payload)
                                    :to         (.-to payload)
                                    :subject    (.-subject payload)
                                    :text       (.-text payload)
                                    :html       (.-html payload)
                                    :receivedAt (.-receivedAt payload)})]
              (js-await [index (do/storage-get+ ctx "index")
                         _     (do/storage-put+ ctx (str "email:" (.-id payload)) record)]
                        (let [idx   (or (cf/js->clj index :keywordize-keys true) [])
                              entry {:id         (.-id payload)
                                     :from       (.-from payload)
                                     :subject    (.-subject payload)
                                     :receivedAt (.-receivedAt payload)}
                              idx'  (into [entry] (take (dec max-index) idx))]
                          (js-await [_ (do/storage-put+ ctx "index" (clj->js idx'))]
                                    (clj->js {:ok true})))))

            "list"
            (js-await [index (do/storage-get+ ctx "index")]
                      (let [idx    (or (cf/js->clj index :keywordize-keys true) [])
                            limit  (or (.-limit payload) 50)
                            offset (or (.-offset payload) 0)]
                        (clj->js {:emails (vec (take limit (drop offset idx)))
                                  :total  (count idx)})))

            "get"
            (js-await [email (do/storage-get+ ctx (str "email:" (.-id payload)))]
                      (or email (clj->js {:error "not-found"})))

            (clj->js {:error (str "Unknown email action: " (.-action payload))}))
          (catch :default e
            (clj->js {:error (or (.-message e) (str e))})))))

;; ── Worker-side glue (called from app.worker.handler / app.cloudflare.core) ──

(defn- with-mailbox-stub+ [env mailbox-id f]
  (let [^js binding (aget env "EMAIL_INBOX")
        ^js id      (.idFromName binding mailbox-id)
        stub        (.get binding id)]
    (f stub)))

(defn- gen-email-id []
  (str (.now js/Date) "-" (.slice (.toString (js/Math.random) 36) 2 10)))

(defn handle-inbound!
  "Cloudflare Email Routing entry point (Worker `email` export). `controller`
  is the already-composed dispatch fn (see app.controller.interface) — used
  only for the internal, unauthenticated `:find-org-by-mailbox-id` lookup.
  Unknown recipients are rejected so Cloudflare bounces the message; nothing
  about them is parsed or stored.

  The EmailInboxDurableObject's `step` never throws across the RPC boundary
  (it catches internally and returns {:error ...} instead) — any failure
  there used to be silently swallowed, so every outcome is now logged (visible
  via `wrangler tail`) and storage failures also reject the message."
  [controller env ^js message]
  (let [to-addr    (.-to message)
        mailbox-id (first (str/split to-addr #"@"))]
    (-> (js-await [lookup (controller {:command :find-org-by-mailbox-id
                                        :data    {:mailbox-id mailbox-id}
                                        :user    nil
                                        :env     env})]
                  (if (:error lookup)
                    (do (js/console.warn "email: unknown recipient" to-addr)
                        (.setReject message "Unknown recipient"))
                    (js-await [^js parsed (.parse PostalMime (.-raw message))]
                              (with-mailbox-stub+ env mailbox-id
                                (fn [^js stub]
                                  (js-await [^js result (.step stub (clj->js {:action     "receive"
                                                                               :id         (gen-email-id)
                                                                               :from       (.-from message)
                                                                               :to         to-addr
                                                                               :subject    (.-subject parsed)
                                                                               :text       (.-text parsed)
                                                                               :html       (.-html parsed)
                                                                               :receivedAt (.now js/Date)}))]
                                            (if (.-error result)
                                              (do (js/console.error "email: store failed for" mailbox-id (.-error result))
                                                  (.setReject message "Temporary storage failure"))
                                              (js/console.log "email: stored for" mailbox-id))))))))
        (.catch (fn [e]
                  (js/console.error "email: handle-inbound! threw for" mailbox-id e)
                  (.setReject message "Internal error"))))))

(defn handle-list+
  "opts: {:limit n :offset n}"
  [env mailbox-id opts]
  (with-mailbox-stub+ env mailbox-id
    (fn [^js stub]
      (js-await [result (.step stub (clj->js (merge {:action "list"} opts)))]
                (cf/js->clj result :keywordize-keys true)))))

(defn handle-get+ [env mailbox-id id]
  (with-mailbox-stub+ env mailbox-id
    (fn [^js stub]
      (js-await [result (.step stub (clj->js {:action "get" :id id}))]
                (cf/js->clj result :keywordize-keys true)))))
