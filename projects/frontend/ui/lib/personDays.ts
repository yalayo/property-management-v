/**
 * How many people lived where, day by day. A tenant starts with the number of
 * persons on their record; every dated change ("ab 01.06.2026: 5 Personen")
 * applies from that day on, also in later years, until the next one.
 *
 * Every surface that shows or splits costs by "Anzahl Personen" goes through
 * here, so the number shown and the number calculated with cannot differ.
 */

import { entityId, refId, todayIso } from "./occupancy";

export type PersonPeriod = { from: string; to: string; count: number; days: number };

export type PropertyPersonDays = {
  total: number;
  /** Persons on an average day of the year. */
  average: number;
  apartments: { id: string; code: string; personDays: number; average: number }[];
};

const dayNumber = (iso: string): number =>
  Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;
const dayBefore = (iso: string): string =>
  new Date((dayNumber(iso) - 1) * 86400000).toISOString().slice(0, 10);

export const changeDate = (change: any): string => String(change?.["from-date"] ?? "").slice(0, 10);

/** One tenant's dated changes, oldest first. */
export function changesOf(tenant: any, changes: any[]): any[] {
  const id = String(entityId(tenant));
  return changes
    .filter(c => refId(c["tenant-id"]) === id && changeDate(c).length === 10)
    .sort((a, b) => changeDate(a).localeCompare(changeDate(b)));
}

/** The change that already applies on the given day, if any. */
export function changeInForce(tenant: any, changes: any[], day: string): any | null {
  return changesOf(tenant, changes).filter(c => changeDate(c) <= day).pop() ?? null;
}

/** The tenant's days in the year, split wherever the number of persons changes. */
export function personPeriods(tenant: any, year: number, changes: any[]): PersonPeriod[] {
  const start = String(tenant["start-date"] ?? "").slice(0, 10);
  const end   = String(tenant["end-date"] ?? "").slice(0, 10);
  const first = start > `${year}-01-01` ? start : `${year}-01-01`;
  const last  = end && end < `${year}-12-31` ? end : `${year}-12-31`;
  if (first > last) return [];

  const starts = [{ from: first, count: Number(changeInForce(tenant, changes, first)?.count ?? tenant["residents-count"]) || 0 }];
  for (const c of changesOf(tenant, changes)) {
    const from = changeDate(c);
    if (from <= first || from > last) continue;
    if (from === starts[starts.length - 1].from) starts.pop();
    starts.push({ from, count: Number(c.count) || 0 });
  }
  return starts.map(({ from, count }, i) => {
    const to = i + 1 < starts.length ? dayBefore(starts[i + 1].from) : last;
    return { from, to, count, days: dayNumber(to) - dayNumber(from) + 1 };
  });
}

export type PersonRange = {
  from: string;            // "" when the lease has no start date
  to: string;              // "" when open-ended
  count: number;
  changeId: string | null; // null for the number at move-in
  afterEnd: boolean;       // dated after moving out, so it never counts
};

/** All periods of the lease, oldest first, each with its number of persons. */
export function personRanges(tenant: any, changes: any[]): PersonRange[] {
  const start = String(tenant["start-date"] ?? "").slice(0, 10);
  const end   = String(tenant["end-date"] ?? "").slice(0, 10);
  const atStart = changeInForce(tenant, changes, start);
  const starts = [{ from: start, count: Number(atStart?.count ?? tenant["residents-count"]) || 0, changeId: atStart ? String(entityId(atStart)) : null }];
  for (const c of changesOf(tenant, changes)) {
    const from = changeDate(c);
    if (from <= start) continue;
    if (starts.length > 1 && from === starts[starts.length - 1].from) starts.pop();
    starts.push({ from, count: Number(c.count) || 0, changeId: String(entityId(c)) });
  }
  return starts.map((s, i) => {
    const next = i + 1 < starts.length ? dayBefore(starts[i + 1].from) : "";
    return { ...s, to: next && end ? (next < end ? next : end) : next || end, afterEnd: !!end && s.from > end };
  });
}

