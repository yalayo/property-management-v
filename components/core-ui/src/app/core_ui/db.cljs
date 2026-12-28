(ns app.core-ui.db
  (:require [app.core-ui.session-store :as session-store]))

(def default-db {})

(def db->local-store session-store/save!)