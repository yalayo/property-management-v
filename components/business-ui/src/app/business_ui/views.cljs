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

;; ── Top bar — Hydrant-style: an "Entity:"-labelled id field + refresh on the
;; left, the app title centered, sign-out on the right, instead of the plain
;; <h2>+button row this used to be. The process-id input/Load button that used
;; to live in a separate panel below now lives here, as "Entity:"/"Refresh".
(defn- top-bar []
  (let [process-id    @(re-frame/subscribe [::subs/process-id])
        stream-status @(re-frame/subscribe [::subs/stream-status])]
    [:div {:style {:display         "flex"
                   :align-items     "center"
                   :justify-content "space-between"
                   :padding         "10px 20px"
                   :background      "#fff"
                   :border-bottom   "1px solid #e2e8f0"
                   :flex            "0 0 auto"}}
     [:div {:style {:display "flex" :align-items "center" :gap 8}}
      [:span {:style {:font-size 12 :color "#64748b"}} "Entity:"]
      [:input {:placeholder "process-id" :value process-id
               :style {:padding       "6px 8px"
                       :width         260
                       :font-family   "monospace"
                       :font-size     12
                       :border        "1px solid #cbd5e1"
                       :border-radius 4}
               :on-change #(re-frame/dispatch [::events/set-process-id (.. % -target -value)])}]
      [:button {:style {:padding "6px 12px" :border-radius 4}
                :on-click #(re-frame/dispatch [::events/load-process-evaluations])}
       "Refresh"]
      [stream-indicator stream-status]]
     [:div {:style {:font-weight 700 :font-size 18 :letter-spacing 0.5 :color "#1e293b"}}
      "FIRE process console"]
     [:button {:style {:padding "6px 14px" :border-radius 4}
               :on-click #(re-frame/dispatch [::events/sign-out])}
      "Sign out"]]))

(defn- outbox-panel []
  (let [outbox @(re-frame/subscribe [::subs/outbox])]
    (when (seq outbox)
      [:div {:style {:margin-bottom 20}}
       [:div {:style {:font-weight 600 :margin-bottom 4}} "Outbox"]
       [:table {:style {:font-family "monospace" :font-size 12 :border-collapse "collapse"}}
        [:tbody
         (for [row outbox]
           ^{:key (:id row)}
           [:tr
            [:td {:style {:padding "2px 10px 2px 0"}} (:status row)]
            [:td {:style {:padding "2px 10px 2px 0"}} (:effect-type row)]
            [:td {:style {:padding "2px 10px 2px 0" :color "#64748b"}} (:created-at row)]])]]])))

(defonce ^:private inspector-el (atom nil))

;; Shared by graphs-view and generations-panel: clicking the already-selected
;; key again hides the inspector instead of re-tapping the same value.
(defn- toggle-select! [selected-node node-key value]
  (if (= node-key selected-node)
    (re-frame/dispatch [::events/select-node nil])
    (do
      (re-frame/dispatch [::events/select-node node-key])
      (inspector/inspect! @inspector-el node-key value))))

(defn- inspector-panel
  "The ref'd div stays mounted the whole time console-view is up (only
  display: none when nothing is selected) — Portal's iframe lives inside it,
  and unmounting/remounting that DOM node would orphan the iframe (see
  inspector/open!'s `opened?` guard: it only creates the iframe once)."
  []
  (let [selected-node @(re-frame/subscribe [::subs/selected-node])
        shown?        (some? selected-node)]
    [:div {:style {:flex       (if shown? "0 0 420px" "0 0 0")
                   :overflow   "hidden"
                   :background "#fff"
                   :border-left "1px solid #e2e8f0"
                   :display    "flex"
                   :flex-direction "column"}}
     [:div {:style {:display (if shown? "flex" "none")
                    :align-items "center" :justify-content "space-between"
                    :padding "10px 14px" :border-bottom "1px solid #e2e8f0"}}
      [:span {:style {:font-weight 600}} "Inspector"]
      [:button {:title "Close"
                :on-click #(re-frame/dispatch [::events/select-node nil])
                :style {:border "none" :background "none" :cursor "pointer"
                        :font-size 16 :line-height 1 :color "#64748b" :padding "0 2px"}}
       "×"]]
     [:div {:ref   (fn [el] (when el (reset! inspector-el el)))
            :style {:flex    "1 1 auto"
                    :display (if shown? "block" "none")}}]]))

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
                               (toggle-select! selected-node node-key (get node-values node-key)))}]]))]))

