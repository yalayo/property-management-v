import { DATA_PREFIX, keysOf } from "./userData";

/**
 * Keeps query results in memory and in localStorage, and decides when the
 * server has to be asked again. Results come with a version; sending it back
 * lets the server answer "not modified" or with only what changed (see
 * app.controller.revalidation). What the user saves is applied to the kept
 * results directly: the answer to the save says what it changed.
 *
 * A kept result is
 *  - current:    confirmed since the last check; used without a request
 *  - unverified: shown at once and checked in the background (page load,
 *                returning to the tab, after MAX_UNCHECKED_MS)
 *  - outdated:   the user has saved something since that could not be applied;
 *                the answer is awaited
 *
 * Every check covers all lists in use, in one request.
 */
export const MAX_UNCHECKED_MS = 5 * 60_000;
export const MAX_AGE_MS = 24 * 3600_000;

const INDEX_KEY = `${DATA_PREFIX}index`;

type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;
type Entry = { id: string; result: any; version: any; fetchedAt: number; checkedAt: number; tick: number };
/** `id` names the place the result goes to: a newer request for the same place replaces the older one. */
export type Subscriber = { id: string; [extra: string]: any };
type Subscription = { key: string; subscriber: Subscriber; waiting: boolean };
export type Request = { key: string; query: any; version: any; tick: number };
export type Delivery = { subscriber: Subscriber; result?: any; error?: any };

type Options = {
  store: Store | null;
  encode: (value: any) => string;
  decode: (text: string) => any;
  isError: (result: any) => boolean;
  isNotModified: (result: any) => boolean;
  /** Whether the answer holds only what changed; `applyDelta` turns it into the whole result. */
  isDelta?: (result: any) => boolean;
  applyDelta?: (kept: any, delta: any) => any;
  /** The result after the user's own changes: the same object if not concerned, null if it must be loaded. */
  applyChanges?: (kept: any, version: any, changes: any) => any;
  now?: () => number;
};

const newId = (now: number) => `${now}-${Math.random().toString(36).slice(2)}`;

export class QueryCache {
  private owner: string | null = null;
  private tick = 1;
  private writeTick = 0;
  private ownerTick = 1;
  private writesRunning = 0;
  private writesOverlapped = false;
  private entries = new Map<string, Entry>();
  private queries = new Map<string, any>();
  private subscriptions = new Map<string, Subscription>();
  private pending = new Set<string>();
  private inFlight = new Map<string, number>();
  private lastCheck: number;
  private o: Options & { now: () => number };

  constructor(options: Options) {
    this.o = { now: Date.now, ...options };
    this.lastCheck = this.o.now();
  }

  /** Must be called with the current user before `ask`; another user's results are dropped. */
  open(owner: string) {
    if (owner === this.owner) return;
    this.reset();
    this.owner = owner;
    this.load();
  }

  /** Forgets everything in memory; `clearUserData` removes the stored part. */
  reset() {
    this.owner = null;
    this.tick += 1;
    this.ownerTick = this.tick;
    this.writeTick = 0;
    this.writesRunning = 0;
    this.writesOverlapped = false;
    for (const m of [this.entries, this.queries, this.subscriptions, this.pending, this.inFlight]) m.clear();
  }

  /** The kept result if it may be shown now; `hasWork()` tells whether a request is needed. */
  ask(key: string, query: any, subscriber: Subscriber): { result: any } | null {
    this.queries.set(key, query);
    const entry = this.entries.get(key);
    if (entry && entry.tick >= this.tick && this.o.now() - entry.checkedAt > MAX_UNCHECKED_MS) this.recheck();
    const current = !!entry && entry.tick >= this.tick;
    const usable = !!entry && entry.tick >= this.writeTick;
    if (!current && this.inFlight.get(key) !== this.tick) this.pending.add(key);
    this.subscriptions.set(subscriber.id, { key, subscriber, waiting: !usable });
    return usable ? { result: entry!.result } : null;
  }

