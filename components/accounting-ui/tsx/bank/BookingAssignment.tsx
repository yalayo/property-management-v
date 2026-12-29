import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight, Check, ChevronsUpDown, Pencil, Undo2 } from "lucide-react";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { cn } from "../../lib/utils";
import { expenseTypeName } from "../../lib/expenseTypeName";
import { formatDate } from "../../lib/date";
import { countedCosts, isRefund, lineMethodFor } from "../../lib/costKey";
import { entityId, findByRef, refId, tenantName } from "../../lib/occupancy";
import { checkRent, type RentSplit } from "../../lib/rentPayments";
import {
  alreadyThere, amountAs, apartmentOptions, isComplete, occupantsAt, ownSplit, sameAssignment, sharesLostWithout,
  type Assignment, type Booking, type Category,
} from "../../lib/bookings";

/** Everything a booking can be assigned to, and what is recorded there already. */
export type BookingContext = {
  apartments: any[]; tenants: any[]; tenantMieten: any[]; properties: any[]; expenseTypes: any[];
  rentPayments: any[]; costs: any[]; aptCosts: any[];
};

export const DEFAULT_LINE = "sonstige";
const NOW_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 8 }, (_, i) => NOW_YEAR - 5 + i);

export function formatAmount(v: number): string {
  return `€ ${Math.abs(v).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const monthLabel = (month: number, language: string, width: "short" | "long" = "short") =>
  new Intl.DateTimeFormat(language, { month: width }).format(new Date(2024, month - 1, 1));

export function CategoryPills<T extends string>({ options, value, onChange }: {
  options: { id: T; label: string }[]; value: T; onChange: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(o => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={cn(
            "px-2.5 py-0.5 text-xs rounded-full border transition-colors",
            value === o.id
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-background text-muted-foreground border-input hover:border-primary hover:text-foreground")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function useCategoryOptions(): { id: Category; label: string }[] {
  const { t } = useTranslation("bank");
  return [
    { id: "miete", label: t("typeMiete") },
    { id: "nebenkosten", label: t("typeNebenkosten") },
    { id: "expense", label: t("typeExpense") },
  ];
}

/** The fields that say where a booking belongs. */
export function AssignmentFields({ value, onChange, context }: {
  value: Assignment; onChange: (patch: Partial<Assignment>) => void; context: BookingContext;
}) {
  const { t, i18n } = useTranslation("bank");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { apartments, tenants, properties, expenseTypes } = context;
  const years = YEARS.includes(value.year) ? YEARS : [...YEARS, value.year].sort((a, b) => a - b);

  const options = useMemo(
    () => open ? apartmentOptions({ apartments, tenants, properties }, value, query) : [],
    [open, query, apartments, tenants, properties, value.category, value.year, value.month]);
  const groups = [...new Set(options.map(o => o.property))];
  const selected = findByRef(apartments, value.aptId);
  const selectedText = selected
    ? [selected.code, occupantsAt(tenants, value.aptId, value).join(", ") || t("vacantThen")].join(" – ") : "";

  return (
    <>
      {value.category === "expense" ? (
        <Select value={value.propertyId} onValueChange={v => onChange({ propertyId: v })}>
          <SelectTrigger className="h-7 text-xs w-44" aria-label={t("selectProperty")}>
            <SelectValue placeholder={t("selectProperty")} />
          </SelectTrigger>
          <SelectContent>
            {properties.map(p => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : (
        <Popover open={open} onOpenChange={v => { setOpen(v); setQuery(""); }}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" aria-expanded={open} aria-label={t("selectApt")}
              title={selectedText || undefined} className="h-7 text-xs w-64 justify-between font-normal px-2">
              <span className={cn("truncate", !selected && "text-muted-foreground")}>
                {selectedText || t("selectApt")}
              </span>
              <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-0" align="start">
            <Command shouldFilter={false}>
              <CommandInput placeholder={t("searchApt")} className="h-8 text-xs" value={query} onValueChange={setQuery} />
              <CommandList>
                <CommandEmpty className="text-xs py-2 text-center text-muted-foreground">{t("noAptFound")}</CommandEmpty>
                {groups.map(property => (
                  <CommandGroup key={property} heading={property || undefined}>
                    {options.filter(o => o.property === property).map(o => (
                      <CommandItem key={o.id} value={o.id} className="text-xs"
                        onSelect={() => { onChange({ aptId: o.id }); setOpen(false); setQuery(""); }}>
                        <Check className={cn("mr-2 h-3 w-3 shrink-0", value.aptId === o.id ? "opacity-100" : "opacity-0")} />
                        <span className="min-w-0">
                          <span className="font-medium">{o.code}</span>
                          <span className="text-muted-foreground"> – {o.occupants.join(", ") || t("vacantThen")}</span>
                          {o.former && (
                            <span className="block text-muted-foreground">
                              {t("formerTenant", { name: o.former.name, date: formatDate(o.former.until) })}
                            </span>
                          )}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}

      {value.category === "miete" && (
        <Select value={String(value.month)} onValueChange={v => onChange({ month: parseInt(v, 10) })}>
          <SelectTrigger className="h-7 text-xs w-20" aria-label={t("month")}><SelectValue /></SelectTrigger>
          <SelectContent>
            {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
              <SelectItem key={m} value={String(m)}>{monthLabel(m, i18n.language)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <Select value={String(value.year)} onValueChange={v => onChange({ year: parseInt(v, 10) })}>
        <SelectTrigger className="h-7 text-xs w-20" aria-label={t("year")}><SelectValue /></SelectTrigger>
        <SelectContent>
          {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
        </SelectContent>
      </Select>

      {value.category === "expense" && expenseTypes.length > 0 && (
        <Select value={value.expenseLine} onValueChange={v => onChange({ expenseLine: v })}>
          <SelectTrigger className="h-7 text-xs w-44" aria-label={t("expenseType")}>
            <SelectValue placeholder={t("expenseType")} />
          </SelectTrigger>
          <SelectContent>
            {expenseTypes.map(et => <SelectItem key={et.key} value={et.key}>{expenseTypeName(et, i18n.language)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </>
  );
}

export const parseEuro = (text: string): number => {
  const n = text.trim();
  return /^\d[\d.]*(,\d*)?$/.test(n) ? Number(n.includes(",") ? n.replace(/\./g, "").replace(",", ".") : n) : NaN;
};

export type SaveChoice = { replaces?: string; split?: RentSplit };

/** What a refund is deducted from, before it is saved. */
function RefundNote({ target, amount, context, bookingId }: { target: Assignment; amount: number; context: BookingContext; bookingId?: string }) {
  const { t, i18n } = useTranslation("bank");
  const others = context.costs.filter((c: any) => refId(c["property-id"]) === target.propertyId && String(entityId(c)) !== bookingId);
  const line = target.expenseLine;
  const cost = countedCosts(others.filter((c: any) => c.line === line && Number(c.year) === target.year))[0];
  const type = lineName(context, line, i18n.language);
  if (!cost) return <Warning text={t("refundWithoutExpense", { type, year: target.year })} />;
  const before = Number(cost.value), after = Math.round((before - amount) * 100) / 100;
  const consumed = lineMethodFor(others, line, target.year, context.expenseTypes.find(et => et.key === line)?.["distribution-method"]) === "consumed";
  return (
    <p className="text-xs text-muted-foreground">
      {t("refundLowers", { type, year: target.year, before: signedEuro(before), after: signedEuro(after) })}
      {consumed && ` ${t("refundConsumed")}`}
    </p>
  );
}

const signedEuro = (v: number) => `${v < 0 ? "−" : ""}${formatAmount(v)}`;

function Warning({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-amber-700">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" /><span>{text}</span>
    </p>
  );
}

/** Points out what is already recorded at the chosen place, divides a rent into
 *  Kaltmiete and prepayment, and only lets a rent that differs from the agreed
 *  one be saved once the user has agreed. */
export function SaveAssignment({ target, value, booking, context, disabled, unchanged, onSave, children }: {
  target: Assignment; /** Money in, or out if negative. */ value: number; booking?: Booking; context: BookingContext;
  disabled?: boolean; unchanged?: boolean; onSave: (choice: SaveChoice) => void; children?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation("bank");
  const { t: tCom } = useTranslation("common");
  // Each answer holds only for what was on screen when it was given.
  const [choice, setChoice] = useState<{ place: string; replace: boolean } | null>(null);
  const [nkInput, setNkInput] = useState<{ basis: string; text: string } | null>(null);
  const [agreedTo, setAgreedTo] = useState<string | null>(null);

  const line = { ...target, expenseLine: target.expenseLine || DEFAULT_LINE };
  const isExpense = target.category === "expense";
  const isMoneyBack = isExpense && value > 0;
  const existing = isMoneyBack ? []
    : alreadyThere(line, context.rentPayments, context.costs, booking?.id).filter(e => !isExpense || !isRefund(e));
  const isRent = target.category === "miete" && isComplete(target);
  const notPaid = isRent && existing.length === 1 && existing[0]["not-paid"];
  const asks = isRent && existing.length === 1 && !notPaid;
  const place = JSON.stringify([target, value, existing.map(e => [entityId(e), e.value])]);
  const replace = asks && choice?.place === place ? choice.replace : null;
  const replaces = notPaid || replace ? String(entityId(existing[0])) : undefined;

  const check = isRent && (!asks || replace != null)
    ? checkRent(value, context.tenants, context.tenantMieten, replaces ? [] : existing,
        { apartmentId: target.aptId, year: target.year, month: target.month })
    : null;
  const basis = `${place}${replace}`;
  const proposed = check && (ownSplit(booking, target) ?? check.split);
  const nkText = nkInput?.basis === basis ? nkInput.text
    : Math.abs(proposed?.nebenkostenWarm ?? 0).toFixed(2).replace(".", ",");
  const amount = Math.abs(value);
  const nk = Math.round(parseEuro(nkText) * 100) / 100;
  const validNk = nk >= 0 && nk <= amount + 0.001;
  const sign = value < 0 ? -1 : 1;
  const split = check && validNk
    ? { kaltmiete: sign * Math.round((amount - nk) * 100) / 100, nebenkostenWarm: sign * nk } : undefined;

  const consent = `${basis}${nkText}`;
  const differs = check != null && check.status !== "match";
  const saved = booking && ownSplit(booking, target);
  const nothingNew = unchanged && (!split
    || (saved != null && saved.kaltmiete === split.kaltmiete && saved.nebenkostenWarm === split.nebenkostenWarm));
  const ready = isComplete(target) && (!isRent || !!split) && (!differs || agreedTo === consent) && !nothingNew;

  const month = `${monthLabel(target.month, i18n.language, "long")} ${target.year}`;
  const signed = (v: number) => `${v < 0 ? "−" : "+"}${formatAmount(v)}`;
  const warning = (text: string) => <Warning text={text} />;

  return (
    <div className={cn("space-y-2", existing.length > 0 || isRent || (isMoneyBack && isComplete(target)) ? "w-full" : "ml-auto")}>
      {isMoneyBack && isComplete(target) && <RefundNote target={line} amount={value} context={context} bookingId={booking?.id} />}
      {existing.length > 0 && warning(target.category === "expense"
        ? t("expenseExists", { type: lineName(context, line.expenseLine, i18n.language), year: target.year, amount: existing.map(e => formatAmount(Number(e.value))).join(" + ") })
        : t(notPaid ? "rentMarkedNotPaid" : "rentExists", { month, amount: existing.map(e => formatAmount(Number(e.value))).join(" + ") }))}
      {asks && (
        <CategoryPills value={replace == null ? "" : replace ? "replace" : "add"}
          options={[{ id: "replace", label: t("replaceExisting") }, { id: "add", label: t("saveAdditionally") }]}
          onChange={id => setChoice({ place, replace: id === "replace" })} />
      )}

      {check && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
            <span>{t("kaltmiete")} <span className="font-medium">{split ? formatAmount(split.kaltmiete) : "—"}</span></span>
            <span className="text-muted-foreground">+</span>
            <label className="flex items-center gap-1.5">
              {t("prepayment")} €
              <Input inputMode="decimal" value={nkText} aria-invalid={!validNk}
                onChange={e => setNkInput({ basis, text: e.target.value })}
                className={cn("h-7 w-20 text-xs text-right", !validNk && "border-destructive")} />
            </label>
            <span className="text-muted-foreground">= {formatAmount(amount)}</span>
            {check.status === "match" && (
              <span className="flex items-center gap-1 text-green-700">
                <Check className="h-3 w-3" />{t(check.paid > 0 ? "rentCompletes" : "rentMatches", { name: tenantName(check.tenant) })}
              </span>
            )}
          </div>
          {differs && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 space-y-2">
              {check.status === "differs"
                ? warning([
                    t("rentDiffers", {
                      name: tenantName(check.tenant), month, amount: formatAmount(amount), rent: formatAmount(check.rent!.total),
                      kalt: formatAmount(check.rent!.kalt), nk: formatAmount(check.rent!.nk),
                    }),
                    check.paid > 0 && t("rentPaidBefore", { paid: formatAmount(check.paid), open: formatAmount(check.open) }),
                    t("rentDifference", { amount: signed(amount - check.open) }),
                  ].filter(Boolean).join(" "))
                : warning(check.status === "no-rent"
                    ? t("rentNotSet", { name: tenantName(check.tenant), year: target.year })
                    : t("rentNoTenant", { month }))}
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <Checkbox checked={agreedTo === consent} disabled={!split} onCheckedChange={v => setAgreedTo(v === true ? consent : null)} />
                {t("rentAgree")}
              </label>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {children}
        <Button size="sm" className="h-7 px-3 text-xs" disabled={disabled || !ready} onClick={() => onSave({ replaces, split })}>
          {tCom("save")}
        </Button>
      </div>
    </div>
  );
}

function lineName(context: BookingContext, line: string, language: string): string {
  const type = context.expenseTypes.find(et => et.key === line);
  return type ? expenseTypeName(type, language) : line;
}

function useTargetText() {
  const { t, i18n } = useTranslation("bank");
  return (a: Assignment, context: BookingContext): string => {
    if (a.category === "expense") {
      const property = findByRef(context.properties, a.propertyId);
      return [property?.name ?? t("targetGone"), lineName(context, a.expenseLine, i18n.language), a.year].join(" · ");
    }
    const apartment = findByRef(context.apartments, a.aptId);
    const names = occupantsAt(context.tenants, a.aptId, a).join(", ");
    const ambiguous = apartment && context.apartments.filter(x => x.code === apartment.code).length > 1;
    return [
      apartment ? [apartment.code, names].filter(Boolean).join(" – ") : t("targetGone"),
      ambiguous && findByRef(context.properties, apartment["property-id"])?.name,
      a.category === "miete" ? t("typeMiete") : t("typeNebenkosten"),
      `${monthLabel(a.month, i18n.language)} ${a.year}`,
    ].filter(Boolean).join(" · ");
  };
}

/** Where a saved booking is assigned, with the means to correct it. */
export default function BookingAssignment({ booking, entryAmount, context, readOnly, onReassign, onUnassign }: {
  booking: Booking; /** The bank entry it was made from, if that is kept. */ entryAmount?: number;
  context: BookingContext; readOnly?: boolean;
  onReassign?: (data: any) => Promise<unknown> | void;
  onUnassign?: (kind: Booking["kind"], id: string) => Promise<unknown> | void;
}) {
  const { t, i18n } = useTranslation("bank");
  const { t: tCom } = useTranslation("common");
  const { toast } = useToast();
  const targetText = useTargetText();
  const categories = useCategoryOptions();
  const [mode, setMode] = useState<"view" | "edit" | "remove">("view");
  const [draft, setDraft] = useState<Assignment>(booking.assignment);
  const [busy, setBusy] = useState(false);

  const lostShares = mode === "view" ? 0 : sharesLostWithout(booking, context.apartments, context.aptCosts, context.costs);
  const from = booking.assignment;
  const stays = sameAssignment(draft, from);
  const leaves = mode === "remove" || !stays;
  const amount = amountAs(draft.category, booking, entryAmount);
  const moneyInDraft = draft.category === "expense" ? -amount : amount;
  // Imported before refunds were told apart from expenses.
  const wrongWay = booking.kind === "expense" && amountAs("expense", booking, entryAmount) !== booking.value;
  const unchanged = stays && !wrongWay;
  const kindChanges = (draft.category === "expense") !== (booking.kind === "expense");

  const run = async (action: () => Promise<unknown> | void, done: string) => {
    setBusy(true);
    try {
      await action();
      setMode("view");
      toast({ title: done });
    } catch {
      toast({ title: t("saveFailed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const division = ownSplit(booking, from);

  const save = ({ replaces, split }: SaveChoice) => {
    if (draft.category !== "expense") {
      return run(() => onReassign?.({
        id: booking.id, to: "rent", apartmentId: draft.aptId, year: draft.year, month: draft.month,
        paymentType: draft.category, ...split, replaces,
      }), t("reassigned"));
    }
    const line = draft.expenseLine || DEFAULT_LINE;
    // An expense entered by hand is named after its type; the text from the bank stays.
    const named = booking.kind === "expense" && booking.description === lineName(context, from.expenseLine, i18n.language);
    return run(() => onReassign?.({
      id: booking.id, to: "expense", propertyId: draft.propertyId, line, year: draft.year, value: amount,
      ...(named ? { name: lineName(context, line, i18n.language) } : {}),
    }), t("reassigned"));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs">
        <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate" title={targetText(from, context)}>
          {targetText(from, context)}
          {booking.kind === "expense" && isRefund(booking) && <span className="text-green-700"> · {t("refund")}</span>}
          {from.category === "miete" && (division
            ? <span className="text-muted-foreground"> · {t("divided", { kalt: formatAmount(division.kaltmiete), nk: formatAmount(division.nebenkostenWarm) })}</span>
            : <span className="text-amber-700"> · {t("notDivided")}</span>)}
        </span>
        {!readOnly && mode === "view" && (
          <>
            {onReassign && (
              <Button variant="outline" size="sm" className="h-6 px-2 text-xs shrink-0"
                onClick={() => { setDraft(from); setMode("edit"); }}>
                <Pencil className="h-3 w-3 mr-1" />{t("reassign")}
              </Button>
            )}
            {onUnassign && (
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => setMode("remove")}>
                <Undo2 className="h-3 w-3 mr-1" />{t("unassign")}
              </Button>
            )}
          </>
        )}
      </div>

      {wrongWay && mode === "view" && <Warning text={t("refundAsExpense")} />}

      {mode !== "view" && (
        <div className="rounded-md border bg-muted/30 p-3 space-y-2">
          {mode === "edit" ? (
            <>
              <CategoryPills options={categories} value={draft.category} onChange={category => setDraft(d => ({ ...d, category }))} />
              <div className="flex flex-wrap items-center gap-2">
                <AssignmentFields value={draft} onChange={patch => setDraft(d => ({ ...d, ...patch }))} context={context} />
              </div>
              {kindChanges && (
                <p className="text-xs text-muted-foreground">
                  {t(draft.category === "expense" ? (moneyInDraft > 0 ? "becomesRefund" : "becomesExpense")
                    : moneyInDraft < 0 ? "becomesPayout" : "becomesIncome", { amount: formatAmount(amount) })}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs">{t(booking.kind === "rent" ? "unassignRentHint" : "unassignExpenseHint")}{" "}
              {t(booking.transactionId ? "unassignKept" : "unassignImportAgain")}</p>
          )}
          {leaves && lostShares > 0 && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
              {t("sharesRemoved", { count: lostShares, type: lineName(context, from.expenseLine, i18n.language), year: from.year })}
            </p>
          )}
          {mode === "edit" ? (
            <SaveAssignment target={draft} value={moneyInDraft} booking={booking} context={context} disabled={busy} unchanged={unchanged} onSave={save}>
              <Button variant="ghost" size="sm" className="h-7 px-3 text-xs" disabled={busy} onClick={() => setMode("view")}>
                {tCom("cancel")}
              </Button>
            </SaveAssignment>
          ) : (
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" className="h-7 px-3 text-xs" disabled={busy} onClick={() => setMode("view")}>
                {tCom("cancel")}
              </Button>
              <Button variant="destructive" size="sm" className="h-7 px-3 text-xs" disabled={busy}
                onClick={() => run(() => onUnassign?.(booking.kind, booking.id), t("unassigned"))}>
                {t("unassign")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
