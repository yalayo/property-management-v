-- =============================================================================
-- FIRE architecture: process-graph evaluation results + effect outbox.
-- See components/process-graph, components/fire-engine.
-- =============================================================================
-- process_id is caller-supplied and doubles as the entity_id the observation's
-- facts are written against in props_facts (fire-engine treats a "process" as
-- an entity accumulating observation facts over time, same table as everything
-- else — only evaluations/outbox are new tables).

CREATE TABLE IF NOT EXISTS props_evaluations (
  process_id    TEXT    NOT NULL,
  tx_id         INTEGER NOT NULL,
  graph_id      TEXT    NOT NULL,
  graph_version INTEGER NOT NULL,
  node_values   TEXT    NOT NULL,
  effects       TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (process_id, tx_id, graph_version)
);

CREATE TABLE IF NOT EXISTS props_outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_id       INTEGER NOT NULL,
  process_id  TEXT    NOT NULL,
  effect_type TEXT    NOT NULL,
  payload     TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'pending',
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS props_outbox_pending_by_process ON props_outbox (process_id, status);
