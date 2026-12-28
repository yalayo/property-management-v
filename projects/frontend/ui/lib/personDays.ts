/**
 * How many people lived where, day by day. A tenant starts with the number of
 * persons on their record; every dated change ("ab 01.06.2026: 5 Personen")
 * applies from that day on, also in later years, until the next one.
 *
 * Every surface that shows or splits costs by "Anzahl Personen" goes through
 * here, so the number shown and the number calculated with cannot differ.
 */

import { entityId, refId } from "./occupancy";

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

/** The year a change belongs to; its date counts, not the year that was open when it was entered. */
export const yearOfChange = (change: any): number => Number(changeDate(change).slice(0, 4));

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
