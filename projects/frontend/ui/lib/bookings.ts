// Rent payments and property costs that came from a bank statement ("bookings"),
// where they are assigned, and what assigning them elsewhere means.

import { entityId, refId } from "./occupancy";
import { paymentsInMonth, splitOfRent, isRentPayment, type RentSplit } from "./rentPayments";

export type Category = "miete" | "nebenkosten" | "expense";

/** Where a booking belongs, as chosen in the form. */
export type Assignment = {
  category: Category; aptId: string; propertyId: string; year: number; month: number; expenseLine: string;
};

export type Booking = {
  id: string;
  kind: "rent" | "expense";
  sourceFile: string;
  bankAccountId: string;
  date: string;
  description: string;
  value: number;
  assignment: Assignment;
  entry: any;
};

export type BankTransaction = { date: string; description: string; amount: number; year: number; month: number };

export function bookingsOf(rentPayments: any[], costs: any[]): Booking[] {
  const common = (e: any) => ({
    id: String(entityId(e)), sourceFile: String(e["source-file"] ?? ""),
    bankAccountId: refId(e["bank-account-id"]) ?? "", date: String(e.date ?? ""), value: Number(e.value) || 0, entry: e,
  });
  const month = (e: any) => Number(e.month) || Number(String(e.date ?? "").slice(5, 7)) || 1;
  return [
    ...rentPayments.map((e: any): Booking => ({
      ...common(e), kind: "rent", description: String(e.description ?? ""),
      assignment: {
        category: isRentPayment(e) ? "miete" : "nebenkosten", aptId: refId(e["apartment-id"]) ?? "",
        propertyId: "", year: Number(e.year), month: month(e), expenseLine: "",
      },
    })),
    ...costs.map((e: any): Booking => ({
      ...common(e), kind: "expense", description: String(e.name ?? ""),
      assignment: {
        category: "expense", aptId: "", propertyId: refId(e["property-id"]) ?? "",
        year: Number(e.year), month: month(e), expenseLine: String(e.line ?? ""),
      },
    })),
  ].filter(b => b.sourceFile || b.bankAccountId);
}

/** Two live fetches from the same bank can overlap, whatever period each asked for. */
function sameSource(a: string, b: string): boolean {
  const bank = (s: string) => /^fints:[^:]*:/.exec(s)?.[0];
  return a === b || (!!bank(a) && bank(a) === bank(b));
}

/** Which transactions are already saved, by their index. Every booking accounts for one
 *  transaction only, so equal amounts on the same day stay separate. */
export function matchBookings(transactions: BankTransaction[], bookings: Booking[], fileName: string): Map<number, Booking> {
  const result = new Map<number, Booking>();
  if (!fileName) return result;
  const free = new Set(bookings.filter(b => sameSource(b.sourceFile, fileName)));
  const claim = (fits: (b: Booking, tx: BankTransaction) => boolean) =>
    transactions.forEach((tx, i) => {
      if (result.has(i)) return;
      for (const b of free) {
        if (Math.abs(Math.abs(b.value) - Math.abs(tx.amount)) < 0.01 && b.description === tx.description && fits(b, tx)) {
          result.set(i, b);
          free.delete(b);
          return;
        }
      }
    });
  claim((b, tx) => b.date === tx.date);
  // Expenses saved before their date was kept.
  claim((b, tx) => !b.date && b.kind === "expense" && b.assignment.year === tx.year);
  return result;
}

export function isComplete(a: Assignment): boolean {
  return a.category === "expense" ? !!a.propertyId : !!a.aptId;
}

export function sameAssignment(a: Assignment, b: Assignment): boolean {
  if (a.category !== b.category || a.year !== b.year) return false;
  return a.category === "expense"
    ? a.propertyId === b.propertyId && a.expenseLine === b.expenseLine
    : a.aptId === b.aptId && a.month === b.month;
}

/** What is already recorded where a booking is about to go. */
export function alreadyThere(target: Assignment, rentPayments: any[], costs: any[], bookingId?: string): any[] {
  if (!isComplete(target) || target.category === "nebenkosten") return [];
  const others = (list: any[]) => list.filter((e: any) => String(entityId(e)) !== bookingId);
  return target.category === "miete"
    ? paymentsInMonth(others(rentPayments), target.year, target.month, target.aptId).filter(isRentPayment)
    : others(costs).filter((c: any) => refId(c["property-id"]) === target.propertyId
        && c.line === target.expenseLine && Number(c.year) === target.year);
}

/** How many apartments lose their stored share when this expense leaves its place. */
export function sharesLostWithout(booking: Booking, apartments: any[], aptCosts: any[], costs: any[]): number {
  if (booking.kind !== "expense" || alreadyThere(booking.assignment, [], costs, booking.id).length > 0) return 0;
  const { propertyId, expenseLine, year } = booking.assignment;
  const own = new Set(apartments.filter((a: any) => refId(a["property-id"]) === propertyId).map((a: any) => String(entityId(a))));
  return new Set(aptCosts
    .filter((c: any) => c.line === expenseLine && Number(c.year) === year && own.has(refId(c["apartment-id"]) ?? ""))
    .map((c: any) => refId(c["apartment-id"]))).size;
}

/** Kaltmiete and prepayment of a rent at its new place. A split made by hand is kept
 *  while the payment stays with its apartment. */
export function splitFor(
  value: number, target: Assignment, tenants: any[], tenantMieten: any[], booking?: Booking,
): RentSplit | null {
  if (target.category !== "miete") return null;
  const split = splitOfRent(value, tenants, tenantMieten, target.aptId, target.year, target.month);
  const own = booking?.kind === "rent" && booking.assignment.aptId === target.aptId && booking.entry.kaltmiete != null;
  return split ?? (own
    ? { kaltmiete: Number(booking!.entry.kaltmiete), nebenkostenWarm: Number(booking!.entry["nebenkosten-warm"] ?? 0) }
    : null);
}
