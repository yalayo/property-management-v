// Shared Nebenkosten proration/share math, used by every surface that shows or
// pays out a tenant's Nebenkosten share: the apartment's own Kosten tab
// (ApartmentView.tsx, source of truth for what's actually saved), the
// Abrechnungen panels (ApartmentBillingPanel.tsx, NebenkostenAbrechnung.tsx,
// PDF letter generation) and the tenant-centric NebenkostenZahlungen page.
// Keeping this in one place avoids the formula silently drifting between
// those surfaces (which has happened before: a "special" apartment's share
// was computed one way here and another way there).

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Days the tenant occupied the apartment within the given year (clamped to Jan 1 – Dec 31). */
export function tenantDaysInYear(tenant: any, year: number): number {
  const yearStart = new Date(year, 0, 1);
  const yearEnd   = new Date(year, 11, 31);
  const start = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
  const end   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
  const effStart = start < yearStart ? yearStart : start;
  const effEnd   = end   > yearEnd   ? yearEnd   : end;
  return Math.max(0, Math.round((effEnd.getTime() - effStart.getTime()) / 86400000) + 1);
}

/** Months (1-12) in which the tenant was present at least one day in the given year. */
export function tenantActiveMonthsFor(tenant: any, year: number): number[] {
  const start = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : null;
  const end   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : null;
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const mStart   = new Date(year, m - 1, 1);
    const mEnd     = new Date(year, m, 0);
    const effStart = start ?? new Date(year, 0, 1);
    const effEnd   = end   ?? new Date(9999, 11, 31);
    if (effStart <= mEnd && effEnd >= mStart) months.push(m);
  }
  return months;
}

/** A property cost line's value for `year`, inherited from the latest earlier year if unset. */
export function effectiveCostVal(costs: any[], lineKey: string, year: number): number | null {
  const exact = costs.find((c: any) => c.line === lineKey && Number(c.year) === year);
  if (exact) return Number(exact.value);
  const inherited = [...costs]
    .filter((c: any) => c.line === lineKey && Number(c.year) < year)
    .sort((a: any, b: any) => Number(b.year) - Number(a.year))[0];
  return inherited ? Number(inherited.value) : null;
}

/**
 * True when this apartment has explicitly skipped a cost line for a year — it
 * then shouldn't show on the Abrechnung, the PDF letter, or count toward any
 * total. Checks every apt-cost entry for that line/year (tenant-scoped or
 * not): skip is an apartment-level decision ("this unit doesn't pay Aufzug"),
 * not a per-tenant one.
 */
export function isLineSkipped(aptCosts: any[], lineKey: string, year: number): boolean {
  return aptCosts.some((c: any) => c.line === lineKey && Number(c.year) === year && c.skip);
}

export type LineShareInput = {
  method: string;      // "living-area" | "person" | "consumed" | ...
  propTotal: number;   // property's total cost for the line/year (0/unknown if none)
  verteiler: number;
  anteil: number;
  value: number;       // the apartment's own stored entry.value (consumed/manual fallback)
  ratio: number;        // tenant's occupancy ratio for the year (days / days-in-year)
  isSpecial: boolean;   // apartment.special
  specialKey: number;   // apartment["special-key"], NaN if unset
};

/**
 * One cost line's prorated share for a tenant/year. Mirrors ApartmentView.tsx's
 * `calculateShare` (the formula actually used when a cost entry is saved):
 * Verbrauch (consumed) lines are entered manually and just pass the stored
 * value through; a "special" apartment fixes Verteiler at 100 and Anteil at
 * its own Besondersverteilungsschlüssel; everything else uses the generic
 * Gesamtkosten × Anteil ÷ Verteiler proration.
 */
export function calcLineShare(i: LineShareInput): number {
  if (i.method === "consumed") return i.value;
  if (i.isSpecial) {
    return (!isNaN(i.specialKey) && i.propTotal > 0) ? (i.propTotal * i.specialKey / 100) * i.ratio : 0;
  }
  if (i.propTotal > 0 && i.verteiler > 0 && i.anteil > 0) {
    return (i.propTotal * i.anteil / i.verteiler) * i.ratio;
  }
  return i.value * i.ratio;
}

