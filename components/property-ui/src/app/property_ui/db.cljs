(ns app.property-ui.db
  (:require [app.core-ui.session-store :as session-store]))

(def db->local-store session-store/save!)
