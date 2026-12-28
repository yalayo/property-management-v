import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { computeTenantYearNet, resolveTenantLine } from "./nebenkostenCalc.js";
import { buildNkExplanation } from "./nebenkostenExplain.js";
import { stepTexts, summaryTexts, toPdfText, withLineNames } from "./nebenkostenExplainText.js";
import { expenseTypeName } from "./expenseTypeName";

const YEAR = 2025;
const METHODS: Record<string, string> = {
  tax: "living-area", water: "person", heating: "consumed", lift: "living-area",
};
const lineMethod = (k: string) => METHODS[k] ?? "living-area";

const property = { id: "p1", name: "Musterhaus" };
const apts = [
  { id: "a1", "property-id": "p1", code: "EG links" },
  { id: "a2", "property-id": "p1", code: "EG rechts" },
  { id: "a3", "property-id": "p1", code: "Whg Zimmermann" },
];
const me    = { id: "t1", "apartment-id": "a1", "first-name": "Maria", "last-name": "Schmidt" };
const half  = { ...me, "start-date": "2025-07-01" }; // 184 days
const hans  = { id: "t2", "apartment-id": "a2", "first-name": "Hans", "last-name": "Neugebauer" };
const erika = { id: "t3", "apartment-id": "a3", "first-name": "Erika", "last-name": "Zimmermann" };

const cost  = (line: string, value: number, extra = {}) => ({ "property-id": "p1", line, year: YEAR, value, ...extra });
const entry = (apt: string, tenant: string | null, line: string, verteiler: number | null, anteil: number | null, schluessel: string | null, extra = {}) =>
  ({ "apartment-id": apt, "tenant-id": tenant, line, year: YEAR, value: 0, verteiler, anteil, schluessel, ...extra });

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 0.005, `${actual} ≈ ${expected}`);
}

function share(tenant: any, line: string, costs: any[], entries: any[], apartment: any = apts[0], tenants: any[] = [tenant, hans, erika]) {
  return resolveTenantLine({
    key: line, tenant, apartment, tenants, year: YEAR, propertyCosts: costs,
    aptCosts: entries.filter(e => e["apartment-id"] === apartment.id), method: lineMethod(line),
  });
}

function explain(tenant: any, costs: any[], entries: any[], over: any = {}) {
  const apartments = over.apartments ?? apts;
  return buildNkExplanation({
    year: YEAR, property, apartment: apartments[0], tenant, apartments,
    tenants: over.tenants ?? [tenant, hans, erika],
    propertyCosts: costs, aptCosts: entries.filter(e => e["apartment-id"] === "a1"), allAptCosts: entries,
    rentPayments: over.rentPayments ?? [], prior: over.prior ?? [], settled: 0,
    lineKeys: over.lineKeys ?? [...new Set(costs.map(c => c.line))], lineName: k => k, lineMethod,
  });
}

describe("person lines and the occupancy ratio", () => {
  const costs = [cost("water", 1000)];

  test("person-days are not multiplied by the days a second time", () => {
    // 2 people × 184 days of 2000 person-days
    near(share(half, "water", costs, [entry("a1", "t1", "water", 2000, 368, "Anzahl Personen")]).share, 184);
  });

  test("a full-year tenant is unaffected", () => {
    near(share(me, "water", costs, [entry("a1", "t1", "water", 2000, 730, "Anzahl Personen")]).share, 365);
  });

  test("a plain headcount still needs the days", () => {
    near(share(half, "water", costs, [entry("a1", "t1", "water", 10, 2, "Anzahl Personen")]).share, 200 * 184 / 365);
  });

  test("an entry shared by two tenants is still split by days", () => {
    const before  = { ...me, id: "t0", "end-date": "2025-06-30" };
    const entries = [entry("a1", null, "water", 2000, 730, "Anzahl Personen")];
    const tenants = [before, half, hans];
    near(share(before, "water", costs, entries, apts[0], tenants).share
       + share(half,   "water", costs, entries, apts[0], tenants).share, 365);
  });

  test("a shared entry with one tenant already counts that tenant's days", () => {
    near(share(half, "water", costs, [entry("a1", null, "water", 2000, 368, "Anzahl Personen")]).share, 184);
  });

  test("m² on a person-type line are not mistaken for person-days", () => {
    near(share(half, "water", costs, [entry("a1", "t1", "water", 400, 40, "Wohnfläche")]).share, 100 * 184 / 365);
  });

  test("a special apartment uses its percentage and the days", () => {
    const line = share(half, "water", costs, [entry("a1", "t1", "water", 2000, 368, "Anzahl Personen")], { ...apts[0], special: true, "special-key": 20 });
    near(line.share, 200 * 184 / 365);
  });
});

