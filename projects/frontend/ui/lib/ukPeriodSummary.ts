import { findByRef, refId } from "./occupancy";

/**
 * A UK landlord's figures for one Making Tax Digital period, from the rent and
 * costs already recorded plus manual entries. Rent carries its exact month.
 * Costs are only recorded per year, so they are spread evenly over the days of
 * the tax year. All dates are treated as UTC, so the result does not depend on
 * the browser's time zone.
 */
export type UkPeriodData = {
  properties: any[];
  apartments: any[];
  tenants: any[];
  rentPayments: any[];
  costs: any[];
  expenseTypes: any[];
  manualIncomes: any[];
  manualExpenses: any[];
  connection: any;
};

const DAY_MS = 86400000;
const num = (v: any): number => Number(v) || 0;
const sum = (values: number[]): number => values.reduce((s, v) => s + v, 0);
const time = (iso: string): number => new Date(iso).getTime();

export function ukPeriodSummary(data: UkPeriodData, periodStart: string, periodEnd: string) {
  const start = time(periodStart), end = time(periodEnd);
  const startYear = new Date(start).getUTCFullYear(), endYear = new Date(end).getUTCFullYear();
  const within = (t: number) => t >= start && t <= end;

  const taxYear = start < Date.UTC(startYear, 3, 6) ? startYear - 1 : startYear;
  const taxYearDays = (Date.UTC(taxYear + 1, 3, 5) - Date.UTC(taxYear, 3, 6)) / DAY_MS + 1;
  const periodShare = ((end - start) / DAY_MS + 1) / taxYearDays;

  const fromRent = sum(data.rentPayments
    .filter((p) => p.year && p.month && !p["not-paid"] && within(Date.UTC(p.year, p.month - 1, 15)))
    .map((p) => num(p.kaltmiete) + num(p["nebenkosten-warm"])));
  const inPeriod = (list: any[]) => list.filter((x) => x["period-start"] && within(time(x["period-start"])));
  const manualIncome = sum(inPeriod(data.manualIncomes).map((i) => num(i.amount)));

  const categories = new Map(data.expenseTypes.map((et) => [et.key, et["hmrc-category"]]));
  const expenses: Record<string, number> = {};
  let fromCosts = 0, fromManual = 0;
  for (const cost of data.costs) {
    const category = categories.get(cost.line);
    if (!category || ![startYear, endYear].includes(Number(cost.year))) continue;
    const share = num(cost.value) * periodShare;
    expenses[category] = (expenses[category] ?? 0) + share;
    fromCosts += share;
  }
  for (const e of inPeriod(data.manualExpenses)) {
    expenses[e.category] = (expenses[e.category] ?? 0) + num(e.amount);
    fromManual += num(e.amount);
  }

  const months: [number, number][] = [];
  for (let y = startYear, m = new Date(start).getUTCMonth() + 1;
    y < endYear || (y === endYear && m <= new Date(end).getUTCMonth() + 1);
    m === 12 ? (y++, m = 1) : m++) months.push([y, m]);
  const paid = new Set(data.rentPayments.map((p) => `${refId(p["apartment-id"])}|${Number(p.year)}|${Number(p.month)}`));
  const missingRent = data.tenants.flatMap((tenant) => {
    const from = tenant["start-date"] ? time(tenant["start-date"]) : -Infinity;
    const until = tenant["end-date"] ? time(tenant["end-date"]) : Infinity;
    const aptId = refId(tenant["apartment-id"]);
    return months
      .filter(([y, m]) => from <= Date.UTC(y, m, 0) && until >= Date.UTC(y, m - 1, 1) && !paid.has(`${aptId}|${y}|${m}`))
      .map(([year, month]) => ({
        "tenant-id": refId(tenant), "apartment-id": aptId ?? "",
        "apartment-code": findByRef(data.apartments, aptId)?.code, year, month,
      }));
  });

  const { connected, nino } = data.connection ?? {};
  const issues: { key: string; severity: "error" | "warning"; count?: number; details?: any[] }[] = [];
  if (!connected) issues.push({ key: "not-connected", severity: "error" });
  else if (!nino) issues.push({ key: "no-nino", severity: "error" });
  else if (!data.connection["hmrc-business-id"]) issues.push({ key: "no-business-id", severity: "error" });
  if (data.properties.length === 0) issues.push({ key: "no-properties", severity: "error" });
  if (missingRent.length > 0) issues.push({ key: "missing-rent-months", severity: "error", count: missingRent.length, details: missingRent });
  if (fromRent + manualIncome <= 0.005 && fromCosts + fromManual <= 0.005) issues.push({ key: "no-activity", severity: "warning" });

  return {
    income: { rentsReceived: fromRent + manualIncome, fromRentPayments: fromRent, fromManualEntries: manualIncome },
    expenses: { ...expenses, fromPropertyCostsProrated: fromCosts, fromManualEntries: fromManual } as Record<string, number>,
    readiness: { ready: !issues.some((i) => i.severity === "error"), issues },
  };
}
