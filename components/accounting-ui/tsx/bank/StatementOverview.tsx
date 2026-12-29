import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, CircleHelp, Clock, Pencil } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { cn } from "../../lib/utils";
import { formatDate, formatDateTime } from "../../lib/date";
import { formatIban } from "../../lib/bankParser";
import { accountHistory, checkStatement, spansMonths, type BankStatementView, type StatementCheck } from "../../lib/bankStatements";
import { formatAmount, monthLabel, parseEuro } from "./BookingAssignment";

export type StatementCorrection = { id: string; opening: number; closing: number; year: number; month: number };

const balance = (v: number) => `${v < 0 ? "−" : ""}${formatAmount(v)}`;
const change = (v: number) => `${v < 0 ? "−" : "+"}${formatAmount(v)}`;

export function statementLabel(s: BankStatementView, language: string): string {
  return spansMonths(s) ? `${formatDate(s.from)} – ${formatDate(s.to)}` : `${monthLabel(s.month, language, "long")} ${s.year}`;
}

const STATUS = {
  balanced: { icon: Check, className: "text-green-700" },
  open:     { icon: Clock, className: "text-amber-700" },
  differs:  { icon: AlertTriangle, className: "text-red-600" },
  unknown:  { icon: CircleHelp, className: "text-muted-foreground" },
};

function StatusText({ check, className }: { check: StatementCheck; className?: string }) {
  const { t } = useTranslation("bank");
  const { icon: Icon, className: color } = STATUS[check.status];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", color, className)}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {t(`check.${check.status}`, { count: check.openCount })}
    </span>
  );
}

const parseBalance = (text: string): number => {
  const [, sign, digits] = text.trim().match(/^([-−+]?)\s*(.*)$/)!;
  return (/[-−]/.test(sign) ? -1 : 1) * parseEuro(digits);
};
const editable = (v: number | null | undefined) =>
  v == null ? "" : v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function CorrectionForm({ statement, previousClosing, onSave, onCancel }: {
  statement: BankStatementView; previousClosing: number | null;
  onSave: (data: StatementCorrection) => Promise<unknown>; onCancel: () => void;
}) {
  const { t, i18n } = useTranslation("bank");
  const { t: tCom } = useTranslation("common");
  const [opening, setOpening] = useState(editable(statement.opening ?? previousClosing));
  const [closing, setClosing] = useState(editable(statement.closing));
  const [month, setMonth] = useState(statement.month);
  const [year, setYear] = useState(String(statement.year));
  const [busy, setBusy] = useState(false);
  const values = { opening: parseBalance(opening), closing: parseBalance(closing) };
  const valid = Number.isFinite(values.opening) && Number.isFinite(values.closing) && /^\d{4}$/.test(year);

  const save = async () => {
    setBusy(true);
    try { await onSave({ id: statement.id, ...values, month, year: Number(year) }); } finally { setBusy(false); }
  };

  return (
    <div className="rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="statement-opening">{t("openingBalance")} €</Label>
          <Input id="statement-opening" inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)} className="h-7 text-xs text-right" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="statement-closing">{t("closingBalance")} €</Label>
          <Input id="statement-closing" inputMode="decimal" value={closing} onChange={e => setClosing(e.target.value)} className="h-7 text-xs text-right" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!spansMonths(statement) && (
          <>
            <Select value={String(month)} onValueChange={v => setMonth(Number(v))}>
              <SelectTrigger className="h-7 text-xs w-32" aria-label={t("month")}><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                  <SelectItem key={m} value={String(m)}>{monthLabel(m, i18n.language, "long")}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input inputMode="numeric" aria-label={t("year")} value={year} onChange={e => setYear(e.target.value)} className="h-7 text-xs w-20" />
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" className="h-7 px-3 text-xs" disabled={busy} onClick={onCancel}>{tCom("cancel")}</Button>
          <Button size="sm" className="h-7 px-3 text-xs" disabled={busy || !valid} onClick={save}>{tCom("save")}</Button>
        </div>
      </div>
    </div>
  );
}