describe("buildNkExplanation", () => {
  const costs = [
    cost("tax", 1000, { "source-file": "bescheid.pdf" }), cost("water", 1000), cost("heating", 3000),
  ];
  const entries = [
    entry("a1", "t1", "tax", 200, 50, "Wohnfläche"),
    entry("a2", "t2", "tax", 200, 60, "Wohnfläche"),
    entry("a3", "t3", "tax", 200, 70, "Wohnfläche"),
    entry("a1", "t1", "water", 1463, 368, "Anzahl Personen"),
    entry("a2", "t2", "water", 1463, 365, "Anzahl Personen"),
    entry("a3", "t3", "water", 1463, 730, "Anzahl Personen"),
    entry("a1", "t1", "heating", null, null, "Verbraucht", { value: 700 }),
    entry("a2", "t2", "heating", null, null, "Verbraucht", { value: 811.11 }),
    entry("a3", "t3", "heating", null, null, "Verbraucht", { value: 922.22 }),
  ];
  const rentPayments = [7, 8, 9, 10, 11, 12].map(month =>
    ({ "apartment-id": "a1", year: YEAR, month, "nebenkosten-warm": 100, ...(month === 12 ? { "not-paid": true } : {}) }));

  test("matches the amount on the statement", () => {
    const { model } = explain(half, costs, entries, { rentPayments });
    const net = computeTenantYearNet({
      tenant: half, apartment: apts[0], tenants: [half, hans, erika], year: YEAR, propertyCosts: costs,
      aptCosts: entries.filter(e => e["apartment-id"] === "a1"), rentPayments, lineMethod,
    });
    near(model.result, net!);
    near(model.prepaymentTotal, 500);
    assert.equal(model.provisional, false);
  });

  test("earlier open balances are part of the result", () => {
    const base = explain(half, costs, entries, { rentPayments }).model.result;
    near(explain(half, costs, entries, { rentPayments, prior: [{ year: 2024, pending: 42 }] }).model.result, base + 42);
  });

  test("steps multiply out to the share", () => {
    const { model } = explain(half, costs, entries);
    for (const l of model.lines.filter(l => l.fullYearAmount != null)) {
      near(l.fullYearAmount! * (l.prorated ? model.days / model.yearDays : 1), l.share);
    }
    assert.deepEqual(model.lines.map(l => l.prorated), [true, false, false]);
  });

  test("living area lists every apartment and names the unassigned rest", () => {
    const c = explain(half, costs, entries).model.lines[0].comparison!;
    assert.equal(c.combined, false);
    assert.deepEqual(c.rows.map(r => r.amount), [250, 300, 350]);
    near(c.unassigned, 100);
  });

  test("persons and consumption only show the neighbours combined", () => {
    const { model } = explain(half, costs, entries);
    for (const line of model.lines.slice(1)) {
      assert.equal(line.comparison!.combined, true);
      assert.deepEqual(line.comparison!.rows.map(r => r.kind), ["own", "others"]);
    }
    assert.equal(model.lines[1].comparison!.rows[1].units, 1095);
  });

  test("nothing about a single neighbour leaks into the model", () => {
    const json = JSON.stringify(explain(half, costs, entries, { rentPayments }).model);
    for (const secret of ["Hans", "Neugebauer", "Erika", "Zimmermann", "\"t2\"", "\"t3\"", "\"a2\"", "\"a3\"", "811.11", "922.22", ":365,\"percent", ":730"]) {
      assert.ok(!json.includes(secret), `leaked ${secret}`);
    }
  });

  test("a lone neighbour is not described as 'all others'", () => {
    const { model } = explain(half, costs, entries, { apartments: apts.slice(0, 2) });
    assert.equal(model.lines[1].comparison, null);
    assert.equal(model.lines[2].comparison, null);
    assert.equal(model.lines[0].comparison!.rows.length, 2);
  });

  test("a neighbour split by persons is not listed on an area line", () => {
    const mixed = entries.map(e => e.line === "tax" && e["apartment-id"] === "a2" ? { ...e, verteiler: 1463, anteil: 365, schluessel: "Anzahl Personen" } : e);
    const c = explain(half, costs, mixed).model.lines[0].comparison!;
    assert.equal(c.combined, true);
    assert.equal(c.rows[1].units, null);
  });

  test("the previous tenant of the same apartment counts as a neighbour", () => {
    const before = { ...me, id: "t0", "end-date": "2025-06-30" };
    const withBefore = [...entries, entry("a1", "t0", "water", 1463, 181, "Anzahl Personen")];
    const rows = explain(half, costs, withBefore, { tenants: [before, half, hans, erika] }).model.lines[1].comparison!.rows;
    assert.equal(rows[0].units, 368);
    assert.equal(rows[1].units, 1095 + 181);
  });

  test("a cost carried over from an earlier year says so", () => {
    const [line] = explain(me, [{ ...costs[0], year: 2023 }], entries, { lineKeys: ["tax"] }).model.lines;
    assert.equal(line.costYear, 2023);
    assert.equal(line.receipt, "bescheid.pdf");
    near(line.share, 250);
  });

  test("special, fixed and missing lines", () => {
    const special = explain(half, costs, entries, { apartments: [{ ...apts[0], special: true, "special-key": 10 }, ...apts.slice(1)] }).model.lines[0];
    assert.equal(special.basis, "special");
    near(special.share, 100 * 184 / 365);

    const fixed = explain(half, [cost("lift", 500)], [entry("a1", "t1", "lift", null, null, null, { value: 80 })]).model.lines[0];
    assert.equal(fixed.basis, "fixed");
    near(fixed.share, 80 * 184 / 365);

    const missing = explain(half, [cost("lift", 500)], []).model;
    assert.equal(missing.lines[0].basis, "missing");
    assert.equal(missing.provisional, true);
  });

  test("an apartment that skips a line is left out of the comparison", () => {
    const skipped = entries.map(e => e.line === "tax" && e["apartment-id"] === "a2" ? { ...e, skip: true } : e);
    const { model, checks } = explain(half, costs, skipped);
    assert.equal(model.lines[0].comparison!.rows.length, 2);
    assert.deepEqual(checks, []);
  });

  test("checks tell the landlord what does not add up", () => {
    const odd = entries
      .filter(e => !(e.line === "heating" && e["apartment-id"] === "a3"))
      .map(e => e.line === "tax" && e["apartment-id"] === "a2" ? { ...e, verteiler: 100, anteil: 90 } : e);
    const types = explain(half, costs, odd).checks.map(c => c.type).sort();
    assert.deepEqual(types, ["different-verteiler", "missing-entries", "over-allocated"]);
  });
});

