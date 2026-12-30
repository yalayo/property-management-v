// Automatic reconciliation of stored apartment-cost allocations.
//
// Verteiler/Anteil of saved cost entries derive from live attributes:
//   "Wohnfläche"      → property living area / apartment living area
//   "Anzahl Personen" → property person-days / tenant (or apartment) person-days
//   "Wohneinheiten"   → number of apartments in the property
// When those attributes change (Wohnfläche edited, residents-count updated,
// persons-change added/removed, tenant dates shifted, apartments added), the
// stored entries go stale. computeAptCostSyncUpdates() recomputes the expected
// values for every derived entry and returns updates for entries that differ,
// mirroring the exact formulas used in ApartmentView when entries are created.
// "Verbraucht" (consumed) and fixed-value entries are never touched.
//
// Year scoping: entries of the current or future years are always kept in
// sync. Entries of PAST years stay frozen unless the mutation explicitly
// targeted that year — components register such targeted edits via
// markCostSyncYear(year, schluessel?) (e.g. a Personenzahl-Änderung dated in
// 2023, or a Wohnfläche edit made while viewing 2023). A new number of persons
// marks every year whose person-days it changes. Marks expire after a few
// minutes; they only need to survive until the store reloads.

import { costFor, countedCosts, keyForMethod, lineMethodFor, methodForKey, propertyCostTotal } from "./costKey";
import { refId } from "./occupancy";
import { apartmentPersonDays, propertyPersonDays, tenantPersonDays, type PropertyPersonDays } from "./personDays";

type Tenant = any;

const EPS = 0.005;

// ── Explicit past-year sync targets ─────────────────────────────────────────

const MARK_TTL_MS = 5 * 60 * 1000;
const dirtyMarks: { year: number; schluessel: string | null; apartmentId: string | null; at: number }[] = [];

/** Register that the user deliberately edited data for a (possibly past) year.
 *  Optional schluessel narrows the sync to entries using that key, apartmentId
 *  to the property that apartment is in. */
export function markCostSyncYear(year: number, schluessel?: string, apartmentId?: any) {
  if (!year || isNaN(year)) return;
  dirtyMarks.push({ year, schluessel: schluessel ?? null, apartmentId: refId(apartmentId), at: Date.now() });
}

/** The number of persons in an apartment changed in these years. */
export function markPersonsEdit(apartmentId: any, years: number[]) {
  years.forEach(year => markCostSyncYear(year, "Anzahl Personen", apartmentId));
}

function isYearMarked(year: number, schluessel: string, inProperty: (apartmentId: string) => boolean): boolean {
  const now = Date.now();
  for (let i = dirtyMarks.length - 1; i >= 0; i--) {
    if (now - dirtyMarks[i].at > MARK_TTL_MS) { dirtyMarks.splice(i, 1); continue; }
    const m = dirtyMarks[i];
    if (m.year === year && (m.schluessel === null || m.schluessel === schluessel) && (m.apartmentId === null || inProperty(m.apartmentId))) return true;
  }
  return false;
}

/** Mark every year spanned by a tenant date correction (old ↔ new value).
 *  Date changes shift person-days and day-proration for all years between the
 *  two values, affecting every tenant of the property (shared Verteiler) — so
 *  the marks carry no Schlüssel restriction. An empty date means "open-ended"
 *  and is bounded by the current year. */
export function markCostSyncYearsForDateChange(oldDate?: string | null, newDate?: string | null, apartmentId?: any) {
  const currentYear = new Date().getFullYear();
  const oy = parseYear(oldDate) ?? currentYear;
  const ny = parseYear(newDate) ?? currentYear;
  const from = Math.max(Math.min(oy, ny), currentYear - 10);
  const to   = Math.min(Math.max(oy, ny), currentYear);
  for (let y = from; y <= to; y++) markCostSyncYear(y, undefined, apartmentId);
}

function parseYear(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const y = parseInt(String(dateStr).slice(0, 4), 10);
  return isNaN(y) ? null : y;
}

