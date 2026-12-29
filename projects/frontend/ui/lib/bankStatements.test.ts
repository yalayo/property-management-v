import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingsOf } from "./bookings";
import { accountHistory, checkStatement, statementsOf } from "./bankStatements";

const statement = (o: any) => ({ id: "s1", "file-name": "jan.pdf", iban: "DE1", "period-from": "2025-01-01", "period-to": "2025-01-31", year: 2025, month: 1, "opening-balance": 1000, "closing-balance": 1519.5, "transaction-ids": ["t1", "t2"], "uploaded-at": "2025-02-01T10:00:00Z", uploads: 1, ...o });
const TXS = [{ id: "t1", date: "2025-01-03", value: 600, description: "Miete" }, { id: "t2", date: "2025-01-10", value: -80.5, description: "Stadtwerke" }];
const rent = (o = {}) => ({ id: "r1", "apartment-id": "a1", year: 2025, month: 1, value: 600, "bank-transaction-id": "t1", ...o });
const cost = (o = {}) => ({ id: "c1", "property-id": "p1", line: "water", year: 2025, value: 80.5, "bank-transaction-id": "t2", ...o });
const check = (rents: any[], costs: any[], s = {}, txs: any[] = TXS) => checkStatement(statementsOf([statement(s)], txs, bookingsOf(rents, costs))[0]);

test("a statement agrees with the accounting once everything is booked", () => {
  const c = check([rent()], [cost()]);
  assert.deepEqual([c.status, c.booked, c.ledger, c.difference, c.unread], ["balanced", 519.5, 1519.5, 0, 0]);
});

test("what is not booked yet, or was removed again, is missing in the balance", () => {
  const c = check([rent()], []);
  assert.deepEqual([c.status, c.open, c.openCount, c.ledger, c.difference], ["open", -80.5, 1, 1600, -80.5]);
});

test("what is deliberately left out does not count as missing", () => {
  const txs = [TXS[0], { ...TXS[1], ignored: true }];
  const c = check([rent()], [], {}, txs);
  assert.deepEqual([c.status, c.ignored, c.ignoredCount, c.difference], ["balanced", -80.5, 1, 0]);
  assert.equal(check([rent()], [cost()], {}, txs).ignoredCount, 0, "booked after all");
});

test("an amount changed after the import is noticed", () => {
  const c = check([rent({ value: 650 })], [cost()]);
  assert.deepEqual([c.status, c.difference, c.changed.map(x => [x.entry.id, x.booked])], ["differs", -50, [["t1", 650]]]);
  // Even when nothing is known about the balances
  assert.equal(check([rent({ value: 650 })], [cost()], { "opening-balance": null }).status, "differs");
});

test("money coming back that was booked as an expense counts the wrong way round", () => {
  const c = check([], [cost({ value: 600, "bank-transaction-id": "t1" }), cost({ id: "c2" })]);
  assert.deepEqual([c.status, c.changed.map(x => x.booked)], ["differs", [-600]]);
});

test("transactions missing in what was read are noticed", () => {
  const c = check([rent()], [cost()], { "closing-balance": 1569.5 });
  assert.deepEqual([c.status, c.unread, c.difference], ["differs", 50, 50]);
});

test("without balances nothing is claimed to agree", () => {
  const c = check([rent()], [cost()], { "closing-balance": null });
  assert.deepEqual([c.status, c.ledger, c.difference, c.unread], ["unknown", null, null, null]);
});

test("cents add up exactly", () => {
  const txs = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, date: "2025-01-03", value: 0.1, description: "x", ignored: true }));
  assert.equal(check([], [], { "transaction-ids": txs.map(t => t.id), "opening-balance": 0.2, "closing-balance": 3.2 }, txs).status, "balanced");
});

test("a missing statement shows as a break between two balances", () => {
  const month = (id: string, m: number, opening: number, closing: number, o = {}) =>
    statement({ id, month: m, "period-from": `2025-0${m}-01`, "period-to": `2025-0${m}-28`, "opening-balance": opening, "closing-balance": closing, ...o });
  const gaps = (list: any[]) => accountHistory(statementsOf(list, [], [])).map(h => [h.statement.id, h.gap?.before.id ?? null]);
  const jan = month("jan", 1, 0, 100), feb = month("feb", 2, 100, 300), apr = month("apr", 4, 500, 600);
  assert.deepEqual(gaps([jan, apr, feb]), [["apr", "feb"], ["feb", null], ["jan", null]]);
  assert.deepEqual(gaps([jan, feb, statement({ id: "live", "period-from": "2025-01-15", "period-to": "2025-02-15", "opening-balance": 7 })]).map(g => g[1]), [null, null, null]);
});
