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

/** The cost that counts for `year`: that year's own, else the latest earlier one. */
export function costFor(propertyCosts: any[], line: string, year: number): any | null {
  const ofLine = propertyCosts.filter((c: any) => c.line === line && Number(c.year) <= year);
  return ofLine.find((c: any) => Number(c.year) === year)
    ?? ofLine.sort((a: any, b: any) => Number(b.year) - Number(a.year))[0]
    ?? null;
}

export function lineMethodFor(propertyCosts: any[], line: string, year: number, typeMethod?: string | null): string {
  return methodForKey(costFor(propertyCosts, line, year)?.schluessel) ?? typeMethod ?? "living-area";
}

/** The expense types with the method each one has for this property's costs in `year`. */
export function withCostMethods<T extends { key: string }>(expenseTypes: T[], propertyCosts: any[], year: number): T[] {
  return expenseTypes.map((et: any) =>
    ({ ...et, "distribution-method": lineMethodFor(propertyCosts, et.key, year, et["distribution-method"]) }));
}
