(ns app.process-graph.interface
  (:require [app.process-graph.core :as core]))

(defn evaluate         [graph inputs]          (core/evaluate graph inputs))
(defn explain          [graph inputs]          (core/explain graph inputs))
(defn diff-evaluations [graph-a graph-b inputs] (core/diff-evaluations graph-a graph-b inputs))

(defn register!   [graph] (core/register! graph))
(defn graph-for    [id]    (core/graph-for id))
(defn all-graphs   []      (core/all-graphs))
(defn unregister!  [id]    (core/unregister! id))
