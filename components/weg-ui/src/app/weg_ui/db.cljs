(ns app.weg-ui.db
  (:require [app.core-ui.session-store :as session-store]))

(def db->local-store session-store/save!)
