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
