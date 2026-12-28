# FIRE architecture

FIRE (observations → pure graph evaluation → effects) is this repo's pattern
for turning scattered, implicit business rules ("is this apartment ready to
bill?", "does this tenant still need a document?") into an explicit,
inspectable, replayable pipeline, instead of logic buried inline in command
handlers. It runs entirely on this repo's existing stack — Cloudflare Workers,
D1, ClojureScript, Durable Objects — no JVM, no Datahike, no Kafka. See
`components/storage` for the append-only EAV fact store every observation is
written into, and the `business-ui`/`backoffice` FIRE console for the
Hydrant-style visualizer that reads all of this back out.

The three moving parts, in order:

1. **Observation** — a fact (or several) about one *process* (an entity, keyed
   by a caller-chosen `process-id` string) gets written via
   `app.fire-engine.interface/observe!`, which wraps `storage/transact!`.
2. **Graph evaluation** — the process's registered **process-graph** (a pure,
   declarative dependency graph of named nodes) is re-evaluated against the
   process's current facts. Every node's resulting value is retained, which
   *is* the explanation of how the graph reached its answer — no separate
   "explain" pass is needed.
3. **Effects** — the graph's `:effects` node (if it has one) returns a vector
   of effect maps, persisted to an outbox table and drained by a per-process
   Durable Object (`ProcessDurableObject`, `bases/worker/src/app/worker/process.cljs`),
   whose `defmulti handle-effect!` performs the actual side effect (e.g.
   writing a derived fact back onto a real apartment entity).

## The pilot: `components/billing-graph`

`:billing-readiness` (`components/billing-graph/cljs/app/billing_graph/interface.cljs`)
answers "is this apartment/year ready for a Nebenkosten bill?" It's the
reference example for everything below — read it alongside this doc.

```
  (leaf facts, observed)                 (computed nodes)
  :active-tenant-count ──────────────▶ :has-tenant?   ──┐
  :required-cost-lines ─┐                                │
  :present-cost-lines  ─┴──────────▶ :has-all-costs? ──┤
  :payment-count ─────────────────▶ :has-payments?  ──┼─▶ :readiness ──▶ :effects
  :iban ──────────────────────────▶ :has-iban?      ──┘                  :acquire
  :property-id (extra-input, not a fact) ───────────────────────────────▶ :effects
```

### Node kinds, by convention

