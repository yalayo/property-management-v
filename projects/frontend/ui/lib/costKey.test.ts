import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { computeAptCostSyncUpdates, costAllocation } from "./aptCostSync";
import { lineMethodFor, withCostMethods } from "./costKey";
import { computeTenantYearNet, resolveTenantLine } from "./nebenkostenCalc";
import { buildNkExplanation } from "./nebenkostenExplain";
import { propertyMonthlyOverview } from "./controlling";

const YEAR = 2025;

// a1: 60 m², 2 people, all year · a2: 40 m², 1 person, all year
// a3: 100 m², 3 people from 1 July (184 days)
const base = {
  properties: [{ id: "p1", "living-area-m2": 200 }, { id: "p2" }],
  apartments: [
    { id: "a1", "property-id": "p1", code: "EG", wohnflaeche: 60 },
    { id: "a2", "property-id": "p1", code: "OG", wohnflaeche: 40 },
    { id: "a3", "property-id": "p1", code: "DG", wohnflaeche: 100 },
    { id: "b1", "property-id": "p2", code: "EG", wohnflaeche: 60 },
  ],
  tenants: [
    { id: "t1", "apartment-id": "a1", "residents-count": 2 },
    { id: "t2", "apartment-id": "a2", "residents-count": 1 },
    { id: "t3", "apartment-id": "a3", "residents-count": 3, "start-date": "2025-07-01" },
  ],
  personsChanges: [],
  expenseTypes: [{ key: "tax", "distribution-method": "living-area" }, { key: "heating", "distribution-method": "consumed" }],
  allCosts: [
    { id: "c1", "property-id": "p1", line: "tax", year: YEAR, value: 1000 },
    { id: "c2", "property-id": "p2", line: "tax", year: YEAR, value: 500 },
    { id: "c3", "property-id": "p1", line: "heating", year: YEAR, value: 2000 },
  ] as any[],
  allAptCosts: [
    { id: "e1", "apartment-id": "a1", "tenant-id": "t1", line: "tax", year: YEAR, value: 300, verteiler: 200, anteil: 60, schluessel: "Wohnfläche" },
    { id: "e2", "apartment-id": "a2", "tenant-id": "t2", line: "tax", year: YEAR, value: 200, verteiler: 200, anteil: 40, schluessel: "Wohnfläche" },
    { id: "e3", "apartment-id": "a3", "tenant-id": "t3", line: "tax", year: YEAR, value: 252.05, verteiler: 200, anteil: 100, schluessel: "Wohnfläche" },
    { id: "f1", "apartment-id": "b1", "tenant-id": null, line: "tax", year: YEAR, value: 500, verteiler: 60, anteil: 60, schluessel: "Wohnfläche" },
  ] as any[],
};
type Data = typeof base;

const change = (over = {}) => ({ propertyId: "p1", line: "tax", year: YEAR, value: 1000, ...over });

/** The data as it is once the change is saved and loaded again. */
function applied(data: Data, c: any): Data {
  const { allocations, removed } = costAllocation(data).plan(c);
  return {
    ...data,
    allCosts: data.allCosts.map(x => x["property-id"] === c.propertyId && x.line === c.line && x.year === c.year
      ? { ...x, value: c.value, ...(c.schluessel ? { schluessel: c.schluessel } : {}) } : x),
    allAptCosts: data.allAptCosts.filter(e => !removed.includes(e.id)).map(e => ({ ...e, ...allocations.find(a => a.id === e.id) })),
  };
}

function share(data: Data, tenantId: string, line = "tax") {
  const tenant    = data.tenants.find(t => t.id === tenantId)!;
  const apartment = data.apartments.find(a => a.id === tenant["apartment-id"])!;
  return resolveTenantLine({
    key: line, tenant, apartment, tenants: data.tenants, year: YEAR,
    propertyCosts: data.allCosts.filter(c => c["property-id"] === apartment["property-id"]),
    aptCosts: data.allAptCosts.filter(e => e["apartment-id"] === apartment.id),
    method: data.expenseTypes.find(e => e.key === line)!["distribution-method"],
  });
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 0.006, `${actual} ≈ ${expected}`);
}
const shares = (data: Data) => ["t1", "t2", "t3"].map(t => share(data, t).share);
const stored = (data: Data) => ["e1", "e2", "e3"].map(id => data.allAptCosts.find(e => e.id === id)?.value);

