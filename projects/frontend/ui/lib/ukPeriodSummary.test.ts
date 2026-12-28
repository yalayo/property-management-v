import { test } from "node:test";
import assert from "node:assert/strict";
import { ukPeriodSummary, type UkPeriodData } from "./ukPeriodSummary";

const base: UkPeriodData = {
  properties: [{ id: "p1" }],
  apartments: [{ id: "a1", code: "Flat 1" }],
  tenants: [],
  rentPayments: [],
  costs: [],
  expenseTypes: [{ key: "repairs", "hmrc-category": "repairsAndMaintenance" }, { key: "other" }],
  manualIncomes: [], manualExpenses: [],
  connection: { connected: true, nino: "AA000000A", "hmrc-business-id": "X1" },
};
const quarter = (data: Partial<UkPeriodData>) => ukPeriodSummary({ ...base, ...data }, "2026-04-06", "2026-07-05");
const keys = (data: Partial<UkPeriodData>) => quarter(data).readiness.issues.map((i) => i.key);

test("rent counts when the middle of its month lies in the period", () => {
  const rent = (month: number, extra = {}) => ({ "apartment-id": "a1", year: 2026, month, kaltmiete: 800, "nebenkosten-warm": 50, ...extra });
  const { income } = quarter({ rentPayments: [rent(3), rent(4), rent(6), rent(7), rent(5, { "not-paid": true })],
    manualIncomes: [{ "period-start": "2026-04-06", amount: 10 }, { "period-start": "2026-07-06", amount: 99 }] });
  assert.deepEqual(income, { rentsReceived: 1710, fromRentPayments: 1700, fromManualEntries: 10 });
});

test("yearly costs are spread over the tax year's days, manual ones added in full", () => {
  const { expenses } = quarter({
    costs: [{ line: "repairs", year: 2026, value: 365 }, { line: "other", year: 2026, value: 500 }, { line: "repairs", year: 2024, value: 500 }],
    manualExpenses: [{ "period-start": "2026-05-01", category: "repairsAndMaintenance", amount: 9 }],
  });
  assert.equal(expenses.repairsAndMaintenance, 100);
  assert.equal(expenses.fromPropertyCostsProrated, 91);
  assert.equal(expenses.fromManualEntries, 9);
});

test("a leap tax year has 366 days", () => {
  const s = ukPeriodSummary({ ...base, costs: [{ line: "repairs", year: 2024, value: 366 }] }, "2024-01-06", "2024-04-05");
  assert.equal(s.expenses.repairsAndMaintenance, 91);
});

test("months without rent are reported only while the tenant lived there", () => {
  const { issues } = quarter({
    tenants: [{ id: "t1", "apartment-id": "a1", "start-date": "2026-05-15" }],
    rentPayments: [{ "apartment-id": "a1", year: 2026, month: 6, kaltmiete: 800 }],
  }).readiness;
  assert.deepEqual(issues[0].details, [
    { "tenant-id": "t1", "apartment-id": "a1", "apartment-code": "Flat 1", year: 2026, month: 5 },
    { "tenant-id": "t1", "apartment-id": "a1", "apartment-code": "Flat 1", year: 2026, month: 7 },
  ]);
});

test("readiness names the first missing connection step", () => {
  assert.deepEqual(keys({ connection: { connected: false }, properties: [] }), ["not-connected", "no-properties", "no-activity"]);
  assert.deepEqual(keys({ connection: { connected: true } }), ["no-nino", "no-activity"]);
  assert.deepEqual(keys({ connection: { connected: true, nino: "A" } }), ["no-business-id", "no-activity"]);
  assert.equal(quarter({}).readiness.ready, true);
});

test("an open-ended lease (stored as an empty end date) still counts as lived in", () => {
  const { issues } = quarter({ tenants: [{ id: "t1", "apartment-id": "a1", "start-date": "2025-01-01", "end-date": "" }] }).readiness;
  assert.equal(issues.find((i) => i.key === "missing-rent-months")?.count, 4);
});
