-- =============================================================================
-- Tag the existing German system expense types (seeded in
-- 0001_props_seed_expense_types.sql) with :expense-type/market "DE"
-- =============================================================================
-- handle-get-expense-types! treats an untagged "system" expense type as
-- shown to every market — correct for a genuinely market-neutral type, but
-- these 16 are all German Nebenkosten categories (Grundsteuer, Trinkwasser,
-- etc.) that make no sense for a UK landlord. Without this tag they'd leak
-- into UK orgs' expense-type picker alongside the new UK set from
-- 0003_props_seed_uk_expense_types.sql. No new entities here, just one fact
-- added to each existing one — one INSERT per entity (not a UNION ALL list)
-- to stay clear of D1's compound-SELECT term limit.
-- =============================================================================

INSERT INTO props_transactions (tx_meta)
SELECT '{"seed":"tag-de-expense-types-v1"}'
WHERE NOT EXISTS (
  SELECT 1 FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'
);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-property-tax', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-property-tax' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-drinking-water', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-drinking-water' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-waste-water', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-waste-water' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-rain-water', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-rain-water' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-heating', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-heating' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-elevator-maintenance', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-elevator-maintenance' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-elevator-power', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-elevator-power' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-tuv-inspection', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-tuv-inspection' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-street-cleaning', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-street-cleaning' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-waste-collection', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-waste-collection' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-building-cleaning', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-building-cleaning' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-electricity', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-electricity' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-smoke-detector', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-smoke-detector' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-insurance', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-insurance' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-emergency-phone', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-emergency-phone' AND attribute = 'expense-type/market' AND excised_at IS NULL);

INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-emergency-service', 'expense-type/market', '"DE"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"tag-de-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-emergency-service' AND attribute = 'expense-type/market' AND excised_at IS NULL);