- **Leaf nodes** — any key referenced in some node's `:in` that is *not*
  itself a key in `:nodes`. These are the graph's actual inputs: raw
  observations the caller supplies as facts (or as `extra-inputs`, for values
  that shouldn't be persisted — see `:property-id` above). The business-ui
  graph view draws these with a dashed border.
- **Computed/aggregation nodes** — ordinary nodes whose `:fn` derives a value
  from other nodes (leaf or computed). `billing-graph`'s `:has-tenant?`,
  `:has-all-costs?`, `:has-payments?`, `:has-iban?` are this kind: each
  reduces one or more granular leaf facts down to a single boolean ("when
  everything this node depends on is satisfied, true; otherwise false").
  `app.process_graph.core/resolve-node` resolves these recursively and
  memoizes each node's value, so a chain of any depth works without extra
  wiring — you are not limited to one level of aggregation.
- **`:effects`** (optional, by convention) — returns a vector of effect maps
  (`{:type "..." ...}`). Billing-graph's always fires exactly one effect per
  evaluation, carrying the *current* `:ready?`/`:missing`, not just a one-way
  "became ready" pulse — see the comment on that node for why a FIRE process
  must be able to tell its effect handler about a *regression*, not only
  forward progress.
- **`:acquire`** (optional, by convention) — returns the set of things the
  process is still missing/waiting on. Surfaced in the business-ui visualizer
  as a dashed pink/red node.

### Why aggregation lives inside the graph, not the caller

Before this write-up, `app.controller.core/compute-nk-readiness-inputs!` used
to pre-reduce real domain data straight down to the four booleans
(`has-tenant?` etc.) and hand only those to the graph. That worked, but it
meant the FIRE console's visualizer — the whole point of making this
explicit — could only ever show "has-all-costs? = false", never *which* cost
line was missing or *how many* tenants were active. Pushing that reduction
into the graph itself as real nodes (fed by granular leaf facts:
`:required-cost-lines`, `:present-cost-lines`, `:active-tenant-count`,
`:payment-count`, `:iban`) means every intermediate step is now a named node
with its own retained value, inspectable in Portal and visible as its own box
in the graph view. **When you add a new graph, model the actual reasoning as
nodes — don't reduce to a final boolean/value before the facts reach the
graph.** If a caller already has a pre-reduced value and passes it directly
as if it were a leaf fact, that's fine too: `process-graph` lets an explicit
input override a same-named computed node (see "Overriding a computed node"
below) — useful for tests and for the business-ui "+ New process" form, but
production call sites should prefer feeding the graph real, granular facts.

### A storage gotcha that affects leaf fact design

`components/storage`'s fact writes (`transact!`, on *every* backend — D1 and
the in-memory one alike) round-trip every fact VALUE through a JSON
encode/decode cycle (`app.storage.core/encode-value`/`decode-value`). Map
*keys* get `:keywordize-keys` back on read; a **bare keyword used as a value
inside a vector does not** — `[:tenant]` comes back as `["tenant"]`, silently.
Any leaf fact or effect payload that carries a collection of keywords (cost
lines, missing requirements, etc.) should be converted to plain strings
*before* writing (`(mapv name ...)`), so the graph and its effect handlers
work with strings throughout rather than relying on an implicit round-trip
behavior that's easy to miss. See `billing-graph`'s and
`app.worker.process/handle-effect!`'s docstrings for the same note in context.

## Defining a new process-graph

1. **New component**, `components/<name>-graph/cljs/app/<name>_graph/interface.cljs`,
   `deps.edn` with a `{:local/root ...}` on `components/process-graph` (and
   whatever existing component holds the real logic you're wrapping, if any
   — `billing-graph` wraps `components/letter`'s `check-readiness` rather
   than duplicating it). Add it to `projects/cloudflare/deps.edn`'s `:deps`
   map and its `test` dir to the `:test` alias, per `TESTING.md`.
2. Define `graph-id` (a keyword) and `graph` — `{:graph/id :graph/version
   :nodes {...}}` — following the leaf/computed/`:effects`/`:acquire`
   conventions above. Keep `:fn`s pure: no storage calls, no side effects: a
   graph is evaluated and persisted via `app.fire-engine.interface/observe!`,
   which is the only place storage touches this.
3. `register!` — call `app.process-graph.interface/register!` with your
   graph, exactly like `billing-graph/register!`. Call it once at boot
   (`billing-graph/register!` is called from `components/controller/test/app/controller/fire_test.cljs`
   at namespace load, and would need an equivalent real-traffic call site —
   e.g. from wherever the worker initializes `components/controller` — before
   it can serve real `:observe` traffic).
4. **Unit-test the graph in isolation** (Layer 1, per `TESTING.md`): assert
   each aggregation node's boolean against the leaf facts that drive it, and
   that `:effects`/`:acquire` behave as the graph's contract promises (see
   `components/billing-graph/test/app/billing_graph/interface_test.cljs`).
5. **Wire a real trigger**, if this graph should run inline from ordinary
   domain writes (not only the manual `:observe` command) — follow
   `app.controller.core/observe-nk-readiness!`'s pattern: compute the
   graph's granular leaf facts from real entities, call
   `app.fire-engine.interface/observe!`, return the result (don't discard
   it!) so the caller can attach it to the command's own response under
   `:fire` — `app.worker.handler/command`'s generic
   `kick-fire-results!` branch is what tells the Durable Object to drain any
   resulting outbox row right away, instead of waiting on its retry-only
   alarm (which never performs a *first* drain on its own). Gate the trigger
   behind `fire-feature-guard` (or inline the same per-user flag check) so it
   doesn't start running for every user/org the moment it's deployed.
   If its process-ids name an entity (`nk-readiness:<apartment-id>:<year>`),
   add the prefix to `process-subjects` in `app.controller.core`: that is how
   the console knows which organization may see the process. Any other
   process-id belongs to whoever observed it first through `:observe`.
6. **Wire `:effects`**, if any, into `app.worker.process/handle-effect!` — add
   a new `defmethod` dispatching on the effect's `:type` string.

## Manually starting/testing a process

Two ways, both gated behind the per-user `fire-architecture` flag
(`fire-feature-guard` — grant it to an account via the superadmin-only
`:admin-set-user-feature` command, e.g. `{:user-id ... :feature-key
"fire-architecture" :enabled true}`):