function tenantActiveInYear(tenant: Tenant, year: number): boolean {
  const sy = parseYear(tenant["start-date"]);
  const ey = parseYear(tenant["end-date"]);
  if (sy !== null && sy > year) return false;
  if (ey !== null && ey < year) return false;
  return true;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function tenantDaysInYear(tenant: Tenant, year: number): number {
  const yearStart = new Date(year, 0, 1);
  const yearEnd   = new Date(year, 11, 31);
  const rawStart  = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
  const rawEnd    = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
  const effStart  = rawStart > yearStart ? rawStart : yearStart;
  const effEnd    = rawEnd   < yearEnd   ? rawEnd   : yearEnd;
  if (effStart > effEnd) return 0;
  return Math.round((effEnd.getTime() - effStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export type AptCostSyncInput = {
  properties: any[];
  apartments: any[];
  tenants: any[];
  personsChanges: any[];
  allAptCosts: any[];
  allCosts: any[];
  expenseTypes: any[];
};

export type AptCostUpdate = {
  id: string;
  value: number;
  verteiler: number;
  anteil: number;
  /** Change-specific key used to de-duplicate dispatches. */
  key: string;
  year: number;
  /** Follows from something the user just changed for that year. */
  edited: boolean;
};

const propertyIdOf = (apt: any) => String(apt["property-id"] ?? apt.property_id);

/** Whether an entry's year, key and property were just edited by the user. */
function editedCheck(apartments: any[]) {
  const propertyOf = new Map(apartments.map((a: any) => [String(a.id), propertyIdOf(a)]));
  return (entry: any, apt: any, year: number) =>
    isYearMarked(year, entry.schluessel, id => propertyOf.get(id) === propertyIdOf(apt));
}

type Split = { verteiler: number; anteil: number };

/** What a stored entry's Verteiler/Anteil should be, derived from the live data. */
function splitDeriver({ properties, apartments, tenants, personsChanges }: AptCostSyncInput) {
  const aptsOfProperty = (propertyId: string) =>
    apartments.filter((a: any) => String(a["property-id"] ?? a.property_id) === propertyId);

  // Memoized property-level aggregates per (propertyId, year)
  const propPersonDaysCache = new Map<string, number>();
  const personDaysOfProperty = (propertyId: string, year: number): number => {
    const k = `${propertyId}:${year}`;
    let v = propPersonDaysCache.get(k);
    if (v === undefined) {
      v = propertyPersonDays({ apartments, tenants, personsChanges }, propertyId, year).total;
      propPersonDaysCache.set(k, v);
    }
    return v;
  };

  /** null when the key has nothing to derive from, or the data for it is missing.
   *  With `allowVacant`, an apartment nobody lived in that year has a share of 0 persons. */
  return (entry: any, apt: any, schl: string, year: number, allowVacant = false): Split | null => {
    let vacant = false;
    const propertyId = String(apt["property-id"] ?? apt.property_id);
    const property = properties.find((p: any) => String(p.id) === propertyId);
    let verteiler: number;
    let anteil: number;

    if (schl === "Wohnfläche") {
      verteiler = property?.["living-area-m2"] != null && String(property["living-area-m2"]) !== ""
        ? Number(property["living-area-m2"])
        : aptsOfProperty(propertyId)
            .filter((a: any) => a.wohnflaeche != null)
            .reduce((sum: number, a: any) => sum + parseFloat(String(a.wohnflaeche)), 0);
      anteil = apt.wohnflaeche != null ? parseFloat(String(apt.wohnflaeche)) : NaN;
    } else if (schl === "Anzahl Personen") {
      verteiler = personDaysOfProperty(propertyId, year);
      if (entry["tenant-id"] != null) {
        const tenant = tenants.find((tn: any) => String(tn.id) === String(entry["tenant-id"]));
        if (!tenant) return null;
        anteil = tenantPersonDays(tenant, year, personsChanges);
      } else {
        anteil = apartmentPersonDays(apt.id, tenants, year, personsChanges);
        vacant = allowVacant && !tenants.some((tn: any) =>
          String(tn["apartment-id"]) === String(apt.id) && tenantActiveInYear(tn, year));
      }
    } else if (schl === "Wohneinheiten") {
      verteiler = aptsOfProperty(propertyId).length;
      anteil    = entry.schluessel === schl ? Number(entry.anteil ?? 1) : 1; // Anteil bleibt (i.d.R. 1)
    } else {
      return null;
    }

    // Never overwrite stored data with empty/zero derived values
    if (!isFinite(verteiler) || verteiler <= 0 || !isFinite(anteil) || (anteil <= 0 && !vacant)) return null;
    return { verteiler, anteil };
  };
}

/** An entry's euro amount (same formula as ApartmentView.calculateShare). */
function entryValue(total: number, { verteiler, anteil }: Split, method: string, entry: any, tenants: any[], year: number): number {
  let share = (total / verteiler) * anteil;
  if (method !== "person" && method !== "consumed" && entry["tenant-id"] != null) {
    const tenant = tenants.find((tn: any) => String(tn.id) === String(entry["tenant-id"]));
    if (tenant) share = (share * tenantDaysInYear(tenant, year)) / (isLeapYear(year) ? 366 : 365);
  }
  return Math.round(share * 100) / 100;
}

export function computeAptCostSyncUpdates(input: AptCostSyncInput): AptCostUpdate[] {
  const currentYear = new Date().getFullYear();
  // Closed years stay frozen unless the edit explicitly targeted this year
  const edited = editedCheck(input.apartments);
  return staleEntries(input, (entry, apt, year) => year >= currentYear || edited(entry, apt, year));
}

/** The stored entries that no longer match the live data, with their new values. */
function staleEntries(input: AptCostSyncInput, wanted: (entry: any, apt: any, year: number) => boolean): AptCostUpdate[] {
  const { apartments, tenants, allAptCosts, allCosts, expenseTypes } = input;
  const updates: AptCostUpdate[] = [];

  const aptById = new Map(apartments.map((a: any) => [String(a.id), a]));
  const typeMethod = new Map(expenseTypes.map((e: any) => [e.key, e["distribution-method"]]));
  const split = splitDeriver(input);
  const edited = editedCheck(apartments);

  for (const entry of allAptCosts) {
    const schl = entry.schluessel;
    if (schl !== "Wohnfläche" && schl !== "Anzahl Personen" && schl !== "Wohneinheiten") continue;

    const apt = aptById.get(String(entry["apartment-id"]));
    if (!apt) continue;
    const propertyId = String(apt["property-id"] ?? apt.property_id);
    const year = Number(entry.year);
    if (!year) continue;

    if (!wanted(entry, apt, year)) continue;
    // Such an apartment pays its own fixed percentage (Verteiler 100), whoever lives there
    if (apt.special && has(apt["special-key"]) && (schl === "Anzahl Personen" || Number(entry.verteiler) === 100)) continue;

    const derived = split(entry, apt, schl, year);
    if (!derived) continue;
    const { verteiler: newVerteiler, anteil: newAnteil } = derived;

    const propertyCosts = allCosts.filter((c: any) => String(c["property-id"]) === propertyId);
    const propTotal = propertyCostTotal(propertyCosts, entry.line, year);
    const method = lineMethodFor(propertyCosts, entry.line, year, typeMethod.get(entry.line));
    const newValue = propTotal != null
      ? entryValue(propTotal, derived, method, entry, tenants, year)
      : Number(entry.value ?? 0);

    const oldVerteiler = Number(entry.verteiler ?? 0);
    const oldAnteil    = Number(entry.anteil ?? 0);
    const oldValue     = Number(entry.value ?? 0);
    if (
      Math.abs(newVerteiler - oldVerteiler) > EPS ||
      Math.abs(newAnteil - oldAnteil) > EPS ||
      Math.abs(newValue - oldValue) > EPS
    ) {
      updates.push({
        id: String(entry.id),
        value: newValue,
        verteiler: newVerteiler,
        anteil: newAnteil,
        key: `${entry.id}:${newVerteiler}:${newAnteil}:${newValue}`,
        year,
        edited: edited(entry, apt, year),
      });
    }
  }

  return updates;
}

/**
 * A closed year's saved shares by persons that divide the cost differently than
 * the persons recorded today would. They are never corrected silently; the
 * landlord is shown them and decides.
 */
export function outdatedPersonShares(input: AptCostSyncInput, propertyId: string, year: number): { updates: AptCostUpdate[]; codes: string[] } {
  if (year >= new Date().getFullYear()) return { updates: [], codes: [] };
  const codes = new Set<string>();
  const updates = staleEntries(input, (entry, apt, entryYear) =>
    entryYear === year && entry.schluessel === "Anzahl Personen" && !entry.skip && !apt.special && Number(entry.verteiler) > 0
      && String(apt["property-id"] ?? apt.property_id) === String(propertyId),
  ).filter(u => {
    const entry = input.allAptCosts.find((e: any) => String(e.id) === u.id);
    // 1 of 4 persons is the same share as 365 of 1460 person-days.
    if (Math.abs(Number(entry.anteil) / Number(entry.verteiler) - u.anteil / u.verteiler) < 1e-5) return false;
    codes.add(String(input.apartments.find((a: any) => String(a.id) === String(entry["apartment-id"]))?.code ?? "—"));
    return true;
  });
  return { updates, codes: [...codes].sort((a, b) => a.localeCompare(b, "de", { numeric: true })) };
}

// ── Changing a property cost ────────────────────────────────────────────────

export type CostChange = { propertyId: string; line: string; year: number; value: number; schluessel?: string | null };

export type CostChangePlan = {
  allocations: { id: string; value: number; verteiler?: number; anteil?: number; schluessel?: string }[];
  /** Entries that no longer say anything, because consumption has to be entered by hand. */
  removed: string[];
  recalculated: number;       // apartments switched to the new key
  fixed: number;              // apartments whose hand-entered amount stays
  replacesReadings: boolean;  // consumption entered by hand is replaced
  missing: string[];          // apartments lacking the data the new key needs
};

const has = (v: any) => v != null && Number(v) > 0;

/**
 * What a new amount or key for a property cost means for the apartments' stored
 * entries of that year, closed years included: the landlord is changing exactly
 * that year.
 */
export function costAllocation(input: AptCostSyncInput) {
  const { apartments, tenants, allAptCosts, allCosts, expenseTypes } = input;
  const split = splitDeriver(input);

  const context = (propertyId: string, line: string, year: number) => {
    const apts = new Map(apartments
      .filter((a: any) => String(a["property-id"] ?? a.property_id) === String(propertyId))
      .map((a: any) => [String(a.id), a]));
    const costs = allCosts.filter((c: any) => String(c["property-id"]) === String(propertyId));
    const ofLine = allAptCosts.filter((c: any) => c.line === line && apts.has(String(c["apartment-id"])));
    return {
      apts,
      ofLine,
      explicit: costFor(costs, line, year)?.schluessel as string | undefined,
      method: lineMethodFor(costs, line, year, expenseTypes.find((e: any) => e.key === line)?.["distribution-method"]),
      entries: ofLine.filter((c: any) => Number(c.year) === year),
    };
  };

  /** The key in use for a cost; null when the apartments use different ones. Without one
   *  on the cost, it is the one picked in the apartments, in this or else the last year. */
  const currentKey = (propertyId: string, line: string, year: number): string | null => {
    const { explicit, method, ofLine } = context(propertyId, line, year);
    if (explicit) return explicit;
    const keyed  = ofLine.filter((e: any) => !e.skip && Number(e.year) <= year && methodForKey(e.schluessel));
    const latest = Math.max(...keyed.map((e: any) => Number(e.year)));
    const used   = new Set<string>(keyed.filter((e: any) => Number(e.year) === latest).map((e: any) => e.schluessel));
    return used.size === 0 ? keyForMethod(method) : used.size === 1 ? [...used][0] : null;
  };

  const plan = (change: CostChange): CostChangePlan => {
    const { propertyId, line, year, value } = change;
    const { apts, method, entries } = context(propertyId, line, year);
    const newKey = change.schluessel && change.schluessel !== currentKey(propertyId, line, year) ? change.schluessel : null;

    const result: CostChangePlan = {
      allocations: [], removed: [], recalculated: 0, fixed: 0, replacesReadings: false, missing: [],
    };
    const recalculated = new Set<string>(), fixed = new Set<string>(), missing = new Set<string>();

    for (const entry of entries) {
      const id     = String(entry.id);
      const aptId  = String(entry["apartment-id"]);
      const apt    = apts.get(aptId);
      const stored = has(entry.verteiler) && entry.anteil != null
        ? { verteiler: Number(entry.verteiler), anteil: Number(entry.anteil) } : null;

      if (!newKey || entry.schluessel === newKey) {
        const newMethod = methodForKey(newKey) ?? method;
        if (stored) result.allocations.push({ id, value: entryValue(value, stored, newMethod, entry, tenants, year), ...stored });
        continue;
      }
      if (!stored && method !== "consumed") { fixed.add(aptId); continue; }
      if (newKey === "Verbraucht") {
        if (!stored) continue; // already an amount entered for the consumption
        if (entry.skip) result.allocations.push({ id, value: Number(entry.value ?? 0), schluessel: newKey });
        else { result.removed.push(id); recalculated.add(aptId); }
        continue;
      }

      const special = apt.special ? { verteiler: 100, anteil: Number(apt["special-key"] ?? 0) } : null;
      const derived = special && has(special.anteil) ? special : split(entry, apt, newKey, year, true);
      if (!derived) {
        if (!entry.skip) missing.add(String(apt.code ?? "—"));
        continue;
      }
      if (method === "consumed" && !entry.skip) result.replacesReadings = true;
      recalculated.add(aptId);
      result.allocations.push({
        id, schluessel: newKey, ...derived,
        value: entryValue(value, derived, methodForKey(newKey)!, entry, tenants, year),
      });
    }
    return { ...result, recalculated: recalculated.size, fixed: fixed.size, missing: [...missing] };
  };

  /** What counts for a line and year once `change` is saved; `id` is the cost it replaces. */
  const totalAfter = ({ propertyId, line, year, value }: CostChange, id?: string): number | null => {
    const changed = { "property-id": propertyId, line, year, value };
    const there = allCosts.filter((c: any) =>
      String(c["property-id"]) === String(propertyId) && c.line === line && Number(c.year) === Number(year));
    const after = there.some((c: any) => String(c.id) === id)
      ? there.map((c: any) => String(c.id) === id ? { ...c, value } : c) : [...there, changed];
    return countedCosts(after)[0]?.value ?? null;
  };

  /** The plan as extra fields for the create/update command of a cost; `id` is
   *  the cost being changed, if there is one already. */
  const commandFields = (change: CostChange, id?: string) => {
    const total = totalAfter(change, id);
    if (total == null) return { allocations: [], removedAllocations: [] };
    const { allocations, removed } = plan({ ...change, value: Number(total) });
    return { allocations, removedAllocations: removed };
  };

  const personDays = (propertyId: string, year: number): PropertyPersonDays => propertyPersonDays(input, propertyId, year);
  const outdatedPersons = (propertyId: string, year: number) => outdatedPersonShares(input, propertyId, year);

  return { currentKey, plan, commandFields, personDays, outdatedPersons };
}

export type CostAllocation = ReturnType<typeof costAllocation>;
