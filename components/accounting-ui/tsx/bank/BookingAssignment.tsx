import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight, Check, ChevronsUpDown, Pencil, Undo2 } from "lucide-react";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { cn } from "../../lib/utils";
import { expenseTypeName } from "../../lib/expenseTypeName";
import { entityId, findByRef, tenantName } from "../../lib/occupancy";
import { tenantInMonth } from "../../lib/rentPayments";
import {
  alreadyThere, isComplete, sameAssignment, sharesLostWithout, splitFor, type Assignment, type Booking, type Category,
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

const monthLabel = (month: number, language: string, width: "short" | "long" = "short") =>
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
  const { apartments, tenants, properties, expenseTypes } = context;
  const years = YEARS.includes(value.year) ? YEARS : [...YEARS, value.year].sort((a, b) => a - b);

  // Named after whoever lived there in the month the payment is for.
  const options = useMemo(() => value.category === "expense" ? [] : apartments
    .filter(apt => entityId(apt) != null)
    .map(apt => {
      const id = String(entityId(apt));
      const tenant = tenantInMonth(tenants, id, value.year, value.month);
      return { id, code: String(apt.code ?? "—"), tenant: tenant ? tenantName(tenant) : "" };
    })
    .sort((a, b) => Number(!!b.tenant) - Number(!!a.tenant) || a.code.localeCompare(b.code, "de", { numeric: true })),
  [apartments, tenants, value.category, value.year, value.month]);
  const selected = options.find(o => o.id === value.aptId);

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
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" aria-expanded={open} aria-label={t("selectApt")}
              className="h-7 text-xs w-52 justify-between font-normal px-2">
              <span className={cn("truncate", !selected && "text-muted-foreground")}>
                {selected ? [selected.code, selected.tenant].filter(Boolean).join(" – ") : t("selectApt")}
              </span>
              <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="start">
            <Command>
              <CommandInput placeholder={t("searchApt")} className="h-8 text-xs" />
              <CommandList>
                <CommandEmpty className="text-xs py-2 text-center text-muted-foreground">{t("noAptFound")}</CommandEmpty>
                <CommandGroup>
                  {options.map(o => (
                    <CommandItem key={o.id} value={`${o.code} ${o.tenant} ${o.id}`} className="text-xs"
                      onSelect={() => { onChange({ aptId: o.id }); setOpen(false); }}>
                      <Check className={cn("mr-2 h-3 w-3 shrink-0", value.aptId === o.id ? "opacity-100" : "opacity-0")} />
                      <span className="truncate">
                        <span className="font-medium">{o.code}</span>
                        <span className="text-muted-foreground"> – {o.tenant || t("vacantThen")}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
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

/** Save buttons that first point out what is already recorded at the chosen place. */
export function SaveAssignment({ target, context, bookingId, disabled, onSave, children }: {
  target: Assignment; context: BookingContext; bookingId?: string; disabled?: boolean;
  onSave: (replaces?: string) => void; children?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation("bank");
  const { t: tCom } = useTranslation("common");
  const line = { ...target, expenseLine: target.expenseLine || DEFAULT_LINE };
  const existing = alreadyThere(line, context.rentPayments, context.costs, bookingId);
  const notPaid = existing.length === 1 && existing[0]["not-paid"];
  const replaceable = target.category === "miete" && existing.length === 1 && !notPaid ? existing[0] : null;
  const amounts = existing.map(e => formatAmount(Number(e.value))).join(" + ");
  const save = (label: string, replaces?: string, primary = true) => (
    <Button size="sm" variant={primary ? "default" : "outline"} className="h-7 px-3 text-xs"
      disabled={disabled || !isComplete(target)} onClick={() => onSave(replaces)}>
      {label}
    </Button>
  );

  return (
    <div className={cn("space-y-2", existing.length > 0 ? "w-full" : "ml-auto")}>
      {existing.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
          <span>
            {target.category === "expense"
              ? t("expenseExists", { type: lineName(context, line.expenseLine, i18n.language), year: target.year, amount: amounts })
              : t(notPaid ? "rentMarkedNotPaid" : "rentExists", { month: monthLabel(target.month, i18n.language, "long"), year: target.year, amount: amounts })}
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {children}
        {replaceable && save(t("replaceExisting"), String(entityId(replaceable)), false)}
        {existing.length > 0 && target.category === "miete" && !notPaid
          ? save(t("saveAdditionally"))
          : save(tCom("save"), notPaid ? String(entityId(existing[0])) : undefined)}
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
    const tenant = tenantInMonth(context.tenants, a.aptId, a.year, a.month);
    return [
      apartment ? [apartment.code, tenant && tenantName(tenant)].filter(Boolean).join(" – ") : t("targetGone"),
      a.category === "miete" ? t("typeMiete") : t("typeNebenkosten"),
      `${monthLabel(a.month, i18n.language)} ${a.year}`,
    ].join(" · ");
  };
}

/** Where a saved booking is assigned, with the means to correct it. */
export default function BookingAssignment({ booking, context, readOnly, onReassign, onUnassign }: {
  booking: Booking; context: BookingContext; readOnly?: boolean;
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
  const unchanged = sameAssignment(draft, from);
  const leaves = mode === "remove" || !unchanged;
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

  const save = (replaces?: string) => {
    if (draft.category !== "expense") {
      const split = splitFor(booking.value, draft, context.tenants, context.tenantMieten, booking);
      return run(() => onReassign?.({
        id: booking.id, to: "rent", apartmentId: draft.aptId, year: draft.year, month: draft.month,
        paymentType: draft.category, ...split, replaces,
      }), t("reassigned"));
    }
    const line = draft.expenseLine || DEFAULT_LINE;
    // An expense entered by hand is named after its type; the text from the bank stays.
    const named = booking.kind === "expense" && booking.description === lineName(context, from.expenseLine, i18n.language);
    return run(() => onReassign?.({
      id: booking.id, to: "expense", propertyId: draft.propertyId, line, year: draft.year, value: booking.value,
      ...(named ? { name: lineName(context, line, i18n.language) } : {}),
    }), t("reassigned"));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs">
        <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{targetText(from, context)}</span>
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
                  {t(draft.category === "expense" ? "becomesExpense" : "becomesIncome", { amount: formatAmount(booking.value) })}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs">{t(booking.kind === "rent" ? "unassignRentHint" : "unassignExpenseHint")}</p>
          )}
          {leaves && lostShares > 0 && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
              {t("sharesRemoved", { count: lostShares, type: lineName(context, from.expenseLine, i18n.language), year: from.year })}
            </p>
          )}
          {mode === "edit" ? (
            <SaveAssignment target={draft} context={context} bookingId={booking.id} disabled={busy || unchanged} onSave={save}>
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
