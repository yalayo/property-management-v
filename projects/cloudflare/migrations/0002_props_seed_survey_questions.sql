-- =============================================================================
-- Seed initial market-specific landing-page survey questions (DE + UK)
-- =============================================================================
-- A question with no :question/market is shown to every visitor regardless of
-- the market toggle (see handle-get-survey-questions! in controller/core.cljs);
-- these seed rows are tagged "DE" or "UK" so each market sees its own set.
-- This is an INITIAL version only — update/add/remove questions afterwards via
-- the super-admin panel (Survey questions section), not by editing this file.
--
-- Follows the exact idempotent pattern established in
-- 0001_props_seed_expense_types.sql: one tx_meta tag shared by the
-- transaction/entity/fact inserts, a WHERE NOT EXISTS guard on the
-- transaction insert (props_transactions has no UNIQUE constraint on
-- tx_meta), and INSERT OR IGNORE / WHERE NOT EXISTS on entities/facts so
-- re-running this migration is a no-op.
-- =============================================================================

INSERT INTO props_transactions (tx_meta)
SELECT '{"seed":"survey-questions-v1"}'
WHERE NOT EXISTS (
  SELECT 1 FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'
);

-- ── Entities ─────────────────────────────────────────────────────────────────

INSERT OR IGNORE INTO props_entities (entity_id, entity_type, created_tx) VALUES
  ('sys-sq-de-1', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-de-2', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-de-3', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-de-4', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-de-5', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-uk-1', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-uk-2', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-uk-3', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-uk-4', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}')),
  ('sys-sq-uk-5', 'survey-question', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'));

-- ── Facts ────────────────────────────────────────────────────────────────────
-- Values are JSON-encoded strings (double-quoted). One INSERT per question to
-- stay within D1's compound-SELECT term limit (3 facts each here).

-- DE 1
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-de-1', 'question/text', '"Verwalten Sie Ihre Nebenkostenabrechnung noch manuell in Excel oder auf Papier?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-1' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-1', 'question/order', '0', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-1' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-1', 'question/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-1' AND attribute = 'question/market' AND excised_at IS NULL);

-- DE 2
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-de-2', 'question/text', '"Verlieren Sie regelmäßig Zeit mit der Kommunikation mit Mietern per E-Mail, Fax oder Telefon?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-2' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-2', 'question/order', '1', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-2' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-2', 'question/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-2' AND attribute = 'question/market' AND excised_at IS NULL);

-- DE 3
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-de-3', 'question/text', '"Verwalten Sie eine oder mehrere Wohnungseigentümergemeinschaften (WEG)?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-3' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-3', 'question/order', '2', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-3' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-3', 'question/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-3' AND attribute = 'question/market' AND excised_at IS NULL);

-- DE 4
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-de-4', 'question/text', '"Haben Sie Schwierigkeiten, den Überblick über Zahlungseingänge und Mahnungen zu behalten?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-4' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-4', 'question/order', '3', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-4' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-4', 'question/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-4' AND attribute = 'question/market' AND excised_at IS NULL);

-- DE 5
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-de-5', 'question/text', '"Würden Sie eine Software nutzen, die Ihre Nebenkostenabrechnung automatisch erstellt?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-5' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-5', 'question/order', '4', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-5' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-de-5', 'question/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-de-5' AND attribute = 'question/market' AND excised_at IS NULL);

-- UK 1
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-uk-1', 'question/text', '"Are you preparing for HMRC''s Making Tax Digital for Income Tax requirements?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-1' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-1', 'question/order', '0', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-1' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-1', 'question/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-1' AND attribute = 'question/market' AND excised_at IS NULL);

-- UK 2
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-uk-2', 'question/text', '"Do you currently track rental income and expenses manually (spreadsheets or paper)?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-2' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-2', 'question/order', '1', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-2' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-2', 'question/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-2' AND attribute = 'question/market' AND excised_at IS NULL);

-- UK 3
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-uk-3', 'question/text', '"Do you manage service charges or ground rent for leasehold properties?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-3' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-3', 'question/order', '2', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-3' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-3', 'question/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-3' AND attribute = 'question/market' AND excised_at IS NULL);

-- UK 4
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-uk-4', 'question/text', '"Do you find it difficult to stay on top of rent arrears and reminders?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-4' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-4', 'question/order', '3', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-4' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-4', 'question/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-4' AND attribute = 'question/market' AND excised_at IS NULL);

-- UK 5
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-sq-uk-5', 'question/text', '"Would you use software that prepares your quarterly MTD updates automatically?"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-5' AND attribute = 'question/text' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-5', 'question/order', '4', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-5' AND attribute = 'question/order' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-sq-uk-5', 'question/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"survey-questions-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-sq-uk-5' AND attribute = 'question/market' AND excised_at IS NULL);
