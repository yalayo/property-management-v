(ns app.weg-graph.interface
  "FIRE process-graphs for the WEG-Verwaltung module (German condominium-
  association management) — see FIRE.md's WEG section for the legal rules
  these follow and the policy-as-facts/policy-as-graph-id levers.

  Two independent graphs live here, one process-id scheme each:

  `:weg-wirtschaftsplan-readiness` — one process per (property-id, year),
  process-id \"weg-wirtschaftsplan:<property-id>:<year>\". Tracks whether a
  WEG's annual budget (Wirtschaftsplan, §28 WEG) is in a state the
  administrator can act on: owners assigned with Miteigentumsanteile summing
  to the whole (§16 Abs. 1 WEG), a cost-allocation method chosen (§16 Abs. 2
  WEG — default Miteigentumsanteile, but a community can agree otherwise,
  modeled as a policy fact, not a new graph version), and the budget
  Beschluss passed. The reserve fund (Instandhaltungsrücklage, §19 Abs. 2
  Nr. 4 WEG) is tracked as an advisory signal only — it has no universal
  legal sizing formula, so it never blocks :ready?.

  `:weg-beschluss-ergebnis` — one process per Beschluss, process-id
  \"weg-beschluss:<beschluss-id>\". Resolves a single resolution's vote
  outcome by simple majority of votes cast (§25 Abs. 1 WEG, 2020 reform —
  abstentions excluded from the base). Deliberately has NO quorum node: the
  2020 reform (§25 Abs. 3 WEG) abolished the quorum requirement entirely, so
  a properly-invited Eigentümerversammlung is always beschlussfähig
  regardless of attendance. Do not add one back.

  Leaf inputs expected for :weg-wirtschaftsplan-readiness (raw observations):
    :owner-count              int    — owners currently assigned to the property's apartments
    :miteigentumsanteile-sum  num    — sum of apartment/miteigentumsanteile across the property (should total 1000)
    :cost-allocation-method   str    — \"\" / nil if not yet chosen (policy fact, §16 Abs. 2 WEG)
    :ruecklage-target-set?    bool   — whether the Wirtschaftsplan has set a reserve-fund target
    :ruecklage-balance        num    — accumulated Instandhaltungsrücklage balance
    :beschluss-status         str    — \"\" / \"entwurf\" / \"angenommen\" for this year's budget Beschluss
    :property-id              string (optional — only needed to address the effect)

  Leaf inputs expected for :weg-beschluss-ergebnis:
    :votes-for      num — count (Kopfprinzip) or Miteigentumsanteile-sum (Wertprinzip); caller picks the unit
    :votes-against  num — same unit as :votes-for
    :votes-abstain  num — same unit; excluded from the majority base per §25 Abs. 1 WEG
    :voting-method  str — \"kopfprinzip\" (default) | \"wertprinzip\" — informational only, doesn't change the node"
  (:require [clojure.string :as str]
            [app.process-graph.interface :as pg]))

(def wirtschaftsplan-graph-id :weg-wirtschaftsplan-readiness)
(def beschluss-graph-id       :weg-beschluss-ergebnis)

(def wirtschaftsplan-graph
  {:graph/id      wirtschaftsplan-graph-id
   :graph/version 1
   :nodes
   {:has-owners-assigned?
    {:in [:owner-count :miteigentumsanteile-sum]
     :fn (fn [{:keys [owner-count miteigentumsanteile-sum]}]
           (boolean (and (pos? (or owner-count 0))
                         (= 1000 (or miteigentumsanteile-sum 0)))))}

    :allocation-method-set?
    {:in [:cost-allocation-method]
     :fn (fn [{:keys [cost-allocation-method]}] (not (str/blank? cost-allocation-method)))}

    :beschluss-angenommen?
    {:in [:beschluss-status]
     :fn (fn [{:keys [beschluss-status]}] (= "angenommen" beschluss-status))}

    ;; Advisory only — §19 Abs. 2 Nr. 4 WEG mandates a reserve fund but sets
    ;; no universal sizing formula, so this never blocks :ready?, only
    ;; informs :missing.
    :ruecklage-on-track?
    {:in [:ruecklage-target-set? :ruecklage-balance]
     :fn (fn [{:keys [ruecklage-target-set? ruecklage-balance]}]
           (boolean (and ruecklage-target-set? (pos? (or ruecklage-balance 0)))))}

    :readiness
    {:in [:has-owners-assigned? :allocation-method-set? :beschluss-angenommen? :ruecklage-on-track?]
     :fn (fn [{:keys [has-owners-assigned? allocation-method-set? beschluss-angenommen? ruecklage-on-track?]}]
           {:ready?  (boolean (and has-owners-assigned? allocation-method-set? beschluss-angenommen?))
            :missing (cond-> #{}
                       (not has-owners-assigned?)   (conj :owners)
                       (not allocation-method-set?) (conj :allocation-method)
                       (not beschluss-angenommen?)  (conj :beschluss)
                       (not ruecklage-on-track?)     (conj :ruecklage))})}

    ;; Fires on every evaluation, not only when ready? flips true — same
    ;; "always carries current truth" reasoning as billing-graph's :effects.
    :effects
    {:in [:readiness :property-id]
     :fn (fn [{:keys [readiness property-id]}]
           [{:type "weg/wirtschaftsplan-readiness-changed" :property-id property-id
             :ready? (:ready? readiness) :missing (:missing readiness)}])}

    :acquire
    {:in [:readiness]
     :fn (fn [{:keys [readiness]}] (set (:missing readiness)))}}})

(def beschluss-graph
  {:graph/id      beschluss-graph-id
   :graph/version 1
   :nodes
   {;; No quorum node here — see this namespace's docstring. §25 Abs. 3 WEG
    ;; (2020 reform) abolished the quorum requirement; do not add one back.
    :majority-reached?
    {:in [:votes-for :votes-against]
     :fn (fn [{:keys [votes-for votes-against]}]
           (> (or votes-for 0) (or votes-against 0)))}

    :ergebnis
    {:in [:majority-reached?]
     :fn (fn [{:keys [majority-reached?]}]
           (if majority-reached? "angenommen" "abgelehnt"))}

    :effects
    {:in [:ergebnis]
     :fn (fn [{:keys [ergebnis]}]
           [{:type "weg/beschluss-ergebnis-changed" :status ergebnis}])}}})

(defn register! []
  (pg/register! wirtschaftsplan-graph)
  (pg/register! beschluss-graph))

(defn evaluate-wirtschaftsplan [inputs] (pg/evaluate wirtschaftsplan-graph inputs))
(defn evaluate-beschluss       [inputs] (pg/evaluate beschluss-graph inputs))
