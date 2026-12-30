import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { apartmentPersonDays, formatYears, personPeriods, personRanges, propertyPersonDays, rangeOn, setPersonsFrom, tenantPersonDays, yearsWithOtherPersonDays } from "./personDays";
import { computeAptCostSyncUpdates, costAllocation, markPersonsEdit, outdatedPersonShares } from "./aptCostSync";

const change = (tenantId: string, from: string, count: number, year = Number(from.slice(0, 4))) =>
  ({ id: `${tenantId}-${from}`, "tenant-id": tenantId, "from-date": from, count, year });

// Five people on record, one from 01.01.2025, five again from 01.06.2026.
const tenant  = { id: "t1", "apartment-id": "a1", "start-date": "2020-03-01", "residents-count": 5 };
const changes = [change("t1", "2026-06-01", 5), change("t1", "2025-01-01", 1)];

describe("person-days of a tenant", () => {
  test("a change on 1 January counts for the whole year", () => {
    assert.equal(tenantPersonDays(tenant, 2025, changes), 365);
  });

  test("a change stays in force in later years until the next one", () => {
    assert.deepEqual(personPeriods(tenant, 2026, changes), [
      { from: "2026-01-01", to: "2026-05-31", count: 1, days: 151 },
      { from: "2026-06-01", to: "2026-12-31", count: 5, days: 214 },
    ]);
    assert.equal(tenantPersonDays(tenant, 2027, changes), 5 * 365);
  });

  test("years before the first change keep the number at move-in", () => {
    assert.equal(tenantPersonDays(tenant, 2024, changes), 5 * 366);
    assert.equal(tenantPersonDays(tenant, 2020, changes), 5 * 306);
  });

  test("the date decides, not the year that was open when it was entered", () => {
    assert.equal(tenantPersonDays(tenant, 2025, [change("t1", "2025-07-01", 2, 2024)]), 5 * 181 + 2 * 184);
  });

  test("a change on the day of moving in replaces the number on record", () => {
    const late = { ...tenant, "start-date": "2025-04-01", "end-date": "2025-04-30" };
    assert.equal(tenantPersonDays(late, 2025, [change("t1", "2025-04-01", 3)]), 90);
  });

  test("changes after moving out, of other tenants, and years without a lease do not count", () => {
    const gone = { ...tenant, "end-date": "2025-01-31" };
    assert.equal(tenantPersonDays(gone, 2025, [change("t1", "2025-03-01", 9), change("t2", "2025-01-01", 9)]), 5 * 31);
    assert.equal(tenantPersonDays(gone, 2026, changes), 0);
    assert.equal(tenantPersonDays({ id: "t3" }, 2025, []), 0);
  });
});

describe("setting the number of persons from a day on", () => {
  const state = { tenant, changes };
  const shown = (s: { tenant: any; changes: any[] }) => personRanges(s.tenant, s.changes).map(r => [r.from, r.to, r.count]);

  test("the periods of the lease, and the one in force", () => {
    assert.deepEqual(shown(state), [["2020-03-01", "2024-12-31", 5], ["2025-01-01", "2026-05-31", 1], ["2026-06-01", "", 5]]);
    const ranges = personRanges(tenant, changes);
    assert.deepEqual(["2019-01-01", "2025-06-01", "2026-06-01"].map(d => rangeOn(ranges, d).count), [5, 1, 5]);
  });

  test("a later day adds a period, up to the next change", () => {
    const after = setPersonsFrom(state, "2025-07-01", 2);
    assert.equal(after.fromDate, "2025-07-01");
    assert.deepEqual(shown(after).slice(1), [["2025-01-01", "2025-06-30", 1], ["2025-07-01", "2026-05-31", 2], ["2026-06-01", "", 5]]);
    assert.deepEqual(yearsWithOtherPersonDays(state, after, 2027), [2025, 2026]);
  });

  test("the day of an existing change corrects it", () => {
    const after = setPersonsFrom(state, "2025-01-01", 3);
    assert.equal(after.changes.length, 2);
    assert.deepEqual(shown(after)[1], ["2025-01-01", "2026-05-31", 3]);
  });

  test("the day of moving in, or none, corrects the first number", () => {
    for (const from of ["2020-03-01", "2019-01-01", null]) {
      const after = setPersonsFrom(state, from, 4);
      assert.equal(after.fromDate, null);
      assert.equal(after.tenant["residents-count"], 4);
      assert.deepEqual(yearsWithOtherPersonDays(state, after, 2026), [2020, 2021, 2022, 2023, 2024]);
    }
    const dated = { tenant, changes: [change("t1", "2020-03-01", 2)] };
    assert.deepEqual(shown(setPersonsFrom(dated, null, 4)), [["2020-03-01", "", 4]]);
  });

  test("after moving out nothing counts any more", () => {
    const gone = { ...tenant, "end-date": "2025-03-31" };
    const ranges = personRanges(gone, changes);
    assert.deepEqual(ranges.map(r => [r.to, r.afterEnd]), [["2024-12-31", false], ["2025-03-31", false], ["2025-03-31", true]]);
    assert.equal(rangeOn(ranges, "2026-12-01").count, 1);
  });

  test("years are shown shortened", () => assert.equal(formatYears([2026, 2020, 2021, 2022, 2024]), "2020–2022, 2024, 2026"));
});

