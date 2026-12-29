import React, { useState, useRef, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Upload, Landmark, Check, AlertTriangle, History, ChevronDown, ChevronUp, PlusCircle, Pencil, Trash2 } from "lucide-react";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { cn } from "../../lib/utils";
import { formatDate, formatDateTime } from "../../lib/date";
import { bookingsOf, type Assignment, type BankTransaction, type Booking, type Category } from "../../lib/bookings";
import { detectBankName, formatIban, parseStatement, periodOf, type ParsedStatement } from "../../lib/bankParser";
import { bookedAmount, statementsOf, type StatementEntry } from "../../lib/bankStatements";
import BookingAssignment, {
  AssignmentFields, CategoryPills, DEFAULT_LINE, SaveAssignment, formatAmount, useCategoryOptions, type BookingContext, type SaveChoice,
} from "./BookingAssignment";
import { StatementCheckPanel, StatementList, statementLabel, type StatementCorrection } from "./StatementOverview";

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

async function readPdf(file: File, knownIbans: string[]): Promise<{ parsed: ParsedStatement; fileHash?: string }> {
  const pdfjsLib = await loadPdfJs();
  const buffer   = await file.arrayBuffer();
  // Before pdf.js takes the buffer over. Not available on a plain http address.
  const digest   = await window.crypto?.subtle?.digest("SHA-256", buffer);
  const fileHash = digest && Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  // Without isEvalSupported: false, a crafted PDF could run code in this page (CVE-2024-4367).
  const pdf      = await pdfjsLib.getDocument({ data: buffer, isEvalSupported: false }).promise;
  const parts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    for (const item of content.items) if ("str" in item) parts.push((item as any).str);
  }
  return { parsed: parseStatement(parts, knownIbans), fileHash };
}

// ── Domain types ──────────────────────────────────────────────────────────────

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
  bankStatements?:  any[];
  bankTransactions?: any[];
  isSaving?:        boolean;
  isReadOnly?:      boolean;
  onAssignPayment?: (data: {
    type: "miete" | "nebenkosten";
    apartmentId: string; year: number; month: number; value: number;
    date: string; description: string; sourceFile: string; recordedAt: string;
    kaltmiete?: number; nebenkostenWarm?: number; replaces?: string;
    bankAccountId?: string; bankTransactionId: string;
  }) => Promise<unknown> | void;
  onRecordExpense?: (data: {
    type: "expense";
    propertyId: string; year: number; value: number;
    date: string; description: string; expenseLine: string; sourceFile: string; recordedAt: string;
    bankAccountId?: string; bankTransactionId: string;
  }) => Promise<unknown> | void;
  onReassignBooking?: (data: any) => Promise<unknown> | void;
  onUnassignBooking?: (kind: Booking["kind"], id: string) => Promise<unknown> | void;
  onRegisterStatement?: (data: RegisterStatement) => Promise<RegisterResult>;
  onCorrectStatement?: (data: StatementCorrection) => Promise<unknown>;
  onDeleteStatement?: (id: string) => Promise<unknown>;
  onIgnoreTransaction?: (id: string, ignored: boolean) => Promise<unknown>;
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
  transactions?: BankTransaction[];
  iban?: string;
  owner?: string;
  "opening-balance"?: number | null;
  "closing-balance"?: number | null;
}

// ── Keeping a statement ─────────────────────────────────────────────────────

