(ns app.survey-ui.db
  (:require [app.core-ui.session-store :as session-store]))

(def db->local-store session-store/save!)

(def default-db
  {:survey {:questions             nil
            :loading?              true
            :error                 nil
            :current-question-index 0
            :answers               {}
            :show-email-form?      false
            :email                 ""
            :email-pending?        false
            ;; "DE" | "UK" — which market's question set to show. Mirrors the
            ;; register form's country field (see pm-pending-country in
            ;; projects/frontend/ui/pages/register.tsx) so a visitor's choice
            ;; on the landing page carries through to signup.
            :market                "DE"}})