/** The period in force on a day; before moving in the first, after moving out the last. */
export function rangeOn(ranges: PersonRange[], day: string = todayIso()): PersonRange {
  return ranges.filter((r, i) => i === 0 || (!r.afterEnd && r.from <= day)).pop()!;
}

export type PersonsState = { tenant: any; changes: any[] };

/**
 * What entering `count` persons from a day on means. From the day of moving in
 * (or `null`, from the start) it corrects the first number, later it is a dated
 * change (`fromDate`) that replaces one of the same day.
 */
export function setPersonsFrom({ tenant, changes }: PersonsState, from: string | null, count: number): PersonsState & { fromDate: string | null } {
  const start   = String(tenant["start-date"] ?? "").slice(0, 10);
  const atStart = changeInForce(tenant, changes, start);
  const fromDate = from && from > start ? from : atStart ? changeDate(atStart) : null;
  if (!fromDate) return { tenant: { ...tenant, "residents-count": count }, changes, fromDate };
  const id = String(entityId(tenant));
  const others = changes.filter(c => refId(c["tenant-id"]) !== id || changeDate(c) !== fromDate);
  return { tenant, changes: [...others, { id: "new", "tenant-id": id, "from-date": fromDate, count }], fromDate };
}

/** The years up to the current one in which the tenant's person-days differ. */
export function yearsWithOtherPersonDays(before: PersonsState | null, after: PersonsState | null, lastYear = new Date().getFullYear()): number[] {
  const starts = [before, after].filter(Boolean).map(s => Number(String(s!.tenant["start-date"] ?? "").slice(0, 4)) || lastYear - 30);
  const daysIn = (s: PersonsState | null, year: number) => s ? tenantPersonDays(s.tenant, year, s.changes) : 0;
  const years: number[] = [];
  for (let y = Math.max(Math.min(...starts), lastYear - 30); y <= lastYear; y++) if (daysIn(before, y) !== daysIn(after, y)) years.push(y);
  return years;
}

/** "2020–2024, 2026" */
export function formatYears(years: number[]): string {
  const runs: number[][] = [];
  for (const y of [...new Set(years)].sort((a, b) => a - b)) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === y - 1) run.push(y); else runs.push([y]);
  }
  return runs.map(r => r.length > 2 ? `${r[0]}–${r[r.length - 1]}` : r.join(", ")).join(", ");
}

/** Persons × days for one tenant in the year. */
export function tenantPersonDays(tenant: any, year: number, changes: any[]): number {
  return personPeriods(tenant, year, changes).reduce((sum, p) => sum + p.count * p.days, 0);
}

export function apartmentPersonDays(apartmentId: any, tenants: any[], year: number, changes: any[]): number {
  return tenants
    .filter(tn => refId(tn["apartment-id"]) === String(apartmentId))
    .reduce((sum, tn) => sum + tenantPersonDays(tn, year, changes), 0);
}

/** The whole property's person-days: what the persons key divides a cost by. */
export function propertyPersonDays(
  { apartments, tenants, personsChanges }: { apartments: any[]; tenants: any[]; personsChanges: any[] },
  propertyId: any, year: number,
): PropertyPersonDays {
  const yearDays = dayNumber(`${year}-12-31`) - dayNumber(`${year}-01-01`) + 1;
  const list = apartments
    .filter(a => refId(a["property-id"] ?? a.property_id) === String(propertyId))
    .map(a => {
      const personDays = apartmentPersonDays(entityId(a), tenants, year, personsChanges);
      return { id: String(entityId(a)), code: String(a.code ?? "—"), personDays, average: personDays / yearDays };
    })
    .sort((a, b) => a.code.localeCompare(b.code, "de", { numeric: true }));
  const total = list.reduce((sum, a) => sum + a.personDays, 0);
  return { total, average: total / yearDays, apartments: list };
}