type RegisterStatement = {
  source: "pdf" | "fints"; fileName: string; fileHash?: string;
  iban?: string; bankName?: string; owner?: string; ownAccount?: boolean;
  from: string; to: string; year: number; month: number;
  opening: number | null; closing: number | null;
  transactions: Pick<BankTransaction, "date" | "amount" | "description">[];
};
type RegisterResult = {
  "statement-id": string; "already-processed": boolean; "uploaded-at": string;
  "known-transactions": number; "new-transactions": number; "account-added": boolean;
};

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
  bankStatements  = [],
  bankTransactions = [],
  isSaving,
  isReadOnly      = false,
  onAssignPayment,
  onRecordExpense,
  onReassignBooking,
  onUnassignBooking,
  onRegisterStatement,
  onCorrectStatement,
  onDeleteStatement,
  onIgnoreTransaction,
  onSaveBankAccount,
  onUpdateBankAccount,
  onDeleteBankAccount,
  onFintsConnect,
  onFintsSubmitTan,
  onFintsSelectAccount,
}: Props) {
  const { t, i18n } = useTranslation("bank");
  const { t: tCom } = useTranslation("common");
  const { toast }   = useToast();
  const fileRef     = useRef<HTMLInputElement>(null);

  const topRef      = useRef<HTMLDivElement>(null);

  const [openId, setOpenId]             = useState("");
  const [uploadResult, setUploadResult] = useState<RegisterResult | null>(null);
  const [onlyOpen, setOnlyOpen]         = useState(false);
  const [deleting, setDeleting]         = useState(false);
  const [parsing, setParsing]           = useState(false);
  const [error, setError]               = useState<string | null>(null);
  const [rowStates, setRowStates]       = useState<Record<string, RowState>>({});
  const [rowStatus, setRowStatus]       = useState<Record<string, "saving" | "saved">>({});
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

  // Saving the account a statement belongs to
  const [newAccOwner, setNewAccOwner]       = useState("");
  const [newAccBankName, setNewAccBankName] = useState("");
  const [newAccDesc, setNewAccDesc]         = useState("");
  const [accBannerOpen, setAccBannerOpen]   = useState(false);

  // Bank account inline edit / delete / create state
  const [editingBaId, setEditingBaId]   = useState<string | null>(null);
  const [editOwner, setEditOwner]       = useState("");
  const [editBankName, setEditBankName] = useState("");
  const [deletingBaId, setDeletingBaId] = useState<string | null>(null);
  const [showCreateBa, setShowCreateBa] = useState(false);
  const [createIban, setCreateIban]     = useState("");
  const [createOwner, setCreateOwner]   = useState("");
  const [createBank, setCreateBank]     = useState("");

  // ── Saved bookings ────────────────────────────────────────────────────────

  const context = useMemo<BookingContext>(() => ({
    apartments, tenants, tenantMieten, properties, expenseTypes,
    rentPayments: allRentPayments, costs: allCosts, aptCosts: allAptCosts,
  }), [apartments, tenants, tenantMieten, properties, expenseTypes, allRentPayments, allCosts, allAptCosts]);

  const bookings = useMemo(() => bookingsOf(allRentPayments, allCosts)
    .sort((a, b) => (b.date || String(b.assignment.year)).localeCompare(a.date || String(a.assignment.year))),
  [allRentPayments, allCosts]);

  const statements = useMemo(() => statementsOf(bankStatements, bankTransactions, bookings),
    [bankStatements, bankTransactions, bookings]);
  const ibanOf     = useMemo(() => new Map(statements.flatMap(s => s.entries.map(e => [e.id, s.iban] as const))), [statements]);
  const amountOf   = useMemo(() => new Map(statements.flatMap(s => s.entries.map(e => [e.id, e.amount] as const))), [statements]);
  const statement  = statements.find(s => s.id === openId);
  const entries    = statement?.entries ?? [];
  const isOpen     = (e: StatementEntry) => !e.booking && !e.ignored;
  const matchedBankAccount = statement?.iban ? bankAccounts.find(ba => baIban(ba) === statement.iban) : undefined;

  // Once the saved booking has arrived it speaks for itself, also after it is removed again.
  useEffect(() => {
    const booked = new Set(entries.filter(e => e.booking).map(e => e.id));
    setRowStatus(prev => {
      const next = Object.fromEntries(Object.entries(prev).filter(([id]) => !booked.has(id)));
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [statement]);

  useEffect(() => {
    setNewAccBankName(statement?.bankName ?? "");
    setNewAccOwner(statement?.owner ?? "");
    setAccBannerOpen(!!statement?.iban);
  }, [statement?.id]);

  const historyByFile = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) if (b.sourceFile && !b.transactionId) map.set(b.sourceFile, [...(map.get(b.sourceFile) ?? []), b]);
    return map;
  }, [bookings]);

  const toggle = (set: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) =>
    set(prev => { const next = new Set(prev); if (!next.delete(key)) next.add(key); return next; });

  const renderBooking = (b: Booking) => (
    <div key={`${b.kind}-${b.id}`} className="py-2 space-y-1">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-muted-foreground tabular-nums shrink-0 w-20">{b.date ? formatDate(b.date) : b.assignment.year}</span>
        <span className="truncate flex-1 min-w-0" title={b.description}>{b.description || "—"}</span>
        <span className={cn("tabular-nums shrink-0 font-medium", bookedAmount(b) >= 0 ? "text-green-700" : "text-red-600")}>
          {bookedAmount(b) >= 0 ? "+" : "−"}{formatAmount(b.value)}
        </span>
      </div>
      <BookingAssignment booking={b} entryAmount={amountOf.get(b.transactionId)} context={context} readOnly={isReadOnly}
        onReassign={onReassignBooking} onUnassign={onUnassignBooking} />
    </div>
  );

  // ── Row state helpers ─────────────────────────────────────────────────────

  const defaultRow = (tx: StatementEntry): RowState => ({
    category: tx.amount < 0 ? "expense" : "miete",
    aptId: "", propertyId: "", year: tx.year, month: tx.month, expenseLine: "",
  });

  const getRow   = (tx: StatementEntry) => rowStates[tx.id] ?? defaultRow(tx);
  const patchRow = (tx: StatementEntry, patch: Partial<RowState>) =>
    setRowStates(prev => ({ ...prev, [tx.id]: { ...(prev[tx.id] ?? defaultRow(tx)), ...patch } }));

  // ── File handling ─────────────────────────────────────────────────────────

  const openStatement = (id: string, result: RegisterResult | null = null) => {
    setOpenId(id); setUploadResult(result); setOnlyOpen(false); setDeleting(false);
    setError(null); setRowStates({}); setRowStatus({});
    if (fileRef.current) fileRef.current.value = "";
    if (id) topRef.current?.scrollIntoView({ block: "start" });
  };

  // Everything that was read is kept first; what is booked from it comes later.
  const register = async (data: RegisterStatement) => {
    try {
      const result = await onRegisterStatement!(data);
      openStatement(result["statement-id"], result);
    } catch {
      setError(t("keepFailed"));
    }
  };

  const handleFile = async (file: File) => {
    if (file.type !== "application/pdf") { setError(t("invalidFile")); return; }
    setError(null); setParsing(true);
    try {
      const read = await readPdf(file, bankAccounts.map(baIban)).catch(() => null);
      if (!read) { setError(t("parseError")); return; }
      const { parsed: { transactions, meta, opening, closing, period }, fileHash } = read;
      if (!period) { setError(t("noTransactions")); return; }
      await register({ source: "pdf", fileName: file.name, fileHash, ...meta, ...period, opening, closing, transactions });
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && !parsing) handleFile(file);
  };

  // ── FinTS (live bank connection) ──────────────────────────────────────────

  const resetFints = () => {
    setFintsOpen(false); setFintsPhase("form"); setFintsSessionId("");
    setFintsChallenge(""); setFintsAccounts([]); setFintsError(null);
    setFintsPin(""); setFintsTan("");
  };

  const applyFintsStep = async (result: FintsStepResult) => {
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
      const transactions = result.transactions ?? [];
      const to = fintsToDate < todayStr ? fintsToDate : todayStr;
      if (transactions.length === 0) setError(t("noTransactions"));
      else await register({
        source: "fints", fileName: `fints:${fintsBlz.trim()}:${fintsFromDate}_${fintsToDate}`,
        iban: result.iban, bankName: result.iban && detectBankName(result.iban), owner: result.owner, ownAccount: !!result.iban,
        ...periodOf(fintsFromDate, to), transactions,
        opening: result["opening-balance"] ?? null, closing: result["closing-balance"] ?? null,
      });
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
      await applyFintsStep(result);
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
      await applyFintsStep(result);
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
      await applyFintsStep(result);
    } catch {
      setFintsError(t("fintsConnectError", { defaultValue: "Verbindung zur Bank fehlgeschlagen." }));
      setFintsPhase("accounts");
    }
  };

  // ── Bank account save ─────────────────────────────────────────────────────

  const handleSaveBankAccount = () => {
    if (!statement?.iban) return;
    onSaveBankAccount?.({
      iban:        statement.iban,
      owner:       newAccOwner,
      bankName:    newAccBankName,
      description: newAccDesc,
    });
    setAccBannerOpen(false);
    toast({ title: t("bankAccountSaved", { defaultValue: "Bankkonto gespeichert" }) });
  };

  // ── Save ──────────────────────────────────────────────────────────────────

  const bankAccountId = matchedBankAccount ? baId(matchedBankAccount) : undefined;

  const handleSave = async (tx: StatementEntry, { replaces, split }: SaveChoice) => {
    const row = getRow(tx);
    if (row.category === "skip") return;
    const target: Assignment = { ...row, category: row.category };
    const setStatus = (status?: "saving" | "saved") =>
      setRowStatus(({ [tx.id]: _, ...rest }) => status ? { ...rest, [tx.id]: status } : rest);
    const source = {
      date: tx.date, description: tx.description, sourceFile: statement!.fileName, recordedAt: new Date().toISOString(),
      bankTransactionId: tx.id,
      ...(bankAccountId ? { bankAccountId } : {}),
    };
    setStatus("saving");
    try {
      if (target.category === "expense") {
        await onRecordExpense?.({
          type: "expense", propertyId: target.propertyId, year: target.year,
          value: -tx.amount, expenseLine: target.expenseLine || DEFAULT_LINE, ...source,
        });
      } else {
        await onAssignPayment?.({
          type: target.category, apartmentId: target.aptId, year: target.year, month: target.month,
          value: tx.amount, ...split, ...(replaces ? { replaces } : {}), ...source,
        });
      }
      setStatus("saved");
      toast({ title: tCom("saved") });
    } catch {
      setStatus();
      toast({ title: t("saveFailed"), variant: "destructive" });
    }
  };

  const attempt = async (action: () => Promise<unknown> | undefined, failed = t("saveFailed")) => {
    try { await action(); return true; }
    catch (e: any) {
      toast({ title: e?.response?.error === "has-bookings" ? t("deleteStatementBlocked") : failed, variant: "destructive" });
      return false;
    }
  };

  const setIgnored = async (tx: StatementEntry, ignored: boolean) => {
    if (await attempt(() => onIgnoreTransaction?.(tx.id, ignored))) setRowStates(({ [tx.id]: _, ...rest }) => rest);
  };

  const correct = async (data: StatementCorrection) => {
    const done = await attempt(() => onCorrectStatement?.(data));
    if (done) toast({ title: tCom("saved") });
    return done;
  };

  const removeStatement = async () => {
    if (await attempt(() => onDeleteStatement?.(openId))) { openStatement(""); toast({ title: t("statementDeleted") }); }
    else setDeleting(false);
  };

  const categories: { id: RowState["category"]; label: string }[] =
    [...useCategoryOptions(), { id: "skip", label: t("typeSkip") }];

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <div ref={topRef} className="flex items-center gap-3">
        <Landmark className="h-5 w-5 text-muted-foreground" />
        <h2 className="text-xl font-bold">{t("title")}</h2>
      </div>

      {/* Live FinTS connection */}
      {!openId && onFintsConnect && !isReadOnly && (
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
      {!openId && (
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

      {openId && !statement && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{t("loadingStatement")}</p>
          <Button variant="outline" size="sm" onClick={() => openStatement("")}>{t("uploadNew")}</Button>
        </div>
      )}

      {/* One statement: balance check and entries */}
      {statement && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">{statementLabel(statement, i18n.language)}</p>
              <p className="text-xs text-muted-foreground mt-0.5 truncate">
                {[statement.iban && formatIban(statement.iban), statement.bankName,
                  statement.source === "fints" ? t("liveFetch") : statement.fileName].filter(Boolean).join(" · ")}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("processedOn", { date: formatDateTime(statement.uploadedAt) })}
                {statement.uploads > 1 && ` · ${t("lastUploaded", { date: formatDateTime(statement.lastUploadedAt) })}`}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              {!isReadOnly && onDeleteStatement && (
                <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive"
                  aria-label={t("deleteStatement")} title={t("deleteStatement")} onClick={() => setDeleting(v => !v)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => openStatement("")}>{t("uploadNew")}</Button>
            </div>
          </div>

          {deleting && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2">
              <p className="text-xs text-destructive">{t("confirmDeleteStatement")}</p>
              <div className="flex gap-2 shrink-0">
                <Button variant="outline" size="sm" className="h-6 text-xs px-2" onClick={() => setDeleting(false)}>{tCom("cancel")}</Button>
                <Button variant="destructive" size="sm" className="h-6 text-xs px-2" onClick={removeStatement}>{tCom("delete")}</Button>
              </div>
            </div>
          )}

          {uploadResult && (uploadResult["already-processed"] || uploadResult["known-transactions"] > 0) && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {uploadResult["already-processed"]
                  ? t("alreadyProcessed", { date: formatDateTime(uploadResult["uploaded-at"]) })
                  : t("partlyKnown", { count: uploadResult["known-transactions"], added: uploadResult["new-transactions"] })}
              </span>
            </div>
          )}

          {uploadResult?.["account-added"] && (
            <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
              <Check className="h-4 w-4 shrink-0" />
              <span>{t("accountAdded", { iban: formatIban(statement.iban) })}</span>
            </div>
          )}

          {/* An account that is not saved: not recognized with certainty, or deleted */}
          {accBannerOpen && !matchedBankAccount && !uploadResult?.["account-added"] && (
            <Card className="border border-blue-200 bg-blue-50">
              <CardContent className="pt-4 pb-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm text-blue-900 font-medium">
                        <PlusCircle className="h-4 w-4 shrink-0" />
                        {t("newBankAccountDetected", { defaultValue: "Neues Bankkonto erkannt" })}{": "}
                        <span className="font-mono">{formatIban(statement.iban)}</span>
                      </div>
                      <button onClick={() => setAccBannerOpen(false)} className="text-xs text-blue-700 hover:underline">✕</button>
                    </div>
                    <p className="text-xs text-blue-800">{t("checkOwnAccount")}</p>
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
              </CardContent>
            </Card>
          )}

          <StatementCheckPanel key={statement.id} statement={statement} statements={statements}
            readOnly={isReadOnly || !onCorrectStatement} onCorrect={correct} />

          {entries.length > 0 && (
            <CategoryPills value={onlyOpen ? "open" : "all"} onChange={v => setOnlyOpen(v === "open")}
              options={[{ id: "all", label: t("allEntries", { count: entries.length }) },
                        { id: "open", label: t("openEntries", { count: entries.filter(isOpen).length }) }]} />
          )}

          <div className="space-y-2">
            {entries.filter(tx => !onlyOpen || isOpen(tx)).map(tx => {
              const row        = getRow(tx);
              const status     = rowStatus[tx.id];
              const debit      = tx.amount < 0;
              const booking    = tx.booking;

              return (
                <Card key={tx.id} className={cn("overflow-hidden", (booking || status || tx.ignored) && "bg-muted/30")}>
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
                        <BookingAssignment key={`${booking.kind}-${booking.id}`} booking={booking} entryAmount={tx.amount} context={context} readOnly={isReadOnly}
                          onReassign={onReassignBooking} onUnassign={onUnassignBooking} />
                      </div>
                    ) : status ? (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                        {status !== "saving" && <Check className="h-3.5 w-3.5" />}
                        <span className="flex-1">{t(status === "saving" ? "savingRow" : "assigned")}</span>
                      </div>
                    ) : tx.ignored ? (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="flex-1">{t("skipped")}</span>
                        {!isReadOnly && (
                          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => setIgnored(tx, false)}>
                            <Pencil className="h-3 w-3 mr-1" />{t("reassign")}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">

                        <CategoryPills options={categories} value={row.category} onChange={category => patchRow(tx, { category })} />

                        {row.category !== "skip" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <AssignmentFields value={row as Assignment} context={context} onChange={patch => patchRow(tx, patch)} />
                            <SaveAssignment target={row as Assignment} value={tx.amount} context={context} disabled={isSaving || isReadOnly}
                              onSave={choice => handleSave(tx, choice)} />
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs text-muted-foreground">{t("skipHint")}</p>
                            <Button size="sm" className="h-7 px-3 text-xs shrink-0" disabled={isReadOnly} onClick={() => setIgnored(tx, true)}>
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

      <StatementList statements={statements} openId={openId} onOpen={openStatement} />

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
                      const iban = createIban.replace(/\s/g, "").toUpperCase();
                      if (bankAccounts.some(ba => baIban(ba) === iban)) { toast({ title: t("bankAccountExists") }); return; }
                      onSaveBankAccount?.({ iban, owner: createOwner.trim(), bankName: createBank.trim(), description: "" });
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
            const txs   = id ? bookings.filter(b => b.bankAccountId === id || (iban && ibanOf.get(b.transactionId) === iban)) : [];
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
              {t("earlierImports")}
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
              <p className="px-4 py-2 text-xs text-muted-foreground">{t("earlierImportsHint")}</p>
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
