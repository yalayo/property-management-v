(ns app.landing-ui.views
  (:require [reagent.core :as r]
            [re-frame.core :as re-frame]
            [app.survey-ui.views :as survey-ui]
            [app.survey-ui.events :as survey-events]
            [app.survey-ui.subs :as survey-subs]
            ["/pages/home$default" :as landing-js]))

(def landing-page (r/adapt-react-class landing-js))

;; on-submit is called with the raw camelCase JS form object; conversion to
;; kebab-case ClojureScript keys happens in web/views.cljs before dispatch.
;; :market/:onMarketChange and :surveyView are owned by survey-ui's db/events
;; (not a separate landing-ui state slice) since the survey is the only thing
;; that actually needs to react to the toggle by refetching its question set —
;; the DE/UK toggle itself lives in the hero (pages/home.tsx), not inside the
;; Survey card, so the shared value has to live above both of them.
(defn component [{:keys [on-login-click on-create-account-click on-submit on-select-plan]}]
  (let [market @(re-frame/subscribe [::survey-subs/market])]
    [landing-page
     {:onSignIn       on-login-click
      :onSignUp       (or on-create-account-click on-login-click)
      :on-submit      on-submit
      :onSelectPlan   on-select-plan
      :market         market
      :onMarketChange (fn [m] (re-frame/dispatch [::survey-events/set-market m]))
      :surveyView     (r/as-element [survey-ui/component])}]))
