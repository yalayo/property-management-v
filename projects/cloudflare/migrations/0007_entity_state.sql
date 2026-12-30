-- =============================================================================
-- The current state of every entity in one row.
--
-- D1 bills every row a query looks at. Rebuilding an entity from its facts
-- costs several rows per attribute, reading it here costs one. The facts stay
-- the source: app.storage.eav keeps `state` in step with them, and it can be
-- rebuilt from them at any time with the UPDATE below.
--
--   state    JSON object of the current facts: { "tenant/first-name": "Ada" }
--   org_key  "tenant/organization-id=<id>" for entities that belong to an
--            organization, so that one of its lists is a single index range
-- =============================================================================

ALTER TABLE props_entities ADD COLUMN state TEXT;
ALTER TABLE props_entities ADD COLUMN org_key TEXT;

-- Processes were written as facts only.
INSERT INTO props_entities (entity_id, entity_type, created_tx)
SELECT f.entity_id, 'unknown', MIN(f.tx_id)
FROM props_facts f
WHERE f.excised_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM props_entities e WHERE e.entity_id = f.entity_id)
GROUP BY f.entity_id;

UPDATE props_entities
SET state = (SELECT json_group_object(c.attribute, json(c.value))
             FROM props_current_facts c
             WHERE c.entity_id = props_entities.entity_id);

UPDATE props_entities
SET org_key = (SELECT j.key || '=' || j.value
               FROM json_each(props_entities.state) j
               WHERE j.key LIKE '%/organization-id' AND j.type = 'text');

-- Deleted, unless it was entered again under the same id.
UPDATE props_entities SET state = NULL        WHERE state = '{}' AND retracted_tx IS NOT NULL;
UPDATE props_entities SET retracted_tx = NULL WHERE state IS NOT NULL AND retracted_tx IS NOT NULL;

CREATE INDEX IF NOT EXISTS props_idx_entity_org
  ON props_entities (org_key, created_tx)
  WHERE retracted_tx IS NULL;

-- Whose transaction it was: for "what changed since" and the audit log, which
-- otherwise read the transactions of all organizations.
CREATE INDEX IF NOT EXISTS props_idx_tx_org
  ON props_transactions (CASE WHEN json_valid(tx_meta) THEN json_extract(tx_meta, '$.org-id') END);
CREATE INDEX IF NOT EXISTS props_idx_tx_everyone
  ON props_transactions (tx_id)
  WHERE CASE WHEN json_valid(tx_meta) THEN json_extract(tx_meta, '$.superadmin') END = 1;

-- No query uses it, but every fact written has to pay for it.
DROP INDEX IF EXISTS props_idx_aevt;
