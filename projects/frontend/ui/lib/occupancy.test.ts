import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { findByRef, leaseLength, occupancyOf, refId, rentOf, tenancyStatus } from "./occupancy.js";

const TODAY = "2026-12-28";
const tenant = (id: string, start?: string, end?: string, extra: any = {}) =>
  ({ id, "apartment-id": "a1", "first-name": id, "start-date": start, "end-date": end, ...extra });

describe("tenancyStatus", () => {
  test("an end date in the future is still active", () => {
    assert.equal(tenancyStatus(tenant("t", "2025-01-01", "2027-03-31"), TODAY), "active");
  });
  test("the last day of the lease still counts", () => {
    assert.equal(tenancyStatus(tenant("t", "2025-01-01", TODAY), TODAY), "active");
    assert.equal(tenancyStatus(tenant("t", "2025-01-01", "2026-12-27"), TODAY), "past");
  });
  test("a lease that has not started is upcoming", () => {
    assert.equal(tenancyStatus(tenant("t", "2027-01-01"), TODAY), "upcoming");
  });
  test("missing dates mean active", () => {
    assert.equal(tenancyStatus(tenant("t"), TODAY), "active");
  });
});

describe("occupancyOf", () => {
  const apt = { id: "a1", occupied: true };

  test("vacant apartment knows its last and its next tenant", () => {
    const tenants = [
      tenant("old", "2025-01-01", "2025-12-31"),
      tenant("last", "2026-06-01", "2026-06-30"),
      tenant("later", "2027-06-01"),
      tenant("next", "2027-02-01", "2027-05-31"),
    ];
    const { current, next, previous } = occupancyOf(apt, tenants, TODAY);
    assert.equal(current, null);
    assert.equal(previous.id, "last");
    assert.equal(next.id, "next");
  });
  test("ignores tenants of other apartments and tenants without one", () => {
    const others = [tenant("x", "2025-01-01", undefined, { "apartment-id": "a2" }), tenant("y", "2025-01-01", undefined, { "apartment-id": null })];
    assert.deepEqual(occupancyOf(apt, others, TODAY), { current: null, next: null, previous: null });
  });
  test("accepts a reference given as an entity", () => {
    assert.equal(occupancyOf(apt, [tenant("t", "2025-01-01", undefined, { "apartment-id": { id: "a1" } })], TODAY).current.id, "t");
  });
});

describe("references", () => {
  test("numbers and strings match, empty is nothing", () => {
    assert.equal(findByRef([{ id: 7, code: "G1" }], "7").code, "G1");
    assert.equal(findByRef([{ code: "no id" }], undefined), undefined);
    assert.equal(refId(""), null);
  });
});

describe("rentOf", () => {
  const mieten = [
    { "tenant-id": "t", year: 2025, kaltmiete: 620, "nebenkosten-warm": 260 },
    { "tenant-id": "t", year: 2026, kaltmiete: 650 },
  ];
  test("the rent set for the year wins, gaps fall back to the base rent", () => {
    const t = tenant("t", "2025-01-01", undefined, { kaltmiete: "600,50", "nebenkosten-warm": 250 });
    assert.deepEqual(rentOf(t, mieten, TODAY), { kalt: 650, nk: 250, total: 900 });
  });
  test("a past tenant shows the rent of the last lease year", () => {
    assert.equal(rentOf(tenant("t", "2025-01-01", "2025-12-31"), mieten, TODAY).total, 880);
  });
  test("no rent at all is zero", () => {
    assert.equal(rentOf(tenant("z"), [], TODAY).total, 0);
  });
});

describe("leaseLength", () => {
  test("a full calendar year is one year, not eleven months", () => {
    assert.deepEqual(leaseLength(tenant("t", "2025-01-01", "2025-12-31"), TODAY), { days: 365, years: 1, months: 0 });
  });
  test("one calendar month", () => {
    assert.deepEqual(leaseLength(tenant("t", "2026-06-01", "2026-06-30"), TODAY), { days: 30, years: 0, months: 1 });
  });
  test("an incomplete month is not counted", () => {
    assert.deepEqual(leaseLength(tenant("t", "2026-01-15", "2026-03-13"), TODAY), { days: 58, years: 0, months: 1 });
  });
  test("an open lease runs until today, an upcoming open one has no length", () => {
    assert.equal(leaseLength(tenant("t", "2026-12-01"), TODAY)?.days, 28);
    assert.equal(leaseLength(tenant("t", "2027-02-01"), TODAY), null);
  });
});