describe("which key applies", () => {
  test("the expense type decides until a key is chosen on the cost", () => {
    assert.equal(lineMethodFor(base.allCosts, "tax", YEAR, "living-area"), "living-area");
    const costs = [{ line: "tax", year: 2024, value: 1, schluessel: "Wohneinheiten" }, { line: "tax", year: 2025, value: 1 }];
    assert.equal(lineMethodFor(costs, "tax", 2024, "living-area"), "units");
    assert.equal(lineMethodFor(costs, "tax", 2025, "living-area"), "living-area", "another year keeps its own");
    assert.equal(lineMethodFor(costs.slice(0, 1), "tax", 2026, "living-area"), "units", "carried over with the amount");
    assert.equal(withCostMethods(base.expenseTypes, costs, 2024)[0]["distribution-method"], "units");
    assert.equal(base.expenseTypes[0]["distribution-method"], "living-area");
  });

  test("a key picked in every apartment is the current one, also for the next year", () => {
    const units = { ...base, allAptCosts: base.allAptCosts.map(e => ({ ...e, schluessel: "Wohneinheiten" })) };
    assert.equal(costAllocation(base).currentKey("p1", "tax", YEAR), "Wohnfläche");
    assert.equal(costAllocation(units).currentKey("p1", "tax", YEAR), "Wohneinheiten");
    assert.equal(costAllocation(units).currentKey("p1", "tax", YEAR + 1), "Wohneinheiten");
    const mixed = { ...base, allAptCosts: [{ ...base.allAptCosts[0], schluessel: "MEA" }, ...base.allAptCosts.slice(1)] };
    assert.equal(costAllocation(mixed).currentKey("p1", "tax", YEAR), null);
    assert.equal(costAllocation(base).currentKey("p1", "heating", YEAR), "Verbraucht");
  });
});

describe("changing only the amount", () => {
  test("keeps every split and scales the shares, days included", () => {
    const after = applied(base, change({ value: 2000 }));
    [600, 400, 2000 * 100 / 200 * 184 / 365].forEach((v, i) => { near(shares(after)[i], v); near(stored(after)[i], v); });
    assert.ok(after.allAptCosts.every(e => e.schluessel === "Wohnfläche"));
  });

  test("does not touch another property's entries", () => {
    const { allocations } = costAllocation(base).plan(change({ value: 2000, schluessel: "Wohneinheiten" }));
    assert.deepEqual(allocations.map(a => a.id), ["e1", "e2", "e3"]);
  });

  test("the key that is already used is not a change", () => {
    assert.equal(costAllocation(base).plan(change({ schluessel: "Wohnfläche" })).recalculated, 0);
  });
});

