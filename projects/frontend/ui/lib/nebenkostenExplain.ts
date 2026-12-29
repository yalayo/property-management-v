// Turns one tenant's Nebenkostenabrechnung into a step-by-step explanation.
//
// `model` is plain JSON and already anonymised: it is what a tenant gets to
// see, so nothing that identifies or describes another household may go in
// (names, ids, move dates, number of residents, consumption). `checks` are
// hints for the landlord only and must never be shown to a tenant.

import {
  displaySchluesselFor, isLeapYear, isLineSkipped, resolveTenantLine, tenantActiveMonthsFor, tenantDaysInYear,
  tenantDisplayName,
} from "./nebenkostenCalc";
import type { TenantLine } from "./nebenkostenCalc";
import { costFor } from "./costKey";
import { prepaymentInMonth, recordedRentMonths } from "./rentPayments";

export type Basis =
  | "area" | "persons" | "units" | "mea"  // split by a key
  | "other"                               // split by a key we have no wording for
  | "special"                             // fixed percentage agreed for the apartment
  | "consumption"                         // measured, entered directly
  | "fixed"                               // amount entered by hand
  | "missing";                            // nothing recorded yet

export type ComparisonRow = {
  kind: "own" | "apartment" | "others";
  label: string | null;         // apartment code; null = "Wohnung <position>"
  position: number;
  units: number | null;
  percent: number;
  amount: number;               // for the whole year
};

export type ExplainedLine = {
  key: string;
  name: string;
  basis: Basis;
  schluessel: string | null;
  total: number | null;
  refunded: number;             // already deducted from the total
  costYear: number | null;      // differs from the statement year when carried over
  receipt: string | null;
  buildingUnits: number | null;
  ownUnits: number | null;
  personDays: boolean;          // persons only: units are person-days, not a headcount
  percent: number | null;
  fullYearAmount: number | null;
  prorated: boolean;            // days / yearDays was applied as its own step
  share: number;
  comparison: {
    rows: ComparisonRow[];
    combined: boolean;          // neighbours merged into one row for privacy
    unassigned: number;         // building total minus all rows; negative = over-allocated
  } | null;
};

export type NkExplanation = {
  year: number;
  tenantName: string;
  apartmentCode: string;
  propertyName: string;
  days: number;
  yearDays: number;
  provisional: boolean;
  lines: ExplainedLine[];
  totalShare: number;
  prepayments: { month: number; amount: number; recorded: boolean }[];
  prepaymentTotal: number;
  prior: { year: number; amount: number }[];
  result: number;               // > 0 tenant owes, < 0 tenant gets money back
  settled: number;
};

export type ExplanationCheck =
  | { type: "missing-entries"; line: string; codes: string[] }
  | { type: "over-allocated"; line: string; amount: number }
  | { type: "different-verteiler"; line: string }
  | { type: "schluessel-mismatch"; line: string; schluessel: string };

export type ExplanationInput = {
  year: number;
  property: any;
  apartment: any;
  tenant: any;
  apartments: any[];
  tenants: any[];
  propertyCosts: any[];
  aptCosts: any[];              // this apartment's entries, the same ones the statement uses
  allAptCosts: any[];
  rentPayments: any[];
  prior: { year: number; pending: number }[];
  settled: number;
  lineKeys: string[];
  lineName: (key: string) => string;
  lineMethod: (key: string) => string;
};

const EPS = 0.005;

const daysOf = (year: number) => isLeapYear(year) ? 366 : 365;

const idOf = (e: any) => String(e?.id ?? e?.["db/id"] ?? "");

function keyedBasis(schluessel: any, method: string): Basis {
  switch (schluessel) {
    case "Wohnfläche":      return "area";
    case "Anzahl Personen": return "persons";
    case "Wohneinheiten":   return "units";
    case "MEA":             return "mea";
    case "Verbraucht":      return "consumption";
  }
  if (schluessel && schluessel !== "Besondere Verteilung") return "other";
  return method === "person" ? "persons" : "area";
}

function basisOf(line: TenantLine): Basis {
  if (line.method === "consumed") return line.entry ? "consumption" : "missing";
  if (line.isSpecial) return line.propTotal && line.specialKey > 0 ? "special" : "missing";
  if (!line.entry) return "missing";
  if (line.propTotal && line.verteiler > 0 && line.anteil > 0) return keyedBasis(line.entry.schluessel, line.method);
  return "fixed";
}

const PUBLIC_BASES: Basis[] = ["area", "units", "mea", "special"];

type Allocation = { apartment: any; basis: Basis; units: number | null; amount: number; verteiler: number | null };

