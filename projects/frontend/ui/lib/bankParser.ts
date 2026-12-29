// Reads a bank statement from the pieces of text pdf.js finds in it.

import type { BankTransaction } from "./bookings";

export type ParsedStatement = {
  transactions: BankTransaction[];
  meta: PdfMeta | null;
  /** Balance before the first and after the last transaction, when the statement names them. */
  opening: number | null;
  closing: number | null;
  period: StatementPeriod | null;
};


const GERMAN_MONTHS: Record<string, number> = {
  Jan: 1, Feb: 2, "Mär": 3, "März": 3, Apr: 4, Mai: 5,
  Jun: 6, Juni: 6, Jul: 7, Juli: 7, Aug: 8, Sep: 9, Okt: 10, Nov: 11, Dez: 12,
};

// Known banks: [detection pattern, canonical display name]
const BANK_PATTERNS: [RegExp, string][] = [
  [/deutsche\s+apotheker|ärztebank/i,  "Deutsche Apotheker- und Ärztebank"],
  [/HypoVereinsbank/i,                       "HypoVereinsbank"],
  [/UniCredit/i,                             "HypoVereinsbank"],
  [/Commerzbank/i,                           "Commerzbank"],
  [/Deutsche\s+Bank/i,                       "Deutsche Bank"],
  [/\bDKB\b/,                                "DKB"],
  [/\bING\b/,                                "ING"],
  [/Comdirect/i,                             "Comdirect"],
  [/Postbank/i,                              "Postbank"],
  [/Sparkasse/i,                             "Sparkasse"],
  [/Volksbank/i,                             "Volksbank"],
  [/Raiffeisen/i,                            "Raiffeisen"],
  [/\bN26\b/,                                "N26"],
];

