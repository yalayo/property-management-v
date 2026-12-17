(ns app.business-ui.views
  (:require [re-frame.core :as re-frame]
            [app.business-ui.events :as events]
            [app.business-ui.subs :as subs]
            [app.business-ui.graph-view :as graph-view]
            [app.business-ui.inspector :as inspector]))

(defn- login-view []
  (let [{:keys [user password loading? error]} @(re-frame/subscribe [::subs/login-form])]
    [:div {:style {:max-width 360 :margin "80px auto" :font-family "sans-serif"}}
     [:h2 "FIRE process console"]
     (when error
       [:div {:style {:color "#b91c1c" :margin-bottom 8}} (str error)])
     [:input {:type "email" :placeholder "Email" :value user
              :style {:display "block" :width "100%" :margin-bottom 8 :padding 8}
              :on-change #(re-frame/dispatch [::events/set-login-field :user (.. % -target -value)])}]
     [:input {:type "password" :placeholder "Password" :value password
              :style {:display "block" :width "100%" :margin-bottom 8 :padding 8}
              :on-change #(re-frame/dispatch [::events/set-login-field :password (.. % -target -value)])}]
     [:button {:disabled loading?
               :style {:padding "8px 14px"}
               :on-click #(re-frame/dispatch [::events/sign-in])}
      (if loading? "Signing in..." "Sign in")]]))

(defn- not-enabled-view []
  [:div {:style {:max-width 480 :margin "80px auto" :font-family "sans-serif" :text-align "center"}}
   [:h2 "Not enabled for your account"]
   [:p "The fire-architecture feature isn't turned on for your account yet. Ask an admin to grant it via the :admin-set-user-feature command."]
   [:button {:on-click #(re-frame/dispatch [::events/sign-out])} "Sign out"]])

(defn- stream-indicator [status]
  [:span {:style {:margin-left 10 :font-size 12 :font-family "monospace"
                   :color (case status :open "#16a34a" :error "#b91c1c" "#94a3b8")}}
   (case status :open "● live" :error "● error" "○ not connected")])

(defn- process-panel []
  (let [process-id @(re-frame/subscribe [::subs/process-id])
        outbox      @(re-frame/subscribe [::subs/outbox])
        stream-status @(re-frame/subscribe [::subs/stream-status])]
    [:div {:style {:margin-bottom 20}}
     [:input {:placeholder "process-id" :value process-id
              :style {:padding 8 :width 280 :margin-right 8 :font-family "monospace"}
              :on-change #(re-frame/dispatch [::events/set-process-id (.. % -target -value)])}]
     [:button {:on-click #(re-frame/dispatch [::events/load-process-evaluations])} "Load"]
     [stream-indicator stream-status]
     (when (seq outbox)
       [:div {:style {:margin-top 12}}
        [:div {:style {:font-weight 600 :margin-bottom 4}} "Outbox"]
        [:table {:style {:font-family "monospace" :font-size 12 :border-collapse "collapse"}}
         [:tbody
          (for [row outbox]
            ^{:key (:id row)}
            [:tr
             [:td {:style {:padding "2px 10px 2px 0"}} (:status row)]
             [:td {:style {:padding "2px 10px 2px 0"}} (:effect-type row)]
             [:td {:style {:padding "2px 10px 2px 0" :color "#64748b"}} (:created-at row)]])]]])]))

(defonce ^:private inspector-el (atom nil))

(defn- inspector-panel
  "The ref'd div stays mounted the whole time console-view is up (only
  display: none when nothing is selected) — Portal's iframe lives inside it,
  and unmounting/remounting that DOM node would orphan the iframe (see
  inspector/open!'s `opened?` guard: it only creates the iframe once)."
  []
  (let [selected-node @(re-frame/subscribe [::subs/selected-node])
        shown?        (some? selected-node)]
    [:div {:style {:flex (if shown? "0 0 420px" "0 0 0") :overflow "hidden"}}
     [:div {:style {:font-weight 600 :margin-bottom 8 :display (if shown? "block" "none")}}
      "Inspector"]
     [:div {:ref   (fn [el] (when el (reset! inspector-el el)))
            :style {:width         420
                    :height        "calc(100vh - 180px)"
                    :border        "1px solid #e2e8f0"
                    :border-radius 6
                    :overflow      "hidden"
                    :display       (if shown? "block" "none")}}]]))

(defn- graphs-view []
  (let [graphs         @(re-frame/subscribe [::subs/graphs])
        evaluation     @(re-frame/subscribe [::subs/latest-evaluation])
        selected-node  @(re-frame/subscribe [::subs/selected-node])
        node-values    (:node-values evaluation {})]
    [:div
     (if (empty? graphs)
       [:p "No process-graphs registered."]
       (for [graph graphs]
         ^{:key (:graph/id graph)}
         [:div {:style {:margin-bottom 32}}
          [graph-view/graph-column-view
           {:graph          graph
            :node-values    node-values
            :selected-node  selected-node
            :on-select      (fn [node-key]
                               (if (= node-key selected-node)
                                 ;; clicking the already-selected node again hides the inspector
                                 (re-frame/dispatch [::events/select-node nil])
                                 (do
                                   (re-frame/dispatch [::events/select-node node-key])
                                   (inspector/inspect! @inspector-el node-key (get node-values node-key)))))}]]))]))

(defn- console-view []
  [:div {:style {:max-width 1400 :margin "32px auto" :font-family "sans-serif" :padding "0 16px"}}
   [:div {:style {:display "flex" :justify-content "space-between" :align-items "center" :margin-bottom 20}}
    [:h2 "FIRE process console"]
    [:button {:on-click #(re-frame/dispatch [::events/sign-out])} "Sign out"]]
   [:div {:style {:display "flex" :gap 24 :align-items "flex-start"}}
    [:div {:style {:flex "1 1 auto" :min-width 0}}
     [process-panel]
     [graphs-view]]
    [inspector-panel]]])

(defn root []
  (let [logged-in?     @(re-frame/subscribe [::subs/logged-in?])
        features-ready? @(re-frame/subscribe [::subs/features-loaded?])
        fire-enabled?  @(re-frame/subscribe [::subs/fire-enabled?])]
    (cond
      (not logged-in?) [login-view]
      (not features-ready?) [:div {:style {:text-align "center" :margin-top 80}} "Loading..."]
      (not fire-enabled?) [not-enabled-view]
      :else [console-view])))