/** Displayed Verteiler for a cost line — special apartments always show 100 except for Verbrauch. */
export function displayVerteilerFor(isSpecial: boolean, method: string, rawVerteiler: any): string | number | null {
  if (isSpecial && method !== "consumed") return "100";
  return rawVerteiler ?? null;
}

/** Displayed Schlüssel — special apartments always show "Wohnfläche" except for Verbrauch ("Verbraucht"). */
export function displaySchluesselFor(isSpecial: boolean, method: string, rawSchluessel: any): string | null {
  if (isSpecial) return method === "consumed" ? "Verbraucht" : "Wohnfläche";
  return rawSchluessel ?? null;
}

/** Displayed Anteil — special apartments show the live Besondersverteilungsschlüssel, not a possibly-stale stored value. */
export function displayAnteilFor(isSpecial: boolean, method: string, rawAnteil: any, specialKey: any): string | number | null {
  if (isSpecial && method !== "consumed") return specialKey ?? null;
  return rawAnteil ?? null;
}

/**
 * A tenant's prorated Nebenkosten total for one apartment/year minus their
 * rent-payment prepayments (Vorauszahlungen) for the months they paid — i.e.
 * the Nachzahlung (positive) or Gutschrift (negative) for that year. Returns
 * null if the tenant had no residency that year or there's no cost data at all.
 */
export function computeTenantYearNet(opts: {
  tenant: any;
  apartment: any;
  year: number;
  propertyCosts: any[];
  aptCosts: any[];
  rentPayments: any[];
  lineMethod: (key: string) => string;
}): number | null {
  const { tenant, apartment, year, propertyCosts, aptCosts, rentPayments, lineMethod } = opts;
  const days = tenantDaysInYear(tenant, year);
  if (days <= 0) return null;
  const yearDays = isLeapYear(year) ? 366 : 365;
  const ratio = days / yearDays;
  const tenantId = String(tenant.id);
  const aptId = apartment?.id != null ? String(apartment.id) : null;

  const lineKeys = new Set<string>();
  propertyCosts.forEach((c: any) => { if (Number(c.year) <= year) lineKeys.add(c.line); });
  if (lineKeys.size === 0) return null;

  const isSpecial  = !!apartment?.special;
  const specialKey = Number(apartment?.["special-key"]);

  let prorated = 0;
  for (const key of lineKeys) {
    if (isLineSkipped(aptCosts, key, year)) continue;
    const tenantEntry = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && String(c["tenant-id"]) === tenantId) ?? null;
    const baseEntry   = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && c["tenant-id"] == null) ?? null;
    const entry       = tenantEntry ?? baseEntry ?? null;
    const value     = Number(entry?.value ?? 0);
    const method    = lineMethod(key);
    const propTotal = effectiveCostVal(propertyCosts, key, year) ?? 0;
    const verteiler = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
    const anteil    = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
    prorated += calcLineShare({ method, propTotal, verteiler, anteil, value, ratio, isSpecial, specialKey });
  }

  const paidInY = new Set(
    rentPayments
      .filter((r: any) => Number(r.year) === year && (!aptId || String(r["apartment-id"]) === aptId))
      .map((r: any) => Number(r.month))
  );
  const prepayment = tenantActiveMonthsFor(tenant, year)
    .filter(m => paidInY.has(m))
    .reduce((sum, m) => {
      const pmt = rentPayments.find((r: any) => Number(r.year) === year && Number(r.month) === m);
      if (pmt?.["not-paid"]) return sum;
      return sum + Number(pmt?.["nebenkosten-warm"] ?? 0);
    }, 0);
  return prorated - prepayment;
}

export function tenantDisplayName(t: any): string {
  return [t["first-name"], t["last-name"]].filter(Boolean).join(" ") || t.name || "Mieter";
}

export function fmtGermanDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}
