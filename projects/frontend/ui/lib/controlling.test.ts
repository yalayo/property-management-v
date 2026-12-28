import { test } from "node:test";
import assert from "node:assert/strict";
import { orgMonthlyOverview, propertyMonthlyOverview, type ControllingData } from "./controlling";

const base: ControllingData = {
  properties: [{ id: "p1", name: "Holunderweg 4" }, { id: "p2", name: "Birkenallee 2" }],
  apartments: [{ id: "a1", "property-id": "p1" }, { id: "a2", "property-id": "p2" }],
  rentPayments: [
    { "apartment-id": "a1", year: 2026, month: 11, kaltmiete: 900, "nebenkosten-warm": 150 },
    { "apartment-id": "a1", year: 2026, month: 10, kaltmiete: 900, "nebenkosten-warm": 150 },
    { "apartment-id": "a2", year: 2026, month: 11, kaltmiete: 700, "nebenkosten-warm": 100 },
  ],
  costs: [], aptCosts: [], recurringExpenses: [], cashflowEntries: [],
  expenseTypes: [{ key: "heating", "distribution-method": "living-area" }, { key: "water", "distribution-method": "consumed" }],
};
const p1 = base.properties[0];
const heating = {
  costs: [{ "property-id": "p1", line: "heating", year: 2026, value: 1200 }],
  aptCosts: [{ "apartment-id": "a1", line: "heating", year: 2026, value: 0, verteiler: 1000, anteil: 50 }],
};
const expense = (e: any) => ({ "property-id": "p1", type: "expense", category: "heating-operating-costs", year: 2026, month: 11, ...e });

test("income comes from the month's rent, expenses from its entries", () => {
  const o = propertyMonthlyOverview({ ...base, cashflowEntries: [
    expense({ amount: 200 }), expense({ amount: 999, month: 10 }),
    expense({ type: "income", category: "other-income", amount: 30 }),
  ] }, p1, 2026, 11);
  assert.deepEqual(o.income, { "from-kaltmiete": 900, "from-nebenkosten": 150, "other-income": 30, total: 1080 });
  assert.deepEqual(o.expenses, { "heating-operating-costs": 200, total: 200 });
  assert.equal(o.surplus, 880);
});

test("rent marked as not paid does not count", () => {
  const rentPayments = [{ ...base.rentPayments[0], "not-paid": true }];
  assert.equal(propertyMonthlyOverview({ ...base, rentPayments }, p1, 2026, 11).income.total, 0);
});

test("a twelfth of the apartments' yearly cost share is an expense", () => {
  const o = propertyMonthlyOverview({ ...base, ...heating }, p1, 2026, 11);
  assert.equal(o.expenses["nebenkosten-share"], 5);
  assert.equal(o.surplus, 1045);
});

test("the share ignores skipped lines and entries of a single tenant", () => {
  const share = (entry: any) => propertyMonthlyOverview(
    { ...base, ...heating, aptCosts: [{ ...heating.aptCosts[0], ...entry }] }, p1, 2026, 11).expenses["nebenkosten-share"];
  assert.equal(share({ skip: true }), undefined);
  assert.equal(share({ "tenant-id": "t1" }), undefined);
});

test("a special apartment pays its own percentage, consumption its stored value", () => {
  const special = propertyMonthlyOverview(
    { ...base, ...heating, apartments: [{ id: "a1", "property-id": "p1", special: true, "special-key": 10 }] }, p1, 2026, 11);
  assert.equal(special.expenses["nebenkosten-share"], 10);
  const consumed = propertyMonthlyOverview({ ...base,
    costs: [{ "property-id": "p1", line: "water", year: 2026, value: 500 }],
    aptCosts: [{ "apartment-id": "a1", line: "water", year: 2026, value: 120 }] }, p1, 2026, 11);
  assert.equal(consumed.expenses["nebenkosten-share"], 10);
});

test("a recurring payment is reported once two full months are missing", () => {
  const issues = (month: number, active = true) => propertyMonthlyOverview({ ...base,
    recurringExpenses: [{ id: "r1", "property-id": "p1", label: "Stadtwerke München", category: "utility-provider-costs", active }],
    cashflowEntries: [expense({ month, "recurring-expense-id": "r1", amount: 95 })] }, p1, 2026, 11)["soll-ist-issues"];
  assert.deepEqual(issues(8), [{ "recurring-expense-id": "r1", label: "Stadtwerke München", category: "utility-provider-costs", "months-missing": 2 }]);
  assert.deepEqual(issues(9), []);
  assert.deepEqual(issues(8, false), []);
});

test("missing months are counted across the turn of the year, up to two years", () => {
  const missing = (entries: any[]) => propertyMonthlyOverview({ ...base,
    recurringExpenses: [{ id: "r1", "property-id": "p1", active: true }], cashflowEntries: entries }, p1, 2026, 2)["soll-ist-issues"][0]["months-missing"];
  assert.equal(missing([expense({ year: 2025, month: 11, "recurring-expense-id": "r1" })]), 2);
  assert.equal(missing([]), 24);
});

test("the organization overview adds up its properties", () => {
  const o = orgMonthlyOverview({ ...base, ...heating,
    cashflowEntries: [expense({ amount: 200 }), expense({ "property-id": "p2", month: 8, amount: 50, "recurring-expense-id": "r2" })],
    recurringExpenses: [{ id: "r2", "property-id": "p2", label: "Gebäudeversicherung", active: true }] }, 2026, 11);
  assert.equal(o["total-income"], 1850);
  assert.equal(o["total-expenses"], 205);
  assert.equal(o.surplus, 1645);
  assert.deepEqual(o["by-property"].map((p) => [p["property-name"], p.surplus]), [["Holunderweg 4", 845], ["Birkenallee 2", 800]]);
  assert.deepEqual(o["soll-ist-issues"].map((i) => [i["property-name"], i["months-missing"]]), [["Birkenallee 2", 2]]);
});
