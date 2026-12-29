import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Upload, Landmark, Check, AlertTriangle, History, ChevronDown, ChevronUp, PlusCircle, Pencil, Trash2 } from "lucide-react";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { cn } from "../../lib/utils";
import { formatDate } from "../../lib/date";
import { bookingsOf, matchBookings, splitFor, type Assignment, type BankTransaction, type Booking, type Category } from "../../lib/bookings";
import BookingAssignment, {
  AssignmentFields, CategoryPills, DEFAULT_LINE, SaveAssignment, formatAmount, useCategoryOptions, type BookingContext,
} from "./BookingAssignment";

// ── PDF.js CDN ────────────────────────────────────────────────────────────────

const PDFJS_VERSION = "3.11.174";
const PDFJS_CDN = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;
let pdfjsPromise: Promise<any> | null = null;

function loadPdfJs(): Promise<any> {
  if (pdfjsPromise) return pdfjsPromise;
  const w = window as any;
  if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
  pdfjsPromise = new Promise<any>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${PDFJS_CDN}/pdf.min.js`;
    script.onload = () => {
      w.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN}/pdf.worker.min.js`;
      resolve(w.pdfjsLib);
    };
    script.onerror = () => reject(new Error("Failed to load PDF.js"));
    document.head.appendChild(script);
  });
  return pdfjsPromise;
}

