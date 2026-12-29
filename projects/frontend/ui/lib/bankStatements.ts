// The bank statements kept on the server, joined with what the accounting
// made of them, and whether the two agree.

import { entityId, refId } from "./occupancy";
import type { Booking } from "./bookings";

export type StatementEntry = {
  id: string; date: string; description: string; amount: number; year: number; month: number;
  /** Deliberately kept out of the accounting. */
  ignored: boolean;
  booking: Booking | null;
};

export type BankStatementView = {
  id: string; fileName: string; source: string;
  iban: string; bankName: string; owner: string;
  from: string; to: string; year: number; month: number;
  opening: number | null; closing: number | null;
  uploadedAt: string; lastUploadedAt: string; uploads: number;
  entries: StatementEntry[];
};

const amountOrNull = (v: any): number | null => v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

/** Newest first. */
export function statementsOf(statements: any[], transactions: any[], bookings: Booking[]): BankStatementView[] {
  const bookingOf = new Map(bookings.filter(b => b.transactionId).map(b => [b.transactionId, b]));
  const entries = new Map(transactions.map((tx: any): [string, StatementEntry] => {
    const id = String(entityId(tx)), date = String(tx.date ?? "");
    return [id, {
      id, date, description: String(tx.description ?? ""), amount: Number(tx.value) || 0,
      year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)),
      ignored: tx.ignored === true, booking: bookingOf.get(id) ?? null,
    }];
  }));
  return statements.map((s: any): BankStatementView => ({
    id: String(entityId(s)), fileName: String(s["file-name"] ?? ""), source: String(s.source ?? "pdf"),
    iban: String(s.iban ?? ""), bankName: String(s["bank-name"] ?? ""), owner: String(s.owner ?? ""),
    from: String(s["period-from"] ?? ""), to: String(s["period-to"] ?? ""), year: Number(s.year), month: Number(s.month),
    opening: amountOrNull(s["opening-balance"]), closing: amountOrNull(s["closing-balance"]),
    uploadedAt: String(s["uploaded-at"] ?? ""), lastUploadedAt: String(s["last-uploaded-at"] ?? ""), uploads: Number(s.uploads) || 1,
    entries: (s["transaction-ids"] ?? []).flatMap((id: any) => entries.get(refId(id) ?? "") ?? []),
  })).sort((a, b) => b.to.localeCompare(a.to) || b.from.localeCompare(a.from) || b.uploadedAt.localeCompare(a.uploadedAt));
}

/** What a booking adds to or takes from the account. */
export function bookedAmount(booking: Booking): number {
  return booking.kind === "expense" ? -booking.value : booking.value;
}

const cents = (n: number) => Math.round(n * 100);
const euros = (c: number) => c / 100;

export type StatementCheck = {
  status: "balanced" | "open" | "differs" | "unknown";
  booked: number; bookedCount: number;
  ignored: number; ignoredCount: number;
  /** Neither booked nor set aside yet. */
  open: number; openCount: number;
  /** Booked with another amount than the bank shows. */
  changed: { entry: StatementEntry; booked: number }[];
  /** The balance if only the accounting is counted; null while a balance is unknown. */
  ledger: number | null;
  difference: number | null;
  /** What the entries that were read do not explain of the change in balance. */
  unread: number | null;
};

/** Compares the closing balance with the opening balance plus everything the
 *  accounting contains from this statement. */
export function checkStatement({ opening, closing, entries }: Pick<BankStatementView, "opening" | "closing" | "entries">): StatementCheck {
  const sum = (list: StatementEntry[], amount = (e: StatementEntry) => e.amount) =>
    list.reduce((s, e) => s + cents(amount(e)), 0);
  const inBooks = entries.filter(e => e.booking);
  const setAside = entries.filter(e => !e.booking && e.ignored);
  const left = entries.filter(e => !e.booking && !e.ignored);
  const changed = inBooks.map(entry => ({ entry, booked: bookedAmount(entry.booking!) }))
    .filter(c => cents(c.booked) !== cents(c.entry.amount));
  const booked = sum(inBooks, e => bookedAmount(e.booking!)), ignored = sum(setAside);

  const known = opening != null && closing != null;
  const ledger = known ? cents(opening) + booked + ignored : null;
  const unread = known ? cents(closing) - cents(opening) - sum(entries) : null;
  return {
    status: changed.length || unread ? "differs" : left.length ? "open" : known ? "balanced" : "unknown",
    booked: euros(booked), bookedCount: inBooks.length,
    ignored: euros(ignored), ignoredCount: setAside.length,
    open: euros(sum(left)), openCount: left.length,
    changed,
    ledger: ledger == null ? null : euros(ledger),
    difference: ledger == null ? null : euros(cents(closing!) - ledger),
    unread: unread == null ? null : euros(unread),
  };
}

export type StatementGap = { before: BankStatementView; closing: number; opening: number };

/** An account's statements, newest first, each with the break to the one
 *  before it: that ended with another balance than this one starts with. */
export function accountHistory(statements: BankStatementView[]): { statement: BankStatementView; gap: StatementGap | null }[] {
  return statements.map(statement => {
    // Statements that overlap say nothing about each other's balances.
    const before = statements.find(s => s !== statement && s.to < statement.from);
    const overlaps = statements.some(s => s !== statement && s.from < statement.from && s.to >= statement.from);
    const gap = before && !overlaps && before.closing != null && statement.opening != null
      && cents(before.closing) !== cents(statement.opening)
      ? { before, closing: before.closing, opening: statement.opening } : null;
    return { statement, gap };
  });
}

/** Longer than a month and a bit: named by its dates, not by a month. */
export function spansMonths({ from, to }: Pick<BankStatementView, "from" | "to">): boolean {
  return (Date.parse(to) - Date.parse(from)) / 86400000 > 45;
}
