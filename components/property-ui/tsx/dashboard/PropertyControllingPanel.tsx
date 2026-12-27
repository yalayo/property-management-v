import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, AlertTriangle, Plus, Trash2, TrendingUp, TrendingDown, Wallet } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Badge } from "../ui/badge";

// Fixed category enum — not a DB-driven catalog, same convention as the UK
// MTD income/expense categories in MtdDashboard.tsx. Rent income itself is
// derived from Rent Payments, not entered here (see onLoadMonthlyOverview).
const EXPENSE_CATEGORIES = [
  "loan-installment",
  "reserve-contribution",
  "heating-operating-costs",
  "utility-provider-costs",
  "other-expense",
] as const;

type RecurringExpense = {
  id: string | number;
  label: string;
  category: string;
  "expected-amount"?: number;
  active: boolean;
};

type CashflowEntry = {
  id: string | number;
  type: "income" | "expense";
  category?: string;
  label?: string;
  amount: number;
  year: number;
  month: number;
  "recurring-expense-id"?: string;
  notes?: string;
};

type SollIstIssue = {
  "recurring-expense-id": string;
  label: string;
  category: string;
  "months-missing": number;
};

type MonthlyOverview = {
  income?: { "from-kaltmiete"?: number; "from-nebenkosten"?: number; "other-income"?: number; total?: number };
  expenses?: Record<string, number>;
  surplus?: number;
  "soll-ist-issues"?: SollIstIssue[];
};

type Props = {
  propertyId: string;
  recurringExpenses?: RecurringExpense[];
  cashflowEntries?: CashflowEntry[];
  overview?: MonthlyOverview;
  isSaving?: boolean;
  isReadOnly?: boolean;
  onLoadRecurringExpenses?: (propertyId: string) => void;
  onCreateRecurringExpense?: (data: { propertyId: string; label: string; category: string; expectedAmount?: number }) => void;
  onDeleteRecurringExpense?: (id: string | number) => void;
  onLoadCashflowEntries?: (propertyId: string, year: number) => void;
  onCreateCashflowEntry?: (data: {
    propertyId: string; type: "income" | "expense"; category: string; label?: string;
    amount: number; year: number; month: number; recurringExpenseId?: string;
  }) => void;
  onDeleteCashflowEntry?: (id: string | number, propertyId: string, year: number) => void;
  onLoadMonthlyOverview?: (propertyId: string, year: number, month: number) => void;
};

