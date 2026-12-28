(ns app.apartment-ui.db
  (:require [app.core-ui.session-store :as session-store]))

(def db->local-store session-store/save!)
