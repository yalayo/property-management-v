/**
 * Who lives where, and since when — derived from the tenants' lease dates, so
 * every list, card and counter gives the same answer. The apartment's stored
 * "occupied" flag is not used: it goes stale when a lease simply runs out.
 */

export type TenancyStatus = "active" | "upcoming" | "past";

export function entityId(entity: any): any {
  return entity?.id ?? entity?.["db/id"];
}

/** A reference arrives either as a plain id or as an entity `{ id }`. */
export function refId(raw: any): string | null {
  const id = raw != null && typeof raw === "object" ? entityId(raw) : raw;
  return id == null || id === "" ? null : String(id);
}

export function findByRef(list: any[] | undefined, raw: any): any | undefined {
  const id = refId(raw);
  return id == null ? undefined : (list ?? []).find((e) => String(entityId(e)) === id);
}

export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const startOf = (tenant: any): string => String(tenant?.["start-date"] ?? "").slice(0, 10);
const endOf = (tenant: any): string => String(tenant?.["end-date"] ?? "").slice(0, 10);

export function tenantName(tenant: any): string {
  return [tenant?.["first-name"], tenant?.["last-name"]].filter(Boolean).join(" ").trim() || tenant?.name || "";
}

export function tenancyStatus(tenant: any, today: string = todayIso()): TenancyStatus {
  const start = startOf(tenant);
  const end = endOf(tenant);
  if (end && end < today) return "past";
  if (start && start > today) return "upcoming";
  return "active";
}

export type Occupancy = { current: any | null; next: any | null; previous: any | null };

export function occupancyOf(apartment: any, tenants: any[], today: string = todayIso()): Occupancy {
  const id = refId(apartment);
  const own = tenants.filter((tn) => id != null && refId(tn["apartment-id"]) === id);
  const withStatus = (status: TenancyStatus) => own.filter((tn) => tenancyStatus(tn, today) === status);
  const latestStartFirst = (a: any, b: any) => startOf(b).localeCompare(startOf(a));
  return {
    current: withStatus("active").sort(latestStartFirst)[0] ?? null,
    next: withStatus("upcoming").sort((a, b) => startOf(a).localeCompare(startOf(b)))[0] ?? null,
    previous: withStatus("past").sort((a, b) => endOf(b).localeCompare(endOf(a)))[0] ?? null,
  };
}

export function parseAmount(value: any): number | null {
  if (value == null || value === "") return null;
  const n = parseFloat(String(value).replace(",", "."));
  return isNaN(n) ? null : n;
}

export type Rent = { kalt: number; nk: number; total: number };

/**
 * The monthly rent for the current year, or for the nearest year the lease
 * covers. A rent set for that year wins over the tenant's base rent — the same
 * rule as on the apartment screen.
 */
export function rentOf(tenant: any, tenantMieten: any[] = [], today: string = todayIso()): Rent {
  let year = Number(today.slice(0, 4));
  const startYear = Number(startOf(tenant).slice(0, 4));
  const endYear = Number(endOf(tenant).slice(0, 4));
  if (startYear && year < startYear) year = startYear;
  if (endYear && year > endYear) year = endYear;
  const id = String(entityId(tenant));
  const forYear = tenantMieten.find((m) => refId(m["tenant-id"]) === id && Number(m.year) === year);
  const pick = (key: string) => parseAmount(forYear?.[key]) ?? parseAmount(tenant?.[key]) ?? 0;
  const kalt = pick("kaltmiete");
  const nk = pick("nebenkosten-warm");
  return { kalt, nk, total: kalt + nk };
}

export type LeaseLength = { days: number; years: number; months: number };

/** Both the first and the last day count: 01.01. to 31.12. is one full year. */
export function leaseLength(tenant: any, today: string = todayIso()): LeaseLength | null {
  const start = startOf(tenant);
  const end = endOf(tenant) || today;
  if (!start || end < start) return null;
  const [y1, m1, d1] = start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  const from = new Date(Date.UTC(y1, m1 - 1, d1));
  const until = new Date(Date.UTC(y2, m2 - 1, d2 + 1));
  const days = Math.round((until.getTime() - from.getTime()) / 86400000);
  let months = (until.getUTCFullYear() - y1) * 12 + (until.getUTCMonth() - (m1 - 1));
  if (until.getUTCDate() < d1) months--;
  return { days, years: Math.floor(months / 12), months: months % 12 };
}
