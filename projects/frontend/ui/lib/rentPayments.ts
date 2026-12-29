// Rent payments of an apartment's month. A month can hold several: part
// payments, one entered by hand next to the one from the bank statement, or a
// payment for the yearly statement that arrived in that month.

import { entityId, occupancyOf, refId, rentOf } from "./occupancy";

/** False for a payment towards the yearly Nebenkosten statement: it pays no month's rent. */
export function isRentPayment(payment: any): boolean {
  return payment["payment-type"] !== "nebenkosten";
}

/** Everything booked in that month, the rent first. */
export function paymentsInMonth(payments: any[], year: number, month: number, apartmentId?: string): any[] {
  return payments
    .filter((p: any) => Number(p.year) === year && Number(p.month) === month
      && (apartmentId === undefined || refId(p["apartment-id"]) === apartmentId))
    .sort((a: any, b: any) =>
      Number(isRentPayment(b)) - Number(isRentPayment(a))
      || String(a.date ?? "").localeCompare(String(b.date ?? ""))
      || String(a.id).localeCompare(String(b.id)));
}

/** The months with a rent payment, including those marked as not paid. */
export function recordedRentMonths(payments: any[], year: number, apartmentId?: string): Set<number> {
  return new Set(payments
    .filter((p: any) => Number(p.year) === year && isRentPayment(p)
      && (apartmentId === undefined || refId(p["apartment-id"]) === apartmentId))
    .map((p: any) => Number(p.month)));
}

/** The Nebenkosten prepayment contained in a month's rent. */
export function prepaymentInMonth(payments: any[], year: number, month: number, apartmentId?: string): number {
  return paymentsInMonth(payments, year, month, apartmentId)
    .filter((p: any) => isRentPayment(p) && !p["not-paid"])
    .reduce((sum: number, p: any) => sum + Number(p["nebenkosten-warm"] ?? 0), 0);
}

/** Who lived in the apartment in that month; when tenants change, the one of the first day. */
export function tenantInMonth(tenants: any[], apartmentId: string, year: number, month: number): any | null {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const lastDay = new Date(year, month, 0).getDate();
  return occupancyOf({ id: apartmentId }, tenants, `${prefix}-01`).current
    ?? occupancyOf({ id: apartmentId }, tenants, `${prefix}-${lastDay}`).current;
}

export type RentSplit = { kaltmiete: number; nebenkostenWarm: number };

/** Kaltmiete and prepayment of an amount that is exactly the tenant's rent; null otherwise. */
export function splitOfRent(
  value: number, tenants: any[], tenantMieten: any[], apartmentId: string, year: number, month: number,
): RentSplit | null {
  const tenant = tenantInMonth(tenants, apartmentId, year, month);
  if (!tenant || entityId(tenant) == null) return null;
  const rent = rentOf(tenant, tenantMieten, `${year}-${String(month).padStart(2, "0")}-01`);
  return rent.total > 0 && Math.abs(rent.total - value) < 0.005 ? { kaltmiete: rent.kalt, nebenkostenWarm: rent.nk } : null;
}
