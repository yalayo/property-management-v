(ns app.fire-engine.interface
  (:require [app.fire-engine.core :as core]))

(defn observe! [storage observation] (core/observe! storage observation))