;; ── Generations panel — Hydrant-style: one row per attribute this process
;; has ever had a fact for, one column per generation (tx-id) it's ever been
;; transacted in, with a mark where that attribute changed in that
;; generation. Backed by app.storage.interface/history via the new
;; :get-process-history command — see app.controller.core/handle-get-process-history!.
(defn- generations-panel []
  (let [history       @(re-frame/subscribe [::subs/history])
        selected-node @(re-frame/subscribe [::subs/selected-node])]
    (when (seq history)
      (let [gens        (->> history (map :tx-id) distinct sort)
            attrs       (->> history (map :attribute) distinct sort)
            changed-set (into #{} (map (juxt :attribute :tx-id)) history)]
        [:div {:style {:flex "0 0 280px" :border-right "1px solid #e2e8f0"
                       :background "#fff" :display "flex" :flex-direction "column"
                       :min-height 0}}
         [:div {:style {:font-weight 600 :padding "10px 14px" :border-bottom "1px solid #e2e8f0"}}
          "History"]
         [:div {:style {:overflow "auto" :flex "1 1 auto"}}
          [:table {:style {:border-collapse "collapse" :font-family "monospace" :font-size 11
                           :white-space "nowrap"}}
           [:thead
            [:tr
             [:th {:style {:position "sticky" :left 0 :top 0 :z-index 2 :background "#fff"
                          :border-bottom "1px solid #e2e8f0"}}]
             (for [g gens]
               ^{:key g}
               [:th {:style {:position "sticky" :top 0 :background "#fff"
                            :padding "4px 6px" :color "#94a3b8" :font-weight 400
                            :border-bottom "1px solid #e2e8f0" :text-align "center"}}
                g])]]
           [:tbody
            (for [attr attrs]
              (let [selected? (= attr selected-node)
                    history-for-attr (->> history
                                           (filter #(= (:attribute %) attr))
                                           (mapv #(select-keys % [:tx-id :value :added :tx-time])))]
                ^{:key attr}
                [:tr {:on-click #(toggle-select! selected-node attr history-for-attr)
                      :style {:cursor "pointer" :background (when selected? "#fef3c7")}}
                 [:td {:style {:position "sticky" :left 0
                              :background (if selected? "#fef3c7" "#fff")
                              :padding "4px 10px" :border-left "3px solid #22c55e"}}
                  (str attr)]
                 (for [g gens]
                   ^{:key g}
                   [:td {:style {:text-align "center" :padding "4px 6px"}}
                    (when (contains? changed-set [attr g])
                      [:span {:style {:display "inline-block" :width 7 :height 7
                                     :background "#475569" :border-radius 1}}])])]))]]]]))))

;; ── Canvas panning + click-to-deselect ───────────────────────────────────────
;; A node element always carries data-fire-node, so `.closest` on the click
;; target tells a click/drag on a node apart from one on empty canvas space —
;; a plain `e.target === e.currentTarget` check doesn't work here, since most
;; of that empty space actually belongs to graph-view's own sized wrapper div,
;; not this outer container, so target would never equal currentTarget there.

(defonce ^:private canvas-el (atom nil))
(defonce ^:private pan-state (atom nil))
(defonce ^:private last-drag-distance (atom 0))

(defn- on-node? [e]
  (some? (.closest (.-target e) "[data-fire-node]")))

(defn- canvas-mouse-down [e]
  (when (and (not (on-node? e)) @canvas-el)
    (reset! pan-state {:x (.-clientX e) :y (.-clientY e)
                        :scroll-left (.-scrollLeft @canvas-el)
                        :scroll-top  (.-scrollTop @canvas-el)
                        :moved       0})))

(defn- window-mouse-move [e]
  (when-let [{:keys [x y scroll-left scroll-top]} @pan-state]
    (when-let [el @canvas-el]
      (let [dx (- (.-clientX e) x) dy (- (.-clientY e) y)]
        (set! (.-scrollLeft el) (- scroll-left dx))
        (set! (.-scrollTop el)  (- scroll-top dy))
        (swap! pan-state assoc :moved (+ (js/Math.abs dx) (js/Math.abs dy)))))))

(defn- window-mouse-up [_]
  (reset! last-drag-distance (:moved @pan-state 0))
  (reset! pan-state nil))

(defonce ^:private _pan-listeners
  (do
    (.addEventListener js/window "mousemove" window-mouse-move)
    (.addEventListener js/window "mouseup" window-mouse-up)
    true))

(defn- canvas-click [e]
  ;; a drag-to-pan gesture ends in a click too (mouseup w/o movement doesn't
  ;; suppress it) — only treat it as "clicked empty space" below a small
  ;; movement threshold, or panning across the canvas would also deselect.
  (when (and (< @last-drag-distance 5) (not (on-node? e)))
    (re-frame/dispatch [::events/select-node nil])))

(defn- console-view []
  [:div {:style {:display "flex" :flex-direction "column" :height "100vh" :font-family "sans-serif"}}
   [top-bar]
   [:div {:style {:flex "1 1 auto" :display "flex" :min-height 0}}
    [generations-panel]
    [:div {:ref (fn [el] (when el (reset! canvas-el el)))
           :on-mouse-down canvas-mouse-down
           :on-click      canvas-click
           :style {:flex "1 1 auto" :min-width 0 :overflow "auto" :background "#faf5ff"
                   :padding 20 :cursor "grab"}}
     [outbox-panel]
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
