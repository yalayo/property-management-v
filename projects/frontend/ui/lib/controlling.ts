import { calcLineShare, effectiveCostVal, isLineSkipped } from "./nebenkostenCalc";
import { lineMethodFor } from "./costKey";
import { entityId, refId } from "./occupancy";

/**
 * Objekt-Controlling: one month's income, expenses and surplus per property,
 * plus recurring payments that seem to have been missed. Computed from the
 * lists the client already holds.
 */
export type ControllingData = {
  properties: any[];
  apartments: any[];
  rentPayments: any[];
  costs: any[];
  aptCosts: any[];
  expenseTypes: any[];
  recurringExpenses: any[];
  cashflowEntries: any[];
};

const num = (v: any): number => Number(v) || 0;
const sum = (list: any[], value: (x: any) => number): number => list.reduce((s, x) => s + value(x), 0);
const inMonth = (x: any, year: number, month: number) => Number(x.year) === year && Number(x.month) === month;
const ofProperty = (list: any[], propertyId: string) => list.filter((x) => refId(x["property-id"]) === propertyId);

const MAX_MONTHS_MISSING = 24;

/**
 * Consecutive months right before (year, month) without a payment. The viewed
 * month itself is not counted, it may simply not have been booked yet.
 */
function monthsMissing(year: number, month: number, paid: Set<string>): number {
  let n = 0;
  for (let y = year, m = month; n < MAX_MONTHS_MISSING; n++) {
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
    if (paid.has(`${y}-${m}`)) break;
  }
  return n;
}

function sollIstIssues(recurring: any[], entries: any[], year: number, month: number) {
  return recurring.filter((r) => r.active).flatMap((r) => {
    const id = refId(r)!;
    const paid = new Set(entries
      .filter((e) => refId(e["recurring-expense-id"]) === id)
      .map((e) => `${Number(e.year)}-${Number(e.month)}`));
    const missing = monthsMissing(year, month, paid);
    return missing >= 2
      ? [{ "recurring-expense-id": id, label: r.label, category: r.category, "months-missing": missing }]
      : [];
  });
}

/** The apartment's full-year share of every cost line, independent of who lived there. */
function apartmentAnnualShare(apartment: any, aptCosts: any[], costs: any[], methods: Map<string, string>, year: number): number {
  const lines = [...new Set(costs.filter((c) => Number(c.year) <= year).map((c) => c.line))];
  return sum(lines.filter((line) => !isLineSkipped(aptCosts, line, year)), (line) => {
    const entry = aptCosts.find((c) => c.line === line && Number(c.year) === year && c["tenant-id"] == null);
    return calcLineShare({
      method: lineMethodFor(costs, line, year, methods.get(line)),
      propTotal: effectiveCostVal(costs, line, year) ?? 0,
      verteiler: num(entry?.verteiler),
      anteil: num(entry?.anteil),
      value: num(entry?.value),
      ratio: 1,
      isSpecial: !!apartment.special,
      specialKey: apartment["special-key"] == null ? NaN : Number(apartment["special-key"]),
    });
  });
}

export function propertyMonthlyOverview(data: ControllingData, property: any, year: number, month: number) {
  const propertyId = refId(property)!;
  const apartments = ofProperty(data.apartments, propertyId);
  const aptIds = new Set(apartments.map((a) => String(entityId(a))));
  const costs = ofProperty(data.costs, propertyId);
  const entries = ofProperty(data.cashflowEntries, propertyId);
  const methods = new Map<string, string>(data.expenseTypes.map((et) => [et.key, et["distribution-method"]]));

  const rents = data.rentPayments.filter((p) =>
    aptIds.has(refId(p["apartment-id"]) ?? "") && inMonth(p, year, month) && !p["not-paid"]);
  const monthEntries = entries.filter((e) => inMonth(e, year, month));

  const income = {
    "from-kaltmiete": sum(rents, (p) => num(p.kaltmiete)),
    "from-nebenkosten": sum(rents, (p) => num(p["nebenkosten-warm"])),
    "other-income": sum(monthEntries.filter((e) => e.type === "income"), (e) => num(e.amount)),
  };
  const totalIncome = income["from-kaltmiete"] + income["from-nebenkosten"] + income["other-income"];

  const expenses: Record<string, number> = {};
  for (const e of monthEntries.filter((x) => x.type === "expense")) {
    expenses[e.category] = (expenses[e.category] ?? 0) + num(e.amount);
  }
  const annualShare = sum(apartments, (apt) => apartmentAnnualShare(
    apt, data.aptCosts.filter((c) => refId(c["apartment-id"]) === String(entityId(apt))), costs, methods, year));
  if (annualShare > 0) expenses["nebenkosten-share"] = annualShare / 12;
  const totalExpenses = sum(Object.values(expenses), (v) => v);

  return {
    year,
    month,
    income: { ...income, total: totalIncome },
    expenses: { ...expenses, total: totalExpenses } as Record<string, number>,
    surplus: totalIncome - totalExpenses,
    "soll-ist-issues": sollIstIssues(ofProperty(data.recurringExpenses, propertyId), entries, year, month),
  };
}

export function orgMonthlyOverview(data: ControllingData, year: number, month: number) {
  const perProperty = data.properties.map((property) => ({
    id: String(entityId(property)),
    name: property.name,
    overview: propertyMonthlyOverview(data, property, year, month),
  }));
  return {
    year,
    month,
    "total-income": sum(perProperty, (p) => p.overview.income.total),
    "total-expenses": sum(perProperty, (p) => p.overview.expenses.total),
    surplus: sum(perProperty, (p) => p.overview.surplus),
    "by-property": perProperty.map((p) => ({
      "property-id": p.id,
      "property-name": p.name,
      income: p.overview.income.total,
      expenses: p.overview.expenses.total,
      surplus: p.overview.surplus,
    })),
    "soll-ist-issues": perProperty.flatMap((p) =>
      p.overview["soll-ist-issues"].map((i) => ({ ...i, "property-id": p.id, "property-name": p.name }))),
  };
}
