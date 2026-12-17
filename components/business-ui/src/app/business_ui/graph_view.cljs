(ns app.business-ui.graph-view
  "Renders a process-graph's shape as a titanoboa-gui-style node/edge
  diagram - boxes connected by actual lines, grouped into columns by
  dependency depth (leaf inputs in column 0, each computed node one column
  past its deepest dependency), rather than the earlier version's plain
  per-column list with no drawn edges.

  No canvas/graph-drawing library: this repo has no verified way to install
  and browser-test a new npm dependency in this environment. Nodes are
  absolute-positioned divs, edges an SVG line overlay sharing the same
  coordinate space - titanoboa-gui itself draws its graph with d3-force
  (a free-form, non-reproducible-per-run layout); this uses the same
  deterministic layered layout as before so re-evaluating a process never
  reshuffles node positions underneath you.")

(def ^:private node-width 170)
(def ^:private node-height 44)
(def ^:private col-gap 230)
(def ^:private row-gap 64)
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
  "node-or-leaf-key -> {:x :y :depth} — a plain layered layout: one column
  per dependency depth, nodes within a column stacked top to bottom."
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

(defn- node-colors [{:keys [leaf? selected? kind has-value?]}]
  (cond
    selected?          {:border "#2563eb" :bg "#eff6ff"}
    (= kind "acquire") {:border "#f59e0b" :bg "#fff7ed"}
    (= kind "effect")  {:border "#3b82f6" :bg "#eff6ff"}
    leaf?              {:border "#cbd5e1" :bg "#fff"}
    has-value?         {:border "#334155" :bg "#fff"}
    :else              {:border "#cbd5e1" :bg "#f8fafc"}))

(defn- node-box [{:keys [node-key pos leaf? value has-value? selected? on-select]}]
  (let [{:keys [border bg]} (node-colors {:leaf? leaf? :selected? selected?
                                           :kind (node-kind node-key) :has-value? has-value?})]
    [:div {:on-click (when-not leaf? #(on-select node-key))
           :style {:position      "absolute"
                   :left          (:x pos) :top (:y pos)
                   :width         node-width :min-height node-height
                   :box-sizing    "border-box"
                   :border        (str "1.5px solid " border)
                   :background    bg
                   :border-radius 8
                   :padding       "6px 10px"
                   :cursor        (when-not leaf? "pointer")
                   :font-family   "monospace"
                   :font-size     12
                   :box-shadow    (when selected? "0 0 0 3px rgba(37,99,235,.15)")}}
     [:div {:style {:font-weight 600 :color (if leaf? "#64748b" "#0f172a")}}
      (str (when leaf? "· ") node-key)]
     (when has-value?
       [:div {:style {:color "#475569" :margin-top 2 :word-break "break-all"}}
        (short-value value)])]))

(defn- edge-line [pos-a pos-b]
  (when (and pos-a pos-b)
    (let [x1 (+ (:x pos-a) node-width) y1 (+ (:y pos-a) (/ node-height 2))
          x2 (:x pos-b)                y2 (+ (:y pos-b) (/ node-height 2))]
      [:line {:x1 x1 :y1 y1 :x2 x2 :y2 y2
              :stroke "#cbd5e1" :strokeWidth 1.5
              :markerEnd "url(#fire-arrow)"}])))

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
        height (+ (apply max 0 ys) node-height top-pad)]
    [:div
     [:div {:style {:font-weight 700 :margin-bottom 10}}
      (str (name (:graph/id graph)) " (v" (:graph/version graph) ")")]
     [:div {:style {:position "relative" :width width :height height}}
      [:svg {:width width :height height
             :style {:position "absolute" :top 0 :left 0 :pointer-events "none"}}
       [:defs
        [:marker {:id "fire-arrow" :markerWidth 8 :markerHeight 8
                  :refX 7 :refY 4 :orient "auto"}
         [:path {:d "M0,0 L8,4 L0,8 Z" :fill "#cbd5e1"}]]]
       (for [[a b] edges*]
         ^{:key (str a "->" b)}
         [edge-line (get pos a) (get pos b)])]
      (for [[k p] pos]
        ^{:key k}
        [node-box {:node-key   k
                   :pos        p
                   :leaf?      (contains? leaves k)
                   :value      (get node-values k)
                   :has-value? (contains? node-values k)
                   :selected?  (= k selected-node)
                   :on-select  on-select}])]]))