const input = {
  properties: [{ id: "p1" }],
  apartments: [
    { id: "a1", "property-id": "p1", code: "EG" }, { id: "a2", "property-id": "p1", code: "OG" },
    { id: "a3", "property-id": "p1", code: "DG" }, { id: "b1", "property-id": "p2", code: "X" },
  ],
  tenants: [
    tenant,
    { id: "t2", "apartment-id": "a2", "residents-count": 2, "end-date": "2025-06-30" },
    { id: "t4", "apartment-id": "a2", "residents-count": 4, "start-date": "2025-07-01" },
    { id: "t5", "apartment-id": "b1", "residents-count": 7 },
  ],
  personsChanges: changes,
  expenseTypes: [{ key: "waste", "distribution-method": "person" }],
  allCosts: [{ id: "c", "property-id": "p1", line: "waste", year: 2025, value: 1000 }],
  allAptCosts: [
    { id: "e1", "apartment-id": "a1", "tenant-id": "t1", line: "waste", year: 2025, value: 616.55, verteiler: 2923, anteil: 1825, schluessel: "Anzahl Personen" },
    { id: "e2", "apartment-id": "a2", "tenant-id": "t2", line: "waste", year: 2025, value: 122.31, verteiler: 2923, anteil: 362, schluessel: "Anzahl Personen" },
  ] as any[],
};
const TOTAL = 365 + 2 * 181 + 4 * 184;

describe("person-days of the property", () => {
  test("the total adds up every apartment, vacant ones with none", () => {
    const sum = propertyPersonDays(input, "p1", 2025);
    assert.equal(sum.total, TOTAL);
    assert.deepEqual(sum.apartments.map(a => [a.code, a.personDays]), [["DG", 0], ["EG", 365], ["OG", 2 * 181 + 4 * 184]]);
    assert.equal(sum.average, TOTAL / 365);
    assert.equal(apartmentPersonDays("a2", input.tenants, 2025, changes), 2 * 181 + 4 * 184);
  });

  test("it is what a cost split by persons is divided by", () => {
    const { allocations } = costAllocation({ ...input, allAptCosts: input.allAptCosts.map(e => ({ ...e, schluessel: "MEA" })) })
      .plan({ propertyId: "p1", line: "waste", year: 2025, value: 1000, schluessel: "Anzahl Personen" });
    assert.deepEqual(allocations.map(a => [a.verteiler, a.anteil]), [[TOTAL, 365], [TOTAL, 362]]);
  });
});

describe("saved shares of a closed year", () => {
  test("are not changed silently, but reported with the right numbers", () => {
    assert.deepEqual(computeAptCostSyncUpdates(input), []);
    const { updates, codes } = outdatedPersonShares(input, "p1", 2025);
    assert.deepEqual(codes, ["EG", "OG"]);
    assert.deepEqual(updates.map(u => [u.id, u.verteiler, u.anteil, u.value]), [
      ["e1", TOTAL, 365, Math.round(100000 * 365 / TOTAL) / 100], ["e2", TOTAL, 362, Math.round(100000 * 362 / TOTAL) / 100],
    ]);
    const fixed = { ...input, allAptCosts: input.allAptCosts.map(e => ({ ...e, ...updates.find(u => u.id === e.id) })) };
    assert.deepEqual(outdatedPersonShares(fixed, "p1", 2025).updates, []);
  });

  test("a headcount with the same proportion is not outdated", () => {
    const two = { ...input, tenants: [{ ...tenant, "residents-count": 1 }, { id: "t2", "apartment-id": "a2", "residents-count": 3 }], personsChanges: [],
      allAptCosts: [{ ...input.allAptCosts[0], verteiler: 4, anteil: 1 }] };
    assert.deepEqual(outdatedPersonShares(two, "p1", 2025).codes, []);
  });

  test("skipped, special, other keys and other properties are left alone", () => {
    const [e1] = input.allAptCosts;
    const check = (over: any) => outdatedPersonShares({ ...input, ...over }, "p1", 2025).codes;
    assert.deepEqual(check({ allAptCosts: [{ ...e1, skip: true }, { ...e1, schluessel: "Wohnfläche" }, { ...e1, "apartment-id": "b1" }] }), []);
    assert.deepEqual(check({ allAptCosts: [e1], apartments: input.apartments.map(a => ({ ...a, special: true })) }), []);
  });
});

// Marks stay for the whole file, so this comes last.
describe("saved shares after the number of persons was changed", () => {
  const special = { id: "a9", "property-id": "p1", code: "S", special: true, "special-key": 20 };
  const more = {
    ...input,
    apartments: [...input.apartments, special],
    allAptCosts: [
      ...input.allAptCosts,
      { ...input.allAptCosts[0], id: "e-2024", year: 2024 },
      { ...input.allAptCosts[0], id: "e-area", schluessel: "Wohnfläche" },
      { ...input.allAptCosts[0], id: "e-special", "apartment-id": "a9", "tenant-id": null, verteiler: 100, anteil: 20 },
      { ...input.allAptCosts[0], id: "e-special-old", "apartment-id": "a9", "tenant-id": null, verteiler: 100, anteil: 15 },
      { ...input.allAptCosts[0], id: "e-other", "apartment-id": "b1", "tenant-id": "t5" },
    ],
  };

  test("every apartment of the property follows, in the years affected only", () => {
    assert.deepEqual(computeAptCostSyncUpdates(more), []);
    const before = { tenant, changes: input.personsChanges };
    const after  = setPersonsFrom(before, "2025-07-01", 3);
    markPersonsEdit("a1", yearsWithOtherPersonDays(before, after));
    const total   = 181 + 3 * 184 + 2 * 181 + 4 * 184;
    const updates = computeAptCostSyncUpdates({ ...more, personsChanges: after.changes });
    assert.deepEqual(updates.map(u => [u.id, u.verteiler, u.anteil, u.value, u.edited]), [
      ["e1", total, 181 + 3 * 184, Math.round(100000 * (181 + 3 * 184) / total) / 100, true],
      ["e2", total, 362, Math.round(100000 * 362 / total) / 100, true],
    ]);
  });
});