- **The FIRE console** (`components/business-ui`, served by
  `projects/backoffice`) — sign in, click **"+ New process"**, pick a
  process-id, a registered graph, and fill in whatever leaf facts that
  graph's `:in` chain calls for (the form derives the leaf list from the
  graph definition itself via `app.business-ui.subs/selected-graph-leaves`,
  so it adapts automatically to any new graph you register — no business-ui
  code change needed to test a new graph). This posts the generic `:observe`
  command.
- **Directly**, via the `:observe` command: `{:command :observe :data
  {:process-id "..." :graph-id :your-graph :facts [[:db/add process-id attr
  val] ...] :extra-inputs {...}}}`. `facts` follows `storage/transact!`'s
  tx-data shape.

Once a process exists, the console's **History** panel shows every
generation (tx-id) that process has ever been transacted in, as columns —
click any column to reconstruct and inspect that generation's values (an
exact recorded evaluation's `:node-values` when one exists at that tx-id,
else an as-of reconstruction from the raw fact history), and the **Outbox**
panel shows every effect this process has ever queued, with its payload and
retry count, for debugging a stuck drain.

## Versioning: a deployed graph is immutable

This is the rule the rest of this section exists to justify, so read it even
if you skip the mechanics: **once a graph version has been evaluated against
any real process — in production, or any data you'd want to compare against
later — do not edit its nodes in place.** Register a new version instead
(bump `:graph/version`, or introduce an entirely new `:graph/id` for a bigger
redesign) and cut traffic over to it deliberately, the same way
`billing-graph` went from v1 (callers pre-reduced the four booleans) to v2
(the graph derives them itself from granular facts) rather than silently
changing what v1 meant.

Why this matters here specifically:

- **Every recorded evaluation is stamped with the graph version that produced
  it** (`evaluations.graph_version`, written by
  `app.fire-engine.core/persist-evaluation!`). If you mutate a graph's node
  logic in place, every evaluation ever recorded under that version/id
  silently stops meaning what it used to — there is no way to tell, from the
  stored row alone, which *actual* logic ran. Bumping the version (or the id)
  keeps history honest: a `:graph/version 1` evaluation is forever
  interpretable as "what v1's nodes, as they existed, computed."