function formatEur(v?: number) {
  return (v ?? 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const MONTH_NAMES_DE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

export default function PropertyControllingPanel({
  propertyId,
  recurringExpenses = [],
  cashflowEntries = [],
  overview,
  isSaving = false,
  isReadOnly = false,
  onLoadRecurringExpenses,
  onCreateRecurringExpense,
  onDeleteRecurringExpense,
  onLoadCashflowEntries,
  onCreateCashflowEntry,
  onDeleteCashflowEntry,
  onLoadMonthlyOverview,
}: Props) {
  const { t } = useTranslation("controlling");
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  useEffect(() => {
    onLoadRecurringExpenses?.(propertyId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  useEffect(() => {
    onLoadCashflowEntries?.(propertyId, year);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, year]);

  useEffect(() => {
    onLoadMonthlyOverview?.(propertyId, year, month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, year, month]);

  const [recurringForm, setRecurringForm] = useState({ label: "", category: EXPENSE_CATEGORIES[0] as string, expectedAmount: "" });
  const [entryForm, setEntryForm] = useState({ type: "expense" as "income" | "expense", category: EXPENSE_CATEGORIES[0] as string, label: "", amount: "", recurringExpenseId: "" });

  const activeRecurring = useMemo(() => recurringExpenses.filter(r => r.active), [recurringExpenses]);
  const income = overview?.income ?? {};
  const expenses = overview?.expenses ?? {};
  const surplus = overview?.surplus ?? 0;
  const sollIstIssues = overview?.["soll-ist-issues"] ?? [];

  const monthEntries = useMemo(
    () => cashflowEntries.filter(e => e.year === year && e.month === month),
    [cashflowEntries, year, month]
  );

  const submitRecurring = () => {
    const label = recurringForm.label.trim();
    if (!label || !onCreateRecurringExpense) return;
    const expectedAmount = parseFloat(recurringForm.expectedAmount.replace(",", "."));
    onCreateRecurringExpense({
      propertyId,
      label,
      category: recurringForm.category,
      expectedAmount: isNaN(expectedAmount) ? undefined : expectedAmount,
    });
    setRecurringForm({ label: "", category: EXPENSE_CATEGORIES[0], expectedAmount: "" });
  };

  const submitEntry = () => {
    const amount = parseFloat(entryForm.amount.replace(",", "."));
    if (isNaN(amount) || amount <= 0 || !onCreateCashflowEntry) return;
    onCreateCashflowEntry({
      propertyId,
      type: entryForm.type,
      category: entryForm.type === "income" ? "other-income" : entryForm.category,
      label: entryForm.label.trim() || undefined,
      amount,
      year,
      month,
      recurringExpenseId: entryForm.recurringExpenseId || undefined,
    });
    setEntryForm({ type: "expense", category: EXPENSE_CATEGORIES[0], label: "", amount: "", recurringExpenseId: "" });
  };

  const recordForIssue = (issue: SollIstIssue) => {
    setEntryForm({
      type: "expense",
      category: issue.category,
      label: "",
      amount: "",
      recurringExpenseId: issue["recurring-expense-id"],
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{t("intro")}</p>

      {/* Year / month navigation */}
      <div className="flex items-center justify-center gap-4">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="text-sm font-semibold w-12 text-center">{year}</span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setMonth(m => (m === 1 ? 12 : m - 1))}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="text-sm font-semibold w-10 text-center">{MONTH_NAMES_DE[month - 1]}</span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setMonth(m => (m === 12 ? 1 : m + 1))}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
              <TrendingUp className="h-3.5 w-3.5 text-green-600" />{t("income.title")}
            </div>
            <div className="text-xl font-semibold tabular-nums">€ {formatEur(income.total)}</div>
            <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
              <div>{t("income.kaltmiete")}: € {formatEur(income["from-kaltmiete"])}</div>
              <div>{t("income.nebenkosten")}: € {formatEur(income["from-nebenkosten"])}</div>
              {(income["other-income"] ?? 0) > 0 && <div>{t("income.other")}: € {formatEur(income["other-income"])}</div>}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
              <TrendingDown className="h-3.5 w-3.5 text-red-600" />{t("expenses.title")}
            </div>
            <div className="text-xl font-semibold tabular-nums">€ {formatEur(expenses.total)}</div>
            <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
              {EXPENSE_CATEGORIES.filter(c => (expenses[c] ?? 0) > 0).map(c => (
                <div key={c}>{t(`expenseCategories.${c}`)}: € {formatEur(expenses[c])}</div>
              ))}
              {(expenses["nebenkosten-share"] ?? 0) > 0 && (
                <div title={t("expenses.nebenkostenShareHint")}>
                  {t("expenses.nebenkostenShare")}: € {formatEur(expenses["nebenkosten-share"])}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        <Card className={surplus >= 0 ? "border-green-200" : "border-red-200"}>
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
              <Wallet className="h-3.5 w-3.5" />{t("surplus.title")}
            </div>
            <div className={`text-xl font-semibold tabular-nums ${surplus >= 0 ? "text-green-700" : "text-red-700"}`}>
              € {formatEur(surplus)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">{t("surplus.hint")}</p>
          </CardContent>
        </Card>
      </div>

      {/* Soll/Ist warnings */}
      {sollIstIssues.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-600" />{t("sollIst.title")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {sollIstIssues.map(issue => (
              <div key={issue["recurring-expense-id"]} className="flex items-center justify-between gap-2 text-sm rounded-md bg-amber-50 px-3 py-2">
                <span className="text-amber-800">
                  <span className="font-medium">{issue.label}</span> — {t("sollIst.missing", { count: issue["months-missing"] })}
                </span>
                {!isReadOnly && (
                  <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => recordForIssue(issue)}>
                    {t("sollIst.recordPayment")}
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* This month's bookings */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">{t("entries.title")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {monthEntries.length === 0 && <p className="text-sm text-muted-foreground">{t("entries.empty")}</p>}
          {monthEntries.map(e => (
            <div key={e.id} className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1.5">
              <span>
                <Badge variant={e.type === "income" ? "outline" : "secondary"} className="text-xs mr-2">
                  {e.type === "income" ? t("entries.income") : t(`expenseCategories.${e.category}`)}
                </Badge>
                {e.label && <span className="text-muted-foreground">{e.label}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums font-medium">€ {formatEur(e.amount)}</span>
                {!isReadOnly && onDeleteCashflowEntry && (
                  <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground hover:text-destructive"
                    onClick={() => onDeleteCashflowEntry(e.id, propertyId, year)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </span>
            </div>
          ))}

          {!isReadOnly && onCreateCashflowEntry && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t mt-2">
              <Select value={entryForm.type} onValueChange={(v) => setEntryForm(f => ({ ...f, type: v as "income" | "expense" }))}>
                <SelectTrigger className="w-28 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="expense">{t("entries.expense")}</SelectItem>
                  <SelectItem value="income">{t("entries.income")}</SelectItem>
                </SelectContent>
              </Select>
              {entryForm.type === "expense" && (
                <Select value={entryForm.category} onValueChange={(v) => setEntryForm(f => ({ ...f, category: v }))}>
                  <SelectTrigger className="w-48 h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORIES.map(c => <SelectItem key={c} value={c}>{t(`expenseCategories.${c}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <Input className="h-8 text-xs w-40" placeholder={t("entries.labelPlaceholder")}
                value={entryForm.label} onChange={e => setEntryForm(f => ({ ...f, label: e.target.value }))} />
              <Input className="h-8 text-xs w-24" type="number" min="0" step="0.01" placeholder="0,00"
                value={entryForm.amount} onChange={e => setEntryForm(f => ({ ...f, amount: e.target.value }))} />
              <Button size="sm" className="h-8 text-xs" disabled={isSaving} onClick={submitEntry}>
                <Plus className="h-3.5 w-3.5 mr-1" />{t("entries.add")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recurring expense configs */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">{t("recurring.title")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("recurring.hint")}</p>
          {activeRecurring.length === 0 && <p className="text-sm text-muted-foreground">{t("recurring.empty")}</p>}
          {activeRecurring.map(re => (
            <div key={re.id} className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1.5">
              <span>
                <Badge variant="secondary" className="text-xs mr-2">{t(`expenseCategories.${re.category}`)}</Badge>
                {re.label}
                {re["expected-amount"] != null && (
                  <span className="text-muted-foreground"> · ≈ € {formatEur(re["expected-amount"])}</span>
                )}
              </span>
              {!isReadOnly && onDeleteRecurringExpense && (
                <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground hover:text-destructive"
                  onClick={() => onDeleteRecurringExpense(re.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}

          {!isReadOnly && onCreateRecurringExpense && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t mt-2">
              <Select value={recurringForm.category} onValueChange={(v) => setRecurringForm(f => ({ ...f, category: v }))}>
                <SelectTrigger className="w-48 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EXPENSE_CATEGORIES.map(c => <SelectItem key={c} value={c}>{t(`expenseCategories.${c}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input className="h-8 text-xs w-48" placeholder={t("recurring.labelPlaceholder")}
                value={recurringForm.label} onChange={e => setRecurringForm(f => ({ ...f, label: e.target.value }))} />
              <Input className="h-8 text-xs w-28" type="number" min="0" step="0.01" placeholder={t("recurring.expectedAmount")}
                value={recurringForm.expectedAmount} onChange={e => setRecurringForm(f => ({ ...f, expectedAmount: e.target.value }))} />
              <Button size="sm" className="h-8 text-xs" disabled={isSaving} onClick={submitRecurring}>
                <Plus className="h-3.5 w-3.5 mr-1" />{t("recurring.add")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