// ── Parsing ───────────────────────────────────────────────────────────────────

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
function parseGermanLongLine(line: string): Transaction | null {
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
function parseNumericDateLine(line: string): Transaction | null {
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

function parseLine(line: string): Transaction | null {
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

interface PdfMeta { iban: string; bankName: string; owner?: string; }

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

function detectBankFromIban(iban: string): string {
  if (iban.startsWith("DE") && iban.length === 22) {
    const blz = iban.slice(4, 12);
    return BLZ_TO_BANK[blz] ?? "";
  }
  return "";
}

function detectBankName(iban: string, text: string): string {
  const fromIban = detectBankFromIban(iban);
  if (fromIban) return fromIban;
  for (const [rx, name] of BANK_PATTERNS) {
    if (rx.test(text)) return name;
  }
  return "";
}

function detectOwner(text: string): string | undefined {
  // Pattern 1: explicit "Kontoinhaber:" label (HVB and others)
  const labelled = text.match(/Kontoinhaber\s*:?\s*([A-ZÄÖÜ][A-Za-zäöüÄÖÜß ,.\-&]{3,80})/);
  if (labelled) return labelled[1].trim().slice(0, 100);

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

function formatIban(iban: string): string {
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

function extractMetaFromParts(parts: string[]): PdfMeta | null {
  const fullText = parts.map(cleanStr).join(" ");
  const iban = extractIban(fullText);
  if (!iban) return null;
  return {
    iban,
    bankName: detectBankName(iban, fullText),
    owner:    detectOwner(fullText),
  };
}

async function extractPdf(file: File): Promise<{ transactions: Transaction[]; meta: PdfMeta | null }> {
  const pdfjsLib = await loadPdfJs();
  const buffer   = await file.arrayBuffer();
  // Without isEvalSupported: false, a crafted PDF could run code in this page (CVE-2024-4367).
  const pdf      = await pdfjsLib.getDocument({ data: buffer, isEvalSupported: false }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page    = await pdf.getPage(i);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if ("str" in item) parts.push((item as any).str);
    }
  }
  const transactions = mergeItems(parts).map(parseLine).filter((t): t is Transaction => t !== null);
  const meta = extractMetaFromParts(parts);
  return { transactions, meta };
}

// ── Domain types ──────────────────────────────────────────────────────────────

type Transaction = BankTransaction;
type RowState    = Omit<Assignment, "category"> & { category: Category | "skip" };

type Apartment   = { id: number | string; code: string };
type Property    = { id: number | string; name: string };
type ExpenseType = { key: string; "name-de"?: string; "name-en"?: string };
type Tenant      = {
  id: number | string;
  "first-name"?: string; "last-name"?: string; name?: string;
  "apartment-id"?: any; "start-date"?: string; "end-date"?: string;
};
type BankAccount = {
  id?: number | string;
  "db/id"?: number | string;
  iban?: string;
  "bank-account/iban"?: string;
  "bank-account/bank-name"?: string;
  "bank-account/owner"?: string;
};

type Props = {
  apartments?:      Apartment[];
  tenants?:         Tenant[];
  tenantMieten?:    any[];
  properties?:      Property[];
  expenseTypes?:    ExpenseType[];
  allRentPayments?: any[];
  allCosts?:        any[];
  allAptCosts?:     any[];
  bankAccounts?:    BankAccount[];
  isSaving?:        boolean;
  isReadOnly?:      boolean;
  onAssignPayment?: (data: {
    type: "miete" | "nebenkosten";
    apartmentId: string; year: number; month: number; value: number;
    date: string; description: string; sourceFile: string; recordedAt: string;
    kaltmiete?: number; nebenkostenWarm?: number; replaces?: string;
    bankAccountId?: string;
  }) => Promise<unknown> | void;
  onRecordExpense?: (data: {
    type: "expense";
    propertyId: string; year: number; value: number;
    date: string; description: string; expenseLine: string; sourceFile: string; recordedAt: string;
    bankAccountId?: string;
  }) => Promise<unknown> | void;
  onReassignBooking?: (data: any) => Promise<unknown> | void;
  onUnassignBooking?: (kind: Booking["kind"], id: string) => Promise<unknown> | void;
  onSaveBankAccount?: (data: {
    iban: string; owner: string; bankName: string; description: string;
  }) => void;
  onUpdateBankAccount?: (data: {
    id: string | number; iban: string; owner: string; bankName: string;
  }) => void;
  onDeleteBankAccount?: (id: string | number) => void;
  onFintsConnect?: (data: {
    blz: string; bankUrl: string; userId: string; pin: string; fromDate: string; toDate: string;
  }) => Promise<FintsStepResult>;
  onFintsSubmitTan?: (data: { sessionId: string; tan: string }) => Promise<FintsStepResult>;
  onFintsSelectAccount?: (data: { sessionId: string; iban: string }) => Promise<FintsStepResult>;
};

// ── FinTS (live bank connection) types ──────────────────────────────────────

interface FintsStepResult {
  "session-id"?: string;
  error?: string;
  "requires-tan"?: boolean;
  "tan-challenge"?: string;
  phase?: string;
  "accounts-to-choose"?: { iban: string; name: string }[];
  done?: boolean;
  transactions?: Transaction[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const NOW_YEAR = new Date().getFullYear();

function baIban(ba: BankAccount): string {
  return ((ba["bank-account/iban"] ?? ba.iban) ?? "").replace(/\s/g, "");
}

function baId(ba: BankAccount): string {
  return String(ba.id ?? ba["db/id"] ?? "");
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function BankStatement({
  apartments      = [],
  tenants         = [],
  tenantMieten    = [],
  properties      = [],
  expenseTypes    = [],
  allRentPayments = [],
  allCosts        = [],
  allAptCosts     = [],
  bankAccounts    = [],
  isSaving,
  isReadOnly      = false,
  onAssignPayment,
  onRecordExpense,
  onReassignBooking,
  onUnassignBooking,
  onSaveBankAccount,
  onUpdateBankAccount,
  onDeleteBankAccount,
  onFintsConnect,
  onFintsSubmitTan,
  onFintsSelectAccount,
}: Props) {
  const { t } = useTranslation("bank");
  const { t: tCom } = useTranslation("common");
  const { toast }   = useToast();
  const fileRef     = useRef<HTMLInputElement>(null);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fileName, setFileName]         = useState("");
  const [parsing, setParsing]           = useState(false);
  const [error, setError]               = useState<string | null>(null);
  const [rowStates, setRowStates]       = useState<Record<number, RowState>>({});
  const [rowStatus, setRowStatus]       = useState<Record<number, "saving" | "saved" | "skipped">>({});
  const [historyOpen, setHistoryOpen]   = useState(false);
  const [openFiles, setOpenFiles]       = useState<Set<string>>(new Set());
  const [openAccounts, setOpenAccounts] = useState<Set<string>>(new Set());

  // ── FinTS (live bank connection) ──────────────────────────────────────────
  const todayStr = new Date().toISOString().slice(0, 10);
  const [fintsOpen, setFintsOpen]           = useState(false);
  const [fintsPhase, setFintsPhase]         = useState<"form" | "tan" | "accounts" | "loading">("form");
  const [fintsSessionId, setFintsSessionId] = useState("");
  const [fintsChallenge, setFintsChallenge] = useState("");
  const [fintsAccounts, setFintsAccounts]   = useState<{ iban: string; name: string }[]>([]);
  const [fintsError, setFintsError]         = useState<string | null>(null);
  const [fintsBlz, setFintsBlz]             = useState("");
  const [fintsBankUrl, setFintsBankUrl]     = useState("");
  const [fintsUserId, setFintsUserId]       = useState("");
  const [fintsPin, setFintsPin]             = useState("");
  const [fintsTan, setFintsTan]             = useState("");
  const [fintsFromDate, setFintsFromDate]   = useState(`${NOW_YEAR - 1}-01-01`);
  const [fintsToDate, setFintsToDate]       = useState(todayStr);

  // Detected bank account from PDF
  const [detectedMeta, setDetectedMeta]     = useState<PdfMeta | null>(null);
  const [newAccOwner, setNewAccOwner]       = useState("");
  const [newAccBankName, setNewAccBankName] = useState("");
  const [newAccDesc, setNewAccDesc]         = useState("");
  const [accBannerOpen, setAccBannerOpen]   = useState(false);
  const [accSaved, setAccSaved]             = useState(false);

  // Bank account inline edit / delete / create state
  const [editingBaId, setEditingBaId]   = useState<string | null>(null);
  const [editOwner, setEditOwner]       = useState("");
  const [editBankName, setEditBankName] = useState("");
  const [deletingBaId, setDeletingBaId] = useState<string | null>(null);
  const [showCreateBa, setShowCreateBa] = useState(false);
  const [createIban, setCreateIban]     = useState("");
  const [createOwner, setCreateOwner]   = useState("");
  const [createBank, setCreateBank]     = useState("");

  // ── Matched bank account ──────────────────────────────────────────────────

  const matchedBankAccount = useMemo<BankAccount | null>(() => {
    if (!detectedMeta) return null;
    const norm = detectedMeta.iban.replace(/\s/g, "");
    return bankAccounts.find(ba => baIban(ba) === norm) ?? null;
  }, [detectedMeta, bankAccounts]);

  // ── Saved bookings ────────────────────────────────────────────────────────

  const context = useMemo<BookingContext>(() => ({
    apartments, tenants, tenantMieten, properties, expenseTypes,
    rentPayments: allRentPayments, costs: allCosts, aptCosts: allAptCosts,
  }), [apartments, tenants, tenantMieten, properties, expenseTypes, allRentPayments, allCosts, allAptCosts]);

  const bookings = useMemo(() => bookingsOf(allRentPayments, allCosts)
    .sort((a, b) => (b.date || String(b.assignment.year)).localeCompare(a.date || String(a.assignment.year))),
  [allRentPayments, allCosts]);

  const savedAs = useMemo(() => matchBookings(transactions, bookings, fileName), [transactions, bookings, fileName]);

  // Once the saved booking has arrived it speaks for itself, also after it is removed again.
  useEffect(() => {
    setRowStatus(prev => {
      const next = Object.fromEntries(Object.entries(prev).filter(([i]) => !savedAs.has(Number(i))));
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [savedAs]);

  const historyByFile = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) if (b.sourceFile) map.set(b.sourceFile, [...(map.get(b.sourceFile) ?? []), b]);
    return map;
  }, [bookings]);

  const toggle = (set: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) =>
    set(prev => { const next = new Set(prev); if (!next.delete(key)) next.add(key); return next; });

  const renderBooking = (b: Booking) => (
    <div key={`${b.kind}-${b.id}`} className="py-2 space-y-1">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-muted-foreground tabular-nums shrink-0 w-20">{b.date ? formatDate(b.date) : b.assignment.year}</span>
        <span className="truncate flex-1 min-w-0" title={b.description}>{b.description || "—"}</span>
        <span className={cn("tabular-nums shrink-0 font-medium", b.kind === "rent" && b.value >= 0 ? "text-green-700" : "text-red-600")}>
          {b.kind === "rent" && b.value >= 0 ? "+" : "−"}{formatAmount(b.value)}
        </span>
      </div>
      <BookingAssignment booking={b} context={context} readOnly={isReadOnly}
        onReassign={onReassignBooking} onUnassign={onUnassignBooking} />
    </div>
  );

  // ── Row state helpers ─────────────────────────────────────────────────────

  const defaultRow = (tx: Transaction): RowState => ({
    category: tx.amount < 0 ? "expense" : "miete",
    aptId: "", propertyId: "", year: tx.year, month: tx.month, expenseLine: "",
  });

  const getRow   = (idx: number) => rowStates[idx] ?? defaultRow(transactions[idx]);
  const patchRow = (idx: number, patch: Partial<RowState>) =>
    setRowStates(prev => ({ ...prev, [idx]: { ...(prev[idx] ?? defaultRow(transactions[idx])), ...patch } }));

  // ── File handling ─────────────────────────────────────────────────────────

  const handleFile = useCallback(async (file: File) => {
    if (file.type !== "application/pdf") { setError(t("invalidFile")); return; }
    setError(null); setParsing(true);
    setTransactions([]); setRowStates({}); setRowStatus({});
    setDetectedMeta(null); setAccSaved(false); setAccBannerOpen(false);
    setFileName(file.name);
    try {
      const { transactions: txs, meta } = await extractPdf(file);
      setTransactions(txs);
      if (meta) {
        setDetectedMeta(meta);
        setNewAccBankName(meta.bankName);
        setNewAccOwner(meta.owner ?? "");
        setAccBannerOpen(true);
      }
      if (txs.length === 0) setError(t("noTransactions"));
    } catch {
      setError(t("parseError"));
    } finally {
      setParsing(false);
    }
  }, [t]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  // ── FinTS (live bank connection) ──────────────────────────────────────────

  const resetFints = () => {
    setFintsOpen(false); setFintsPhase("form"); setFintsSessionId("");
    setFintsChallenge(""); setFintsAccounts([]); setFintsError(null);
    setFintsPin(""); setFintsTan("");
  };

  const applyFintsStep = (result: FintsStepResult) => {
    if (result["session-id"]) setFintsSessionId(result["session-id"]);
    if (result.error) { setFintsError(result.error); setFintsPhase("form"); return; }
    if (result["requires-tan"]) {
      setFintsChallenge(result["tan-challenge"] ?? "");
      setFintsPhase("tan");
      return;
    }
    if (result["accounts-to-choose"]?.length) {
      setFintsAccounts(result["accounts-to-choose"]);
      setFintsPhase("accounts");
      return;
    }
    if (result.done) {
      const fname = `fints:${fintsBlz}:${fintsFromDate}_${fintsToDate}`;
      setTransactions(result.transactions ?? []);
      setRowStates({}); setRowStatus({});
      setDetectedMeta(null); setAccSaved(false); setAccBannerOpen(false);
      setFileName(fname);
      if ((result.transactions ?? []).length === 0) setError(t("noTransactions"));
      resetFints();
    }
  };

  const handleFintsConnect = async () => {
    if (!onFintsConnect || !fintsBlz.trim() || !fintsUserId.trim() || !fintsPin.trim()) return;
    setFintsError(null); setFintsPhase("loading");
    try {
      const result = await onFintsConnect({
        blz: fintsBlz.trim(), bankUrl: fintsBankUrl.trim(),
        userId: fintsUserId.trim(), pin: fintsPin,
        fromDate: fintsFromDate, toDate: fintsToDate,
      });
      applyFintsStep(result);
    } catch {
      setFintsError(t("fintsConnectError", { defaultValue: "Verbindung zur Bank fehlgeschlagen." }));
      setFintsPhase("form");
    }
  };

  const handleFintsTan = async () => {
    if (!onFintsSubmitTan || !fintsSessionId) return;
    setFintsError(null); setFintsPhase("loading");
    try {
      const result = await onFintsSubmitTan({ sessionId: fintsSessionId, tan: fintsTan.trim() });
      setFintsTan("");
      applyFintsStep(result);
    } catch {
      setFintsError(t("fintsConnectError", { defaultValue: "Verbindung zur Bank fehlgeschlagen." }));
      setFintsPhase("tan");
    }
  };

  const handleFintsSelectAccount = async (iban: string) => {
    if (!onFintsSelectAccount || !fintsSessionId) return;
    setFintsError(null); setFintsPhase("loading");
    try {
      const result = await onFintsSelectAccount({ sessionId: fintsSessionId, iban });
      applyFintsStep(result);
    } catch {
      setFintsError(t("fintsConnectError", { defaultValue: "Verbindung zur Bank fehlgeschlagen." }));
      setFintsPhase("accounts");
    }
  };

  // ── Bank account save ─────────────────────────────────────────────────────

  const handleSaveBankAccount = () => {
    if (!detectedMeta) return;
    onSaveBankAccount?.({
      iban:        detectedMeta.iban,
      owner:       newAccOwner,
      bankName:    newAccBankName,
      description: newAccDesc,
    });
    setAccSaved(true);
    setAccBannerOpen(false);
    toast({ title: t("bankAccountSaved", { defaultValue: "Bankkonto gespeichert" }) });
  };

  // ── Save ──────────────────────────────────────────────────────────────────

  const bankAccountId = matchedBankAccount ? baId(matchedBankAccount) : undefined;

  const handleSave = async (idx: number, tx: Transaction, replaces?: string) => {
    const row = getRow(idx);
    if (row.category === "skip") return;
    const target: Assignment = { ...row, category: row.category };
    const setStatus = (status?: "saving" | "saved") =>
      setRowStatus(({ [idx]: _, ...rest }) => status ? { ...rest, [idx]: status } : rest);
    const source = {
      date: tx.date, description: tx.description, sourceFile: fileName, recordedAt: new Date().toISOString(),
      ...(bankAccountId ? { bankAccountId } : {}),
    };
    setStatus("saving");
    try {
      if (target.category === "expense") {
        await onRecordExpense?.({
          type: "expense", propertyId: target.propertyId, year: target.year,
          value: Math.abs(tx.amount), expenseLine: target.expenseLine || DEFAULT_LINE, ...source,
        });
      } else {
        await onAssignPayment?.({
          type: target.category, apartmentId: target.aptId, year: target.year, month: target.month,
          value: tx.amount, ...splitFor(tx.amount, target, tenants, tenantMieten), ...(replaces ? { replaces } : {}), ...source,
        });
      }
      setStatus("saved");
      toast({ title: tCom("saved") });
    } catch {
      setStatus();
      toast({ title: t("saveFailed"), variant: "destructive" });
    }
  };

  const reset = () => {
    setTransactions([]); setError(null); setRowStates({}); setRowStatus({}); setFileName("");
    setDetectedMeta(null); setAccSaved(false); setAccBannerOpen(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const categories: { id: RowState["category"]; label: string }[] =
    [...useCategoryOptions(), { id: "skip", label: t("typeSkip") }];

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Landmark className="h-5 w-5 text-muted-foreground" />
        <h2 className="text-xl font-bold">{t("title")}</h2>
      </div>

      {/* Live FinTS connection */}
      {transactions.length === 0 && onFintsConnect && !isReadOnly && (
        <Card className="border-blue-200">
          <CardContent className="pt-6 space-y-3">
            <button type="button" onClick={() => setFintsOpen(v => !v)}
              className="flex items-center justify-between w-full text-sm font-medium">
              <span className="flex items-center gap-2">
                <Landmark className="h-4 w-4 text-muted-foreground" />
                {t("fintsConnect", { defaultValue: "Live vom Bankkonto abrufen" })}
              </span>
              {fintsOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
            </button>

            {fintsOpen && (
              <div className="space-y-3 pt-1">
                {fintsError && <p className="text-sm text-destructive">{fintsError}</p>}

                {fintsPhase === "form" && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">{t("fintsBlz", { defaultValue: "Bankleitzahl (BLZ)" })}</Label>
                        <Input value={fintsBlz} onChange={e => setFintsBlz(e.target.value)} className="h-8 text-sm" placeholder="12345678" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">{t("fintsBankUrl", { defaultValue: "FinTS-Server-URL" })}</Label>
                        <Input value={fintsBankUrl} onChange={e => setFintsBankUrl(e.target.value)} className="h-8 text-sm" placeholder="https://banking.example.de/fints30" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">{t("fintsUserId", { defaultValue: "Online-Banking-Login" })}</Label>
                        <Input value={fintsUserId} onChange={e => setFintsUserId(e.target.value)} className="h-8 text-sm" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">{t("fintsPin", { defaultValue: "PIN" })}</Label>
                        <Input type="password" value={fintsPin} onChange={e => setFintsPin(e.target.value)} className="h-8 text-sm" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">{t("fintsFromDate", { defaultValue: "Von" })}</Label>
                        <Input type="date" value={fintsFromDate} onChange={e => setFintsFromDate(e.target.value)} className="h-8 text-sm" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">{t("fintsToDate", { defaultValue: "Bis" })}</Label>
                        <Input type="date" value={fintsToDate} onChange={e => setFintsToDate(e.target.value)} className="h-8 text-sm" />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("fintsHint", { defaultValue: "Zugangsdaten werden nur für diese eine Abfrage verwendet und nicht gespeichert." })}
                    </p>
                    <div className="flex justify-end">
                      <Button size="sm" disabled={!fintsBlz.trim() || !fintsUserId.trim() || !fintsPin.trim()}
                        onClick={handleFintsConnect}>
                        {t("fintsConnectButton", { defaultValue: "Verbinden" })}
                      </Button>
                    </div>
                  </div>
                )}

                {fintsPhase === "loading" && (
                  <p className="text-sm text-muted-foreground">{t("fintsLoading", { defaultValue: "Verbinde mit der Bank …" })}</p>
                )}

                {fintsPhase === "tan" && (
                  <div className="space-y-2">
                    <p className="text-sm">{fintsChallenge || t("fintsTanPrompt", { defaultValue: "Bitte TAN eingeben" })}</p>
                    <div className="flex items-center gap-2">
                      <Input value={fintsTan} onChange={e => setFintsTan(e.target.value)} className="h-8 text-sm w-40"
                        placeholder={t("fintsTan", { defaultValue: "TAN" })}
                        onKeyDown={e => { if (e.key === "Enter") handleFintsTan(); }} />
                      <Button size="sm" onClick={handleFintsTan}>
                        {t("fintsTanConfirm", { defaultValue: "Bestätigen" })}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={resetFints}>{tCom("cancel")}</Button>
                    </div>
                  </div>
                )}

                {fintsPhase === "accounts" && (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">
                      {t("fintsSelectAccount", { defaultValue: "Konto auswählen" })}
                    </p>
                    <div className="space-y-1">
                      {fintsAccounts.map(acc => (
                        <Button key={acc.iban} type="button" variant="outline" size="sm"
                          className="w-full justify-start font-mono text-xs"
                          onClick={() => handleFintsSelectAccount(acc.iban)}>
                          {formatIban(acc.iban || acc.name)}
                        </Button>
                      ))}
                    </div>
                    <Button size="sm" variant="ghost" onClick={resetFints}>{tCom("cancel")}</Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Upload zone */}
      {transactions.length === 0 && (
        <Card>
          <CardContent className="pt-6">
            <div
              className={cn("flex flex-col items-center justify-center gap-3 border-2 border-dashed border-muted rounded-lg p-10 transition-colors", isReadOnly ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:border-primary")}
              onDrop={isReadOnly ? undefined : handleDrop}
              onDragOver={isReadOnly ? undefined : e => e.preventDefault()}
              onClick={isReadOnly ? undefined : () => fileRef.current?.click()}
            >
              <Upload className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground text-center">
                {parsing ? t("parsing") : t("dropOrClick")}
              </p>
              {!parsing && !isReadOnly && (
                <Button type="button" variant="outline" size="sm"
                  onClick={e => { e.stopPropagation(); fileRef.current?.click(); }}>
                  {t("browse")}
                </Button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="application/pdf" className="hidden"
              disabled={parsing}
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
            {error && <p className="text-sm text-destructive mt-3 text-center">{error}</p>}
          </CardContent>
        </Card>
      )}

      {/* Transaction list */}
      {transactions.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm text-muted-foreground">{t("found", { count: transactions.length })}</p>
              {fileName && (
                <p className="text-xs text-muted-foreground font-mono mt-0.5 truncate max-w-xs">{fileName}</p>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={reset}>{t("uploadNew")}</Button>
          </div>

          {/* Detected bank account banner */}
          {detectedMeta && accBannerOpen && (
            <Card className={cn("border", matchedBankAccount ? "border-green-200 bg-green-50" : "border-blue-200 bg-blue-50")}>
              <CardContent className="pt-4 pb-4">
                {matchedBankAccount ? (
                  <div className="flex items-center gap-2 text-sm text-green-800">
                    <Check className="h-4 w-4 shrink-0 text-green-600" />
                    <span>
                      {t("bankAccountDetected", { defaultValue: "Erkanntes Konto" })}{": "}
                      <span className="font-mono font-medium">{formatIban(detectedMeta.iban)}</span>
                      {matchedBankAccount["bank-account/bank-name"] && (
                        <> — {matchedBankAccount["bank-account/bank-name"]}</>
                      )}
                    </span>
                    <button onClick={() => setAccBannerOpen(false)} className="ml-auto text-xs text-green-700 hover:underline">✕</button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm text-blue-900 font-medium">
                        <PlusCircle className="h-4 w-4 shrink-0" />
                        {t("newBankAccountDetected", { defaultValue: "Neues Bankkonto erkannt" })}{": "}
                        <span className="font-mono">{formatIban(detectedMeta.iban)}</span>
                      </div>
                      <button onClick={() => setAccBannerOpen(false)} className="text-xs text-blue-700 hover:underline">✕</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-blue-800">{t("bankAccountOwner", { defaultValue: "Kontoinhaber" })}</Label>
                        <Input value={newAccOwner} onChange={e => setNewAccOwner(e.target.value)}
                          className="h-7 text-xs" placeholder={t("bankAccountOwnerPlaceholder", { defaultValue: "z.B. Max Mustermann" })} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-blue-800">{t("bankName", { defaultValue: "Bank" })}</Label>
                        <Input value={newAccBankName} onChange={e => setNewAccBankName(e.target.value)}
                          className="h-7 text-xs" placeholder="Deutsche Bank" />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button size="sm" className="h-7 text-xs" disabled={isReadOnly} onClick={handleSaveBankAccount}>
                        {t("saveBankAccount", { defaultValue: "Konto speichern" })}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {savedAs.size > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{t("alreadyImported", { count: savedAs.size })}</span>
            </div>
          )}

          <div className="space-y-2">
            {transactions.map((tx, idx) => {
              const row        = getRow(idx);
              const status     = rowStatus[idx];
              const debit      = tx.amount < 0;
              const booking    = savedAs.get(idx);

              return (
                <Card key={idx} className={cn("overflow-hidden", (booking || status) && "bg-muted/30")}>
                  <CardContent className="px-4 pt-3 pb-3 space-y-2.5">

                    {/* Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs tabular-nums text-muted-foreground">{formatDate(tx.date)}</p>
                        <p className="text-sm mt-0.5 truncate">{tx.description}</p>
                      </div>
                      <p className={cn("text-sm font-semibold tabular-nums shrink-0",
                        debit ? "text-red-600" : "text-green-700")}>
                        {debit ? "−" : "+"}{formatAmount(tx.amount)}
                      </p>
                    </div>

                    {booking ? (
                      <div className="space-y-1.5">
                        <p className="text-xs text-green-700 flex items-center gap-1">
                          <Check className="h-3 w-3" />{t("alreadySaved")}
                        </p>
                        <BookingAssignment key={`${booking.kind}-${booking.id}`} booking={booking} context={context} readOnly={isReadOnly}
                          onReassign={onReassignBooking} onUnassign={onUnassignBooking} />
                      </div>
                    ) : status ? (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                        {status !== "saving" && <Check className="h-3.5 w-3.5" />}
                        <span className="flex-1">{t(status === "saving" ? "savingRow" : status === "skipped" ? "skipped" : "assigned")}</span>
                        {status === "skipped" && (
                          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs"
                            onClick={() => setRowStatus(({ [idx]: _, ...rest }) => rest)}>
                            {t("reassign")}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">

                        <CategoryPills options={categories} value={row.category} onChange={category => patchRow(idx, { category })} />

                        {row.category !== "skip" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <AssignmentFields value={row as Assignment} context={context} onChange={patch => patchRow(idx, patch)} />
                            <SaveAssignment target={row as Assignment} context={context} disabled={isSaving || isReadOnly}
                              onSave={replaces => handleSave(idx, tx, replaces)} />
                          </div>
                        ) : (
                          <div className="flex justify-end">
                            <Button size="sm" variant="ghost" className="h-7 px-3 text-xs"
                              onClick={() => setRowStatus(p => ({ ...p, [idx]: "skipped" }))}>
                              {t("typeSkip")}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Stored bank accounts + transaction history */}
      <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">{t("storedBankAccounts", { defaultValue: "Bankkonten" })}</p>
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1" disabled={isReadOnly}
              onClick={() => { setShowCreateBa(v => !v); setCreateIban(""); setCreateOwner(""); setCreateBank(""); setEditingBaId(null); setDeletingBaId(null); }}>
              <PlusCircle className="h-3.5 w-3.5" />
              {t("addBankAccount", { defaultValue: "Konto anlegen" })}
            </Button>
          </div>

          {/* Manual create form */}
          {showCreateBa && (
            <Card className="border-blue-200 bg-blue-50">
              <CardContent className="px-4 pt-3 pb-3 space-y-2">
                <p className="text-xs font-medium text-blue-900">{t("newBankAccount", { defaultValue: "Neues Bankkonto" })}</p>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-blue-800">IBAN *</Label>
                    <Input value={createIban} onChange={e => setCreateIban(e.target.value)}
                      className="h-7 text-xs font-mono" placeholder="DE89 3704 0044 …" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-blue-800">{t("bankAccountOwner", { defaultValue: "Kontoinhaber" })} *</Label>
                    <Input value={createOwner} onChange={e => setCreateOwner(e.target.value)}
                      className="h-7 text-xs" placeholder="Max Mustermann" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-blue-800">{t("bankName", { defaultValue: "Bank" })}</Label>
                    <Input value={createBank} onChange={e => setCreateBank(e.target.value)}
                      className="h-7 text-xs" placeholder="Deutsche Bank" />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" className="h-7 text-xs"
                    onClick={() => setShowCreateBa(false)}>
                    {tCom("cancel", { defaultValue: "Abbrechen" })}
                  </Button>
                  <Button size="sm" className="h-7 text-xs"
                    disabled={!createIban.trim() || !createOwner.trim()}
                    onClick={() => {
                      onSaveBankAccount?.({ iban: createIban.replace(/\s/g, ""), owner: createOwner.trim(), bankName: createBank.trim(), description: "" });
                      setShowCreateBa(false);
                      setCreateIban(""); setCreateOwner(""); setCreateBank("");
                    }}>
                    {tCom("save", { defaultValue: "Speichern" })}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Empty state */}
          {bankAccounts.length === 0 && !showCreateBa && (
            <Card className="border-dashed">
              <CardContent className="px-4 py-6 text-center text-sm text-muted-foreground">
                {t("noBankAccounts", { defaultValue: "Noch keine Bankkonten gespeichert. PDF importieren oder manuell anlegen." })}
              </CardContent>
            </Card>
          )}
          {bankAccounts.map((ba, i) => {
            const id    = baId(ba);
            const iban  = baIban(ba);
            const owner = ba["bank-account/owner"] ?? (ba as any).owner ?? "";
            const bank  = ba["bank-account/bank-name"] ?? (ba as any)["bank-name"] ?? "";
            const txs   = id ? bookings.filter(b => b.bankAccountId === id) : [];
            const shown = openAccounts.has(id) ? txs : txs.slice(0, 6);
            const isEditing  = editingBaId === id;
            const isDeleting = deletingBaId === id;

            return (
              <Card key={id || i} className="overflow-hidden">
                <CardContent className="px-4 pt-3 pb-3 space-y-2">

                  {isEditing ? (
                    /* ── Edit form ── */
                    <div className="space-y-2">
                      <p className="text-xs font-mono text-muted-foreground">{formatIban(iban)}</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-xs">{t("bankAccountOwner", { defaultValue: "Kontoinhaber" })}</Label>
                          <Input value={editOwner} onChange={e => setEditOwner(e.target.value)} className="h-7 text-xs" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">{t("bankName", { defaultValue: "Bank" })}</Label>
                          <Input value={editBankName} onChange={e => setEditBankName(e.target.value)} className="h-7 text-xs" />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" className="h-7 text-xs"
                          onClick={() => setEditingBaId(null)}>
                          {tCom("cancel", { defaultValue: "Abbrechen" })}
                        </Button>
                        <Button size="sm" className="h-7 text-xs"
                          onClick={() => {
                            onUpdateBankAccount?.({ id, iban, owner: editOwner, bankName: editBankName });
                            setEditingBaId(null);
                          }}>
                          {tCom("save", { defaultValue: "Speichern" })}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    /* ── Normal view ── */
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-medium">{formatIban(iban)}</p>
                          {owner && <p className="text-xs text-muted-foreground mt-0.5 truncate">{owner}</p>}
                          {bank  && <p className="text-xs text-muted-foreground truncate">{bank}</p>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-xs text-muted-foreground tabular-nums mr-1">
                            {txs.length > 0 ? t("bookings", { count: txs.length }) : "—"}
                          </span>
                          {!isReadOnly && (
                            <>
                              <Button variant="ghost" size="icon" className="h-6 w-6"
                                onClick={() => { setEditingBaId(id); setEditOwner(owner); setEditBankName(bank); setDeletingBaId(null); }}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive"
                                onClick={() => setDeletingBaId(isDeleting ? null : id)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Delete confirmation */}
                      {isDeleting && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2">
                          <p className="text-xs text-destructive">{t("confirmDeleteBankAccount", { defaultValue: "Konto wirklich löschen?" })}</p>
                          <div className="flex gap-2">
                            <Button variant="outline" size="sm" className="h-6 text-xs px-2"
                              onClick={() => setDeletingBaId(null)}>
                              {tCom("cancel", { defaultValue: "Abbrechen" })}
                            </Button>
                            <Button variant="destructive" size="sm" className="h-6 text-xs px-2"
                              onClick={() => { onDeleteBankAccount?.(id); setDeletingBaId(null); }}>
                              {tCom("delete", { defaultValue: "Löschen" })}
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* Recent transactions */}
                      {txs.length > 0 ? (
                        <div className="divide-y border-t">
                          {shown.map(renderBooking)}
                          {txs.length > 6 && (
                            <button type="button" className="w-full pt-2 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() => toggle(setOpenAccounts, id)}>
                              {openAccounts.has(id) ? t("showLess") : t("showAll", { count: txs.length })}
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground italic border-t pt-2">
                          {t("noLinkedTransactions", { defaultValue: "Noch keine Buchungen verknüpft" })}
                        </p>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>

      {/* Import history */}
      {historyByFile.size > 0 && (
        <div className="border rounded-lg overflow-hidden">
          <button type="button" onClick={() => setHistoryOpen(v => !v)}
            className="w-full flex items-center justify-between px-4 py-3 bg-muted/40 hover:bg-muted/60 transition-colors text-sm font-medium">
            <span className="flex items-center gap-2">
              <History className="h-4 w-4 text-muted-foreground" />
              {t("importHistory")}
              <span className="text-xs text-muted-foreground font-normal">
                ({t("files", { count: historyByFile.size })})
              </span>
            </span>
            {historyOpen
              ? <ChevronUp   className="h-4 w-4 text-muted-foreground" />
              : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
          </button>

          {historyOpen && (
            <div className="divide-y">
              {[...historyByFile].map(([file, entries]) => {
                const rents = entries.filter(b => b.kind === "rent").length;
                return (
                  <div key={file} className="px-4 py-3">
                    <button type="button" aria-expanded={openFiles.has(file)} onClick={() => toggle(setOpenFiles, file)}
                      className="w-full flex items-center justify-between gap-2 text-left">
                      <span className="min-w-0">
                        <span className="block text-xs font-mono truncate">{file}</span>
                        <span className="block text-xs text-muted-foreground mt-1">
                          {t("historyCounts", { count: entries.length, rents, expenses: entries.length - rents })}
                        </span>
                      </span>
                      {openFiles.has(file)
                        ? <ChevronUp   className="h-4 w-4 shrink-0 text-muted-foreground" />
                        : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />}
                    </button>
                    {openFiles.has(file) && <div className="mt-2 border-t divide-y">{entries.map(renderBooking)}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
