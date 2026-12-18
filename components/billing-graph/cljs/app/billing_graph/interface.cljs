(ns app.billing-graph.interface
  "The FIRE pilot graph: Nebenkosten billing readiness. Wraps the *existing*
  app.letter.interface/check-readiness logic as an explicit process-graph
  instead of duplicating it, so behaviour stays provably identical to the
  pre-FIRE call sites (see components/letter/cljs/app/letter/billing.cljs).

  Inputs expected (leaf values, not computed by this graph):
    :has-tenant?    bool
    :has-all-costs? bool
    :has-payments?  bool
    :has-iban?      bool
    :property-id    string (optional — only needed to address the effect)"
  (:require [app.process-graph.interface :as pg]
            [app.letter.interface :as letter]))

(def graph-id :billing-readiness)

(def graph
  {:graph/id      graph-id
   :graph/version 1
   :nodes
   {:readiness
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
