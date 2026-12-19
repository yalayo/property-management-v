// Pure Anlage V (Einkünfte aus Vermietung und Verpachtung) number-crunching,
// shared between the single-property detail view and the all-properties
// overview list (components/tax/AnlageV.tsx) — translation-agnostic on
// purpose, so the overview list doesn't need a "tax" i18n namespace just to
// show a readiness badge and a result figure. Mirrors the per-apartment
// readiness philosophy in lib/nebenkostenCalc.ts: compute every input the
// form needs, flag precisely what's missing by a stable key, and let the
// caller decide how to render/translate that.

export type AnlageVWarning =
  | { code: "below50"; pct: number }
  | { code: "below66"; pct: number }
  | { code: "herstellung"; sum: number; threshold: number };

export type AnlageVCheckKey = "buildingValue" | "acqDate" | "income" | "marketRent" | "afaStartDate";

export type AnlageVCheck = { key: AnlageVCheckKey; ok: boolean };

export type AnlageVAfaNote = { code: "proRata"; months: number } | { code: "notYet" } | { code: "done" } | null;

export type AnlageVComputation = {
  // Income
  totalKaltmiete: number;
  totalValueFallback: number;
  totalNK: number;
  garageIncome: number;
  otherIncomeTotal: number;
  totalIncome: number;
  // Deductions
  buildingValue: number;
  afaRate: number;
  afaAmount: number;
  afaNote: AnlageVAfaNote;
  hasAfaStartDate: boolean;
  totalInterest: number;
  erhaltungThisYear: number;
  betriebskostenSum: number;
  verwaltungSum: number;
  sonstigeSum: number;
  otherExpensesTotal: number;
  totalDeductionsRaw: number;
  // §21 Abs. 2 EStG — reduced-rent rule
  marketAnnual: number;
  rentRatio: number | null;
  deductibleFactor: number;
  totalDeductionsEffective: number;
  // Result
  shareFraction: number;
  sharePct: number;
  result: number;
  ownerResult: number;
  // Readiness + warnings
  hasTaxConfig: boolean;
  checks: AnlageVCheck[];
  allReady: boolean;
  warnings: AnlageVWarning[];
};

function parseNum(v: any): number {
  if (v === null || v === undefined || v === "") return 0;
  return parseFloat(String(v).replace(",", ".")) || 0;
}

/** Map an expense-type key onto an Anlage V Werbungskosten line group. */
function costGroup(key: string | undefined): "verwaltung" | "sonstige" | "betriebskosten" {
  const k = (key ?? "").toLowerCase();
  if (k === "sonstiges" || k === "sonstige") return "sonstige";
  if (k.includes("verwaltung")) return "verwaltung";
  return "betriebskosten";
}

