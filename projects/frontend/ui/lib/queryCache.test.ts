import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_AGE_MS, MAX_UNCHECKED_MS, QueryCache, type Request } from "./queryCache";
import { clearUserData, keysOf } from "./userData";

class FakeStorage {
  data = new Map<string, string>();
  limit = Infinity;
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { if (v.length > this.limit) throw new Error("QuotaExceededError"); this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
}

function setup(store: FakeStorage | null = new FakeStorage(), owner = "anna") {
  const clock = { now: 1_000_000 };
  const make = (o = owner) => {
    const c = new QueryCache({
      store, now: () => clock.now, encode: JSON.stringify, decode: JSON.parse,
      isError: (r) => !!r?.error, isNotModified: (r) => !!r?.notModified,
    });
    c.open(o);
    return c;
  };
  return { store, clock, make, cache: make() };
}
const ask = (c: QueryCache, key: string, place = key) => c.ask(key, { entity: key }, { id: place })?.result;
const keysIn = (rs: Request[]) => rs.map((r) => r.key).sort();
const answer = (c: QueryCache, rs: Request[], results: Record<string, any>, version: any = 1) =>
  c.receive(rs, rs.map((r) => results[r.key] ?? { notModified: true }), rs.map(() => version))
    .map((d) => [d.subscriber.id, d.error ?? d.result]);
const load = (c: QueryCache, results: Record<string, any>, version: any = 1) => {
  Object.keys(results).forEach((k) => ask(c, k));
  return answer(c, c.take(), results, version);
};

test("a list is loaded once, then used without a request", () => {
  const { cache } = setup();
  assert.equal(ask(cache, "tenant"), undefined);
  ask(cache, "tenant", "elsewhere");
  const requests = cache.take();
  assert.equal(requests.length, 1);
  ask(cache, "tenant");
  assert.equal(cache.hasWork(), false, "not asked twice while the request runs");
  assert.deepEqual(answer(cache, requests, { tenant: ["Ada"] }), [["tenant", ["Ada"]], ["elsewhere", ["Ada"]]]);
  assert.deepEqual(ask(cache, "tenant"), ["Ada"]);
  assert.equal(cache.hasWork(), false);
});

test("after a page reload the kept list is shown and checked in the background", () => {
  const { cache, make } = setup();
  load(cache, { tenant: ["Ada"], cost: [1] });
  const reloaded = make();
  assert.deepEqual(ask(reloaded, "tenant"), ["Ada"]);
  assert.deepEqual(ask(reloaded, "cost"), [1]);
  const requests = reloaded.take();
  assert.deepEqual(requests.map((r) => r.version), [1, 1]);
  assert.deepEqual(answer(reloaded, requests, { cost: [1, 2] }, 2), [["cost", [1, 2]]], "only what changed is delivered");
  const again = make();
  ask(again, "tenant"); ask(again, "cost");
  assert.deepEqual(again.take().map((r) => r.version), [2, 2], "the confirmed version is remembered");
});

test("after saving, reloads wait for the server and every other list is checked too", () => {
  const { cache } = setup();
  load(cache, { tenant: ["Ada"], cost: [1] });
  cache.writeStarted();
  cache.writeFinished();
  assert.equal(ask(cache, "tenant"), undefined, "the outdated list is not shown as the reload's answer");
  const requests = cache.take();
  assert.deepEqual(keysIn(requests), ["cost", "tenant"]);
  assert.deepEqual(answer(cache, requests, { cost: [] }, 2), [["tenant", ["Ada"]], ["cost", []]]);
});

test("several saves in a row lead to one check at the end", () => {
  const { cache } = setup();
  load(cache, { tenant: ["Ada"] });
  cache.writeStarted(); cache.writeStarted();
  cache.writeFinished();
  ask(cache, "tenant"); ask(cache, "new");
  assert.deepEqual(keysIn(cache.take()), ["new"], "a first load does not wait");
  cache.writeFinished();
  assert.deepEqual(keysIn(cache.take()), ["tenant"]);
});

test("an answer from before the save is not used", () => {
  const { cache } = setup();
  ask(cache, "tenant");
  const before = cache.take();
  cache.writeStarted(); cache.writeFinished();
  assert.deepEqual(answer(cache, before, { tenant: ["old"] }), []);
  const after = cache.take();
  assert.deepEqual(answer(cache, after, { tenant: ["new"] }), [["tenant", ["new"]]]);
});

test("a place shows the last thing asked for, whatever arrives first", () => {
  const { cache } = setup();
  ask(cache, "plan 2025", "plan");
  const first = cache.take();
  ask(cache, "plan 2026", "plan");
  const second = cache.take();
  assert.deepEqual(answer(cache, second, { "plan 2026": 26 }), [["plan", 26]]);
  assert.deepEqual(answer(cache, first, { "plan 2025": 25 }), []);
});

test("lists are checked again after a while and when returning to the tab", () => {
  const { cache, clock } = setup();
  load(cache, { tenant: ["Ada"], cost: [1] });
  clock.now += 30_000;
  cache.recheck(60_000);
  assert.equal(cache.hasWork(), false);
  clock.now += 31_000;
  cache.recheck(60_000);
  assert.deepEqual(keysIn(cache.take()), ["cost", "tenant"]);
  const other = setup();
  load(other.cache, { tenant: ["Ada"], cost: [1] });
  other.clock.now += MAX_UNCHECKED_MS + 1;
  assert.deepEqual(ask(other.cache, "tenant"), ["Ada"]);
  assert.deepEqual(keysIn(other.cache.take()), ["cost", "tenant"]);
});

test("results without a version are never kept", () => {
  const { cache, store } = setup();
  load(cache, { "admin-users": ["x"] }, null);
  assert.equal(ask(cache, "admin-users"), undefined);
  assert.equal(cache.hasWork(), true);
  assert.deepEqual(keysOf(store!), []);
});

test("errors: a refused list is dropped, a failed connection keeps what is there", () => {
  const { cache, make } = setup();
  load(cache, { tenant: ["Ada"], cost: [1] });
  const c = make();
  ask(c, "tenant"); ask(c, "cost"); ask(c, "new");
  assert.deepEqual(c.fail(c.take(), "offline").map((d) => [d.subscriber.id, d.error]), [["new", "offline"]]);
  assert.deepEqual(ask(c, "tenant"), ["Ada"]);
  answer(c, c.take(), { tenant: { error: "feature-disabled" } });
  assert.equal(ask(c, "tenant"), undefined);
});

test("another user never sees the kept lists, not even from a late answer", () => {
  const { cache, make, store } = setup();
  load(cache, { tenant: ["Ada"] });
  ask(cache, "cost");
  const late = cache.take();
  cache.open("berta");
  assert.equal(ask(cache, "tenant"), undefined);
  assert.deepEqual(answer(cache, late, { cost: [1] }), []);
  assert.deepEqual(keysOf(store!).filter((k) => !k.endsWith("index")), []);
  assert.equal(ask(make("berta"), "cost"), undefined);
});

test("old results are loaded in full again; full or missing storage does no harm", () => {
  const { cache, make, clock, store } = setup();
  load(cache, { tenant: ["Ada"] });
  clock.now += MAX_AGE_MS - 1;
  const almost = make();
  assert.deepEqual(ask(almost, "tenant"), ["Ada"]);
  clock.now += 1;
  assert.equal(almost.take()[0].version, null);
  assert.equal(ask(make(), "tenant"), undefined);
  store!.limit = 10;
  load(cache, { cost: [1] });
  assert.deepEqual(ask(cache, "cost"), [1]);
  assert.equal(ask(make(), "cost"), undefined);
  const without = setup(null).cache;
  load(without, { tenant: ["Ada"] });
  assert.deepEqual(ask(without, "tenant"), ["Ada"]);
});

test("a stored list replaced by another tab is not taken for the confirmed one", () => {
  const { make } = setup();
  const a = make(), b = make();
  load(a, { tenant: ["v1"] }, 1);
  ask(b, "tenant"); answer(b, b.take(), { tenant: ["v2"] }, 2);
  a.recheck(); answer(a, a.take(), {}, 9);
  const c = make();
  ask(c, "tenant");
  assert.equal(c.take()[0].version, 2);
});

test("logging out removes everything about the user and keeps harmless settings", () => {
  const { cache, store } = setup();
  load(cache, { tenant: ["Ada"] });
  for (const k of ["props-state", "pm-dashboard-nav", "pm-abrechnung-nav", "pm-guest-user", "pm-pending-migration", "pm-nav-mode", "pm-has-visited", "i18n-locale"]) store!.setItem(k, "x");
  clearUserData(store, { keepSession: true });
  assert.deepEqual(keysOf(store!).sort(), ["i18n-locale", "pm-has-visited", "pm-nav-mode", "props-state"]);
  clearUserData(store);
  assert.deepEqual(keysOf(store!).sort(), ["i18n-locale", "pm-has-visited", "pm-nav-mode"]);
  clearUserData(null);
});

// Lists of names. Changes: { list, add?, drop?, reload? }; a delta: { delta: { add } }.
function patching(store = new FakeStorage()) {
  const clock = { now: 1_000_000 };
  const make = () => {
    const c = new QueryCache({
      store, now: () => clock.now, encode: JSON.stringify, decode: JSON.parse,
      isError: (r) => !!r?.error, isNotModified: (r) => !!r?.notModified,
      isDelta: (r) => !!r?.delta,
      applyDelta: (kept, { delta }) => (kept.includes(delta.add) ? kept : [...kept, delta.add]),
      applyChanges: (kept, _version, ch) => {
        if (!kept[0].startsWith(ch.list)) return kept;
        return ch.reload ? null : [...kept.filter((x: string) => x !== ch.drop), ...(ch.add ? [ch.add] : [])];
      },
    });
    c.open("anna");
    return c;
  };
  return { clock, make, cache: make() };
}
const deliveries = (ds: any[]) => ds.map((d) => [d.subscriber.id, d.result]);

test("what was saved appears in the kept list without asking the server", () => {
  const { cache, make } = patching();
  load(cache, { tenant: ["tenant"], cost: ["cost"] });
  cache.writeStarted();
  assert.deepEqual(deliveries(cache.writeFinished({ list: "tenant", add: "Ada" })), [["tenant", ["tenant", "Ada"]]]);
  assert.deepEqual(ask(cache, "tenant"), ["tenant", "Ada"]);
  assert.deepEqual(ask(cache, "cost"), ["cost"]);
  assert.equal(cache.hasWork(), false);
  const reloaded = make();
  assert.deepEqual(ask(reloaded, "tenant"), ["tenant", "Ada"], "also after a page reload");
  assert.equal(reloaded.take()[0].version, 1, "with the version from before, so nothing others saved is missed");
});

test("only a list the change can't be applied to is loaded again", () => {
  const { cache } = patching();
  load(cache, { tenant: ["tenant"], cost: ["cost"] });
  cache.writeStarted();
  cache.writeFinished({ list: "tenant", reload: true });
  assert.equal(ask(cache, "tenant"), undefined);
  assert.deepEqual(ask(cache, "cost"), ["cost"]);
  const requests = cache.take();
  assert.deepEqual(keysIn(requests), ["tenant"]);
  assert.deepEqual(answer(cache, requests, { tenant: ["tenant", "Ada"] }, 2), [["tenant", ["tenant", "Ada"]]]);
});

test("a check that was running while saving is repeated", () => {
  const { cache } = patching();
  load(cache, { tenant: ["tenant"], cost: ["cost"] });
  cache.recheck();
  const before = cache.take();
  cache.writeStarted();
  cache.writeFinished({ list: "tenant", add: "Ada" });
  assert.deepEqual(answer(cache, before, { tenant: ["tenant"] }, 2), []);
  assert.deepEqual(ask(cache, "tenant"), ["tenant", "Ada"]);
  assert.deepEqual(keysIn(cache.take()), ["cost", "tenant"]);
});

test("a list that still had to be checked stays so after saving", () => {
  const { cache, make } = patching();
  load(cache, { tenant: ["tenant"] });
  const c = make();
  c.writeStarted();
  c.writeFinished({ list: "tenant", add: "Ada" });
  assert.deepEqual(ask(c, "tenant"), ["tenant", "Ada"]);
  assert.deepEqual(keysIn(c.take()), ["tenant"]);
});

test("saves running at the same time are followed by one check", () => {
  const { cache } = patching();
  load(cache, { tenant: ["tenant"] });
  cache.writeStarted(); cache.writeStarted();
  cache.writeFinished({ list: "tenant", add: "b" });
  assert.deepEqual(cache.take(), []);
  cache.writeFinished({ list: "tenant", add: "a" });
  assert.deepEqual(ask(cache, "tenant"), ["tenant", "b", "a"]);
  assert.deepEqual(keysIn(cache.take()), ["tenant"]);
  cache.writeStarted(); cache.writeFinished({ list: "tenant" });
  assert.equal(cache.hasWork(), false);
});

test("a save without a known outcome has everything checked", () => {
  const { cache } = patching();
  load(cache, { tenant: ["tenant"], cost: ["cost"] });
  cache.writeStarted();
  assert.deepEqual(cache.writeFinished(), []);
  assert.deepEqual(keysIn(cache.take()), ["cost", "tenant"]);
});

test("the server may send only what changed", () => {
  const { cache, make, clock } = patching();
  load(cache, { tenant: ["tenant"], cost: ["cost"] });
  clock.now += MAX_AGE_MS / 2;
  cache.recheck();
  const requests = cache.take();
  assert.deepEqual(answer(cache, requests, { tenant: { delta: { add: "Bo" } }, cost: { delta: { add: "cost" } } }, 2),
    [["tenant", ["tenant", "Bo"]]], "nothing is delivered for what is known already");
  const again = make();
  assert.deepEqual(ask(again, "tenant"), ["tenant", "Bo"]);
  ask(again, "cost");
  assert.deepEqual(again.take().map((r) => r.version), [2, 2]);
  clock.now += MAX_AGE_MS / 2;
  assert.equal(ask(make(), "tenant"), undefined, "loaded in full once a day all the same");
});

test("a delta for a list that is no longer the same is not applied", () => {
  const { cache } = patching();
  load(cache, { tenant: ["tenant"] });
  cache.recheck();
  const first = cache.take();
  cache.recheck();
  const second = cache.take();
  answer(cache, second, { tenant: ["tenant", "Cem"] }, 3);
  assert.deepEqual(answer(cache, first, { tenant: { delta: { add: "Bo" } } }, 2), []);
  assert.deepEqual(ask(cache, "tenant"), ["tenant", "Cem"]);
});
