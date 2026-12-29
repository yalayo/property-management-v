// Which key (Schlüssel) splits a property cost between the apartments.
//
// A key chosen on the cost itself wins; without one the expense type's
// distribution method applies.

const METHOD_BY_KEY: Record<string, string> = {
  "Wohnfläche":      "living-area",
  "Anzahl Personen": "person",
  "Wohneinheiten":   "units",
  "MEA":             "mea",
  "Verbraucht":      "consumed",
};

/** The keys offered on a property cost. MEA is left out: its shares cannot be derived. */
export const COST_KEYS = ["Wohnfläche", "Anzahl Personen", "Wohneinheiten", "Verbraucht"];

export function methodForKey(schluessel?: string | null): string | undefined {
  return schluessel ? METHOD_BY_KEY[schluessel] : undefined;
}

export function keyForMethod(method?: string | null): string {
  return Object.keys(METHOD_BY_KEY).find(k => METHOD_BY_KEY[k] === method) ?? "Wohnfläche";
}

/** Money that came back for a cost, e.g. from a supplier, is kept as a negative cost. */
export const isRefund = (cost: any): boolean => Number(cost?.value) < 0;

const placeOf = (c: any) => `${c["property-id"] ?? ""}|${c.line}|${Number(c.year)}`;

/**
 * What counts for each property, line and year: the first expense recorded
 * there, less all refunds. Further expenses are not added, and a refund alone
 * is not a cost.
 */
export function countedCosts(costs: any[]): any[] {
  const refunds = new Map<string, number>();
  for (const c of costs) if (isRefund(c)) refunds.set(placeOf(c), (refunds.get(placeOf(c)) ?? 0) + Number(c.value));
  const seen = new Set<string>();
  return costs.flatMap((c: any) => {
    const place = placeOf(c);
    if (isRefund(c) || seen.has(place)) return [];
    seen.add(place);
    const refunded = refunds.get(place);
    return [refunded ? { ...c, value: Math.round((Number(c.value) + refunded) * 100) / 100, refunded: -refunded } : c];
  });
}

/** The cost that counts for `year`: that year's own, else the latest earlier one. Refunds are deducted. */
export function costFor(propertyCosts: any[], line: string, year: number): any | null {
  const ofLine = countedCosts(propertyCosts.filter((c: any) => c.line === line && Number(c.year) <= year));
  return ofLine.find((c: any) => Number(c.year) === year)
    ?? ofLine.sort((a: any, b: any) => Number(b.year) - Number(a.year))[0]
    ?? null;
}

/** Like costFor, but falls back to the earliest later year if there is nothing before. */
export function propertyCostTotal(propertyCosts: any[], line: string, year: number): number | null {
  const cost = costFor(propertyCosts, line, year)
    ?? countedCosts(propertyCosts.filter((c: any) => c.line === line)).sort((a: any, b: any) => Number(a.year) - Number(b.year))[0];
  return cost ? Number(cost.value) : null;
}

/** The lines with a cost in `year` or before. */
export function costLinesUntil(propertyCosts: any[], year: number): string[] {
  return [...new Set<string>(propertyCosts.filter((c: any) => Number(c.year) <= year && !isRefund(c)).map((c: any) => c.line))];
}

export function lineMethodFor(propertyCosts: any[], line: string, year: number, typeMethod?: string | null): string {
  return methodForKey(costFor(propertyCosts, line, year)?.schluessel) ?? typeMethod ?? "living-area";
}

/** The expense types with the method each one has for this property's costs in `year`. */
export function withCostMethods<T extends { key: string }>(expenseTypes: T[], propertyCosts: any[], year: number): T[] {
  return expenseTypes.map((et: any) =>
    ({ ...et, "distribution-method": lineMethodFor(propertyCosts, et.key, year, et["distribution-method"]) }));
}
