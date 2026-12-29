// Rent payments of an apartment's month. A month can hold several: part
// payments, one entered by hand next to the one from the bank statement, or a
// payment for the yearly statement that arrived in that month.

import { entityId, refId, rentOf, type Rent } from "./occupancy";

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

const day = (value: any) => String(value ?? "").slice(0, 10);
const firstOf = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}-01`;
const lastOf = (year: number, month: number) =>
  `${year}-${String(month).padStart(2, "0")}-${new Date(year, month, 0).getDate()}`;

/** Everyone whose lease covers at least one day of the period, by when they moved in. */
export function tenantsBetween(tenants: any[], apartmentId: string, from: string, to: string): any[] {
  return tenants
    .filter((tn: any) => refId(tn["apartment-id"]) === apartmentId
      && (!day(tn["start-date"]) || day(tn["start-date"]) <= to)
      && (!day(tn["end-date"]) || day(tn["end-date"]) >= from))
    .sort((a: any, b: any) => day(a["start-date"]).localeCompare(day(b["start-date"])));
}

export function tenantsInMonth(tenants: any[], apartmentId: string, year: number, month: number): any[] {
  return tenantsBetween(tenants, apartmentId, firstOf(year, month), lastOf(year, month));
}

export type RentSplit = { kaltmiete: number; nebenkostenWarm: number };

export type RentCheck = {
  /** "differs", "no-rent" and "no-tenant" need the user's agreement before saving. */
  status: "match" | "differs" | "no-rent" | "no-tenant";
  tenant: any | null;
  rent: Rent | null;
  /** Rent of that month already recorded next to this payment. */
  paid: number;
  /** What is still owed for the month. */
  open: number;
  split: RentSplit;
};

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Compares an amount with the rent agreed for that month and divides it. The
 * prepayment is covered first, the rest is Kaltmiete. `alreadyPaid` are the
 * month's payments that stay next to this one.
 */
export function checkRent(
  value: number, tenants: any[], tenantMieten: any[], alreadyPaid: any[],
  { apartmentId, year, month }: { apartmentId: string; year: number; month: number },
): RentCheck {
  const amount = Math.abs(value);
  const sign = value < 0 ? -1 : 1;
  // A returned payment takes back what was paid before, it does not add to it.
  const before = value < 0 ? [] : alreadyPaid.filter((p: any) => !p["not-paid"]);
  const paid = cents(before.reduce((sum: number, p: any) => sum + (Number(p.value) || 0), 0));
  const paidNk = before.reduce((sum: number, p: any) => sum + (Number(p["nebenkosten-warm"]) || 0), 0);

  const candidates = tenantsInMonth(tenants, apartmentId, year, month).map((tenant: any) => {
    const rent = rentOf(tenant, tenantMieten, firstOf(year, month));
    return { tenant, rent, open: Math.max(0, cents(rent.total - paid)) };
  });
  const withRent = candidates.filter(c => c.rent.total > 0)
    .sort((a, b) => Math.abs(a.open - amount) - Math.abs(b.open - amount));
  const best = withRent[0];
  const nk = best ? cents(Math.min(amount, Math.max(0, best.rent.nk - paidNk))) : 0;
  return {
    status: !candidates.length ? "no-tenant" : !best ? "no-rent" : Math.abs(best.open - amount) < 0.005 ? "match" : "differs",
    tenant: (best ?? candidates[0])?.tenant ?? null,
    rent: best?.rent ?? null,
    paid,
    open: best?.open ?? 0,
    split: { kaltmiete: sign * cents(amount - nk), nebenkostenWarm: sign * nk },
  };
}