- **Shadow-mode comparison needs two distinct, simultaneously-registered
  graphs to diff against the same real data** —
  `app.fire-engine.interface/diff-process-graphs!` (wired to the
  superadmin-only `:admin-diff-process-graphs` command) evaluates two
  registered graph-ids against a set of real `process-id`s' *current* facts
  and reports where their `:values` disagree. Register your candidate under
  its own id (e.g. `:billing-readiness-v2`, exactly as
  `components/fire-engine/test/app/fire_engine/core_test.cljs`'s
  `diff-process-graphs!-detects-agreement-and-mismatch` test does) *without
  touching the id real traffic still uses* — run the diff against a sample of
  real process-ids, confirm it agrees everywhere you expect it to and
  disagrees only where you intended a behavior change, and only then switch
  the real call site(s) (`observe-nk-readiness!`-style triggers, or whatever
  graph-id the console's "+ New process" form is pointed at) over to the new
  id/version.
- **There is no `db`-value / as-of abstraction to evaluate purely offline
  against** (unlike Datahike) — `observe!` and `diff-process-graphs!` both
  evaluate against a process's *current* pulled facts, not a captured
  snapshot. This is a deliberate, documented simplification for this D1/EAV
  stack, and it's one more reason not to mutate a live graph: there's no way
  to "replay history through the old version" after the fact if you've
  overwritten what the old version even was.
- In practice this means: **never edit `components/<name>-graph`'s node `:fn`
  bodies and ship that as a patch to the same `:graph/id`/`:graph/version`
  once it has run for real.** Instead:
  1. Copy the graph definition, give it a new `:graph/version` (same
     `:graph/id`, for a same-shape tweak) or a new `:graph/id` (for a
     leaf/shape change, like billing-graph's v1→v2 move), and register both
     under the process-graph registry.
  2. Run `diff-process-graphs!` against real/representative `process-id`s.
  3. Update the real trigger call site(s) to observe against the new
     id/version once you're satisfied.
  4. Only remove the old graph's registration (or just leave it registered —
     the registry has no cost to an unused entry) once nothing observes
     against it anymore.

This is exactly the "all immutable, changes created independently of the
currently deployed system" principle the FIRE talk this architecture is
based on describes — a graph in production is a fixed, versioned artifact;
evolving it means adding a new one and migrating traffic, never rewriting
history underneath already-recorded evaluations.

## Many processes, many rulesets — a worked example for WEG management

A recurring real need: run FIRE for a domain like German WEG management
(**W**ohnungseigentümergemeinschaft — a condominium owners' association),
where **every WEG is its own process instance**, and **different Hausverwalter
(the property-management organizations already modeled here as
`:db/type "organization"`) want different rules** for what "ready"/"done"
means for the same kind of process — one Hausverwalter allocates costs by
Miteigentumsanteile, another by Wohnfläche; one requires a signed Beschluss
(resolution) before closing a Wirtschaftsplan (annual budget), another
doesn't. **Nothing WEG-specific exists in this codebase yet** — no `weg`,
`beschluss`, or `eigentuemer` entity. The two FIRE levers below are how you'd
support that once those domain entities exist, kept separate on purpose:

- **Many *instances*** of the same process type (one per WEG, per year, per
  owner...) — a pure **naming/scoping** concern, not a graph concern at all.
- **Many *rulesets*** for the same process type, varying per
  organization/Hausverwalter (or even per WEG, if one Hausverwalter manages
  WEGs under different Teilungserklärungen) — a graph-design concern, with two
  distinct techniques depending on whether the variation is a *value* or a
  *structure*.

### 1. Many instances: scope the `process-id`, nothing else

`billing-graph`'s pilot already does this:
`nk-readiness:<apartment-id>:<year>` (`app.controller.core/nk-process-id`).
Each WEG, and each WEG's recurring processes, just needs the same discipline
— fold in every dimension that must stay independent:

```
weg-wirtschaftsplan:<org-id>:<weg-id>:<year>      ; this WEG's annual budget, this year
weg-beschluss:<org-id>:<weg-id>:<beschluss-id>     ; one owners'-meeting resolution's lifecycle
weg-ruecklage:<org-id>:<weg-id>:<year>             ; this year's Instandhaltungsrücklage target vs. actual
```

(A WEG itself maps naturally onto this app's existing `property` entity —
`:apartment/property-id` already models Sondereigentum units (WE1, WE2, ...)
under one building; a WEG-specific graph would pull from `property`/
`apartment` exactly like `compute-nk-readiness-inputs!` does today, plus
whatever new `weg`/`beschluss`/`eigentuemer` entities the real feature needs.)

Because `process-id` is caller-chosen and storage-backed per entity, this
scales to any number of independent WEGs/owners/years with **zero** extra
FIRE-level mechanism — `storage`'s EAV model already isolates one entity's
facts from another's. The only discipline required is: never reuse a
process-id across two logically different real-world processes, and always
include every dimension (org, WEG, year, ...) that must vary independently.

### 2. Many rulesets: policy-as-facts vs. policy-as-graph-id

Decide, per difference between Hausverwalter, which of these two it actually
is:

**(a) A *value* differs (a threshold, a method, a percentage) → keep one
graph, parameterize it with a policy fact.** Observe the org's (or WEG's)
choice once, as an ordinary leaf fact, and branch a node's `:fn` on it — this
needs no new graph version at all, because the graph's *structure* (which
nodes exist, what `:effects` it emits) hasn't changed, only a value flowing
through it has:

```clojure
;; e.g. an org or WEG once observes which Kostenverteilerschlüssel it uses —
;; a policy fact, not something recomputed every evaluation.
;; [:db/add weg-id :cost-allocation-method "miteigentumsanteile"]   ; or "wohnflaeche", "personenzahl"

:allocation-valid?
{:in [:cost-allocation-method :miteigentumsanteile-sum :wohnflaeche-sum]
 :fn (fn [{:keys [cost-allocation-method miteigentumsanteile-sum wohnflaeche-sum]}]
       (case cost-allocation-method
         "miteigentumsanteile" (pos? miteigentumsanteile-sum)
         "wohnflaeche"         (pos? wohnflaeche-sum)
         false))}
```

