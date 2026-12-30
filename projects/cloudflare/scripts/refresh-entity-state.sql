-- Brings props_entities.state up to date with the facts of the last 1000
-- transactions (see migration 0007). Run after deploying: between the
-- migration and the new Worker going live, the old one still writes facts
-- without the state. Can be run at any time.
INSERT INTO props_entities (entity_id, entity_type, created_tx)
SELECT f.entity_id, 'unknown', MIN(f.tx_id)
FROM props_facts f
WHERE f.tx_id > (SELECT MAX(tx_id) - 1000 FROM props_transactions)
  AND f.excised_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM props_entities e WHERE e.entity_id = f.entity_id)
GROUP BY f.entity_id;

UPDATE props_entities
SET (state, org_key) = (
  SELECT json_group_object(c.attribute, json(c.value)),
         MAX(CASE WHEN c.attribute LIKE '%/organization-id' AND json_type(c.value) = 'text'
                  THEN c.attribute || '=' || (c.value ->> '$') END)
  FROM props_current_facts c
  WHERE c.entity_id = props_entities.entity_id)
WHERE entity_id IN (SELECT entity_id FROM props_facts
                    WHERE tx_id > (SELECT MAX(tx_id) - 1000 FROM props_transactions))
   OR (retracted_tx IS NOT NULL AND state IS NOT NULL);

UPDATE props_entities SET state = NULL        WHERE state = '{}' AND retracted_tx IS NOT NULL;
UPDATE props_entities SET retracted_tx = NULL WHERE state IS NOT NULL AND retracted_tx IS NOT NULL;
