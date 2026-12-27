import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, XCircle, PlugZap, RefreshCw, Send, FileCheck2, Trash2, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

// HMRC Property Income & Expenses categories (sandbox groundwork — verify
// against the live Income Tax MTD API docs before relying on this list).
const INCOME_CATEGORIES = ["rentsReceived", "premiumsOfLeaseGrant", "otherPropertyIncome"] as const;
const EXPENSE_CATEGORIES = [
  "premisesRunningCosts", "repairsAndMaintenance", "financialCosts",
  "professionalFees", "costOfServices", "travelCosts", "other",
] as const;

function formatGbp(v: number) {
  return (v || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pad2(n: number) { return String(n).padStart(2, "0"); }
function isoDate(y: number, m: number, d: number) { return `${y}-${pad2(m)}-${pad2(d)}`; }

/** UK tax year runs 6 Apr – 5 Apr, e.g. "2026-27". */
function currentUkTaxYear(): string {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() > 2 || (now.getMonth() === 2 && now.getDate() >= 6) ? y : y - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/** "2026-27" -> 2026. (Previously this read taxYear.slice(0, 2), which only
 *  ever produced "20" — every year navigated to the same quarters.) */
function ukTaxYearStart(taxYear: string): number {
  return parseInt(taxYear.slice(0, 4), 10);
}

function shiftUkTaxYear(taxYear: string, delta: number): string {
  const sy = ukTaxYearStart(taxYear) + delta;
  return `${sy}-${String((sy + 1) % 100).padStart(2, "0")}`;
}

/** The 4 standard UK tax-year quarters — used as a fallback period selector
 *  before HMRC's own Obligations API has ever been fetched (or while
 *  disconnected), so the period-summary aggregation and manual entry still
 *  work without a live HMRC connection. */
function standardQuarters(taxYear: string): { start: string; end: string; label: string }[] {
  const sy = ukTaxYearStart(taxYear);
  const ey = sy + 1;
  return [
    { start: isoDate(sy, 4, 6),  end: isoDate(sy, 7, 5),   label: "Q1 (6 Apr – 5 Jul)" },
    { start: isoDate(sy, 7, 6),  end: isoDate(sy, 10, 5),  label: "Q2 (6 Jul – 5 Oct)" },
    { start: isoDate(sy, 10, 6), end: isoDate(ey, 1, 5),   label: "Q3 (6 Oct – 5 Jan)" },
    { start: isoDate(ey, 1, 6),  end: isoDate(ey, 4, 5),   label: "Q4 (6 Jan – 5 Apr)" },
  ];
}

/** Collects what HMRC's Fraud Prevention Headers need from the browser — the
 *  worker can't see any of this itself. See bases/worker/src/app/worker/hmrc.cljs. */
function collectClientData() {
  try {
    return {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      screen: `${window.screen.width}x${window.screen.height}`,
      userAgent: navigator.userAgent,
      deviceId: undefined as string | undefined,
    };
  } catch {
    return {};
  }
}

type ReadinessIssue = {
  key: string;
  severity: "error" | "warning";
  count?: number;
  details?: { "apartment-id"?: string; "apartment-code"?: string; year: number; month: number }[];
};

type PeriodSummary = {
  income?: { rentsReceived?: number; fromRentPayments?: number; fromManualEntries?: number };
  expenses?: Record<string, number> & { fromPropertyCostsProrated?: number; fromManualEntries?: number };
  readiness?: { ready: boolean; issues: ReadinessIssue[] };
};

type Props = {
  properties?: any[];
  ukRentalIncomes?: any[];
  ukRentalExpenses?: any[];
  hmrcConnection?: {
    connected: boolean;
    environment?: string;
    "hmrc-business-id"?: string;
    "connected-at"?: number;
    nino?: string;
    "business-lookup-error"?: string;
  };
  onSetHmrcNino?: (nino: string) => void;
  ukObligations?: any[];
  ukMtdSubmissions?: any[];
  periodSummary?: PeriodSummary;
  isReadOnly?: boolean;
  isSaving?: boolean;
  onAddUkRentalIncome?: (data: any) => void;
  onDeleteUkRentalIncome?: (id: string) => void;
  onAddUkRentalExpense?: (data: any) => void;
  onDeleteUkRentalExpense?: (id: string) => void;
  onConnectHmrc?: () => void;
  onDisconnectHmrc?: () => void;
  onSubmitMtdQuarterly?: (data: any) => void;
  onSubmitMtdFinal?: (data: any) => void;
  onRefreshMtdObligations?: (data: any) => void;
  onLoadPeriodSummary?: (data: { periodStart: string; periodEnd: string }) => void;
  onNavigateToProperties?: () => void;
  onNavigateToApartment?: (aptId: string, tab: string) => void;
};

export default function MtdDashboard({
  properties = [],
  ukRentalIncomes = [],
  ukRentalExpenses = [],
  hmrcConnection = { connected: false },
  ukObligations = [],
  ukMtdSubmissions = [],
  periodSummary,
  isReadOnly = false,
  isSaving = false,
  onAddUkRentalIncome,
  onDeleteUkRentalIncome,
  onAddUkRentalExpense,
  onDeleteUkRentalExpense,
  onConnectHmrc,
  onDisconnectHmrc,
  onSubmitMtdQuarterly,
  onSubmitMtdFinal,
  onRefreshMtdObligations,
  onLoadPeriodSummary,
  onSetHmrcNino,
  onNavigateToProperties,
  onNavigateToApartment,
}: Props) {
  const { t } = useTranslation("mtd");
  const hmrcCardRef = useRef<HTMLDivElement>(null);
  const incomeExpenseRef = useRef<HTMLDivElement>(null);
  const scrollToHmrcCard = () => hmrcCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const scrollToIncomeExpense = () => incomeExpenseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const [ninoInput, setNinoInput] = useState<string>(hmrcConnection.nino ?? "");
  const [editingNino, setEditingNino] = useState(false);
  useEffect(() => { setNinoInput(hmrcConnection.nino ?? ""); setEditingNino(false); }, [hmrcConnection.nino]);
  const [taxYear, setTaxYear] = useState<string>(currentUkTaxYear());
  const [propertyId, setPropertyId] = useState<string>(String(properties[0]?.id ?? ""));

  // Prefer real cached obligations (from HMRC) that actually fall within the
  // selected tax year; fall back to the standard calendar quarters for that
  // year so the feature works before/without a live connection, and so
  // navigating to a year HMRC hasn't been asked about yet still shows
  // something to select.
  const periods = useMemo(() => {
    const [yearStart, yearEnd] = [`${ukTaxYearStart(taxYear)}-04-06`, `${ukTaxYearStart(taxYear) + 1}-04-05`];
    const cached = ukObligations
      .filter((o: any) => o["period-start"] >= yearStart && o["period-start"] <= yearEnd)
      .map((o: any) => ({
        start: o["period-start"], end: o["period-end"],
        label: `${o["period-start"]} – ${o["period-end"]}${o.status ? ` (${o.status})` : ""}`,
      }));
    return cached.length > 0 ? cached : standardQuarters(taxYear);
  }, [ukObligations, taxYear]);

  const [periodKey, setPeriodKey] = useState<string>(() => periods[0] ? `${periods[0].start}:${periods[0].end}` : "");
  // Switching tax year replaces the whole `periods` list (different dates),
  // so the previously-selected key never matches — jump to that year's first
  // period instead of silently falling back with a stale label.
  useEffect(() => {
    if (periods.length > 0 && !periods.some(p => `${p.start}:${p.end}` === periodKey)) {
      setPeriodKey(`${periods[0].start}:${periods[0].end}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taxYear]);
  const selectedPeriod = periods.find(p => `${p.start}:${p.end}` === periodKey) ?? periods[0];

  useEffect(() => {
    if (selectedPeriod && onLoadPeriodSummary) {
      onLoadPeriodSummary({ periodStart: selectedPeriod.start, periodEnd: selectedPeriod.end });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPeriod?.start, selectedPeriod?.end]);

  const [incomeForm, setIncomeForm] = useState({ category: INCOME_CATEGORIES[0] as string, amount: "" });
  const [expenseForm, setExpenseForm] = useState({ category: EXPENSE_CATEGORIES[0] as string, amount: "" });

  const manualIncomesForPeriod = useMemo(
    () => ukRentalIncomes.filter((i: any) => i["period-start"] === selectedPeriod?.start && i["period-end"] === selectedPeriod?.end),
    [ukRentalIncomes, selectedPeriod]
  );
  const manualExpensesForPeriod = useMemo(
    () => ukRentalExpenses.filter((e: any) => e["period-start"] === selectedPeriod?.start && e["period-end"] === selectedPeriod?.end),
    [ukRentalExpenses, selectedPeriod]
  );
  // Submissions made before tax-year was recorded (older rows) have no
  // "tax-year" at all — show those regardless rather than hiding them.
  const submissionsForYear = useMemo(
    () => ukMtdSubmissions.filter((s: any) => !s["tax-year"] || s["tax-year"] === taxYear),
    [ukMtdSubmissions, taxYear]
  );

  const income = periodSummary?.income ?? {};
  const expenses = periodSummary?.expenses ?? {};
  const expenseCategoryTotal = EXPENSE_CATEGORIES.reduce((s, c) => s + Number((expenses as any)[c] ?? 0), 0);
  const totalIncome = Number(income.rentsReceived ?? 0);
  const totalExpense = expenseCategoryTotal;
  const readiness = periodSummary?.readiness;
  const isReady = readiness?.ready ?? false;

  return (
    <div className="space-y-4">
      <Card ref={hmrcCardRef}>
        <CardHeader><CardTitle className="text-base">{t("hmrcConnection.title")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{t("hmrcConnection.sandboxNotice")}</p>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">{t("hmrcConnection.ninoLabel")}</label>
            {hmrcConnection.nino && !editingNino ? (
              <div className="flex items-center gap-2">
                <span className="text-sm font-mono">{hmrcConnection.nino}</span>
                {!isReadOnly && onSetHmrcNino && (
                  <Button size="sm" variant="ghost" onClick={() => setEditingNino(true)}>
                    {t("hmrcConnection.ninoEdit")}
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  autoFocus={editingNino}
                  value={ninoInput}
                  onChange={(e) => setNinoInput(e.target.value.toUpperCase())}
                  placeholder={t("hmrcConnection.ninoPlaceholder")}
                  disabled={isReadOnly}
                  className="max-w-[220px]"
                />
                {!isReadOnly && onSetHmrcNino && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!ninoInput.trim() || ninoInput.trim() === (hmrcConnection.nino ?? "")}
                    onClick={() => { onSetHmrcNino(ninoInput.trim()); setEditingNino(false); }}
                  >
                    {t("hmrcConnection.ninoSave")}
                  </Button>
                )}
                {hmrcConnection.nino && (
                  <Button size="sm" variant="ghost" onClick={() => { setNinoInput(hmrcConnection.nino ?? ""); setEditingNino(false); }}>
                    {t("hmrcConnection.ninoCancel")}
                  </Button>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t("hmrcConnection.ninoHint")}</p>
          </div>
          {hmrcConnection.connected ? (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm text-green-700">
                <CheckCircle2 className="h-4 w-4" />
                {t("hmrcConnection.connected", { env: hmrcConnection.environment ?? "sandbox" })}
              </span>
              {!isReadOnly && onDisconnectHmrc && (
                <Button size="sm" variant="outline" onClick={onDisconnectHmrc}>
                  <XCircle className="h-3.5 w-3.5 mr-1.5" />{t("hmrcConnection.disconnect")}
                </Button>
              )}
            </div>
          ) : null}
          {hmrcConnection.connected && !hmrcConnection["hmrc-business-id"] && hmrcConnection["business-lookup-error"] && (
            <p className="text-xs text-destructive">
              {t("hmrcConnection.businessLookupError", { error: hmrcConnection["business-lookup-error"] })}
            </p>
          )}
          {!hmrcConnection.connected && !isReadOnly && onConnectHmrc && (
            <Button size="sm" onClick={onConnectHmrc}>
              <PlugZap className="h-3.5 w-3.5 mr-1.5" />{t("hmrcConnection.connect")}
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="text-[10px] text-muted-foreground mb-1">{t("selectTaxYear")}</p>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setTaxYear(y => shiftUkTaxYear(y, -1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-[4.5rem] text-center text-sm font-semibold tabular-nums px-2 py-1 rounded-md border border-transparent">
              {taxYear}
            </span>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setTaxYear(y => shiftUkTaxYear(y, 1))}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {properties.length > 1 && (
          <div>
            <p className="text-[10px] text-muted-foreground mb-1">{t("selectProperty")}</p>
            <Select value={propertyId} onValueChange={setPropertyId}>
              <SelectTrigger className="w-56"><SelectValue placeholder={t("selectProperty")} /></SelectTrigger>
              <SelectContent>
                {properties.map((p: any) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <div>
          <p className="text-[10px] text-muted-foreground mb-1">{t("selectPeriod")}</p>
          <Select value={periodKey} onValueChange={setPeriodKey}>
            <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              {periods.map(p => <SelectItem key={`${p.start}:${p.end}`} value={`${p.start}:${p.end}`}>{p.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {!isReadOnly && onRefreshMtdObligations && hmrcConnection.connected && (
          <Button size="sm" variant="outline"
            onClick={() => onRefreshMtdObligations({ businessId: hmrcConnection["hmrc-business-id"], fromDate: periods[0]?.start, toDate: periods[periods.length - 1]?.end })}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />{t("obligations.refresh")}
          </Button>
        )}
      </div>

      {readiness && (
        <Card className={isReady ? "border-green-200" : "border-amber-200"}>
          <CardContent className="pt-4 pb-4 flex items-start gap-2.5">
            {isReady
              ? <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
              : <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />}
            <div className="space-y-1.5">
              <p className={`text-sm font-semibold ${isReady ? "text-green-700" : "text-amber-700"}`}>
                {isReady ? t("readiness.ready") : t("readiness.notReady")}
              </p>
              {readiness.issues.map((issue, idx) => (
                <div key={idx} className={`text-xs ${issue.severity === "error" ? "text-destructive" : "text-amber-700"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(`readiness.issues.${issue.key}`, { count: issue.count })}</span>
                    {issue.key === "no-properties" && onNavigateToProperties && (
                      <Button size="sm" variant="outline" className="h-6 text-xs shrink-0" onClick={onNavigateToProperties}>
                        {t("readiness.actions.addProperty")}
                      </Button>
                    )}
                    {(issue.key === "not-connected" || issue.key === "no-nino" || issue.key === "no-business-id") && (
                      <Button size="sm" variant="outline" className="h-6 text-xs shrink-0" onClick={scrollToHmrcCard}>
                        {t("readiness.actions.goToConnection")}
                      </Button>
                    )}
                    {issue.key === "no-activity" && (
                      <Button size="sm" variant="outline" className="h-6 text-xs shrink-0" onClick={scrollToIncomeExpense}>
                        {t("readiness.actions.enterIncomeExpenses")}
                      </Button>
                    )}
                  </div>
                  {issue.key === "missing-rent-months" && issue.details && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {issue.details.slice(0, 5).map((d, i) => (
                        onNavigateToApartment && d["apartment-id"] ? (
                          <button
                            key={i}
                            onClick={() => onNavigateToApartment(d["apartment-id"]!, "rent")}
                            className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                          >
                            {d["apartment-code"] ?? "?"} {d.month}/{d.year}
                          </button>
                        ) : (
                          <span key={i} className="text-muted-foreground">{d["apartment-code"] ?? "?"} {d.month}/{d.year}</span>
                        )
                      ))}
                      {issue.details.length > 5 && (
                        <span className="text-muted-foreground">+{issue.details.length - 5} more</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div ref={incomeExpenseRef} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">{t("income.title", { taxYear })}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">{t("income.autoNotice")}</p>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{t("income.fromRentPayments")}</span>
              <span className="tabular-nums">£ {formatGbp(income.fromRentPayments)}</span>
            </div>
            {manualIncomesForPeriod.map((i: any) => (
              <div key={i.id} className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1">
                <span>{t(`income.categories.${i.category}`, { defaultValue: i.category })}</span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums font-medium">£ {formatGbp(Number(i.amount))}</span>
                  {!isReadOnly && onDeleteUkRentalIncome && (
                    <button onClick={() => onDeleteUkRentalIncome(String(i.id))}><Trash2 className="h-3.5 w-3.5 text-destructive" /></button>
                  )}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between text-sm font-semibold pt-1 border-t">
              <span>{t("total")}</span><span className="tabular-nums">£ {formatGbp(totalIncome)}</span>
            </div>
            {!isReadOnly && onAddUkRentalIncome && selectedPeriod && (
              <div className="flex flex-wrap items-end gap-2 pt-2">
                <Select value={incomeForm.category} onValueChange={v => setIncomeForm(f => ({ ...f, category: v }))}>
                  <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {INCOME_CATEGORIES.map(c => <SelectItem key={c} value={c}>{t(`income.categories.${c}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input className="h-8 w-28 text-xs" type="number" step="0.01" placeholder={t("amount")}
                  value={incomeForm.amount} onChange={e => setIncomeForm(f => ({ ...f, amount: e.target.value }))} />
                <Button size="sm" className="h-8 text-xs" disabled={!incomeForm.amount || isSaving}
                  onClick={() => {
                    onAddUkRentalIncome({
                      propertyId, taxYear, category: incomeForm.category, amount: parseFloat(incomeForm.amount),
                      periodStart: selectedPeriod.start, periodEnd: selectedPeriod.end,
                    });
                    setIncomeForm(f => ({ ...f, amount: "" }));
                  }}>
                  {t("add")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">{t("expense.title", { taxYear })}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">{t("expense.autoNotice")}</p>
            {EXPENSE_CATEGORIES.map(c => (
              <div key={c} className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t(`expense.categories.${c}`)}</span>
                <span className="tabular-nums">£ {formatGbp((expenses as any)[c])}</span>
              </div>
            ))}
            {manualExpensesForPeriod.map((e: any) => (
              <div key={e.id} className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1">
                <span>{t(`expense.categories.${e.category}`, { defaultValue: e.category })} ({t("expense.manualTag")})</span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums font-medium">£ {formatGbp(Number(e.amount))}</span>
                  {!isReadOnly && onDeleteUkRentalExpense && (
                    <button onClick={() => onDeleteUkRentalExpense(String(e.id))}><Trash2 className="h-3.5 w-3.5 text-destructive" /></button>
                  )}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between text-sm font-semibold pt-1 border-t">
              <span>{t("total")}</span><span className="tabular-nums">£ {formatGbp(totalExpense)}</span>
            </div>
            {!isReadOnly && onAddUkRentalExpense && selectedPeriod && (
              <div className="flex flex-wrap items-end gap-2 pt-2">
                <Select value={expenseForm.category} onValueChange={v => setExpenseForm(f => ({ ...f, category: v }))}>
                  <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORIES.map(c => <SelectItem key={c} value={c}>{t(`expense.categories.${c}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input className="h-8 w-28 text-xs" type="number" step="0.01" placeholder={t("amount")}
                  value={expenseForm.amount} onChange={e => setExpenseForm(f => ({ ...f, amount: e.target.value }))} />
                <Button size="sm" className="h-8 text-xs" disabled={!expenseForm.amount || isSaving}
                  onClick={() => {
                    onAddUkRentalExpense({
                      propertyId, taxYear, category: expenseForm.category, amount: parseFloat(expenseForm.amount),
                      periodStart: selectedPeriod.start, periodEnd: selectedPeriod.end,
                    });
                    setExpenseForm(f => ({ ...f, amount: "" }));
                  }}>
                  {t("add")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">{t("obligations.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {selectedPeriod && (
            <div className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1">
              <span>{selectedPeriod.label}</span>
              {!isReadOnly && onSubmitMtdQuarterly && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!isReady}
                  title={!isReady ? t("readiness.notReady") : undefined}
                  onClick={() => onSubmitMtdQuarterly({
                    businessId: hmrcConnection["hmrc-business-id"], taxYear,
                    periodPayload: { income: totalIncome, expenses: totalExpense, breakdown: { income, expenses } },
                    clientData: collectClientData(),
                  })}>
                  <Send className="h-3.5 w-3.5 mr-1.5" />{t("obligations.submit")}
                </Button>
              )}
            </div>
          )}
          {!isReadOnly && onSubmitMtdFinal && hmrcConnection.connected && (
            <Button size="sm" variant="secondary" className="mt-2" disabled={!isReady}
              title={!isReady ? t("readiness.notReady") : undefined}
              onClick={() => onSubmitMtdFinal({ businessId: hmrcConnection["hmrc-business-id"], taxYear, clientData: collectClientData() })}>
              <FileCheck2 className="h-3.5 w-3.5 mr-1.5" />{t("obligations.submitFinal")}
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("submissions.title", { taxYear })}</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {submissionsForYear.length === 0 && <p className="text-sm text-muted-foreground">{t("submissions.empty")}</p>}
          {submissionsForYear.map((s: any) => (
            <div key={s.id} className="flex items-center justify-between text-xs text-muted-foreground bg-muted/40 rounded px-2 py-1">
              <span>{s.type} — {new Date(Number(s["submitted-at"])).toLocaleString("en-GB")}</span>
              <span className={s.status === "submitted" ? "text-green-700" : "text-destructive"}>{s.status}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
