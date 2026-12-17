(ns app.business-ui.graph-view
  "Renders a process-graph's shape as columns, grouped by dependency depth —
  leaf inputs (keys referenced in some node's :in but not themselves a node)
  in column 0, each computed node one column to the right of its deepest
  dependency. No canvas/graph-drawing library: this repo has no verified way
  to install and browser-test a new npm dependency in this environment, so
  dependencies are shown as a short text list under each node instead of
  drawn edges. Swap in @xyflow/react later if a real browser-render pass
  becomes possible — the node/edge data this produces is already its shape.")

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

(defn- columns [{:keys [nodes]}]
  (let [depth (depths nodes)
        leaves (leaf-keys nodes)
        by-depth (group-by depth (into leaves (keys nodes)))]
    (->> by-depth
         (sort-by key)
         (mapv (fn [[d ks]] {:depth d :keys (sort ks)})))))

(defn- node-kind [special-key]
  (get {:effects "effect" :acquire "acquire"} special-key "node"))

(defn- short-value [v]
  (let [s (pr-str v)]
    (if (> (count s) 48) (str (subs s 0 45) "...") s)))

(defn node-box [{:keys [node-key leaf? value has-value? selected? on-select]}]
  [:div {:on-click (when-not leaf? #(on-select node-key))
         :style {:border        (str "1px solid " (cond selected? "#2563eb"
                                                          (not has-value?) "#cbd5e1"
                                                          :else "#334155"))
                 :background    (cond selected? "#eff6ff"
                                       (= (node-kind node-key) "effect") "#eff6ff"
                                       (= (node-kind node-key) "acquire") "#fff7ed"
                                       :else "#fff")
                 :border-radius 6
                 :padding       "8px 10px"
                 :margin        "0 0 8px 0"
                 :min-width     150
                 :cursor        (when-not leaf? "pointer")
                 :font-family   "monospace"
                 :font-size     12}}
   [:div {:style {:font-weight 600 :color (if leaf? "#64748b" "#0f172a")}}
    (str (when leaf? "· ") node-key)]
   (when has-value?
     [:div {:style {:color "#475569" :margin-top 4 :word-break "break-all"}}
      (short-value value)])])

(defn graph-column-view
  "`graph` is one entry from :get-graph-definitions's :graphs — {:graph/id
  :graph/version :nodes {k {:in [...]}}}. `node-values` (optional) is the
  latest evaluation's :node-values map, used to annotate each box with its
  last-known value. `selected-node` + `on-select` wire up click-to-inspect."
  [{:keys [graph node-values selected-node on-select]}]
  (let [cols (columns graph)
        leaves (leaf-keys (:nodes graph))]
    [:div
     [:div {:style {:font-weight 700 :margin-bottom 10}}
      (str (name (:graph/id graph)) " (v" (:graph/version graph) ")")]
     [:div {:style {:display "flex" :gap 24 :align-items "flex-start"}}
      (for [{:keys [depth keys]} cols]
        ^{:key depth}
        [:div {:style {:display "flex" :flex-direction "column"}}
         (for [k keys]
           ^{:key k}
           [node-box {:node-key   k
                      :leaf?      (contains? leaves k)
                      :value      (get node-values k)
                      :has-value? (contains? node-values k)
                      :selected?  (= k selected-node)
                      :on-select  on-select}])])]]))