/** What an apartment was allocated for the whole year, or null if nothing is recorded. */
function allocationOf(apartment: any, entries: any[], method: string, propTotal: number, year: number): Allocation | null {
  const special = !!apartment.special && method !== "consumed";
  if (special) {
    const percent = Number(apartment["special-key"]);
    return percent > 0 ? { apartment, basis: "special", units: null, amount: propTotal * percent / 100, verteiler: null } : null;
  }
  // Each tenant of the year has their own entry; a shared one only counts when there are none.
  const own  = entries.filter((c: any) => c["tenant-id"] != null);
  const used = own.length > 0 ? own : entries.slice(0, 1);
  if (used.length === 0) return null;
  const sum = (attr: string) => used.reduce((s: number, c: any) => s + Number(c[attr] ?? 0), 0);
  if (method === "consumed") return { apartment, basis: "consumption", units: null, amount: sum("value"), verteiler: null };

  const verteiler = Number(used[0].verteiler ?? 0);
  if (!(verteiler > 0) || !(Number(used[0].anteil) > 0)) {
    return { apartment, basis: "fixed", units: null, amount: sum("value"), verteiler: null };
  }
  const basis = keyedBasis(used[0].schluessel, method);
  // Person-days add up over the tenants of a year; m², units and headcounts describe the apartment.
  const units = basis === "persons" && verteiler >= daysOf(year) ? sum("anteil") : Number(used[0].anteil);
  return { apartment, basis, units, amount: propTotal * units / verteiler, verteiler };
}

/** Codes are free text, so one could contain a resident's name. */
function safeLabel(apartment: any, tenants: any[]): string | null {
  const code = String(apartment.code ?? "").trim();
  if (!code) return null;
  const lower = code.toLowerCase();
  const named = tenants
    .filter((tn: any) => String(tn["apartment-id"]) === idOf(apartment))
    .flatMap((tn: any) => [tn["first-name"], tn["last-name"], tn.name])
    .flatMap((n: any) => String(n ?? "").toLowerCase().split(/[\s,]+/))
    .some((part: string) => part.length >= 3 && lower.includes(part));
  return named ? null : code;
}

function compare(
  line: TenantLine, basis: Basis, name: string, input: ExplanationInput, checks: ExplanationCheck[],
): ExplainedLine["comparison"] {
  const { year, property, apartment, tenants, allAptCosts } = input;
  const { propTotal, method } = line;
  if (!(propTotal > 0) || basis === "missing" || basis === "fixed") return null;

  const aptId      = idOf(apartment);
  const forLine    = allAptCosts.filter((c: any) => c.line === line.key && Number(c.year) === year);
  const entriesOf  = (id: string) => forLine.filter((c: any) => String(c["apartment-id"]) === id);
  const neighbours = input.apartments
    .filter((a: any) => String(a["property-id"]) === idOf(property) && idOf(a) !== aptId)
    .filter((a: any) => !isLineSkipped(entriesOf(idOf(a)), line.key, year));

  const missing: string[] = [];
  const others: Allocation[] = [];
  for (const a of neighbours) {
    const alloc = allocationOf(a, entriesOf(idOf(a)), method, propTotal, year);
    if (alloc) others.push(alloc); else missing.push(String(a.code ?? "—"));
  }
  if (missing.length > 0) checks.push({ type: "missing-entries", line: name, codes: missing });
  if (line.verteiler > 0 && others.some(o => o.verteiler != null && Math.abs(o.verteiler - line.verteiler) > EPS)) {
    checks.push({ type: "different-verteiler", line: name });
  }

  const special   = basis === "special";
  const ownAmount = method === "consumed" ? line.share
    : special ? propTotal * line.specialKey / 100
    : propTotal * line.anteil / line.verteiler;

  // Someone else who lived in this same apartment during the year is a neighbour
  // too: their person-days or consumption belong to "others", not to this tenant.
  const perPerson = basis === "persons" || basis === "consumption";
  if (perPerson) {
    const coTenants = entriesOf(aptId).filter((c: any) => c["tenant-id"] != null && String(c["tenant-id"]) !== String(input.tenant.id));
    const alloc = coTenants.length > 0 && line.entry?.["tenant-id"] != null
      ? allocationOf(apartment, coTenants, method, propTotal, year) : null;
    if (alloc) others.push(alloc);
  }

  const unassigned = propTotal - ownAmount - others.reduce((s, o) => s + o.amount, 0);
  if (unassigned < -1) checks.push({ type: "over-allocated", line: name, amount: -unassigned });

  const percentOf = (amount: number) => amount / propTotal * 100;
  const own: ComparisonRow = {
    kind: "own", label: null, position: 0,
    units: method === "consumed" || special ? null : line.anteil,
    percent: percentOf(ownAmount), amount: ownAmount,
  };

  const listable = PUBLIC_BASES.includes(basis) && others.every(o => PUBLIC_BASES.includes(o.basis));
  if (listable) {
    if (others.length === 0) return null;
    const sorted = [...others].sort((a, b) =>
      String(a.apartment.code ?? "").localeCompare(String(b.apartment.code ?? ""), "de", { numeric: true }));
    const rows = sorted.map((o, i): ComparisonRow => ({
      kind: "apartment", label: safeLabel(o.apartment, tenants), position: i + 1,
      // A neighbour split by something else than this line's key has no comparable number.
      units: o.basis === basis ? o.units : null, percent: percentOf(o.amount), amount: o.amount,
    }));
    return { rows: [own, ...rows], combined: false, unassigned };
  }

  // One single other household: "all others together" would describe exactly them.
  if (others.length < 2) return null;
  const amount = others.reduce((s, o) => s + o.amount, 0);
  const units  = basis === "persons" && others.every(o => o.units != null && o.basis === "persons")
    ? others.reduce((s, o) => s + (o.units ?? 0), 0) : null;
  return {
    rows: [own, { kind: "others", label: null, position: 1, units, percent: percentOf(amount), amount }],
    combined: true,
    unassigned,
  };
}