This is precisely why `billing-graph`'s leaf facts are granular counts/sets
rather than pre-reduced booleans (see above) — a granular fact is something a
policy-aware node can branch on; an already-collapsed boolean has thrown that
information away. Prefer this whenever you can: it's the cheapest lever, adds
no new graph to register or migrate traffic to, and every Hausverwalter's
evaluations stay comparable (same `:graph/id`/`:graph/version`, same node
shape) for cross-org debugging in the FIRE console.

**(b) The actual *logic/structure* differs (different nodes, a different
`:effects` shape, a genuinely different decision procedure, not just a
different threshold) → register a distinct graph.** E.g. one Hausverwalter's
Beschlussfähigkeit (quorum) rule is "simple majority of Miteigentumsanteile
present", another's is "per-item qualified majority with a fallback vote" —
that's not a parameter, it's different nodes entirely. Give each its own
`:graph/id` (not just a version bump of one shared id — these aren't
successive versions of the same ruleset, they're two rulesets that coexist
indefinitely):

```clojure
(def graph-id :weg-beschlussfaehigkeit-standard)   ; components/weg-graph
(def graph-id :weg-beschlussfaehigkeit-qualifiziert) ; a different component, or
                                                      ; a second graph def in the same one
```

**Which graph-id a given org/WEG actually observes against is itself a
lookup**, resolved at the trigger call site (the WEG-domain equivalent of
`observe-nk-readiness!`) — mirror the existing org-scoped `feature-override`
pattern (`components/controller/cljs/app/controller/features.cljs`) but
carrying a *value* (a graph-id) instead of a boolean:

```clojure
;; a new entity, alongside feature-override/feature-user-override:
{:db/type                      "process-ruleset-override"
 :process-ruleset-override/org-id      org-id   ; or :weg-id, if it varies per WEG, not per org
 :process-ruleset-override/process-type "weg-beschlussfaehigkeit"
 :process-ruleset-override/graph-id    "weg-beschlussfaehigkeit-qualifiziert"}
```

```clojure
(defn- graph-id-for [storage org-id process-type default-graph-id]
  (js-await [eids ((:q storage) {:where [['?e :process-ruleset-override/org-id org-id]
                                          ['?e :process-ruleset-override/process-type process-type]]})]
            (if-let [eid (first eids)]
              (js-await [ov ((:pull storage) eid '[*])] (keyword (:process-ruleset-override/graph-id ov)))
              default-graph-id)))
```

Same idea as `fire-feature-blocked?`/`feature-override`, just resolving to a
value rather than on/off — and it composes with everything already built:
`:get-graph-definitions` already reports every *registered* graph (so the
business-ui console can show all of them), `diff-process-graphs!` already
compares any two registered graph-ids against the same real process-ids (so
before moving an org from `-standard` to `-qualifiziert` you can check what
would actually change for their specific WEGs), and nothing about
`fire-feature-guard`/per-user gating changes — ruleset selection and feature
gating are orthogonal.

### Keep the two levers separate

Don't reach for (b) just because (a) feels like it requires "a graph that
checks a string" — that's exactly the point of (a), and every org sharing one
graph-id is what keeps the FIRE console's history/diff tooling meaningful
across organizations. Reach for (b) only when the real decision procedure
itself forks. And whichever lever you use, once *any* org has real
evaluations recorded against a given graph-id/version, the
[versioning rule above](#versioning-a-deployed-graph-is-immutable) still
applies to it exactly the same way: evolve by adding a new version/id and
migrating deliberately, never by editing the live one's nodes.

### Overriding a computed node (for tests and manual runs)

`app.process_graph.core/resolve-node` seeds its working values from the
caller's `inputs` map *before* resolving any node, and a node is only ever
computed if its key is **not already present** in that seeded map. This means
an explicit input for a key that happens to also be a computed node's name
silently takes precedence — the node's `:fn` is never called for it. This is
used deliberately in a few places: `components/fire-engine/test/app/fire_engine/core_test.cljs`
and parts of `components/controller/test/app/controller/fire_test.cljs` pass
`:has-tenant?`/`:has-all-costs?`/etc. directly as pre-reduced facts to test
the FIRE engine's plumbing (transact → evaluate → persist → outbox) without
needing to also exercise billing-graph's specific aggregation logic — that
logic has its own dedicated unit tests in `components/billing-graph/test`.
Keep this in mind when writing a new graph's tests: decide deliberately
whether a given test should supply granular leaf facts (to exercise your
aggregation nodes) or pre-reduced values (to bypass them and test something
else).
