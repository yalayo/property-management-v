(ns app.fire-engine.core
  (:require [app.process-graph.interface :as pg]))

(defn- persist-evaluation!
  "Writes the evaluations/outbox rows for one graph evaluation and resolves
  to the caller-facing result map."
  [storage process-id tx-id graph values effects]
  (.then ((:record-evaluation! storage)
          {:process-id    process-id
           :tx-id         tx-id
           :graph-id      (:graph/id graph)
           :graph-version (:graph/version graph)
           :node-values   values
           :effects       effects})
         (fn [_]
           {:tx-id tx-id :status :ok :values values :effects effects})))

(defn- evaluate-process
  "Pulls the process's current facts, evaluates its registered graph, and
  persists the result. Resolves to {:error :unknown-graph ...} if `graph-id`
  isn't registered."
  [storage graph-id process-id extra-inputs tx-id]
  (.then ((:pull storage) process-id '*)
         (fn [current-facts]
           (let [graph (pg/graph-for graph-id)]
             (if (nil? graph)
               (js/Promise.resolve {:error :unknown-graph :graph-id graph-id})
               (let [inputs (merge (dissoc current-facts :db/id) extra-inputs)
                     result (pg/evaluate graph inputs)]
                 (persist-evaluation! storage process-id tx-id graph
                                      (:values result) (:effects result))))))))

(defn observe!
  "`storage` is the raw storage impl map as passed through
  app.controller.core's handlers (e.g. (:transact! storage), (:pull storage))
  — NOT app.storage.interface's atom-backed free functions — so this composes
  correctly with with-audit-meta's wrapping of :transact!/:excise!.

  `observation`:
    :process-id   string  — required. Doubles as the entity-id the facts
                             below are written against (a 'process' is
                             modelled as an entity that accumulates
                             observation facts over its lifetime).
    :graph-id     keyword — required. Which registered process-graph
                             evaluates this process (see
                             app.process-graph.interface/register!).
    :facts        [datom...] — required. Same shape as storage/transact!'s
                             tx-data; typically [[:db/add process-id attr
                             val] ...] or a single map datom keyed by
                             :db/id process-id.
    :extra-inputs {...}   — optional. Non-persisted values merged into the
                             graph's inputs alongside the process's current
                             facts (e.g. :property-id).
    :tx-meta      {...}   — optional. Merged into the stamped tx-meta.

  Returns a Promise of either
    {:tx-id n :status :ok :values {...} :effects [...]}
  or
    {:error :unknown-graph :graph-id k}."
  [storage {:keys [process-id graph-id facts extra-inputs tx-meta]}]
  (let [tx-meta' (merge {:process/id process-id :graph/id (name graph-id)} tx-meta)]
    (.then ((:transact! storage) facts tx-meta')
           (fn [{:keys [tx-id]}]
             (evaluate-process storage graph-id process-id extra-inputs tx-id)))))

(defn diff-process-graphs!
  "Shadow-mode safety check (Phase 4): for each process-id in `process-ids`,
  pulls its current facts and evaluates them against both `graph-id-a` and
  `graph-id-b` (looked up from the process-graph registry — register a
  candidate new graph version under its own id, e.g. :billing-readiness-v2,
  without touching the id real traffic uses), diffing the results via
  app.process-graph.interface/diff-evaluations.

  Purely read-only — persists nothing. Meant to be run ad hoc (e.g. via the
  :admin-diff-process-graphs controller command) before cutting real traffic
  over to a new graph version. Evaluates against each process's *current*
  facts only, the same documented simplification observe! makes — no
  as-of/historical replay (D1/EAV has no captured-db-value abstraction to
  replay against, unlike Datahike).

  Resolves to {process-id {:same? bool :diffs {...}}, ...}, or
  {:error :unknown-graph :graph-id k} if either id isn't registered."
  [storage {:keys [process-ids graph-id-a graph-id-b extra-inputs]}]
  (let [graph-a (pg/graph-for graph-id-a)
        graph-b (pg/graph-for graph-id-b)]
    (if (or (nil? graph-a) (nil? graph-b))
      (js/Promise.resolve {:error :unknown-graph
                            :graph-id (if (nil? graph-a) graph-id-a graph-id-b)})
      (.then (js/Promise.all
              (into-array
               (map (fn [process-id]
                      (.then ((:pull storage) process-id '*)
                             (fn [current-facts]
                               (let [inputs (merge (dissoc current-facts :db/id) extra-inputs)]
                                 [process-id (pg/diff-evaluations graph-a graph-b inputs)]))))
                    process-ids)))
             (fn [pairs] (into {} pairs))))))
