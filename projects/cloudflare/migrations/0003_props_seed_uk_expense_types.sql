-- =============================================================================
-- Seed UK property-income expense types (HMRC property-expense categories)
-- =============================================================================
-- Mirrors HMRC's Property Income & Expenses categories used by the Income Tax
-- MTD API (see bases/worker/src/app/worker/hmrc.cljs). These are "system"
-- expense types tagged :expense-type/market "UK", so handle-get-expense-types!
-- shows them only to UK-market orgs. The existing German system expense types
-- are tagged :expense-type/market "DE" separately in
-- 0004_props_tag_de_expense_types_market.sql.
--
-- This is an INITIAL version only — add/edit further UK expense types via the
-- existing expense-type admin UI, not by editing this file.
--
-- Follows the idempotent pattern established in
-- 0001_props_seed_expense_types.sql / 0002_props_seed_survey_questions.sql,
-- but each type's 6 facts are split into two 3-term statements — D1's
-- compound-SELECT term limit is lower than 0001's comment assumed (5 terms
-- failed with "too many terms in compound SELECT"), so 3 is used here as a
-- safe margin.
-- =============================================================================

INSERT INTO props_transactions (tx_meta)
SELECT '{"seed":"uk-expense-types-v1"}'
WHERE NOT EXISTS (
  SELECT 1 FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'
);

-- ── Entities ─────────────────────────────────────────────────────────────────

INSERT OR IGNORE INTO props_entities (entity_id, entity_type, created_tx) VALUES
  ('sys-et-uk-letting-agent-fees',       'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-buildings-insurance',      'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-mortgage-interest',        'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-repairs-maintenance',      'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-legal-professional-fees',  'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-service-charge-ground-rent', 'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-travel-costs',             'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}')),
  ('sys-et-uk-other-allowable',          'expense-type', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'));

-- ── Facts ────────────────────────────────────────────────────────────────────
-- Two statements per type (3 facts each) to stay within D1's compound-SELECT
-- term limit.

-- letting-agent-fees → professionalFees
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-letting-agent-fees', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-letting-agent-fees' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-letting-agent-fees', 'expense-type/key', '"uk-letting-agent-fees"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-letting-agent-fees' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-letting-agent-fees', 'expense-type/name-en', '"Letting agent fees"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-letting-agent-fees' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-letting-agent-fees', 'expense-type/name-de', '"Vermietungsagentur-Gebühren (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-letting-agent-fees' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-letting-agent-fees', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-letting-agent-fees' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-letting-agent-fees', 'expense-type/hmrc-category', '"professionalFees"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-letting-agent-fees' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- buildings-insurance → premisesRunningCosts
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-buildings-insurance', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-buildings-insurance' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-buildings-insurance', 'expense-type/key', '"uk-buildings-insurance"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-buildings-insurance' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-buildings-insurance', 'expense-type/name-en', '"Buildings insurance"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-buildings-insurance' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-buildings-insurance', 'expense-type/name-de', '"Gebäudeversicherung (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-buildings-insurance' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-buildings-insurance', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-buildings-insurance' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-buildings-insurance', 'expense-type/hmrc-category', '"premisesRunningCosts"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-buildings-insurance' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- mortgage-interest → financialCosts
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-mortgage-interest', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-mortgage-interest' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-mortgage-interest', 'expense-type/key', '"uk-mortgage-interest"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-mortgage-interest' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-mortgage-interest', 'expense-type/name-en', '"Mortgage interest (residential finance costs)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-mortgage-interest' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-mortgage-interest', 'expense-type/name-de', '"Hypothekenzinsen (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-mortgage-interest' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-mortgage-interest', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-mortgage-interest' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-mortgage-interest', 'expense-type/hmrc-category', '"financialCosts"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-mortgage-interest' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- repairs-maintenance → repairsAndMaintenance
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-repairs-maintenance', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-repairs-maintenance' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-repairs-maintenance', 'expense-type/key', '"uk-repairs-maintenance"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-repairs-maintenance' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-repairs-maintenance', 'expense-type/name-en', '"Repairs and maintenance"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-repairs-maintenance' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-repairs-maintenance', 'expense-type/name-de', '"Reparaturen und Instandhaltung (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-repairs-maintenance' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-repairs-maintenance', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-repairs-maintenance' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-repairs-maintenance', 'expense-type/hmrc-category', '"repairsAndMaintenance"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-repairs-maintenance' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- legal-professional-fees → professionalFees
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-legal-professional-fees', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-legal-professional-fees' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-legal-professional-fees', 'expense-type/key', '"uk-legal-professional-fees"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-legal-professional-fees' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-legal-professional-fees', 'expense-type/name-en', '"Legal and professional fees"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-legal-professional-fees' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-legal-professional-fees', 'expense-type/name-de', '"Rechts- und Beratungskosten (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-legal-professional-fees' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-legal-professional-fees', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-legal-professional-fees' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-legal-professional-fees', 'expense-type/hmrc-category', '"professionalFees"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-legal-professional-fees' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- service-charge-ground-rent → premisesRunningCosts
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-service-charge-ground-rent', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-service-charge-ground-rent' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-service-charge-ground-rent', 'expense-type/key', '"uk-service-charge-ground-rent"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-service-charge-ground-rent' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-service-charge-ground-rent', 'expense-type/name-en', '"Service charge and ground rent (leasehold)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-service-charge-ground-rent' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-service-charge-ground-rent', 'expense-type/name-de', '"Nebenkosten und Erbpacht (UK, Leasehold)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-service-charge-ground-rent' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-service-charge-ground-rent', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-service-charge-ground-rent' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-service-charge-ground-rent', 'expense-type/hmrc-category', '"premisesRunningCosts"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-service-charge-ground-rent' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- travel-costs → travelCosts
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-travel-costs', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-travel-costs' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-travel-costs', 'expense-type/key', '"uk-travel-costs"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-travel-costs' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-travel-costs', 'expense-type/name-en', '"Travel costs"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-travel-costs' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-travel-costs', 'expense-type/name-de', '"Reisekosten (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-travel-costs' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-travel-costs', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-travel-costs' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-travel-costs', 'expense-type/hmrc-category', '"travelCosts"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-travel-costs' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);

-- other-allowable → other
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-other-allowable', 'expense-type/organization-id', '"system"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-other-allowable' AND attribute = 'expense-type/organization-id' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-other-allowable', 'expense-type/key', '"uk-other-allowable"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-other-allowable' AND attribute = 'expense-type/key' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-other-allowable', 'expense-type/name-en', '"Other allowable expenses"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-other-allowable' AND attribute = 'expense-type/name-en' AND excised_at IS NULL);
INSERT INTO props_facts (entity_id, attribute, value, tx_id, added)
SELECT 'sys-et-uk-other-allowable', 'expense-type/name-de', '"Sonstige abzugsfähige Kosten (UK)"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-other-allowable' AND attribute = 'expense-type/name-de' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-other-allowable', 'expense-type/market', '"UK"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-other-allowable' AND attribute = 'expense-type/market' AND excised_at IS NULL)
UNION ALL
SELECT 'sys-et-uk-other-allowable', 'expense-type/hmrc-category', '"other"', (SELECT MAX(tx_id) FROM props_transactions WHERE tx_meta = '{"seed":"uk-expense-types-v1"}'), 1
  WHERE NOT EXISTS (SELECT 1 FROM props_facts WHERE entity_id = 'sys-et-uk-other-allowable' AND attribute = 'expense-type/hmrc-category' AND excised_at IS NULL);