/** Whether the closing balance of the bank is what the accounting arrives at. */
export function StatementCheckPanel({ statement, statements, readOnly, onCorrect }: {
  statement: BankStatementView; statements: BankStatementView[]; readOnly?: boolean;
  onCorrect: (data: StatementCorrection) => Promise<boolean>;
}) {
  const { t, i18n } = useTranslation("bank");
  const [editing, setEditing] = useState(false);
  const check = checkStatement(statement);
  const sameAccount = statements.filter(s => s.iban === statement.iban);
  const gap = accountHistory(sameAccount).find(h => h.statement === statement)?.gap;
  const previous = sameAccount.find(s => s !== statement && s.to < statement.from);
  const known = check.ledger != null;

  const row = (label: string, value: string, className?: string) => (
    <div className={cn("flex justify-between gap-4", className)}>
      <dt>{label}</dt><dd className="tabular-nums whitespace-nowrap">{value}</dd>
    </div>
  );
  const problem = (key: string, text: string) => (
    <li key={key} className="flex items-start gap-1.5"><span aria-hidden>•</span><span>{text}</span></li>
  );
  const problems = [
    check.openCount > 0 && problem("open", t("check.openHint", { count: check.openCount, amount: change(check.open) })),
    ...check.changed.map(({ entry, booked }) => problem(entry.id, t("check.changedHint", {
      date: formatDate(entry.date), text: entry.description, bank: change(entry.amount), booked: change(booked),
    }))),
    check.unread ? problem("unread", t("check.unreadHint", { amount: change(check.unread) })) : null,
    gap && problem("gap", t("check.gapHint", { month: statementLabel(gap.before, i18n.language), closing: balance(gap.closing), opening: balance(gap.opening) })),
  ].filter(Boolean);

  return (
    <Card>
      <CardContent className="px-4 pt-3 pb-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">{t("check.title")}</p>
          <div className="flex items-center gap-2">
            <StatusText check={check} />
            {!readOnly && !editing && (
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setEditing(true)}>
                <Pencil className="h-3 w-3 mr-1" />{t("check.correct")}
              </Button>
            )}
          </div>
        </div>

        {editing ? (
          <CorrectionForm statement={statement} previousClosing={previous?.closing ?? null} onCancel={() => setEditing(false)}
            onSave={async data => { if (await onCorrect(data)) setEditing(false); }} />
        ) : (
          <dl className="text-sm space-y-1">
            {row(t("openingBalance"), statement.opening == null ? "—" : balance(statement.opening))}
            {row(t("check.booked", { count: check.bookedCount }), change(check.booked))}
            {check.ignoredCount > 0 && row(t("check.ignored", { count: check.ignoredCount }), change(check.ignored))}
            {row(t("check.ledger"), known ? balance(check.ledger!) : "—", "border-t pt-1 font-medium")}
            {row(t("check.bank"), statement.closing == null ? "—" : balance(statement.closing), "font-medium")}
            {!!check.difference && row(t("check.difference"), change(check.difference), cn("font-semibold", STATUS[check.status].className))}
          </dl>
        )}

        {!known && !editing && <p className="text-xs text-muted-foreground">{t("check.balancesMissing")}</p>}
        {problems.length > 0 && <ul className="text-xs text-amber-800 space-y-1">{problems}</ul>}
      </CardContent>
    </Card>
  );
}

/** All statements that were processed, by account, with what is missing between them. */
export function StatementList({ statements, openId, onOpen }: {
  statements: BankStatementView[]; openId: string; onOpen: (id: string) => void;
}) {
  const { t, i18n } = useTranslation("bank");
  if (statements.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{t("statements")}</p>
      {[...new Set(statements.map(s => s.iban))].map(iban => {
        const own = statements.filter(s => s.iban === iban);
        return (
          <Card key={iban} className="overflow-hidden">
            <CardContent className="p-0">
              <p className="px-4 py-2 text-xs text-muted-foreground border-b">
                {iban ? <span className="font-mono">{formatIban(iban)}</span> : t("unknownAccount")}
                {own[0].bankName && ` · ${own[0].bankName}`}
              </p>
              <div className="divide-y">
                {accountHistory(own).map(({ statement: s, gap }) => (
                  <div key={s.id}>
                    <button type="button" aria-current={s.id === openId || undefined} onClick={() => onOpen(s.id)}
                      className={cn("w-full px-4 py-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-left hover:bg-muted/50", s.id === openId && "bg-muted/50")}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{statementLabel(s, i18n.language)}</span>
                        <span className="block text-xs text-muted-foreground truncate">
                          {t("processedOn", { date: formatDateTime(s.uploadedAt) })} · {s.source === "fints" ? t("liveFetch") : s.fileName}
                        </span>
                      </span>
                      <span className="text-sm tabular-nums">{s.closing == null ? "—" : balance(s.closing)}</span>
                      <StatusText check={checkStatement(s)} className="w-32" />
                    </button>
                    {gap && (
                      <p className="px-4 pb-2 flex items-start gap-1.5 text-xs text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {t("check.gapHint", { month: statementLabel(gap.before, i18n.language), closing: balance(gap.closing), opening: balance(gap.opening) })}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
