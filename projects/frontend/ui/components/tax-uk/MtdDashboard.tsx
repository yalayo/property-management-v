import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, XCircle, PlugZap, RefreshCw, Send, FileCheck2, Trash2 } from "lucide-react";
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
  return v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** UK tax year runs 6 Apr – 5 Apr, e.g. "2026-27". */
function currentUkTaxYear(): string {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() > 2 || (now.getMonth() === 2 && now.getDate() >= 6) ? y : y - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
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

type Props = {
  properties?: any[];
  ukRentalIncomes?: any[];
  ukRentalExpenses?: any[];
  hmrcConnection?: { connected: boolean; environment?: string; hmrcBusinessId?: string; connectedAt?: number };
  ukObligations?: any[];
  ukMtdSubmissions?: any[];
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
};

export default function MtdDashboard({
  properties = [],
  ukRentalIncomes = [],
  ukRentalExpenses = [],
  hmrcConnection = { connected: false },
  ukObligations = [],
  ukMtdSubmissions = [],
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
}: Props) {
  const { t } = useTranslation("mtd");
  const taxYear = currentUkTaxYear();
  const [propertyId, setPropertyId] = useState<string>(String(properties[0]?.id ?? ""));
  const [incomeForm, setIncomeForm] = useState({ category: INCOME_CATEGORIES[0], amount: "", periodStart: "", periodEnd: "" });
  const [expenseForm, setExpenseForm] = useState({ category: EXPENSE_CATEGORIES[0], amount: "", periodStart: "", periodEnd: "" });

  const incomesForYear = useMemo(
    () => ukRentalIncomes.filter((i: any) => String(i["property-id"]) === propertyId && i["tax-year"] === taxYear),
    [ukRentalIncomes, propertyId, taxYear]
  );
  const expensesForYear = useMemo(
    () => ukRentalExpenses.filter((e: any) => String(e["property-id"]) === propertyId && e["tax-year"] === taxYear),
    [ukRentalExpenses, propertyId, taxYear]
  );
  const totalIncome = incomesForYear.reduce((s, i: any) => s + Number(i.amount ?? 0), 0);
  const totalExpense = expensesForYear.reduce((s, e: any) => s + Number(e.amount ?? 0), 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">{t("hmrcConnection.title")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{t("hmrcConnection.sandboxNotice")}</p>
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
          ) : (
            !isReadOnly && onConnectHmrc && (
              <Button size="sm" onClick={onConnectHmrc}>
                <PlugZap className="h-3.5 w-3.5 mr-1.5" />{t("hmrcConnection.connect")}
              </Button>
            )
          )}
        </CardContent>
      </Card>

      {properties.length > 1 && (
        <Select value={propertyId} onValueChange={setPropertyId}>
          <SelectTrigger className="w-64"><SelectValue placeholder={t("selectProperty")} /></SelectTrigger>
          <SelectContent>
            {properties.map((p: any) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">{t("income.title", { taxYear })}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {incomesForYear.map((i: any) => (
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
            {!isReadOnly && onAddUkRentalIncome && (
              <div className="flex flex-wrap items-end gap-2 pt-2">
                <Select value={incomeForm.category} onValueChange={v => setIncomeForm(f => ({ ...f, category: v as any }))}>
                  <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {INCOME_CATEGORIES.map(c => <SelectItem key={c} value={c}>{t(`income.categories.${c}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input className="h-8 w-28 text-xs" type="number" step="0.01" placeholder={t("amount")}
                  value={incomeForm.amount} onChange={e => setIncomeForm(f => ({ ...f, amount: e.target.value }))} />
                <Button size="sm" className="h-8 text-xs" disabled={!incomeForm.amount || isSaving}
                  onClick={() => {
                    onAddUkRentalIncome({ propertyId, taxYear, category: incomeForm.category, amount: parseFloat(incomeForm.amount) });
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
            {expensesForYear.map((e: any) => (
              <div key={e.id} className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1">
                <span>{t(`expense.categories.${e.category}`, { defaultValue: e.category })}</span>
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
            {!isReadOnly && onAddUkRentalExpense && (
              <div className="flex flex-wrap items-end gap-2 pt-2">
                <Select value={expenseForm.category} onValueChange={v => setExpenseForm(f => ({ ...f, category: v as any }))}>
                  <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORIES.map(c => <SelectItem key={c} value={c}>{t(`expense.categories.${c}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input className="h-8 w-28 text-xs" type="number" step="0.01" placeholder={t("amount")}
                  value={expenseForm.amount} onChange={e => setExpenseForm(f => ({ ...f, amount: e.target.value }))} />
                <Button size="sm" className="h-8 text-xs" disabled={!expenseForm.amount || isSaving}
                  onClick={() => {
                    onAddUkRentalExpense({ propertyId, taxYear, category: expenseForm.category, amount: parseFloat(expenseForm.amount) });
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
          {!isReadOnly && onRefreshMtdObligations && hmrcConnection.connected && (
            <Button size="sm" variant="outline"
              onClick={() => onRefreshMtdObligations({ businessId: hmrcConnection.hmrcBusinessId, fromDate: `20${taxYear.slice(0, 2)}-04-06`, toDate: `20${taxYear.slice(5)}-04-05` })}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />{t("obligations.refresh")}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          {ukObligations.length === 0 && <p className="text-sm text-muted-foreground">{t("obligations.empty")}</p>}
          {ukObligations.map((o: any) => (
            <div key={o.id} className="flex items-center justify-between text-sm bg-muted/40 rounded px-2 py-1">
              <span>{o["period-start"]} – {o["period-end"]}</span>
              <span className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">{t("obligations.due", { date: o["due-date"] })}</span>
                <span className={o.status === "Fulfilled" ? "text-green-700" : "text-amber-700"}>{o.status}</span>
                {!isReadOnly && onSubmitMtdQuarterly && (
                  <Button size="sm" variant="outline" className="h-7 text-xs"
                    onClick={() => onSubmitMtdQuarterly({
                      businessId: hmrcConnection.hmrcBusinessId, taxYear,
                      periodPayload: { income: totalIncome, expenses: totalExpense },
                      clientData: collectClientData(),
                    })}>
                    <Send className="h-3.5 w-3.5 mr-1.5" />{t("obligations.submit")}
                  </Button>
                )}
              </span>
            </div>
          ))}
          {!isReadOnly && onSubmitMtdFinal && hmrcConnection.connected && (
            <Button size="sm" variant="secondary" className="mt-2"
              onClick={() => onSubmitMtdFinal({ businessId: hmrcConnection.hmrcBusinessId, taxYear, clientData: collectClientData() })}>
              <FileCheck2 className="h-3.5 w-3.5 mr-1.5" />{t("obligations.submitFinal")}
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("submissions.title")}</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {ukMtdSubmissions.length === 0 && <p className="text-sm text-muted-foreground">{t("submissions.empty")}</p>}
          {ukMtdSubmissions.map((s: any) => (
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
