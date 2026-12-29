import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveJournal } from "../../../../components/accounting-ui/tsx/accounting/engine";
import { costAllocation } from "./aptCostSync";
import { amountAs, bookingsOf, sharesLostWithout } from "./bookings";
import { costFor, costLinesUntil, countedCosts, propertyCostTotal } from "./costKey";
import { computeTenantYearNet } from "./nebenkostenCalc";
import { buildNkExplanation } from "./nebenkostenExplain";

const cost = (id: string, value: number, o: any = {}) => ({ id, "property-id": "p1", line: "water", year: 2025, value, name: "Wasser", ...o });

test("refunds lower the first expense; further expenses are not added", () => {
  const costs = [cost("r1", -100), cost("a", 1000, { "source-file": "a.pdf" }), cost("b", 500), cost("r2", -50.1)];
  assert.deepEqual(countedCosts(costs).map(c => [c.id, c.value, c.refunded]), [["a", 849.9, 150.1]]);
  assert.equal(costFor(costs, "water", 2025).value, 849.9);
  assert.equal(costFor([cost("a", 1000), cost("b", 500)], "water", 2025).value, 1000);
  // Another property, line or year is not touched
  const elsewhere = [cost("a", 1000), cost("x", -1, { "property-id": "p2" }), cost("y", -1, { line: "tax" }), cost("z", -1, { year: 2024 })];
  assert.deepEqual(countedCosts(elsewhere).map(c => c.value), [1000]);
});

test("a refund alone is not a cost", () => {
  const costs = [cost("old", 800, { year: 2024 }), cost("r", -100), cost("t", -5, { line: "tax" })];
  assert.equal(propertyCostTotal(costs, "water", 2025), 800);
  assert.deepEqual(costLinesUntil(costs, 2025), ["water"]);
  assert.equal(costFor(costs, "tax", 2025), null);
});

const apartments = [{ id: "a1", "property-id": "p1", code: "1", wohnflaeche: 60 }, { id: "a2", "property-id": "p1", code: "2", wohnflaeche: 140 }];
const tenant = { id: "t1", "first-name": "Ada", "last-name": "Baum", "apartment-id": "a1", "start-date": "2020-01-01" };
const shares = [{ id: "s1", "apartment-id": "a1", line: "water", year: 2025, value: 300, verteiler: 200, anteil: 60, schluessel: "Wohnfläche" }];
const net = (propertyCosts: any[]) => computeTenantYearNet({
  tenant, apartment: apartments[0], tenants: [tenant], year: 2025, propertyCosts, aptCosts: shares, rentPayments: [], lineMethod: () => "living-area" });

test("the tenant pays a share of what is left, also when more came back than was paid", () => {
  assert.equal(net([cost("a", 1000)]), 300);
  assert.equal(net([cost("a", 1000), cost("r", -100)]), 270);
  assert.equal(net([cost("a", 1000), cost("r", -1200)]), -60);
});

test("the explanation shows the deducted refund", () => {
  const { model } = buildNkExplanation({
    year: 2025, property: { id: "p1", name: "Seeweg" }, apartment: apartments[0], tenant, apartments, tenants: [tenant],
    propertyCosts: [cost("r", -100), cost("a", 1000, { "source-file": "a.pdf" })], aptCosts: shares, allAptCosts: shares, rentPayments: [],
    prior: [], settled: 0, lineKeys: ["water"], lineName: k => k, lineMethod: () => "living-area" });
  const [line] = model.lines;
  assert.deepEqual([line.total, line.refunded, line.receipt, line.share], [900, 100, "a.pdf", 270]);
});

test("the shares are saved for the total that results", () => {
  const plan = (allCosts: any[], value: number, id?: string) => costAllocation({
    properties: [{ id: "p1" }], apartments, tenants: [tenant], personsChanges: [], allAptCosts: shares, allCosts, expenseTypes: [],
  } as any).commandFields({ propertyId: "p1", line: "water", year: 2025, value }, id).allocations.map(a => a.value);
  assert.deepEqual(plan([cost("a", 1000)], -100), [270]);
  assert.deepEqual(plan([cost("a", 1000), cost("r", -100)], 1100, "a"), [300]);
  assert.deepEqual(plan([cost("a", 1000), cost("b", 100)], -100, "b"), [270]);
  assert.deepEqual(plan([], -100), []);
});

test("the bank entry decides whether an expense is a refund", () => {
  const [b, refund] = bookingsOf([], [cost("a", 80, { "source-file": "x" }), cost("r", -80, { "source-file": "x" })]);
  assert.deepEqual([amountAs("expense", b, 80), amountAs("expense", b, -80), amountAs("expense", b)], [-80, 80, 80]);
  assert.deepEqual([amountAs("miete", b, 80), amountAs("miete", b, -80), amountAs("miete", b), amountAs("miete", refund)], [80, -80, 80, 80]);
  const [rent] = bookingsOf([{ id: "m", value: 600, "source-file": "x", year: 2025, month: 1 }], []);
  assert.deepEqual([amountAs("expense", rent, 600), amountAs("miete", rent, 600)], [-600, 600]);
});

test("no shares are lost with a refund, but all with the last expense", () => {
  const [a, r] = bookingsOf([], [cost("a", 1000, { "source-file": "x" }), cost("r", -80, { "source-file": "x" })]);
  assert.equal(sharesLostWithout(r, apartments, shares, [a.entry, r.entry]), 0);
  assert.equal(sharesLostWithout(a, apartments, shares, [a.entry, r.entry]), 1);
});

test("in the ledger a refund goes from the expense account back to the bank", () => {
  const empty = new Proxy({} as any, { get: (o, k) => o[k] ?? (k === "onboarding" ? null : []) });
  empty.allCosts = [cost("a", 1000), cost("r", -100, { name: "Stadtwerke Gutschrift" })];
  assert.deepEqual(deriveJournal(empty, 2025).map(l => [l.debit, l.credit, l.amount]), [["6325", "1800", 1000], ["1800", "6325", 100]]);
});