export function computeAnlageVForProperty(args: {
  property: any;
  apartments: any[];
  garages: any[];
  allRentPayments: any[];
  allCosts: any[];
  taxConfigs: any[];
  loans: any[];
  maintenances: any[];
  taxIncomes: any[];
  taxExpenses: any[];
  year: number;
}): AnlageVComputation {
  const { property, apartments, garages, allRentPayments, allCosts, taxConfigs, loans, maintenances, taxIncomes, taxExpenses, year } = args;
  const propertyId = String(property.id);

  const propertyApts = apartments.filter(a => String(a["property-id"]) === propertyId);
  const propertyAptIds = new Set(propertyApts.map(a => String(a.id)));
  const propertyGarages = garages.filter(g => String(g["property-id"]) === propertyId);

  // ── Income ──────────────────────────────────────────────────────────────
  const yearPayments = allRentPayments.filter(
    p => Number(p.year) === year && propertyAptIds.has(String(p["apartment-id"]))
  );
  let totalKaltmiete = 0;
  let totalNK = 0;
  let totalValueFallback = 0;
  for (const p of yearPayments) {
    const k = parseNum(p.kaltmiete);
    const nk = parseNum(p["nebenkosten-warm"]);
    if (k > 0 || nk > 0) {
      totalKaltmiete += k;
      totalNK += nk;
    } else {
      totalValueFallback += parseNum(p.value);
    }
  }
  const garageIncome = propertyGarages.reduce((sum, g) => sum + parseNum(g["monthly-rent"]) * 12, 0);
  const yearTaxIncomes = taxIncomes.filter(i => String(i["property-id"]) === propertyId && Number(i.year) === year);
  const otherIncomeTotal = yearTaxIncomes.reduce((sum, i) => sum + parseNum(i.amount), 0);
  const totalIncome = totalKaltmiete + totalNK + totalValueFallback + garageIncome + otherIncomeTotal;

  // ── Operating costs grouped onto Anlage V lines ────────────────────────
  const yearCosts = allCosts.filter(c => String(c["property-id"]) === propertyId && Number(c.year) === year);
  let betriebskostenSum = 0;
  let verwaltungSum = 0;
  let sonstigeSum = 0;
  for (const c of yearCosts) {
    const v = parseNum(c.value);
    const g = costGroup(c.line);
    if (g === "verwaltung") verwaltungSum += v;
    else if (g === "sonstige") sonstigeSum += v;
    else betriebskostenSum += v;
  }

  // ── AfA (depreciation) with pro-rata first year + lifetime cap ─────────
  const taxConfig = taxConfigs.find(c => String(c["property-id"]) === propertyId);
  const buildingValue = parseNum(taxConfig?.["building-value"]);
  const afaRate = taxConfig?.["afa-rate"] !== undefined && taxConfig?.["afa-rate"] !== "" ? parseNum(taxConfig["afa-rate"]) : 2;
  const fullAfa = buildingValue > 0 && afaRate > 0 ? (buildingValue * afaRate) / 100 : 0;
  const afaStart = taxConfig?.["afa-start-date"] ? new Date(taxConfig["afa-start-date"] + "T00:00:00") : null;
  const afaStartYear = afaStart ? afaStart.getFullYear() : null;
  let afaAmount = fullAfa;
  let afaNote: AnlageVAfaNote = null;
  if (afaStartYear != null) {
    const lifetimeYears = afaRate > 0 ? Math.ceil(100 / afaRate) : Infinity;
    if (year < afaStartYear) {
      afaAmount = 0;
      afaNote = { code: "notYet" };
    } else if (year >= afaStartYear + lifetimeYears) {
      afaAmount = 0;
      afaNote = { code: "done" };
    } else if (year === afaStartYear) {
      const monthsInFirstYear = 12 - afaStart!.getMonth(); // Jan=0 → 12 months
      afaAmount = (fullAfa * monthsInFirstYear) / 12;
      if (monthsInFirstYear < 12) afaNote = { code: "proRata", months: monthsInFirstYear };
    }
  }

  // ── Loan interest ───────────────────────────────────────────────────────
  const yearLoans = loans.filter(l => String(l["property-id"]) === propertyId && Number(l.year) === year);
  const totalInterest = yearLoans.reduce((sum, l) => sum + parseNum(l["annual-interest"]), 0);

  // ── Erhaltungsaufwand (maintenance) with multi-year spreading ──────────
  const propertyMaints = maintenances.filter(m => String(m["property-id"]) === propertyId);
  const erhaltungThisYear = propertyMaints.reduce((sum, m) => {
    const startY = Number(m.year);
    const spread = Math.max(1, Math.round(parseNum(m["spread-years"]) || 1));
    if (year >= startY && year < startY + spread) return sum + parseNum(m.amount) / spread;
    return sum;
  }, 0);

  const yearTaxExpenses = taxExpenses.filter(e => String(e["property-id"]) === propertyId && Number(e.year) === year);
  const otherExpensesTotal = yearTaxExpenses.reduce((sum, e) => sum + parseNum(e.amount), 0);

  const totalDeductionsRaw =
    betriebskostenSum + verwaltungSum + sonstigeSum + afaAmount + totalInterest + erhaltungThisYear + otherExpensesTotal;

  // ── 66 % reduced-rent rule (§21 Abs. 2 EStG) ───────────────────────────
  const marketAnnual = propertyApts.reduce((sum, a) => sum + parseNum(a["market-rent"]) * 12, 0);
  const actualKaltAnnual = totalKaltmiete;
  const rentRatio = marketAnnual > 0 && actualKaltAnnual > 0 ? actualKaltAnnual / marketAnnual : null;
  let deductibleFactor = 1;
  const warnings: AnlageVWarning[] = [];
  if (rentRatio != null) {
    const pct = Math.round(rentRatio * 1000) / 10;
    if (rentRatio < 0.5) {
      deductibleFactor = rentRatio;
      warnings.push({ code: "below50", pct });
    } else if (rentRatio < 0.66) {
      warnings.push({ code: "below66", pct });
    }
  }
  const totalDeductionsEffective = totalDeductionsRaw * deductibleFactor;

  // ── Anschaffungsnahe Herstellungskosten (§6 Abs. 1 Nr. 1a EStG) ────────
  const acqDate = property?.["acquisition-date"] ? new Date(property["acquisition-date"] + "T00:00:00") : null;
  const acqYear = acqDate ? acqDate.getFullYear() : null;
  if (acqYear != null && buildingValue > 0) {
    const within3y = propertyMaints
      .filter(m => Number(m.year) >= acqYear && Number(m.year) <= acqYear + 2)
      .reduce((sum, m) => sum + parseNum(m.amount), 0);
    const threshold = 0.15 * buildingValue;
    if (within3y > threshold) {
      warnings.push({ code: "herstellung", sum: within3y, threshold });
    }
  }

  // ── Ownership share ─────────────────────────────────────────────────────
  const rawShare = parseNum(property?.["ownership-share"]);
  const shareFraction = rawShare <= 0 ? 1 : rawShare > 1 ? rawShare / 100 : rawShare;
  const sharePct = Math.round(shareFraction * 1000) / 10;

  const result = totalIncome - totalDeductionsEffective;
  const ownerResult = result * shareFraction;

  // ── Readiness checklist — same philosophy as the Nebenkostenabrechnung:
  // name exactly what's missing instead of a single pass/fail flag, so the
  // user knows precisely what to go fix before the figures above are
  // trustworthy enough to export.
  const checks: AnlageVCheck[] = [
    { key: "buildingValue", ok: buildingValue > 0 },
    { key: "acqDate",       ok: !!property?.["acquisition-date"] },
    { key: "afaStartDate",  ok: !!taxConfig?.["afa-start-date"] },
    { key: "income",        ok: totalIncome > 0 },
    { key: "marketRent",    ok: marketAnnual > 0 },
  ];
  const allReady = checks.every(c => c.ok);

  return {
    totalKaltmiete, totalValueFallback, totalNK, garageIncome, otherIncomeTotal, totalIncome,
    buildingValue, afaRate, afaAmount, afaNote, hasAfaStartDate: !!taxConfig?.["afa-start-date"],
    totalInterest, erhaltungThisYear, betriebskostenSum, verwaltungSum, sonstigeSum, otherExpensesTotal,
    totalDeductionsRaw,
    marketAnnual, rentRatio, deductibleFactor, totalDeductionsEffective,
    shareFraction, sharePct, result, ownerResult,
    hasTaxConfig: !!taxConfig, checks, allReady, warnings,
  };
}
