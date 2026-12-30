// The real Worker, with two things added for the load test: every D1 row that
// Cloudflare would bill is counted per request, and the clock is the simulated
// one, so that a day passes in seconds without caches living longer than they
// would in reality.
import { AsyncLocalStorage } from "node:async_hooks";
import worker from "../out/main.js";
export * from "../out/main.js";

const usage = new AsyncLocalStorage();
let simulatedNow = 0;
Date.now = () => simulatedNow;

const atSimulatedTime = (sql) => {
  const now = new Date(simulatedNow).toISOString();
  return sql
    .replaceAll("'now'", `'${now}'`)
    .replace(/^(INSERT INTO props_transactions) \(tx_meta\) VALUES \(\?\)$/, `$1 (tx_meta, tx_time) VALUES (?, '${now}')`);
};

const count = (sql, result) => {
  const u = usage.getStore();
  if (u) {
    u.read += result.meta.rows_read;
    u.written += result.meta.rows_written;
    u.queries += 1;
    if (result.meta.rows_read > u.worst[0]) u.worst = [result.meta.rows_read, sql.replace(/\s+/g, " ").slice(0, 160)];
  }
  return result;
};

class Statement {
  constructor(db, sql, params = []) { Object.assign(this, { db, sql, params }); }
  bind(...params) { return new Statement(this.db, this.sql, params); }
  native() { return this.db.prepare(atSimulatedTime(this.sql)).bind(...this.params); }
  async all() { return count(this.sql, await this.native().all()); }
  run() { return this.all(); }
}

const counted = (db) => ({
  prepare: (sql) => new Statement(db, sql),
  batch: async (statements) => {
    const results = await db.batch(statements.map((s) => s.native()));
    return results.map((r, i) => count(statements[i].sql, r));
  },
});

let env;
export default {
  async fetch(request, realEnv, ctx) {
    simulatedNow = Math.max(simulatedNow, Number(request.headers.get("x-now")) || 0);
    env ??= { ...realEnv, DB: counted(realEnv.DB) };
    const u = { read: 0, written: 0, queries: 0, worst: [0, ""] };
    const response = await usage.run(u, () => worker.fetch(request, env, ctx));
    const body = await response.text();
    return new Response(body, { status: response.status, headers: { "x-usage": JSON.stringify(u) } });
  },
};
