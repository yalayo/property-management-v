# Polylith Clojure Monorepo

## Architecture
- Backend: Cloudflare Worker (bases/worker)
- Frontend: Cloudflare Pages (bases/web)
- Shared components in components/
- Projects in (projects/frontend, projects/cloudflare)

## Key Commands
- `cd projects/cloudflare && npm test` — run all backend tests (unit/integration/fugato; see TESTING.md)
- `clj -M:poly info` — show workspace status
- `clj -M:poly check` — validate architecture

## Testing
- See TESTING.md for the three test layers (unit, integration, system/fugato) and how to add tests for a new brick.

## FIRE architecture
- See FIRE.md before adding or changing a process-graph (observations → graph evaluation → effects): how to define a new graph, the leaf/computed/effects node conventions, and — important — the rule that a graph version already evaluated for real must never be edited in place; bump its version or register a new graph-id instead.

## Polylith Rules
- Components must never depend on bases
- Shared logic goes in components, not bases
- Each project composes its own deps