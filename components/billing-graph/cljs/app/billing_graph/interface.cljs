(ns app.billing-graph.interface
  "The FIRE pilot graph: Nebenkosten billing readiness. Wraps the *existing*
  app.letter.interface/check-readiness logic as an explicit process-graph
  instead of duplicating it, so behaviour stays provably identical to the
  pre-FIRE call sites (see components/letter/cljs/app/letter/billing.cljs).

  v2 pushes the has-tenant?/has-all-costs?/has-payments?/has-iban? booleans
  INTO the graph as computed nodes, each aggregating finer-grained leaf
  observations — v1 had the caller (app.controller.core/compute-nk-readiness-inputs!)
  pre-reduce those booleans before they ever reached the graph, which hid the
  actual reasoning (e.g. *which* cost lines are missing) from the FIRE
  console's visualizer; see FIRE.md's \"Why push aggregation into the graph\"
  for the full rationale and the versioning convention this bump follows.

  Leaf inputs expected now (raw observations, not computed by this graph):
    :active-tenant-count  int    — count of tenants active in the billing year
    :required-cost-lines  [str]  — cost-line keys the property defines for the year
    :present-cost-lines   [str]  — cost-line keys the apartment actually has entries for
    :payment-count        int    — count of rent-payment records for the year
    :iban                 str    — the property's IBAN, \"\" / nil if unset
    :property-id          string (optional — only needed to address the effect)

  Cost lines travel as plain string vectors, not keyword sets — a keyword
  used as a bare value inside a vector does not survive this app's
  storage/transact! JSON round trip as a keyword (only map *keys* get
  :keywordize-keys back), so the caller converts with (mapv name ...) up
  front and this graph treats them as strings throughout, the same
  deliberate choice app.worker.process/handle-effect! makes for :missing."
  (:require [clojure.string :as str]
            [app.process-graph.interface :as pg]
            [app.letter.interface :as letter]))

(def graph-id :billing-readiness)

(def graph
  {:graph/id      graph-id
   :graph/version 2
   :nodes
   {:has-tenant?
    {:in [:active-tenant-count]
     :fn (fn [{:keys [active-tenant-count]}] (pos? (or active-tenant-count 0)))}

    :has-all-costs?
    {:in [:required-cost-lines :present-cost-lines]
     :fn (fn [{:keys [required-cost-lines present-cost-lines]}]
           (let [required (set required-cost-lines)
                 present  (set present-cost-lines)]
             (boolean (and (seq required) (every? present required)))))}

    :has-payments?
    {:in [:payment-count]
     :fn (fn [{:keys [payment-count]}] (pos? (or payment-count 0)))}

    :has-iban?
    {:in [:iban]
     :fn (fn [{:keys [iban]}] (not (str/blank? iban)))}

    :readiness
    {:in [:has-tenant? :has-all-costs? :has-payments? :has-iban?]
     :fn (fn [inputs] (letter/check-readiness inputs))}

    ;; Fires on *every* evaluation, not only when ready? flips true — a
    ;; one-way "became ready" pulse would leave app.worker.process's
    ;; persisted apartment-level fact stuck at "ready" forever once a tenant
    ;; moves out or a cost line gets removed, since nothing would ever tell
    ;; it readiness regressed. Carrying the live :ready?/:missing here lets
    ;; that fact (and anything reading it, e.g. the Nebenkosten UI) always
    ;; reflect the process's *current* truth instead of its best-ever state.
    :effects
    {:in [:readiness :property-id]
     :fn (fn [{:keys [readiness property-id]}]
           [{:type "billing/readiness-changed" :property-id property-id
             :ready? (:ready? readiness) :missing (:missing readiness)}])}

    :acquire
    {:in [:readiness]
     :fn (fn [{:keys [readiness]}] (set (:missing readiness)))}}})

(defn register! [] (pg/register! graph))

(defn evaluate [inputs] (pg/evaluate graph inputs))
