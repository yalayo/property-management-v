(ns app.worker.process-test
  "Local, no-deploy regression test for the FIRE effect-dispatch Durable
  Object. Exercises ProcessDurableObject/step and /alarm directly against a
  fake ctx.storage and ::storage-iface/memory (no real D1/Workers runtime
  needed — handle-effect! and the drain loop are backend-agnostic)."
  (:require [clojure.test :refer [deftest is async]]
            [integrant.core :as ig]
            [app.storage.interface :as storage-iface]
            [app.worker.process :as process]))

(defn- make-ctx []
  (let [store (js/Map.)
        alarms (atom [])]
    #js {:storage #js {:get      (fn [k & _] (js/Promise.resolve (.get store k)))
                       :put      (fn [k v & _] (.set store k v) (js/Promise.resolve nil))
                       :setAlarm (fn [t] (swap! alarms conj t) nil)}
         :__alarms alarms}))

(defn- fresh-storage [] (ig/init-key ::storage-iface/memory {}))

(deftest handle-effect-billing-readiness-changed-writes-a-fact
  (async done
    (let [storage (fresh-storage)]
      (-> (process/handle-effect! storage {:type "billing/readiness-changed"
                                           :property-id "prop-1"
                                           :process-id  "nk-readiness:apt-1:2026"
                                           :ready?      true
                                           :missing     #{}})
          (.then (fn [_] (storage-iface/lookup "apt-1" :apartment/nk-readiness)))
          (.then (fn [v]
                   (is (= (set (keys v)) #{:2026}))
                   (is (true? (get-in v [:2026 :ready?])))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest handle-effect-billing-readiness-changed-overwrites-a-stale-ready-flag
  ;; The whole point of firing on every evaluation, not just the "became
  ;; ready" transition — a later regression must flip the stored fact back
  ;; to ready? false instead of leaving it stuck at whenever it last hit true.
  (async done
    (let [storage (fresh-storage)]
      (-> (process/handle-effect! storage {:type "billing/readiness-changed"
                                           :property-id "prop-1"
                                           :process-id  "nk-readiness:apt-1:2026"
                                           :ready?      true
                                           :missing     #{}})
          (.then (fn [_] (process/handle-effect! storage {:type "billing/readiness-changed"
                                                          :property-id "prop-1"
                                                          :process-id  "nk-readiness:apt-1:2026"
                                                          :ready?      false
                                                          :missing     #{:tenant}})))
          (.then (fn [_] (storage-iface/lookup "apt-1" :apartment/nk-readiness)))
          (.then (fn [v]
                   (is (false? (get-in v [:2026 :ready?])))
                   (is (= ["tenant"] (get-in v [:2026 :missing])))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest handle-effect-unknown-type-resolves-instead-of-rejecting
  (async done
    (-> (process/handle-effect! (fresh-storage) {:type "something/unregistered"})
        (.then (fn [_] (is true) (done)))
        (.catch (fn [e] (is false (str "unknown effect type must not reject: " e)) (done))))))

(deftest step-drain-outbox-marks-effects-done
  (async done
    (let [storage (fresh-storage)
          ctx     (make-ctx)]
      (-> ((:record-evaluation! storage)
           {:process-id "proc-1" :tx-id 1 :graph-id :billing-readiness :graph-version 1
            :node-values {} :effects [{:type "billing/readiness-changed" :property-id "prop-1"
                                       :ready? true :missing #{}}]})
          (.then (fn [_] (process/drain-outbox! storage ctx "proc-1")))
          (.then (fn [^js summary]
                   (is (= 1 (.-drained summary)))
                   (is (= 0 (.-failed summary)))
                   ((:recent-outbox storage) "proc-1" {})))
          (.then (fn [rows]
                   (is (= "done" (:status (first rows))))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))

(deftest broadcast!-sends-to-every-connected-socket-and-skips-dead-ones
  (let [sent (atom [])
        ok-sock #js {:send (fn [data] (swap! sent conj data))}
        dead-sock #js {:send (fn [_] (throw (js/Error. "socket closed")))}
        ctx #js {:getWebSockets (fn [] #js [ok-sock dead-sock])}]
    (process/broadcast! ctx "{:tx-id 1}")
    (is (= ["{:tx-id 1}"] @sent))))

(deftest drain-outbox-persists-process-id-for-a-later-alarm
  ;; .alarm() (the Cloudflare Alarm API callback, no payload) relies on this
  ;; write to know which process it's for — see app.worker.process/alarm.
  ;; Exercising .alarm() itself would need a fake D1 binding (it builds its
  ;; own storage from env via d1-storage); this test covers the contract
  ;; .alarm() depends on instead.
  (async done
    (let [storage (fresh-storage)
          ctx     (make-ctx)
          pid     "nk-readiness:apt-2:2026"]
      (-> ((:record-evaluation! storage)
           {:process-id pid :tx-id 1 :graph-id :billing-readiness :graph-version 1
            :node-values {} :effects [{:type "billing/readiness-changed" :property-id "prop-2"
                                       :ready? true :missing #{}}]})
          (.then (fn [_] (process/drain-outbox! storage ctx pid)))
          (.then (fn [_] (.get (.-storage ctx) "process-id")))
          (.then (fn [got-pid] (is (= pid got-pid))))
          (.then (fn [_] (storage-iface/lookup "apt-2" :apartment/nk-readiness)))
          (.then (fn [v]
                   (is (= (set (keys v)) #{:2026}))
                   (done)))
          (.catch (fn [e] (is false (str "threw: " e)) (done)))))))
