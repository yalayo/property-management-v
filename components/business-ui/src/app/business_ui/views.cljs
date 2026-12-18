(ns app.business-ui.views
  (:require [clojure.string :as str]
            [reagent.core :as r]
            [re-frame.core :as re-frame]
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
      [:button {:style {:padding "6px 12px" :border-radius 4 :margin-left 4
                        :background "#4f46e5" :color "#fff" :border "none"}
                :on-click #(re-frame/dispatch [::events/open-new-process-form])}
       "+ New process"]
      [stream-indicator stream-status]]
     [:div {:style {:font-weight 700 :font-size 18 :letter-spacing 0.5 :color "#1e293b"}}
      "FIRE process console"]
     [:button {:style {:padding "6px 14px" :border-radius 4}
               :on-click #(re-frame/dispatch [::events/sign-out])}
      "Sign out"]]))

(defonce ^:private inspector-el (atom nil))

;; Shared by every clickable row/node/outbox-entry that feeds the inspector:
;; clicking the already-selected key again hides the inspector instead of
;; re-tapping the same value.
;;
;; inspect! is deferred to r/after-render, not called inline here: at the
;; moment this on-click handler runs, the inspector-panel's container is
;; still whatever size/display the *previous* render left it at (possibly
;; width 0 / display:none, if nothing was selected before). Calling
;; inspector/inspect! — and, the first time ever, inspector/open!, which
;; hands the container straight to Portal as :iframe-parent — against a
;; zero-size/hidden element makes Portal measure and lay out its iframe at
;; that size, and it never re-measures just because the host's CSS changes
;; afterward, so the panel silently renders blank. r/after-render runs only
;; once the dispatch above has actually committed the DOM update that grows
;; the panel to its real 420px/visible state, so Portal always opens/updates
;; into a container that already has its final size.
(defn- toggle-select! [selected-node node-key value]
  (if (= node-key selected-node)
    (re-frame/dispatch [::events/select-node nil])
    (do
      (re-frame/dispatch [::events/select-node node-key])
      (r/after-render #(inspector/inspect! @inspector-el node-key value)))))

;; Outbox rows now show the payload's own key fields (not just status/type)
;; since app.worker.process's effects always carry :ready?/:missing — seeing
;; those here, and the row's attempt count, is what actually tells whether a
;; drain is stuck or an effect disagrees with the graph's own node-values,
;; instead of just "pending"/"done" with no detail to debug from.
(defn- status-color [status]
  (case status "done" "#16a34a" "pending" "#d97706" "error" "#b91c1c" "#64748b"))

(defn- payload-summary [payload]
  (let [extra (dissoc payload :type)]
    (if (seq extra)
      (str/join " " (for [[k v] (sort-by key extra)] (str (name k) "=" (pr-str v))))
      "")))

(defn- outbox-panel []
  (let [outbox        @(re-frame/subscribe [::subs/outbox])
        selected-node @(re-frame/subscribe [::subs/selected-node])]
    (when (seq outbox)
      [:div {:style {:margin-bottom 20}}
       [:div {:style {:font-weight 600 :margin-bottom 4}} "Outbox"]
       [:table {:style {:font-family "monospace" :font-size 12 :border-collapse "collapse"}}
        [:tbody
         (for [row outbox]
           (let [row-key (keyword "outbox" (str (:id row)))]
             ^{:key (:id row)}
             [:tr {:title "Click to inspect full payload"
                   :style {:cursor "pointer"
                           :background (when (= row-key selected-node) "#fef3c7")}
                   :on-click #(toggle-select! selected-node row-key row)}
              [:td {:style {:padding "2px 10px 2px 0" :color (status-color (:status row))}}
               (:status row)
               (when (pos? (:attempts row 0)) (str " (" (:attempts row) ")"))]
              [:td {:style {:padding "2px 10px 2px 0"}} (:effect-type row)]
              [:td {:style {:padding "2px 10px 2px 0" :color "#64748b"}} (payload-summary (:payload row))]
              [:td {:style {:padding "2px 10px 2px 0" :color "#94a3b8"}} (:created-at row)]]))]]])))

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

;; ── Processes panel — all known process-ids (one row per process that has
;; ever had an evaluation recorded), newest first, so a process can be found
;; and loaded for debugging without already knowing its id. Clicking a row
;; is the same as typing its id into the "Entity:" field and hitting Refresh.
(defn- processes-panel []
  (let [processes   @(re-frame/subscribe [::subs/processes])
        loaded?     @(re-frame/subscribe [::subs/processes-loaded?])
        current-pid @(re-frame/subscribe [::subs/process-id])
        open?       @(re-frame/subscribe [::subs/processes-panel-open?])]
    (if (not open?)
      ;; Collapsed strip — the only way to reopen it, since the X below is
      ;; the only way to close it.
      [:div {:on-click #(re-frame/dispatch [::events/set-processes-panel-open true])
             :style {:display "flex" :align-items "center" :justify-content "space-between"
                     :padding "10px 14px" :border-bottom "1px solid #e2e8f0"
                     :cursor "pointer" :color "#64748b"}}
       [:span {:style {:font-weight 600 :font-size 13}} "Processes"]
       [:span {:style {:font-size 12}} "▸"]]
      [:div {:style {:flex "0 0 220px" :display "flex" :flex-direction "column"
                     :min-height 0 :border-bottom "1px solid #e2e8f0"}}
       [:div {:style {:display "flex" :align-items "center" :justify-content "space-between"
                      :padding "10px 14px" :border-bottom "1px solid #e2e8f0"}}
        [:span {:style {:font-weight 600}} "Processes"]
        [:div {:style {:display "flex" :align-items "center" :gap 4}}
         [:button {:title "Refresh"
                   :on-click #(re-frame/dispatch [::events/load-processes])
                   :style {:border "none" :background "none" :cursor "pointer"
                           :color "#64748b" :font-size 13}}
          "↻"]
         [:button {:title "Close"
                   :on-click #(re-frame/dispatch [::events/set-processes-panel-open false])
                   :style {:border "none" :background "none" :cursor "pointer"
                           :font-size 16 :line-height 1 :color "#64748b" :padding "0 2px"}}
          "×"]]]
       [:div {:style {:overflow "auto" :flex "1 1 auto"}}
        (cond
          (empty? processes)
          [:p {:style {:padding "10px 14px" :color "#94a3b8" :font-size 12}}
           (if loaded? "No processes yet." "Loading...")]

          :else
          [:table {:style {:width "100%" :border-collapse "collapse"
                           :font-family "monospace" :font-size 11}}
           [:tbody
            (for [{:keys [process-id graph-id]} processes]
              ^{:key process-id}
              [:tr {:on-click #(re-frame/dispatch [::events/select-process process-id])
                    :title    process-id
                    :style    {:cursor "pointer"
                               :background (when (= process-id current-pid) "#fef3c7")}}
               [:td {:style {:padding "6px 10px" :border-bottom "1px solid #f1f5f9"
                             :white-space "nowrap" :overflow "hidden" :text-overflow "ellipsis"
                             :max-width 150}}
                process-id]
               [:td {:style {:padding "6px 10px" :border-bottom "1px solid #f1f5f9"
                             :color "#64748b" :text-align "right"}}
                (name graph-id)]])]])]])))

(defn- graphs-view []
  (let [graphs          @(re-frame/subscribe [::subs/graphs])
        node-values     @(re-frame/subscribe [::subs/displayed-node-values])
        selected-gen    @(re-frame/subscribe [::subs/selected-generation])
        selected-node   @(re-frame/subscribe [::subs/selected-node])]
    [:div
     (when selected-gen
       [:div {:style {:display "flex" :align-items "center" :gap 8 :margin-bottom 10
                      :padding "4px 10px" :background "#fef3c7" :border-radius 4
                      :font-size 12 :width "fit-content"}}
        [:span "Viewing generation " selected-gen " (not the latest)"]
        [:button {:style {:border "none" :background "none" :cursor "pointer"
                          :color "#4f46e5" :text-decoration "underline" :font-size 12}
                  :on-click #(re-frame/dispatch [::events/select-generation nil])}
         "back to latest"]])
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
;; Every column header is clickable (not just the ones with a recorded
;; evaluation, marked ●) — see app.business-ui.subs/displayed-node-values,
;; which reconstructs as-of values from this same history for a generation
;; that has no recorded evaluation of its own.
(defn- generations-panel []
  (let [history        @(re-frame/subscribe [::subs/history])
        evaluations    @(re-frame/subscribe [::subs/evaluations])
        selected-gen   @(re-frame/subscribe [::subs/selected-generation])
        selected-node  @(re-frame/subscribe [::subs/selected-node])
        open?          @(re-frame/subscribe [::subs/history-panel-open?])]
    (when (seq history)
      (if (not open?)
        [:div {:on-click #(re-frame/dispatch [::events/set-history-panel-open true])
               :style {:display "flex" :align-items "center" :justify-content "space-between"
                       :padding "10px 14px" :border-bottom "1px solid #e2e8f0"
                       :cursor "pointer" :color "#64748b"}}
         [:span {:style {:font-weight 600 :font-size 13}} "History"]
         [:span {:style {:font-size 12}} "▸"]]
        (let [gens        (->> history (map :tx-id) distinct sort)
              attrs       (->> history (map :attribute) distinct sort)
              changed-set (into #{} (map (juxt :attribute :tx-id)) history)
              eval-tx-ids (into #{} (map :tx-id) evaluations)]
          [:div {:style {:flex "1 1 auto" :display "flex" :flex-direction "column"
                         :min-height 0}}
           [:div {:style {:display "flex" :align-items "center" :justify-content "space-between"
                          :padding "10px 14px" :border-bottom "1px solid #e2e8f0"}}
            [:span {:style {:font-weight 600}} "History"]
            [:button {:title "Close"
                      :on-click #(re-frame/dispatch [::events/set-history-panel-open false])
                      :style {:border "none" :background "none" :cursor "pointer"
                              :font-size 16 :line-height 1 :color "#64748b" :padding "0 2px"}}
             "×"]]
           [:div {:style {:padding "4px 14px" :font-size 11 :color "#94a3b8"}}
            "Click a generation to view its values; ● marks a recorded evaluation"]
           [:div {:style {:overflow "auto" :flex "1 1 auto"}}
            [:table {:style {:border-collapse "collapse" :font-family "monospace" :font-size 11
                             :white-space "nowrap"}}
             [:thead
              [:tr
               [:th {:style {:position "sticky" :left 0 :top 0 :z-index 2 :background "#fff"
                            :border-bottom "1px solid #e2e8f0"}}]
               (for [g gens]
                 ^{:key g}
                 [:th {:title    "Click to view this generation's values"
                       :on-click #(re-frame/dispatch [::events/select-generation g])
                       :style {:position "sticky" :top 0
                              :background (if (= g selected-gen) "#fef3c7" "#fff")
                              :padding "4px 6px"
                              :color (cond (= g selected-gen)        "#1e293b"
                                           (contains? eval-tx-ids g) "#4f46e5"
                                           :else                     "#94a3b8")
                              :font-weight (if (= g selected-gen) 700 400)
                              :cursor "pointer"
                              :border-bottom "1px solid #e2e8f0" :text-align "center"}}
                  (str g (when (contains? eval-tx-ids g) " ●"))])]]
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
                     [:td {:style {:text-align "center" :padding "4px 6px"
                                  :background (when (= g selected-gen) "#fffbeb")}}
                      (when (contains? changed-set [attr g])
                        [:span {:style {:display "inline-block" :width 7 :height 7
                                       :background "#475569" :border-radius 1}}])])]))]]]])))))

;; ── Start-a-process modal — posts the generic :observe command with a
;; caller-chosen process-id/graph-id/initial facts. Leaf inputs (the facts a
;; graph expects to be observed rather than computed) are derived from the
;; chosen graph's :nodes shape, so this isn't hard-coded to billing-readiness.
(defn- new-process-modal []
  (let [{:keys [open? process-id graph-id facts error]} @(re-frame/subscribe [::subs/new-process-form])
        graphs @(re-frame/subscribe [::subs/graphs])
        leaves @(re-frame/subscribe [::subs/selected-graph-leaves])]
    (when open?
      [:div {:on-click #(when (= (.-target %) (.-currentTarget %))
                           (re-frame/dispatch [::events/close-new-process-form]))
             :style {:position "fixed" :inset 0 :background "rgba(15,23,42,0.4)"
                     :display "flex" :align-items "center" :justify-content "center"
                     :z-index 50}}
       [:div {:style {:background "#fff" :border-radius 8 :padding 20 :width 380
                      :font-family "sans-serif" :box-shadow "0 10px 30px rgba(0,0,0,0.2)"}}
        [:div {:style {:display "flex" :align-items "center" :justify-content "space-between"
                       :margin-bottom 12}}
         [:span {:style {:font-weight 700}} "Start a new process"]
         [:button {:on-click #(re-frame/dispatch [::events/close-new-process-form])
                   :style {:border "none" :background "none" :cursor "pointer" :font-size 16}}
          "×"]]
        (when error
          [:div {:style {:color "#b91c1c" :font-size 12 :margin-bottom 8}} (str error)])
        [:label {:style {:display "block" :font-size 12 :color "#64748b" :margin-bottom 2}}
         "Process id"]
        [:input {:value process-id
                 :placeholder "e.g. nk-readiness:apt-123:2026"
                 :style {:width "100%" :padding "6px 8px" :margin-bottom 10 :box-sizing "border-box"
                         :font-family "monospace" :font-size 12
                         :border "1px solid #cbd5e1" :border-radius 4}
                 :on-change #(re-frame/dispatch [::events/set-new-process-field
                                                  :process-id (.. % -target -value)])}]
        [:label {:style {:display "block" :font-size 12 :color "#64748b" :margin-bottom 2}}
         "Graph"]
        [:select {:value (some-> graph-id name)
                  :style {:width "100%" :padding "6px 8px" :margin-bottom 10
                          :border "1px solid #cbd5e1" :border-radius 4}
                  :on-change #(re-frame/dispatch [::events/set-new-process-field
                                                   :graph-id (keyword (.. % -target -value))])}
         (for [g graphs]
           ^{:key (:graph/id g)}
           [:option {:value (name (:graph/id g))} (name (:graph/id g))])]
        (when (seq leaves)
          [:div {:style {:margin-bottom 10}}
           [:span {:style {:display "block" :font-size 12 :color "#64748b" :margin-bottom 4}}
            "Initial facts"]
           (for [leaf leaves]
             ^{:key leaf}
             [:div {:style {:display "flex" :align-items "center" :gap 8 :margin-bottom 4}}
              (if (str/ends-with? (name leaf) "?")
                [:input {:type "checkbox"
                         :checked (boolean (get facts leaf))
                         :on-change #(re-frame/dispatch [::events/set-new-process-fact
                                                          leaf (.. % -target -checked)])}]
                [:input {:type "text" :value (get facts leaf "")
                         :style {:flex "1 1 auto" :padding "4px 6px" :box-sizing "border-box"
                                 :border "1px solid #cbd5e1" :border-radius 4 :font-size 12}
                         :on-change #(re-frame/dispatch [::events/set-new-process-fact
                                                          leaf (.. % -target -value)])}])
              [:span {:style {:font-size 12 :font-family "monospace"}} (name leaf)]])])
        [:button {:disabled (or (str/blank? process-id) (nil? graph-id))
                  :style {:width "100%" :padding "8px" :border-radius 4 :border "none"
                          :background "#4f46e5" :color "#fff" :font-weight 600 :cursor "pointer"}
                  :on-click #(re-frame/dispatch [::events/start-process])}
         "Start process"]]])))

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
    [:div {:style {:flex "0 0 280px" :border-right "1px solid #e2e8f0"
                   :background "#fff" :display "flex" :flex-direction "column"
                   :min-height 0}}
     [processes-panel]
     [generations-panel]]
    [:div {:ref (fn [el] (when el (reset! canvas-el el)))
           :on-mouse-down canvas-mouse-down
           :on-click      canvas-click
           :style {:flex "1 1 auto" :min-width 0 :overflow "auto" :background "#faf5ff"
                   :padding 20 :cursor "grab"}}
     [outbox-panel]
     [graphs-view]]
    [inspector-panel]]
   [new-process-modal]])

(defn root []
  (let [logged-in?     @(re-frame/subscribe [::subs/logged-in?])
        features-ready? @(re-frame/subscribe [::subs/features-loaded?])
        fire-enabled?  @(re-frame/subscribe [::subs/fire-enabled?])]
    (cond
      (not logged-in?) [login-view]
      (not features-ready?) [:div {:style {:text-align "center" :margin-top 80}} "Loading..."]
      (not fire-enabled?) [not-enabled-view]
      :else [console-view])))
