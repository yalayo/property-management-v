(ns app.worker.email-test
  "Local, no-deploy regression test for the Email Routing receive path.

  Wrangler/Miniflare have no built-in way to simulate an inbound Cloudflare
  Email Routing trigger, so this exercises app.worker.email/handle-inbound!
  directly against a fake ForwardableEmailMessage, a fake EMAIL_INBOX binding,
  and an in-memory Durable Object storage stub — the same real postal-mime
  parsing and EmailInboxDurableObject/step logic that runs in production,
  just without the Workers runtime around it."
  (:require [clojure.test :refer [deftest is async]]
            [app.worker.email :as email]))

(def ^:private mailbox-id "org-1-mbox")

(def ^:private raw-email
  (str "From: sender@example.com\r\n"
       "To: " mailbox-id "@busqandote.com\r\n"
       "Subject: Hello from a tenant\r\n"
       "Content-Type: text/plain; charset=utf-8\r\n"
       "\r\n"
       "This is the body.\r\n"))

(defn- make-ctx []
  (let [store (js/Map.)]
    #js {:storage #js {:get (fn [k & _] (js/Promise.resolve (.get store k)))
                       :put (fn [k v & _] (.set store k v) (js/Promise.resolve nil))}}))

(defn- make-env []
  (let [do-instance (email/EmailInboxDurableObject. (make-ctx) #js {})]
    #js {:EMAIL_INBOX #js {:idFromName (fn [name] name)
                           :get        (fn [_id] do-instance)}}))

(defn- make-message [to]
  (let [^js message (clj->js {:to to :from "sender@example.com" :raw raw-email})]
    (set! (.-setReject message) (fn [reason] (set! (.-rejected message) reason)))
    message))

(defn- fake-controller [known-mailbox-id org-id]
  (fn [{:keys [data]}]
    (if (= (:mailbox-id data) known-mailbox-id)
      {:organization/id org-id}
      {:error "not-found"})))

(deftest handle-inbound-stores-known-recipient
  (async done
    (let [env         (make-env)
          to-addr     (str mailbox-id "@busqandote.com")
          ^js message (make-message to-addr)]
      (-> (email/handle-inbound! (fake-controller mailbox-id "org-1") env message)
          (.then (fn [_]
                   (is (nil? (.-rejected message)) "known recipient must not be rejected")
                   (email/handle-list+ env mailbox-id {})))
          (.then (fn [{:keys [emails total]}]
                   (is (= 1 total))
                   (is (= "Hello from a tenant" (:subject (first emails))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest handle-inbound-rejects-unknown-recipient
  (async done
    (let [env         (make-env)
          ^js message (make-message "nobody@busqandote.com")]
      (-> (email/handle-inbound! (fake-controller mailbox-id "org-1") env message)
          (.then (fn [_]
                   (is (some? (.-rejected message)) "unknown recipient must be rejected")
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