describe("choosing another key", () => {
  test("apartments: everyone pays the same, for the days they lived there", () => {
    const after = applied(base, change({ schluessel: "Wohneinheiten" }));
    [1000 / 3, 1000 / 3, 1000 / 3 * 184 / 365].forEach((v, i) => { near(shares(after)[i], v); near(stored(after)[i], v); });
  });

  test("persons: person-days, without applying the days twice", () => {
    const after = applied(base, change({ schluessel: "Anzahl Personen" }));
    const total = 730 + 365 + 552;
    [730, 365, 552].forEach((d, i) => { near(shares(after)[i], 1000 * d / total); near(stored(after)[i], 1000 * d / total); });
    near(shares(after).reduce((s, x) => s + x, 0), 1000);
  });

  test("and back again gives the original shares", () => {
    const there = applied(base, change({ schluessel: "Anzahl Personen" }));
    const back  = applied(there, change({ schluessel: "Wohnfläche" }));
    shares(back).forEach((v, i) => near(v, shares(base)[i]));
  });

  test("statement, explanation, controlling and the automatic sync agree", () => {
    for (const schluessel of ["Wohneinheiten", "Anzahl Personen"]) {
      const after = applied(base, change({ schluessel }));
      const own   = (id: string) => after.allAptCosts.filter(e => e["apartment-id"] === id);
      const propertyCosts = after.allCosts.filter(c => c.id === "c1");
      const typeMethod = () => "living-area";
      const net = computeTenantYearNet({
        tenant: after.tenants[2], apartment: after.apartments[2], tenants: after.tenants, year: YEAR,
        propertyCosts, aptCosts: own("a3"), rentPayments: [], lineMethod: typeMethod,
      });
      near(net!, share(after, "t3").share);
      const { model, checks } = buildNkExplanation({
        year: YEAR, property: after.properties[0], apartment: after.apartments[2], tenant: after.tenants[2],
        apartments: after.apartments, tenants: after.tenants, propertyCosts, aptCosts: own("a3"), allAptCosts: after.allAptCosts,
        rentPayments: [], prior: [], settled: 0, lineKeys: ["tax"], lineName: k => k, lineMethod: typeMethod,
      });
      near(model.totalShare, net!);
      assert.equal(model.lines[0].basis, schluessel === "Wohneinheiten" ? "units" : "persons");
      assert.deepEqual(checks, []);
    }
    const now = new Date().getFullYear();
    const thisYear = (list: any[]) => list.map(x => ({ ...x, year: now }));
    const data = { ...base, tenants: base.tenants.slice(0, 2), allCosts: thisYear(base.allCosts), allAptCosts: thisYear(base.allAptCosts) } as Data;
    const c = change({ year: now, schluessel: "Wohneinheiten" });
    const synced = applied(data, c);
    assert.deepEqual(computeAptCostSyncUpdates(synced).filter(u => u.id.startsWith("e") && u.id !== "e3"), []);
  });

  test("controlling uses the chosen key for shared entries", () => {
    const sharedOnly = { ...base, allAptCosts: base.allAptCosts.map(e => ({ ...e, "tenant-id": null })) };
    const after = applied(sharedOnly, change({ schluessel: "Wohneinheiten" }));
    const overview = propertyMonthlyOverview({
      ...after, costs: after.allCosts.filter(c => c.line === "tax"), aptCosts: after.allAptCosts,
      rentPayments: [], recurringExpenses: [], cashflowEntries: [],
    }, after.properties[0], YEAR, 5);
    near(overview.expenses["nebenkosten-share"], 1000 / 12);
  });

  test("consumption removes the calculated shares, so they count as missing", () => {
    const after = applied(base, change({ schluessel: "Verbraucht" }));
    assert.deepEqual(after.allAptCosts.map(e => e.id), ["f1"]);
    assert.equal(share(after, "t1").entry, null);
    assert.equal(share(after, "t1").share, 0);
  });

  test("consumption entered by hand is only replaced when another key is chosen", () => {
    const heating = { ...base, allAptCosts: [
      { id: "h1", "apartment-id": "a1", "tenant-id": "t1", line: "heating", year: YEAR, value: 700, verteiler: null, anteil: null, schluessel: null },
      { id: "h2", "apartment-id": "a2", "tenant-id": "t2", line: "heating", year: YEAR, value: 400, verteiler: 1000, anteil: 200, schluessel: "Verbraucht" },
    ] as any[] };
    const plan = (over: any) => costAllocation(heating).plan(change({ line: "heating", value: 2000, ...over }));
    assert.deepEqual(plan({ value: 3000 }), {
      allocations: [{ id: "h2", value: 600, verteiler: 1000, anteil: 200 }],
      removed: [], recalculated: 0, fixed: 0, replacesReadings: false, missing: [],
    });
    const area = plan({ schluessel: "Wohnfläche" });
    assert.equal(area.replacesReadings, true);
    assert.deepEqual(area.allocations.map(a => a.value), [600, 400]);
  });

  test("a fixed amount and a skipped apartment stay as they are", () => {
    const data = { ...base, allAptCosts: [
      { ...base.allAptCosts[0], value: 99, verteiler: null, anteil: null, schluessel: null },
      { ...base.allAptCosts[1], skip: true },
    ] as any[] };
    const units = costAllocation(data).plan(change({ schluessel: "Wohneinheiten" }));
    assert.equal(units.fixed, 1);
    assert.deepEqual(units.allocations.map(a => a.id), ["e2"]);
    const consumed = costAllocation(data).plan(change({ schluessel: "Verbraucht" }));
    assert.deepEqual(consumed.removed, [], "the skip is not lost");
  });

  test("names the apartments whose data is missing, but not empty ones", () => {
    const noCount = { ...base, tenants: [{ ...base.tenants[0], "residents-count": undefined }, ...base.tenants.slice(1)] } as any;
    assert.deepEqual(costAllocation(noCount).plan(change({ schluessel: "Anzahl Personen" })).missing, ["EG"]);
    const empty = { ...base, tenants: base.tenants.slice(1),
      allAptCosts: [{ ...base.allAptCosts[0], "tenant-id": null }, ...base.allAptCosts.slice(1)] };
    const persons = change({ schluessel: "Anzahl Personen" });
    assert.deepEqual(costAllocation(empty).plan(persons).missing, []);
    const after = applied(empty, persons);
    assert.equal(after.allAptCosts[0].value, 0);
    near(applied(after, change({ schluessel: "Wohnfläche" })).allAptCosts[0].value, 300);
  });
});