function cleanStr(s: string): string {
  return s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

const DESCRIPTION_LABELS = /\b(Verwendungszweck|Auftraggeber|Empfänger|Beguenstigter|Glaeubiger-?ID|Mandatsreferenz|Kundenreferenz|End-to-End-Ref)\b\.?\s*:?\s*/gi;

function cleanDescription(desc: string): string {
  return desc.replace(DESCRIPTION_LABELS, " ").replace(/\s+/g, " ").trim();
}

function parseAmount(s: string): number {
  return parseFloat(s.replace(/\./g, "").replace(",", "."));
}

// DAB style: "12. Dez. 2023 SALVATORE RASPANTI ... 1.015,00"
function parseGermanLongLine(line: string): BankTransaction | null {
  const match = cleanStr(line).match(
    /^(\d{1,2})\.\s+([A-ZÄÖÜ][a-zäöüß]+)\.?\s+(\d{4})\s+(.*?)\s+(-?\d{1,3}(?:\.\d{3})*,\d{2})\s*$/
  );
  if (!match) return null;
  const [, dayStr, monthName, yearStr, description, amountStr] = match;
  const month = GERMAN_MONTHS[monthName];
  if (!month) return null;
  const day  = parseInt(dayStr, 10);
  const year = parseInt(yearStr, 10);
  return {
    date: `${yearStr}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    description: cleanDescription(description),
    amount: parseAmount(amountStr),
    year, month,
  };
}

// HVB style: "24.06.2024 24.06.2024 SEPA-GUTSCHRIFT ... 1.990,00 EUR"
// DAB numeric style would also hit this.
function parseNumericDateLine(line: string): BankTransaction | null {
  const clean     = cleanStr(line);
  // Optional second date (valuta date in HVB format)
  const dateMatch = clean.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+\d{2}\.\d{2}\.\d{4})?\s+/);
  if (!dateMatch) return null;
  const [fullPart, day, mon, year] = dateMatch;
  const rest = clean.slice(fullPart.length);
  // Amount at end, optionally followed by " EUR"
  const amtMatch = rest.match(/^(.*?)\s+(-?\d{1,3}(?:\.\d{3})*,\d{2})(?:\s+EUR)?\s*$/);
  if (!amtMatch) return null;
  const [, description, amountStr] = amtMatch;
  const m = parseInt(mon, 10);
  const y = parseInt(year, 10);
  if (m < 1 || m > 12) return null;
  return {
    date: `${year}-${mon}-${day}`,
    description: cleanDescription(description),
    amount: parseAmount(amountStr),
    year: y, month: m,
  };
}

function parseLine(line: string): BankTransaction | null {
  return parseGermanLongLine(line) ?? parseNumericDateLine(line);
}

// Merge PDF text items into one string per transaction.
// HVB has two consecutive dates per row (Buchung + Valuta date).
// When we're still in an all-date prefix, additional dates are appended
// (treated as valuta) instead of starting a new block.
function mergeItems(parts: string[]): string[] {
  const result: string[]  = [];
  let current: string[]   = [];
  let blockOnlyDates      = false;

  for (const raw of parts) {
    const part = cleanStr(raw);
    if (!part) continue;
    const isGermanDate  = /^\d{1,2}\.\s+[A-ZÄÖÜ]/.test(part);
    const isNumericDate = /^\d{2}\.\d{2}\.\d{4}(\s|$)/.test(part);

    if (isGermanDate) {
      if (current.length) result.push(current.join(" "));
      current = [part]; blockOnlyDates = true;
    } else if (isNumericDate) {
      if (blockOnlyDates) {
        // Second date in block (HVB valuta) — keep in same row
        current.push(part);
      } else {
        if (current.length) result.push(current.join(" "));
        current = [part]; blockOnlyDates = true;
      }
    } else {
      current.push(part); blockOnlyDates = false;
    }
  }
  if (current.length) result.push(current.join(" "));
  return result;
}

// ── PDF meta (IBAN, bank name, owner) ────────────────────────────────────────

export interface PdfMeta {
  iban: string; bankName: string; owner?: string;
  /** Certainly the account of the statement, not one that money went to or came from. */
  ownAccount: boolean;
}

// BLZ (chars 4-11 of a German IBAN) → canonical bank name
const BLZ_TO_BANK: Record<string, string> = {
  "30060601": "Deutsche Apotheker- und Ärztebank",
  "30060610": "Deutsche Apotheker- und Ärztebank",
  "36020186": "HypoVereinsbank",
  "10020200": "HypoVereinsbank",
  "10070024": "Deutsche Bank",
  "20070024": "Deutsche Bank",
  "37070024": "Deutsche Bank",
  "10040000": "Commerzbank",
  "20040050": "Commerzbank",
  "30040000": "Commerzbank",
  "20010010": "Postbank",
  "10010010": "Postbank",
  "44010046": "Postbank",
  "12030000": "DKB",
  "50010517": "ING",
  "20041111": "Comdirect",
  "10011001": "N26",
};

// The fourth digit of a BLZ is the banking group.
const BLZ_GROUP: Record<string, string> = {
  "4": "Commerzbank", "5": "Sparkasse", "6": "Volksbank / Raiffeisenbank", "7": "Deutsche Bank",
};

/** `text`: what the statement says about itself; the transactions name other banks. */
export function detectBankName(iban: string, text = ""): string {
  const blz = iban.startsWith("DE") && iban.length === 22 ? iban.slice(4, 12) : "";
  return BLZ_TO_BANK[blz] ?? BANK_PATTERNS.find(([rx]) => rx.test(text))?.[1] ?? BLZ_GROUP[blz[3]] ?? "";
}

const NEXT_LABEL = /\s+(?:IBAN|BIC|BLZ|Bankleitzahl|Konto\S*|Kunden\S*|(?:Privat|Giro|Geschäfts|Spar|Aktiv)konto|Auszug\S*|Datum|Erstellt|Filiale|Seite|Währung)(?!\p{L})/iu;

function detectOwner(text: string): string | undefined {
  // Pattern 1: explicit "Kontoinhaber:" label (HVB and others)
  const labelled = text.match(/Kontoinhaber\s*:?\s*([A-ZÄÖÜ][A-Za-zäöüÄÖÜß ,.\-&]{3,80})/);
  if (labelled) return labelled[1].split(NEXT_LABEL)[0].trim();

  // Pattern 2: <Name> <AccountType> with overlapping search so a rejected match at an
  // earlier position (e.g. "Kontoauszug …Privatkonto") doesn't consume the real match.
  const rx = /([A-ZÄÖÜ][A-Za-zäöüÄÖÜß ,.\-&]{3,100}?)\s{1,3}(Privatkonto|Girokonto|Geschäftskonto|Sparkonto|AktivKonto)\s/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    const candidate = m[1].trim();
    const words = candidate.split(/\s+/);
    if (
      !/^(Konto|Kunden|Datum|Name|Text|Buchung|Seite|Erstellt|Saldo|IBAN)/i.test(candidate) &&
      words.length >= 2 &&
      words.length <= 10
    ) {
      return candidate.slice(0, 100);
    }
    rx.lastIndex = m.index + 1;
  }
  return undefined;
}

export function formatIban(iban: string): string {
  return iban.replace(/(.{4})/g, "$1 ").trim();
}

// IBAN lengths by country code (chars after stripping spaces)
const IBAN_LENGTHS: Record<string, number> = {
  DE: 22, AT: 20, CH: 21, NL: 18, FR: 27, GB: 22, ES: 24, IT: 27, BE: 16,
};

function trimIban(raw: string): string {
  const len = IBAN_LENGTHS[raw.slice(0, 2)];
  return len ? raw.slice(0, len) : raw;
}

// Groups of 1-4 chars handle trailing short groups (e.g. DE20...4970 94 where "94" is only 2 digits)
function extractIban(text: string): string | null {
  const labelled = text.match(/\bIBAN:?\s+([A-Z]{2}\d{2}(?:\s*[A-Z0-9]{1,4}){3,9})/);
  if (labelled) {
    const iban = trimIban(labelled[1].replace(/\s/g, ""));
    if (iban.length >= 15) return iban;
  }
  const any = text.match(/\b([A-Z]{2}\d{2}(?:\s*[A-Z0-9]{1,4}){3,9})\b/);
  if (any) {
    const iban = trimIban(any[1].replace(/\s/g, ""));
    if (iban.length >= 15) return iban;
  }
  return null;
}

/** Whether the two check digits are right (ISO 7064, mod 97). */
export function isValidIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = [...iban.slice(4) + iban.slice(0, 4)].map(c => parseInt(c, 36)).join("");
  return [...digits].reduce((rest, d) => (rest * 10 + Number(d)) % 97, 0) === 1;
}

/** `head` is what stands before the first transaction, `known` are the IBANs of
 *  the accounts the user has already. */
function findAccount(head: string, text: string, known: string[]): PdfMeta | null {
  const inHead = extractIban(head);
  const knownIn = (s: string) => known.find(k => k && s.replace(/\s/g, "").includes(k));
  const own = knownIn(head) ?? (inHead && isValidIban(inHead) ? inHead : knownIn(text));
  const iban = own ?? extractIban(text);
  if (!iban) return null;
  return { iban, bankName: detectBankName(iban, head), owner: detectOwner(own ? head : text), ownAccount: !!own };
}

// ── Balances ─────────────────────────────────────────────────────────────────

const BALANCE_LABEL = /(?<!\p{L})(?:(?:alter|neuer|letzter|vorheriger|aktueller)\s+(?:kontostand|saldo)|(?:anfangs|end|schluss)(?:saldo|bestand|kontostand)|saldo(?:vortrag|\s+alt|\s+neu)|kontostand|(?:opening|closing)\s+balance|balance\s+(?:brought|carried)\s+forward)(?!\p{L})/iu;
const OPENING = /^(?:alter|letzter|vorheriger|anfangs|opening)|vortrag$|alt$|brought/i;
const CLOSING = /^(?:neuer|aktueller|end|schluss|closing)|neu$|carried/i;

// "1.234,56", also with a sign on either side, or S(oll)/H(aben) behind it
const SIGNED_AMOUNT = /(?<![\d.,])([+-]\s?)?((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)([+-])?(?:\s*(?:EUR|€))?(?:\s*(Soll|Haben|S|H)(?!\p{L}))?/gu;

const cents = (n: number) => Math.round(n * 100);

function signedAmounts(text: string): number[] {
  return [...text.matchAll(SIGNED_AMOUNT)].map(([, before, digits, after, side]) => {
    const negative = before?.startsWith("-") || after === "-" || /^S/i.test(side ?? "");
    return (negative ? -1 : 1) * parseAmount(digits);
  });
}

const DATE = /(\d{1,2})\.\s?(?:(\d{2})\.|(\p{Lu}\p{Ll}+)\.?)\s?(\d{4})(?!\d)/u;

function isoDate(match: RegExpMatchArray): string | null {
  const month = match[2] ? Number(match[2]) : GERMAN_MONTHS[match[3]];
  return month >= 1 && month <= 12
    ? `${match[4]}-${String(month).padStart(2, "0")}-${match[1].padStart(2, "0")}` : null;
}

type BalanceMention = { kind: "opening" | "closing" | "either"; date: string; next: number | null; nearby: number[] };

function balanceMentions(text: string): BalanceMention[] {
  const labels = [...text.matchAll(new RegExp(BALANCE_LABEL, "giu"))];
  return labels.map((label, i) => {
    const start = label.index! + label[0].length;
    const own = text.slice(start, Math.min(start + 90, labels[i + 1]?.index ?? text.length));
    const date = own.match(DATE);
    return {
      kind: OPENING.test(label[0]) ? "opening" : CLOSING.test(label[0]) ? "closing" : "either",
      date: (date && isoDate(date)) ?? "",
      next: signedAmounts(own)[0] ?? null,
      // In a table all labels can come before all amounts.
      nearby: signedAmounts(text.slice(start, start + 200)).slice(0, 4),
    };
  });
}

/** The balances around transactions that add up to `sum`. A pair that fits is
 *  proof; without one, the amounts written next to the labels are taken. */
function findBalances(text: string, sum: number): { opening: number | null; closing: number | null; proven: boolean } {
  const mentions = balanceMentions(text);
  const before = mentions.filter(m => m.kind !== "closing"), after = mentions.filter(m => m.kind !== "opening");
  for (const from of [(m: BalanceMention) => m.next == null ? [] : [m.next], (m: BalanceMention) => m.nearby]) {
    for (const o of before.flatMap(from)) {
      for (const c of [...after].reverse().flatMap(from)) {
        if (cents(o) + cents(sum) === cents(c)) return { opening: o, closing: c, proven: true };
      }
    }
  }
  const dated = mentions.filter(m => m.kind === "either" && m.date && m.next != null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const named = (kind: string) => mentions.filter(m => m.kind === kind && m.next != null);
  return {
    opening: named("opening")[0]?.next ?? (dated.length > 1 && dated[0].date < dated[dated.length - 1].date ? dated[0].next : null),
    closing: named("closing").pop()?.next ?? dated.pop()?.next ?? null,
    proven: false,
  };
}

// ── Period ───────────────────────────────────────────────────────────────────

export type StatementPeriod = { from: string; to: string; year: number; month: number };

const DAY = 86400000;

/** Statements rarely start on the first and end on the last of a month, so
 *  the month is the one in the middle. */
export function periodOf(from: string, to: string): StatementPeriod {
  const middle = new Date((Date.parse(from) + Date.parse(to)) / 2);
  return { from, to, year: middle.getUTCFullYear(), month: middle.getUTCMonth() + 1 };
}

function findPeriod(text: string, transactions: BankTransaction[]): StatementPeriod | null {
  const dates = transactions.map(tx => tx.date).sort();
  const first = dates[0], last = dates[dates.length - 1];
  const range = new RegExp(`${DATE.source}\\s*(?:bis|-|–|to)\\s*(?:zum\\s+)?${DATE.source}`, "gu");
  for (const match of text.matchAll(range)) {
    const from = isoDate(match.slice(0, 5) as RegExpMatchArray);
    const to = isoDate(["", ...match.slice(5, 9)] as RegExpMatchArray);
    if (from && to && from <= to && Date.parse(to) - Date.parse(from) <= 400 * DAY
        && (!first || (from <= first && last <= to))) return periodOf(from, to);
  }
  return first ? periodOf(first, last) : null;
}

// ── Statement ────────────────────────────────────────────────────────────────

/** A row that ends in something other than its amount, e.g. the page number.
 *  Only a guess, because such a row may not be a transaction at all. */
function parseRowWithTrailingText(line: string): BankTransaction | null {
  const amounts = [...line.matchAll(SIGNED_AMOUNT)];
  if (amounts.length !== 1) return null;
  const [amount] = signedAmounts(line);
  const row = parseLine(`${line.slice(0, amounts[0].index).trim()} 0,00`);
  return row && { ...row, amount };
}

export function parseStatement(parts: string[], knownIbans: string[] = []): ParsedStatement {
  const text = parts.map(cleanStr).filter(Boolean).join(" ");
  const blocks = mergeItems(parts);
  const rows = blocks
    // A balance printed below the last transaction does not belong to it.
    .map(row => row.split(BALANCE_LABEL)[0].trim())
    .map((line, index) => ({ sure: parseLine(line), line, index }))
    .map(r => ({ ...r, guess: r.sure ? null : parseRowWithTrailingText(r.line) }))
    // The date and amount of a balance, separated from their label.
    .filter(r => /[\p{L}\d]/u.test((r.sure ?? r.guess)?.description.replace(/EUR/g, "") ?? ""));
  const sum = (txs: BankTransaction[]) => txs.reduce((s, tx) => s + cents(tx.amount), 0) / 100;
  const sure = rows.flatMap(r => r.sure ?? []), all = rows.flatMap(r => r.sure ?? r.guess ?? []);

  let transactions = sure, balances = findBalances(text, sum(sure));
  if (!balances.proven && all.length > sure.length) {
    const withGuesses = findBalances(text, sum(all));
    if (withGuesses.proven) { transactions = all; balances = withGuesses; }
  }
  const head = blocks.slice(0, rows[0]?.index ?? 0).join(" ");
  return {
    transactions, meta: findAccount(head, text, knownIbans),
    opening: balances.opening, closing: balances.closing,
    period: findPeriod(text, transactions),
  };
}
