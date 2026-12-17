(ns app.business-ui.inspector
  "Node inspector - per the user's requirement, backed by djblue/portal
  (tap>/portal.web), not a bespoke JSON viewer. portal.web (not portal.api,
  which targets a Node/JVM REPL host and pulls in Node's 'http' module) is
  Portal's browser build. Opened with :launcher :iframe + :iframe-parent so
  it renders inline into a sidebar panel on this same page (see
  app.business-ui.views/inspector-panel), instead of popping a separate
  browser window the way portal.web/open does by default."
  (:require [portal.web :as p]))

(defonce ^:private opened? (atom false))

(defn open!
  "`el` is the sidebar's DOM container (see views/inspector-panel's :ref).
  No-op once already open - the same iframe/session keeps receiving every
  subsequent tap> regardless of which node triggered it."
  [el]
  (when (and el (not @opened?))
    (reset! opened? true)
    (p/open {:window-title  "FIRE process inspector"
             :launcher      :iframe
             :iframe-parent el})
    (add-tap #'p/submit)))

(defn inspect!
  "Clears whatever was previously tapped before tapping `value` — Portal's
  own view otherwise just keeps growing a scrollback of every value ever
  tapped, so without this, selecting a new node would show it alongside
  every node inspected before it instead of replacing that view."
  [el node-key value]
  (open! el)
  (p/clear)
  (tap> {:node node-key :value value}))

(defn close!
  "Call when the sidebar's DOM container is about to unmount (sign-out): that
  removes the iframe along with it, but `opened?` still needs resetting here,
  or the next open! - into a freshly-mounted container after signing back
  in - would see it as already-open and skip creating a new iframe."
  []
  (when @opened?
    (p/close)
    (reset! opened? false)))
