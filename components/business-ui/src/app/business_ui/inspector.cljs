(ns app.business-ui.inspector
  "Node inspector — per the user's requirement, backed by djblue/portal
  (tap>/portal.web), not a bespoke JSON viewer. portal.web (not portal.api,
  which targets a Node/JVM REPL host and pulls in Node's 'http' module) is
  Portal's browser build: `open` renders an iframe into the page instead of
  launching a separate OS process, which is what 'embedded Portal' means
  running inside this CLJS SPA."
  (:require [portal.web :as p]))

(defonce ^:private opened? (atom false))

(defn open! []
  (when-not @opened?
    (reset! opened? true)
    (p/open {:window-title "FIRE process inspector"})
    (add-tap #'p/submit)))

(defn inspect! [node-key value]
  (open!)
  (tap> {:node node-key :value value}))

(defn close! []
  (when @opened?
    (p/close)
    (reset! opened? false)))