function explainLine(key: string, input: ExplanationInput, checks: ExplanationCheck[]): ExplainedLine {
  const { year, tenant, apartment, tenants, propertyCosts, aptCosts, lineMethod, lineName } = input;
  const name  = lineName(key);
  const line  = resolveTenantLine({ key, tenant, apartment, tenants, year, propertyCosts, aptCosts, method: lineMethod(key) });
  const basis = basisOf(line);
  const schluessel = displaySchluesselFor(line.isSpecial, line.method, line.entry?.schluessel);

  const cost = costFor(propertyCosts, key, year);

  const split = basis === "area" || basis === "persons" || basis === "units" || basis === "mea" || basis === "other"
    || (basis === "consumption" && line.method !== "consumed");
  const percent = basis === "special" ? line.specialKey : split ? line.anteil / line.verteiler * 100 : null;
  const expected = ({ person: "persons", units: "units", mea: "mea" } as Record<string, Basis>)[line.method] ?? "area";
  if (split && basis !== expected
      && (["area", "persons", "consumption"].includes(basis) || expected === "units" || expected === "mea")) {
    checks.push({ type: "schluessel-mismatch", line: name, schluessel: schluessel ?? "" });
  }

  const full = tenantDaysInYear(tenant, year) >= daysOf(year);
  return {
    key, name, basis, schluessel,
    total:          line.propTotal || cost?.refunded ? line.propTotal : null,
    refunded:       cost?.refunded ?? 0,
    costYear:       cost ? Number(cost.year) : null,
    receipt:        cost?.["source-file"] || null,
    buildingUnits:  split ? line.verteiler : null,
    ownUnits:       split ? line.anteil : null,
    personDays:     basis === "persons" && line.verteiler >= daysOf(year),
    percent,
    fullYearAmount: percent != null ? line.propTotal * percent / 100 : basis === "fixed" ? line.value : null,
    prorated:       !full && !line.daysIncluded && line.method !== "consumed" && basis !== "missing",
    share:          line.share,
    comparison:     compare(line, basis, name, input, checks),
  };
}

export function buildNkExplanation(input: ExplanationInput): { model: NkExplanation; checks: ExplanationCheck[] } {
  const { year, property, apartment, tenant, rentPayments, prior, settled, lineKeys } = input;
  const checks: ExplanationCheck[] = [];
  const lines = lineKeys.map(key => explainLine(key, input, checks));

  const payments = rentPayments.filter((r: any) =>
    Number(r.year) === year && String(r["apartment-id"]) === idOf(apartment));
  const recordedMonths = recordedRentMonths(payments, year);
  const prepayments = tenantActiveMonthsFor(tenant, year).map(month => {
    return {
      month,
      recorded: recordedMonths.has(month),
      amount: prepaymentInMonth(payments, year, month),
    };
  });

  const totalShare      = lines.reduce((s, l) => s + l.share, 0);
  const prepaymentTotal = prepayments.reduce((s, p) => s + p.amount, 0);
  const model: NkExplanation = {
    year,
    tenantName:    tenantDisplayName(tenant),
    apartmentCode: String(apartment.code ?? ""),
    propertyName:  String(property.name ?? ""),
    days:          tenantDaysInYear(tenant, year),
    yearDays:      daysOf(year),
    provisional:   lines.length === 0 || lines.some(l => l.basis === "missing") || prepayments.some(p => !p.recorded),
    lines,
    totalShare,
    prepayments,
    prepaymentTotal,
    prior:         prior.map(p => ({ year: p.year, amount: p.pending })),
    result:        totalShare - prepaymentTotal + prior.reduce((s, p) => s + p.pending, 0),
    settled,
  };
  return { model, checks };
}
