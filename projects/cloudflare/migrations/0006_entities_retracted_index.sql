-- Deletions since a given transaction are looked up on every freshness check
-- of the client's kept lists (see app.storage.eav/changes-since+).
CREATE INDEX IF NOT EXISTS props_idx_entity_retracted
  ON props_entities (retracted_tx)
  WHERE retracted_tx IS NOT NULL;
