(ns app.frontend.core
  (:require [integrant.core :as ig]
            [app.web.core :as web]
            [app.core-ui.interface :as core]
            [app.landing-ui.interface :as landing]
            [app.auth-ui.interface :as auth]
            [app.register-ui.interface :as register]
            [app.main-ui.interface :as main]))

(def config
  {::landing/component {}
   ::auth/component {}
   ::register/component {}
   ::main/component {}
   ::core/component {:landing-page   (ig/ref ::landing/component)
                     :auth-page      (ig/ref ::auth/component)
                     :register-page  (ig/ref ::register/component)
                     :main-page (ig/ref ::main/component)}
   ::web/entry-point {:core-ui (ig/ref ::core/component)}})

(defonce system (atom nil))

(defn start []
  (reset! system (ig/init config)))

(defn stop []
  (when @system
    (ig/halt! @system)
    (reset! system nil)))

(defn restart []
  (stop)
  (start))

(defn init []
  (start))

;; Reagent/re-frame only re-renders a component when something it derefs
;; (a subscription, a ratom) changes — editing a view's code alone doesn't
;; trigger that, so a shadow-cljs hot reload can "succeed" while the DOM
;; stays exactly as it was. Rebuilding the integrant system re-runs
;; `mount-root` (`web/core.cljs`), which calls `.render` on the existing
;; React root with a freshly-built element tree, forcing every component to
;; pick up its latest code. re-frame's app-db lives outside integrant, so
;; this doesn't lose in-memory app state (including the nav-state restore).
(defn ^:dev/after-load reload! []
  (restart))
