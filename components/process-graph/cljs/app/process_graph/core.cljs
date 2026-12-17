(ns app.process-graph.core
  "Pure graph-of-pure-functions evaluation engine — the 'FIRE' graph layer.

  A graph is {:graph/id kw :graph/version int
              :nodes {node-key {:in [other-node-or-input-key ...]
                                 :fn (fn [inputs-map] value)}}}.

  `inputs` supplies the leaf values the graph doesn't compute itself
  (external observations, e.g. property-id, or specific fact values pulled
  from storage). A node's :fn only ever sees the subset of values its :in
  declares, via (select-keys values in).")

(defn- resolve-node
  "Resolves node `k` into `values` (a plain map), recursively resolving its
  declared :in deps first. `visiting` guards against cycles within the
  current resolution path; already-resolved values are memoized in `values`
  and never recomputed."
  [nodes values visiting k]
  (cond
    (contains? values k)
    values

    (contains? visiting k)
    (throw (ex-info "Cycle detected while evaluating process graph"
                     {:node k :path (conj visiting k)}))

    :else
    (if-let [{:keys [in] node-fn :fn} (get nodes k)]
      (let [visiting' (conj visiting k)
            values'   (reduce (fn [acc dep] (resolve-node nodes acc visiting' dep))
                               values in)]
        (assoc values' k (node-fn (select-keys values' in))))
      ;; k is referenced by some node's :in but is neither a provided input
      ;; nor a defined node — leave it absent; downstream select-keys will
      ;; simply omit it (nil-safe by construction).
      values)))

(defn evaluate
  "Pure. Resolves every node in `graph`'s :nodes against `inputs`.

  Returns {:values  {node-key value, ...}   ; inputs merged with every node's output
           :effects [...]                    ; the :effects node's value, or []
           :acquire #{...}}                  ; the :acquire node's value, or #{}
  A graph defines :effects/:acquire nodes by convention only when it needs
  them — their absence just means \"no effects\" / \"nothing outstanding\"."
  [{:keys [nodes]} inputs]
  (let [values (reduce (fn [acc k] (resolve-node nodes acc #{} k)) inputs (keys nodes))]
    {:values  values
     :effects (get values :effects [])
     :acquire (get values :acquire #{})}))

(defn explain
  "Alias for `evaluate` — every node's value is already retained in :values,
  so the full evaluation result *is* the explanation of how it was reached."
  [graph inputs]
  (evaluate graph inputs))

(defn diff-evaluations
  "Pure shadow-mode comparison: evaluate `graph-a` and `graph-b` against the
  same `inputs` and report where their value maps disagree. Used to validate
  a new graph version against historical inputs before switching callers
  over to it."
  [graph-a graph-b inputs]
  (let [a (:values (evaluate graph-a inputs))
        b (:values (evaluate graph-b inputs))
        all-keys (into (set (keys a)) (keys b))
        diffs (into {}
                    (keep (fn [k]
                            (let [va (get a k) vb (get b k)]
                              (when (not= va vb) [k {:a va :b vb}]))))
                    all-keys)]
    {:same? (empty? diffs) :diffs diffs}))

;; ---------------------------------------------------------------------------
;; Registry — which graph a :graph/id resolves to. Atom-backed (mirrors
;; app.storage.interface's module-level `impl` atom pattern) since there's no
;; Integrant/JVM config layer to lean on in this CLJS-only runtime.
;; ---------------------------------------------------------------------------

(defonce ^:private registry (atom {}))

(defn register!
  "Registers (or replaces) a graph under its :graph/id. Returns the graph."
  [{:graph/keys [id] :as graph}]
  (swap! registry assoc id graph)
  graph)

(defn graph-for [id]
  (get @registry id))

(defn all-graphs []
  (vals @registry))

(defn unregister! [id]
  (swap! registry dissoc id))
