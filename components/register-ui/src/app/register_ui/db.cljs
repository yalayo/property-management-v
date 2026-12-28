(ns app.register-ui.db
  (:require [app.core-ui.session-store :as session-store]))

(def default-db {:user-loged-in? false :initialised? false})

(def db->local-store session-store/save!)