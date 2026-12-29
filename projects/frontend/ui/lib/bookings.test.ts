import { test } from "node:test";
import assert from "node:assert/strict";
import { alreadyThere, apartmentOptions, bookingsOf, matchBookings, occupantsAt, ownSplit, sameAssignment, sharesLostWithout, type Assignment } from "./bookings";
import { checkRent, paymentsInMonth, prepaymentInMonth, recordedRentMonths } from "./rentPayments";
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

const people = [
  { id: "old", "first-name": "Jörg", "last-name": "Groß", "apartment-id": "a1", "start-date": "2020-01-01", "end-date": "2025-10-15", kaltmiete: 500, "nebenkosten-warm": 100 },
  { id: "new", "first-name": "Zoë", "last-name": "Müller", "apartment-id": "a1", "start-date": "2025-10-16", "end-date": "", kaltmiete: "700,50", "nebenkosten-warm": 99.5 },
  { id: "gone", "first-name": "Ada", "last-name": "Baum", "apartment-id": "a2", "start-date": "2020-01-01", "end-date": "2024-12-31", kaltmiete: 400 },
  { id: "free", "first-name": "Kim", "last-name": "Lang", "apartment-id": "a3", "start-date": "2020-01-01" }];
const mieten = [{ "tenant-id": "old", year: 2024, kaltmiete: 450, "nebenkosten-warm": 90 }];
const check = (value: number, month: number, o: any = {}) =>
  checkRent(value, people, mieten, o.paid ?? [], { apartmentId: o.apt ?? "a1", year: o.year ?? 2025, month });

test("an amount equal to the rent is divided like the contract of whoever lived there", () => {
  const divided = (c: any) => [c.status, c.tenant?.id, c.split.kaltmiete, c.split.nebenkostenWarm];
  assert.deepEqual(divided(check(600, 9)), ["match", "old", 500, 100]);
  assert.deepEqual(divided(check(540, 3, { year: 2024 })), ["match", "old", 450, 90]);
  assert.deepEqual(divided(check(800, 11)), ["match", "new", 700.5, 99.5]);
  // Both lived there in October: the one whose rent it is.
  assert.deepEqual(divided(check(600, 10)), ["match", "old", 500, 100]);
  assert.deepEqual(divided(check(800, 10)), ["match", "new", 700.5, 99.5]);
  assert.deepEqual(divided(check(-600, 9)), ["match", "old", -500, -100]);
});

test("any other amount has to be agreed to", () => {
  const less = check(550.55, 9);
  assert.deepEqual([less.status, less.rent?.total, less.split], ["differs", 600, { kaltmiete: 450.55, nebenkostenWarm: 100 }]);
  assert.deepEqual(check(60, 9).split, { kaltmiete: 0, nebenkostenWarm: 60 });
  assert.deepEqual([check(600.01, 9).status, check(599.99, 9).status], ["differs", "differs"]);
  assert.deepEqual([check(400, 5, { apt: "a2" }).status, check(400, 5, { apt: "a2" }).split.kaltmiete], ["no-tenant", 400]);
  assert.equal(check(400, 5, { apt: "a3" }).status, "no-rent");
});

test("a part payment is compared with what is still open", () => {
  const first = rent({ value: 400, kaltmiete: 300, "nebenkosten-warm": 100 });
  const second = check(200, 9, { paid: [first] });
  assert.deepEqual([second.status, second.paid, second.split], ["match", 400, { kaltmiete: 200, nebenkostenWarm: 0 }]);
  const twice = check(600, 9, { paid: [rent({ value: 600, kaltmiete: 500, "nebenkosten-warm": 100 })] });
  assert.deepEqual([twice.status, twice.open, twice.split.nebenkostenWarm], ["differs", 0, 0]);
  assert.equal(check(600, 9, { paid: [rent({ value: 0, "not-paid": true })] }).status, "match");
});

test("a saved division is kept while the payment stays with its apartment", () => {
  const [b] = bookingsOf([rent({ kaltmiete: 550, "nebenkosten-warm": 50 })], []);
  assert.deepEqual(ownSplit(b, target({ month: 9 })), { kaltmiete: 550, nebenkostenWarm: 50 });
  assert.equal(ownSplit(b, target({ aptId: "a2" })), null);
  assert.equal(ownSplit(bookingsOf([rent({})], [])[0], target({})), null);
});

test("apartments carry the names of whoever lived there at that time", () => {
  assert.deepEqual(occupantsAt(people, "a1", target({ month: 9 })), ["Jörg Groß"]);
  assert.deepEqual(occupantsAt(people, "a1", target({ month: 10 })), ["Jörg Groß", "Zoë Müller"]);
  assert.deepEqual(occupantsAt(people, "a1", target({ month: 11 })), ["Zoë Müller"]);
  assert.deepEqual(occupantsAt(people, "a1", target({ month: 1, category: "nebenkosten" })), ["Jörg Groß", "Zoë Müller"]);
});

test("the apartment search finds codes, tenants, former tenants and properties, and nothing else", () => {
  const context = {
    apartments: [{ id: "a1", code: "10", "property-id": "p1" }, { id: "a2", code: "9", "property-id": "p1" }, { id: "a3", code: "10", "property-id": "p2" }],
    tenants: people, properties: [{ id: "p1", name: "Seeweg" }, { id: "p2", name: "Am Hof" }],
  };
  const find = (query: string, month = 11) => apartmentOptions(context, target({ month }), query);
  const ids = (query: string) => find(query).map(o => o.id);
  assert.deepEqual(ids(""), ["a3", "a1", "a2"]);
  for (const q of ["Müller", "mueller", "MULLER", "zoe mü", "müller seeweg"]) assert.deepEqual(ids(q), ["a1"], q);
  assert.deepEqual(ids("10 hof"), ["a3"]);
  assert.deepEqual(ids("a1"), [], "internal ids are not searched");
  assert.deepEqual(ids("mlr"), [], "letters have to be next to each other");
  assert.equal(find("")[1].former, null);
  assert.deepEqual(find("")[2].former, { name: "Ada Baum", until: "2024-12-31" });
  assert.deepEqual(find("gross").map(o => [o.id, o.occupants, o.former?.name]), [["a1", ["Zoë Müller"], "Jörg Groß"]]);
});
