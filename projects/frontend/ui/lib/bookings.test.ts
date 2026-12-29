import { test } from "node:test";
import assert from "node:assert/strict";
import { alreadyThere, bookingsOf, matchBookings, sameAssignment, sharesLostWithout, splitFor, type Assignment } from "./bookings";
import { paymentsInMonth, prepaymentInMonth, recordedRentMonths, splitOfRent, tenantInMonth } from "./rentPayments";
import { computeTenantYearNet } from "./nebenkostenCalc";

const rent = (o: any) => ({ id: "r", "apartment-id": "a1", year: 2025, month: 10, value: 600, date: "2025-10-02", description: "Miete", "source-file": "okt.pdf", ...o });
const cost = (o: any) => ({ id: "c", "property-id": "p1", line: "water", year: 2025, value: 50, name: "Stadtwerke", "source-file": "okt.pdf", ...o });
const tx = (o: any) => ({ date: "2025-10-02", description: "Miete", amount: 600, year: 2025, month: 10, ...o });
const target = (o: any): Assignment => ({ category: "miete", aptId: "a1", propertyId: "", year: 2025, month: 10, expenseLine: "", ...o });

test("a month keeps all its payments, the rent first", () => {
  const all = [rent({ id: "nk", "payment-type": "nebenkosten" }), rent({ id: "b" }), rent({ id: "a", date: null }), rent({ id: "x", month: 9 }), rent({ id: "y", "apartment-id": "a2" })];
  assert.deepEqual(paymentsInMonth(all, 2025, 10, "a1").map(p => p.id), ["a", "b", "nk"]);
  assert.deepEqual([...recordedRentMonths(all, 2025, "a1")].sort(), [10, 9]);
  assert.equal(recordedRentMonths([rent({ "payment-type": "nebenkosten" })], 2025).size, 0);
});

test("the prepayment of a month does not depend on which payment comes first", () => {
  const bank = rent({ id: "bank" }), manual = rent({ id: "manual", kaltmiete: 500, "nebenkosten-warm": 100 });
  const tenant = { id: "t", "apartment-id": "a1", "start-date": "2025-10-01", "end-date": "2025-10-31" };
  for (const list of [[bank, manual], [manual, bank]]) {
    assert.equal(prepaymentInMonth(list, 2025, 10), 100);
    assert.equal(computeTenantYearNet({ tenant, apartment: { id: "a1" }, tenants: [tenant], year: 2025, propertyCosts: [{ line: "x", year: 2025, value: 0 }], aptCosts: [], rentPayments: list, lineMethod: () => "living-area" } as any), -100);
  }
  assert.equal(prepaymentInMonth([{ ...manual, "not-paid": true }], 2025, 10), 0);
});

test("equal payments on one day are matched one by one", () => {
  const txs = [tx({ description: "Miete A" }), tx({ description: "Miete B" }), tx({ description: "Miete B" })];
  const saved = bookingsOf([rent({ description: "Miete B" })], []);
  assert.deepEqual([...matchBookings(txs, saved, "okt.pdf").keys()], [1]);
  assert.equal(matchBookings(txs, saved, "nov.pdf").size, 0);
});

test("expenses are matched with and without a stored date", () => {
  const txs = [tx({ description: "Stadtwerke", amount: -50, date: "2025-09-01" }), tx({ description: "Stadtwerke", amount: -50 })];
  assert.deepEqual([...matchBookings(txs, bookingsOf([], [cost({ date: "2025-10-02" })]), "okt.pdf").keys()], [1]);
  assert.deepEqual([...matchBookings(txs, bookingsOf([], [cost({})]), "okt.pdf").keys()], [0]);
});

test("live fetches of the same bank recognise each other's bookings", () => {
  const saved = bookingsOf([rent({ "source-file": "fints:123:2025-01-01_2025-10-31" })], []);
  assert.equal(matchBookings([tx({})], saved, "fints:123:2025-06-01_2025-12-31").size, 1);
  assert.equal(matchBookings([tx({})], saved, "fints:999:2025-06-01_2025-12-31").size, 0);
});

test("what is already recorded at the new place", () => {
  const rents = [rent({ id: "r1" }), rent({ id: "r2", "payment-type": "nebenkosten" })];
  assert.deepEqual(alreadyThere(target({}), rents, []).map(p => p.id), ["r1"]);
  assert.equal(alreadyThere(target({}), rents, [], "r1").length, 0);
  assert.equal(alreadyThere(target({ aptId: "" }), rents, []).length, 0);
  assert.equal(alreadyThere(target({ category: "expense", propertyId: "p1", expenseLine: "water" }), [], [cost({})]).length, 1);
  assert.ok(sameAssignment(target({ expenseLine: "x" }), target({})));
  assert.ok(!sameAssignment(target({ month: 9 }), target({})));
});

test("shares are only lost with the last expense of a line and year", () => {
  const [b] = bookingsOf([], [cost({})]);
  const apartments = [{ id: "a1", "property-id": "p1" }, { id: "a2", "property-id": "p2" }];
  const shares = ["a1", "a1", "a2"].map(a => ({ "apartment-id": a, line: "water", year: 2025 }));
  assert.equal(sharesLostWithout(b, apartments, shares, [cost({})]), 1);
  assert.equal(sharesLostWithout(b, apartments, shares, [cost({}), cost({ id: "c2" })]), 0);
});

test("a rent is split like the tenant's contract, only when the amount matches", () => {
  const tenants = [
    { id: "old", "apartment-id": "a1", "start-date": "2020-01-01", "end-date": "2025-10-15", kaltmiete: 500, "nebenkosten-warm": 100 },
    { id: "new", "apartment-id": "a1", "start-date": "2025-10-16", kaltmiete: "700,50", "nebenkosten-warm": 99.5 }];
  const mieten = [{ "tenant-id": "old", year: 2024, kaltmiete: 450, "nebenkosten-warm": 90 }];
  assert.equal(tenantInMonth(tenants, "a1", 2025, 10).id, "old");
  assert.equal(tenantInMonth(tenants, "a1", 2019, 12), null);
  assert.deepEqual(splitOfRent(600, tenants, mieten, "a1", 2025, 10), { kaltmiete: 500, nebenkostenWarm: 100 });
  assert.deepEqual(splitOfRent(540, tenants, mieten, "a1", 2024, 3), { kaltmiete: 450, nebenkostenWarm: 90 });
  assert.deepEqual(splitOfRent(800, tenants, mieten, "a1", 2025, 11), { kaltmiete: 700.5, nebenkostenWarm: 99.5 });
  assert.equal(splitOfRent(599, tenants, mieten, "a1", 2025, 10), null);
  const [b] = bookingsOf([rent({ kaltmiete: 550, "nebenkosten-warm": 49 , value: 599 })], []);
  assert.deepEqual(splitFor(599, target({ month: 9 }), tenants, mieten, b), { kaltmiete: 550, nebenkostenWarm: 49 });
  assert.equal(splitFor(599, target({ aptId: "a2" }), tenants, mieten, b), null);
  assert.equal(splitFor(600, target({ category: "nebenkosten" }), tenants, mieten, b), null);
});
