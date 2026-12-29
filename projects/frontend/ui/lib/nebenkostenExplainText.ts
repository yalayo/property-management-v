// Wording of a Nebenkosten explanation, shared by the on-screen view and the
// PDF so both always say the same. Works only on the anonymised model.

import { expenseTypeName } from "./expenseTypeName";
import type { ComparisonRow, ExplainedLine, NkExplanation } from "./nebenkostenExplain";

export type Texts = {
  t: (key: string, opts?: any) => string;   // keys below "abrechnung.explain"
  has: (key: string) => boolean;
  locale: string;
};

export type Lang = "de" | "en";

/** The same explanation with its cost names in another language. */
export function withLineNames(model: NkExplanation, expenseTypes: any[], lang: Lang): NkExplanation {
  const nameOf = (line: ExplainedLine) => {
    const type = expenseTypes.find((et: any) => et.key === line.key);
    return type ? expenseTypeName(type, lang) : line.name;
  };
  return { ...model, lines: model.lines.map(line => ({ ...line, name: nameOf(line) })) };
}

export type LabelledValue = { label: string; value: string; strong?: boolean };

const fmt = (v: number) => v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const eur     = (v: number) => `€\u00a0${fmt(v)}`;
export const units   = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 2 });
export const percent = (v: number) => `${units(v)}\u00a0%`;

export const outcomeOf = (result: number): "owe" | "credit" | "even" =>
  result > 0.005 ? "owe" : result < -0.005 ? "credit" : "even";

export const subtitle = (model: NkExplanation) =>
  [model.tenantName, model.apartmentCode, model.propertyName].filter(Boolean).join(" · ");

export function summaryTexts(model: NkExplanation, { t }: Texts) {
  const { result, settled } = model;
  const outcome    = outcomeOf(result);
  const priorTotal = model.prior.reduce((s, p) => s + p.amount, 0);
  return {
    before: [
      t("summary.share", { share: eur(model.totalShare), paid: eur(model.prepaymentTotal) }),
      ...(priorTotal > 0.005 ? [t("summary.prior", { amount: eur(priorTotal) })] : []),
    ],
    headline: t(`summary.${outcome}`, { amount: eur(Math.abs(result)) }),
    after: settled > 0.005 && outcome === "owe"
      ? [t("summary.settled", { amount: eur(settled), open: eur(Math.max(0, result - settled)) })] : [],
  };
}

export const howTexts = ({ t }: Texts) => [t("how.costs"), t("how.split"), t("how.prepaid")];

export const periodText = ({ year, days, yearDays }: NkExplanation, { t }: Texts) =>
  days >= yearDays ? t("how.fullYear", { year }) : t("how.partYear", { days, yearDays, year });

export function originTexts(line: ExplainedLine, year: number, { t, has }: Texts): string[] {
  return [
    ...(has(`what.${line.key}`) ? [t(`what.${line.key}`)] : []),
    ...(line.total != null ? [t("origin.total", { total: eur(line.total) })] : []),
    ...(line.refunded > 0 ? [t("origin.refunded", { amount: eur(line.refunded) })] : []),
    ...(line.receipt ? [t("origin.receipt", { receipt: line.receipt })] : []),
    ...(line.costYear != null && line.costYear !== year
      ? [t("origin.carriedOver", { year, costYear: line.costYear })] : []),
  ];
}

export function stepTexts(line: ExplainedLine, model: NkExplanation, { t }: Texts): string[] {
  const { basis, total } = line;
  const { days, yearDays } = model;
  const steps: string[] = [];
  if (line.percent != null && total != null) {
    const building = units(line.buildingUnits ?? 0);
    const own      = units(line.ownUnits ?? 0);
    const share    = percent(line.percent);
    steps.push(t(`steps.${basis === "persons" && !line.personDays ? "headcount" : basis}`, {
      building, own, percent: share, schluessel: line.schluessel, yearDays,
    }));
    steps.push(t(basis === "special" ? "steps.amount" : "steps.amountKeyed", {
      percent: share, total: eur(total), amount: eur(line.fullYearAmount ?? 0), building, own,
    }));
    if (line.personDays && !line.prorated && days < yearDays) steps.push(t("steps.daysIncluded"));
  } else if (basis === "fixed") {
    steps.push(t("steps.fixed", { amount: eur(line.fullYearAmount ?? 0) }));
  } else if (basis === "consumption") {
    steps.push(t("steps.measured", { share: eur(line.share) }));
  }
  if (line.prorated) {
    steps.push(t("steps.days", { days, yearDays, amount: eur(line.fullYearAmount ?? 0), share: eur(line.share) }));
  }
  return steps;
}

export function comparisonLabel(row: ComparisonRow, basis: ExplainedLine["basis"], { t }: Texts): { name: string; detail: string } {
  const name = row.kind === "own" ? t("compare.own")
    : row.kind === "others" ? t("compare.others")
    : row.label ?? t("compare.apartment", { position: row.position });
  return { name, detail: basis === "area" && row.units != null ? ` · ${units(row.units)} m²` : "" };
}

export const shareAndAmount = (share: number, amount: number) => `${percent(share)} · ${eur(amount)}`;

export function prepaymentRows(model: NkExplanation, { t, locale }: Texts): LabelledValue[] {
  return model.prepayments.map(p => ({
    label: new Date(model.year, p.month - 1).toLocaleString(locale, { month: "long" }),
    value: p.recorded ? eur(p.amount) : t("paid.notRecorded"),
  }));
}

export function resultRows(model: NkExplanation, { t }: Texts): LabelledValue[] {
  return [
    { label: t("lines.sum"), value: eur(model.totalShare) },
    { label: t("paid.sum"), value: `− ${eur(model.prepaymentTotal)}` },
    ...model.prior.map(p => ({ label: t("result.prior", { year: p.year }), value: `+ ${eur(p.amount)}` })),
    { label: t(`result.${outcomeOf(model.result)}`), value: eur(Math.abs(model.result)), strong: true },
  ];
}

export const glossary = ({ t }: Texts) =>
  ["gesamtkosten", "schluessel", "verteiler", "anteil", "vorauszahlung", "nachzahlung"]
    .map(k => ({ term: t(`glossary.${k}.term`), text: t(`glossary.${k}.text`) }));

const CP1252_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const LETTERS: Record<string, string> = { "−": "–", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D", "ı": "i", "ẞ": "ß", "\u202f": "\u00a0" };

/** The PDF's built-in fonts only know Windows-1252 and throw on anything else
 *  (e.g. a Polish or Turkish name), so fall back to the closest letter. */
export function toPdfText(text: string): string {
  const encodable = (c: string) => /^[\x20-\x7e\xa0-\xff]$/.test(c) || CP1252_EXTRA.includes(c);
  return Array.from(text.normalize("NFC").replace(/\s*[\r\n\t]+\s*/g, " "), c => {
    if (encodable(c)) return c;
    const plain = LETTERS[c] ?? c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return plain && Array.from(plain).every(encodable) ? plain : "?";
  }).join("");
}
