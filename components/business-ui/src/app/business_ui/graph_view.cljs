(ns app.business-ui.graph-view
  "Renders a process-graph's shape as a Hydrant-style node/edge diagram:
  label above a pill-shaped box, a colored status bar on the box's inner
  right edge, dashed borders for raw/leaf observations, and curved (not
  straight) edges colored by what kind of node they come from — amber from a
  leaf/raw observation, slate from a computed node. Nodes are grouped into
  columns by dependency depth (leaves in column 0, each computed node one
  column past its deepest dependency).

  No canvas/graph-drawing library: this repo has no verified way to install
  and browser-test a new npm dependency in this environment. Nodes are
  absolute-positioned divs, edges an SVG bezier-path overlay sharing the
  same coordinate space — Hydrant itself (and titanoboa-gui, which it was
  modeled after visually) draws with a JS graph library; this reproduces the
  look with plain SVG/divs and a deterministic layered layout instead, so
  re-evaluating a process never reshuffles node positions underneath you.")

(def ^:private node-width 170)
(def ^:private node-height 40)
(def ^:private label-height 16)
(def ^:private label-gap 4)
(def ^:private box-y-offset (+ label-height label-gap))
(def ^:private col-gap 240)
(def ^:private row-gap (+ box-y-offset node-height 16))
(def ^:private top-pad 6)

(defn- leaf-keys [nodes]
  (let [node-keys (set (keys nodes))
        all-keys  (into node-keys (mapcat :in (vals nodes)))]
    (into #{} (remove node-keys) all-keys)))

(defn- depths
  "node-or-leaf-key -> int, leaves at 0, each node one past its deepest dep."
  [nodes]
  (let [leaves (leaf-keys nodes)]
    (loop [acc (zipmap leaves (repeat 0))
           pending (keys nodes)
           guard (* 4 (count nodes))]
      (if (or (empty? pending) (neg? guard))
        (merge (zipmap (keys nodes) (repeat 0)) acc)
        (let [[ready not-ready]
              (reduce (fn [[ready not-ready] k]
                        (let [in (:in (get nodes k))]
                          (if (every? #(contains? acc %) in)
                            [(assoc ready k (inc (apply max 0 (map acc in)))) not-ready]
                            [ready (conj not-ready k)])))
                      [{} []] pending)]
          (recur (merge acc ready) not-ready (dec guard)))))))

(defn- positions
  "node-or-leaf-key -> {:x :y :depth} — the top-left of the whole node cell
  (label + box), one column per dependency depth, stacked top to bottom."
  [{:keys [nodes]}]
  (let [depth    (depths nodes)
        leaves   (leaf-keys nodes)
        by-depth (->> (into leaves (keys nodes))
                      (group-by depth)
                      (sort-by key))]
    (into {}
          (mapcat (fn [[d ks]]
                    (map-indexed (fn [i k]
                                   [k {:x (* d col-gap) :y (+ top-pad (* i row-gap)) :depth d}])
                                 (sort ks))))
          by-depth)))

(defn- edges
  "[[from-key to-key] ...] — one per dependency edge declared by a node's :in."
  [{:keys [nodes]}]
  (for [[k {:keys [in]}] nodes
        dep in]
    [dep k]))

(defn- node-kind [special-key]
  (get {:effects "effect" :acquire "acquire"} special-key "node"))

(defn- short-value [v]
  (let [s (pr-str v)]
    (if (> (count s) 48) (str (subs s 0 45) "...") s)))

(defn- node-style
  "Visual treatment by role: a leaf (raw observation) is a dashed blue
  outline with no status bar — it isn't computed, so 'done/pending' doesn't
  apply to it the way it does to an inference node. :acquire (something this
  process still needs to go fetch) gets Hydrant's dashed pink/red look.
  Everything else is a solid pill with a status bar (green once it has a
  value, gray while still pending)."
  [{:keys [leaf? selected? kind has-value?]}]
  (cond
    (= kind "acquire") {:border-style "dashed" :border-color "#ec4899" :bg "#fff"    :status nil}
    (= kind "effect")  {:border-style "solid"  :border-color "#3b82f6" :bg "#eff6ff" :status (if has-value? "#22c55e" "#cbd5e1")}
    leaf?              {:border-style "dashed" :border-color "#60a5fa" :bg "#fff"    :status nil}
    selected?          {:border-style "solid"  :border-color "#2563eb" :bg "#eef2ff" :status (if has-value? "#22c55e" "#cbd5e1")}
    :else              {:border-style "solid"  :border-color "#cbd5e1" :bg "#f3f0fb" :status (if has-value? "#22c55e" "#cbd5e1")}))

(defn- node-box [{:keys [node-key pos leaf? value has-value? selected? on-select]}]
  (let [{:keys [border-style border-color bg status]}
        (node-style {:leaf? leaf? :selected? selected? :kind (node-kind node-key) :has-value? has-value?})]
    [:div {:style {:position "absolute" :left (:x pos) :top (:y pos) :width node-width}}
     [:div {:style {:font-size     11
                    :color         "#475569"
                    :margin-bottom label-gap
                    :text-align    "center"
                    :white-space   "nowrap"
                    :overflow      "hidden"
                    :text-overflow "ellipsis"}}
      (str node-key)]
     [:div {:data-fire-node "true"
            :on-click (when-not leaf? #(on-select node-key))
            :style {:position      "relative"
                    :height        node-height
                    :box-sizing    "border-box"
                    :border        (str "1.5px " border-style " " border-color)
                    :background    bg
                    :border-radius 10
                    :cursor        (when-not leaf? "pointer")
                    :box-shadow    (when selected? "0 0 0 3px rgba(37,99,235,.15)")
                    :overflow      "hidden"}}
      (when status
        [:div {:style {:position "absolute" :top 0 :right 0 :bottom 0 :width 6 :background status}}])
      (when has-value?
        [:div {:style {:padding     "5px 10px"
                       :font-family "monospace"
                       :font-size   11
                       :color       "#475569"
                       :word-break  "break-all"}}
         (short-value value)])]]))

(defn- right-anchor [pos]
  {:x (+ (:x pos) node-width) :y (+ (:y pos) box-y-offset (/ node-height 2))})

(defn- left-anchor [pos]
  {:x (:x pos) :y (+ (:y pos) box-y-offset (/ node-height 2))})

(defn- edge-path
  "Colored by whether the edge's SOURCE node already has a value, not by
  whether it's a leaf — amber means this input is still missing (the
  frontend/an observation hasn't supplied it yet), black means it's already
  provided, whether that source is a raw observation or a computed node."
  [source-has-value? pos-a pos-b]
  (when (and pos-a pos-b)
    (let [{x1 :x y1 :y} (right-anchor pos-a)
          {x2 :x y2 :y} (left-anchor pos-b)
          dx            (/ (- x2 x1) 2)
          color         (if source-has-value? "#1e293b" "#f59e0b")
          marker        (if source-has-value? "url(#fire-arrow-slate)" "url(#fire-arrow-amber)")]
      [:path {:d (str "M" x1 "," y1
                       " C" (+ x1 dx) "," y1
                       " " (- x2 dx) "," y2
                       " " x2 "," y2)
              :fill "none" :stroke color :strokeWidth 1.75 :markerEnd marker}])))

(defn graph-column-view
  "`graph` is one entry from :get-graph-definitions's :graphs — {:graph/id
  :graph/version :nodes {k {:in [...]}}}. `node-values` (optional) is the
  latest evaluation's :node-values map, used to annotate each box with its
  last-known value. `selected-node` + `on-select` wire up click-to-inspect."
  [{:keys [graph node-values selected-node on-select]}]
  (let [pos    (positions graph)
        leaves (leaf-keys (:nodes graph))
        edges* (edges graph)
        xs     (map :x (vals pos))
        ys     (map :y (vals pos))
        width  (+ (apply max 0 xs) node-width 4)
        height (+ (apply max 0 ys) box-y-offset node-height 8)]
    [:div
     [:div {:style {:font-weight 700 :margin-bottom 10}}
      (str (name (:graph/id graph)) " (v" (:graph/version graph) ")")]
     [:div {:style {:position "relative" :width width :height height}}
      [:svg {:width width :height height
             :style {:position "absolute" :top 0 :left 0 :pointer-events "none"}}
       [:defs
        [:marker {:id "fire-arrow-amber" :markerWidth 8 :markerHeight 8
                  :refX 7 :refY 4 :orient "auto"}
         [:path {:d "M0,0 L8,4 L0,8 Z" :fill "#f59e0b"}]]
        [:marker {:id "fire-arrow-slate" :markerWidth 8 :markerHeight 8
                  :refX 7 :refY 4 :orient "auto"}
         [:path {:d "M0,0 L8,4 L0,8 Z" :fill "#1e293b"}]]]
       (for [[a b] edges*]
         ^{:key (str a "->" b)}
         [edge-path (contains? node-values a) (get pos a) (get pos b)])]
      (for [[k p] pos]
        ^{:key k}
        [node-box {:node-key   k
                   :pos        p
                   :leaf?      (contains? leaves k)
                   :value      (get node-values k)
                   :has-value? (contains? node-values k)
                   :selected?  (= k selected-node)
                   :on-select  on-select}])]]))