describe("explanation texts", () => {
  const texts = { t: (key: string, opts?: any) => `${key} ${JSON.stringify(opts ?? {})}`, has: () => false, locale: "de-DE" };

  test("a part-year tenant sees the day step only where days were applied", () => {
    const { model } = explain(half, [cost("tax", 1000), cost("water", 1000)], [
      entry("a1", "t1", "tax", 200, 50, "Wohnfläche"), entry("a1", "t1", "water", 2000, 368, "Anzahl Personen"),
    ]);
    const keys = model.lines.map(l => stepTexts(l, model, texts).map(s => s.split(" ")[0]));
    assert.deepEqual(keys, [
      ["steps.area", "steps.amountKeyed", "steps.days"],
      ["steps.persons", "steps.amountKeyed", "steps.daysIncluded"],
    ]);
  });

  test("payments already made on an additional payment are mentioned", () => {
    const { model } = explain(me, [cost("tax", 1000)], [entry("a1", "t1", "tax", 200, 50, "Wohnfläche")]);
    assert.equal(summaryTexts(model, texts).after.length, 0);
    assert.match(summaryTexts({ ...model, settled: 100 }, texts).after[0], /summary\.settled.*150,00/);
  });

  test("cost names follow the language of the PDF", () => {
    const { model } = explain(me, [cost("tax", 1000), cost("custom", 10)], []);
    const types = [{ key: "tax", "name-de": "Grundsteuer", "name-en": "Property tax" }, { key: "custom", "name-de": "Gartenpflege" }];
    const names = (lang: "de" | "en") => withLineNames(model, types, lang).lines.map(l => l.name);
    assert.deepEqual(names("de"), ["Grundsteuer", "Gartenpflege"]);
    assert.deepEqual(names("en"), ["Property tax", "Gartenpflege"]);
  });

  test("an expense type without a name in the current language uses the German one", () => {
    assert.equal(expenseTypeName({ key: "x", "name-de": "Garten", "name-en": "Garden" }, "en"), "Garden");
    assert.equal(expenseTypeName({ key: "x", "name-de": "Garten", "name-en": "" }, "en-GB"), "Garten");
    assert.equal(expenseTypeName({ key: "x", "name-en": "Garden" }, "de"), "Garden");
    assert.equal(expenseTypeName({ key: "x" }, "de"), "x");
  });

  test("PDF text keeps German and falls back for letters the font lacks", () => {
    assert.equal(toPdfText("Größe: 78 m² × 2 ÷ 3 · € 5 „ja“ – A\u00a0B"), "Größe: 78 m² × 2 ÷ 3 · € 5 „ja“ – A\u00a0B");
    assert.equal(toPdfText("Łukasz Dvořák, Ayşe Yılmaz"), "Lukasz Dvorák, Ayse Yilmaz");
    assert.equal(toPdfText("− 5\nzwei 😀"), "– 5 zwei ?");
  });
});