  hasWork(): boolean {
    return this.pending.size > 0;
  }

  /** What to send now. While the user's own writes are running, only first-time loads go out. */
  take(): Request[] {
    const keys = [...this.pending].filter((key) => !this.writesRunning || !this.entries.has(key));
    if (keys.length > 0) this.lastCheck = this.o.now();
    return keys.map((key) => {
      this.pending.delete(key);
      this.inFlight.set(key, this.tick);
      const entry = this.entries.get(key);
      const version = entry && this.o.now() - entry.fetchedAt < MAX_AGE_MS ? entry.version : null;
      return { key, query: this.queries.get(key), version, tick: this.tick };
    });
  }

  receive(requests: Request[], results: any[], versions: any[]): Delivery[] {
    const deliveries: Delivery[] = [];
    const now = this.o.now();
    let changed = false;
    requests.forEach(({ key, tick, version: sent }, i) => {
      if (tick < this.ownerTick) return;
      if (this.inFlight.get(key) === tick) this.inFlight.delete(key);
      const version = versions[i] ?? null;
      let result = results[i];
      const entry = this.entries.get(key);
      // Read before the user's latest save finished, so it may lack that change.
      if (tick < this.writeTick) return this.retry(key);
      if (this.o.isError(result)) {
        this.drop(key);
        return deliveries.push(...this.settle(key, false).map((subscriber) => ({ subscriber, error: result })));
      }
      if (this.o.isNotModified(result)) {
        if (!entry || entry.version !== sent) return this.retry(key);
        Object.assign(entry, { version, tick, checkedAt: now });
        changed = true;
        return deliveries.push(...this.settle(key, false).map((subscriber) => ({ subscriber, result: entry.result })));
      }
      let fetchedAt = now;
      if (this.o.isDelta?.(result)) {
        if (!entry || entry.version !== sent) return this.retry(key);
        const patched = this.o.applyDelta!(entry.result, result);
        if (patched === entry.result) {
          Object.assign(entry, { version, tick, checkedAt: now });
          changed = true;
          return deliveries.push(...this.settle(key, false).map((subscriber) => ({ subscriber, result: patched })));
        }
        result = patched;
        fetchedAt = entry.fetchedAt;
      }
      if (version != null) {
        const fresh = { id: newId(now), result, version, fetchedAt, checkedAt: now, tick };
        this.entries.set(key, fresh);
        this.save(key, fresh);
        changed = true;
      } else {
        this.drop(key);
      }
      deliveries.push(...this.settle(key, version != null).map((subscriber) => ({ subscriber, result })));
    });
    if (changed) this.saveIndex();
    return deliveries;
  }

  /** The request itself failed. Whoever already has a kept result keeps it. */
  fail(requests: Request[], error: any): Delivery[] {
    return requests.filter(({ tick }) => tick >= this.ownerTick).flatMap(({ key, tick }) => {
      if (this.inFlight.get(key) === tick) this.inFlight.delete(key);
      return this.settle(key, false).map((subscriber) => ({ subscriber, error }));
    });
  }

  writeStarted() {
    this.writesOverlapped ||= this.writesRunning > 0;
    this.writesRunning += 1;
  }

  /**
   * `changes` is what the server says was written. Without it, any list may
   * differ now, not only the ones the caller reloads, so all are checked.
   */
  writeFinished(changes?: any): Delivery[] {
    this.writesRunning = Math.max(0, this.writesRunning - 1);
    const overlapped = this.writesOverlapped;
    if (this.writesRunning === 0) this.writesOverlapped = false;
    const { tick: lastTick, writeTick: lastWriteTick } = this;
    this.tick += 1;
    this.writeTick = this.tick;
    if (changes == null || !this.o.applyChanges) {
      this.queueAll();
      return [];
    }
    // One more, so that lists which still had to be checked do not count as current.
    this.tick += 1;
    const deliveries: Delivery[] = [];
    let changed = false;
    for (const [key, entry] of this.entries) {
      if (entry.tick < lastWriteTick) continue;
      const result = this.o.applyChanges(entry.result, entry.version, changes);
      if (result == null) {
        this.retry(key);
        continue;
      }
      const isNew = result !== entry.result;
      // Keeps its old version: the next check also brings what others saved meanwhile.
      const kept = { ...entry, result, id: isNew ? newId(this.o.now()) : entry.id, tick: entry.tick >= lastTick ? this.tick : this.writeTick };
      this.entries.set(key, kept);
      if (isNew) {
        this.save(key, kept);
        changed = true;
        deliveries.push(...this.settle(key, true).map((subscriber) => ({ subscriber, result })));
      }
    }
    if (changed) this.saveIndex();
    // Answers to saves running at the same time may arrive in another order than they were carried out.
    if (overlapped && this.writesRunning === 0) this.recheck();
    return deliveries;
  }

  /** Has everything in use checked, unless that happened less than `minAgeMs` ago. */
  recheck(minAgeMs = 0) {
    if (this.o.now() - this.lastCheck < minAgeMs) return;
    this.tick += 1;
    this.queueAll();
  }

  private queueAll() {
    for (const { key } of this.subscriptions.values()) if (this.entries.has(key)) this.pending.add(key);
  }

  private retry(key: string) {
    if ([...this.subscriptions.values()].some((s) => s.key === key) && this.inFlight.get(key) !== this.tick) this.pending.add(key);
  }

  /** Marks the subscribers of `key` as served and returns those to deliver to. */
  private settle(key: string, all: boolean): Subscriber[] {
    const served = [...this.subscriptions.values()].filter((s) => s.key === key && (all || s.waiting));
    served.forEach((s) => { s.waiting = false; });
    return served.map((s) => s.subscriber);
  }

  // ── localStorage ──────────────────────────────────────────────────────────
  // Each result has its own key, "header JSON \n encoded result", so a change
  // rewrites only that list. Newer confirmations of a stored result go to the
  // small index; `id` ties them together when several tabs write.

  private load() {
    const { store } = this.o;
    if (!store) return;
    let index: any = {};
    try { index = JSON.parse(store.getItem(INDEX_KEY) ?? "{}"); } catch { /* rebuilt on the next save */ }
    for (const storeKey of keysOf(store)) {
      if (!storeKey.startsWith(DATA_PREFIX) || storeKey === INDEX_KEY) continue;
      try {
        const text = store.getItem(storeKey)!;
        const split = text.indexOf("\n");
        const head = JSON.parse(text.slice(0, split));
        if (head.owner !== this.owner || this.o.now() - head.fetchedAt >= MAX_AGE_MS) throw new Error("not usable");
        const key = storeKey.slice(DATA_PREFIX.length);
        const confirmed = index[key]?.id === head.id ? index[key].version : head.version;
        this.entries.set(key, {
          id: head.id, result: this.o.decode(text.slice(split + 1)), version: this.o.decode(confirmed),
          fetchedAt: head.fetchedAt, checkedAt: 0, tick: 0,
        });
      } catch {
        store.removeItem(storeKey);
      }
    }
  }

  private save(key: string, entry: Entry) {
    const head = { owner: this.owner, id: entry.id, version: this.o.encode(entry.version), fetchedAt: entry.fetchedAt };
    this.write(DATA_PREFIX + key, `${JSON.stringify(head)}\n${this.o.encode(entry.result)}`);
  }

  private saveIndex() {
    const index = Object.fromEntries([...this.entries].map(([key, e]) => [key, { id: e.id, version: this.o.encode(e.version) }]));
    this.write(INDEX_KEY, JSON.stringify(index));
  }

  private write(storeKey: string, text: string) {
    try {
      this.o.store?.setItem(storeKey, text);
    } catch {
      // Storage is full or blocked: this list is then loaded again after a page reload.
      this.o.store?.removeItem(storeKey);
    }
  }

  private drop(key: string) {
    if (this.entries.delete(key)) this.o.store?.removeItem(DATA_PREFIX + key);
  }
}
