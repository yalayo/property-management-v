import React, { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { markPersonsEdit } from "../../lib/aptCostSync";
import { formatDate } from "../../lib/date";
import { entityId, refId, todayIso } from "../../lib/occupancy";
import { changeDate, formatYears, personRanges, rangeOn, setPersonsFrom, yearsWithOtherPersonDays } from "../../lib/personDays";

type Options = {
  tenant: any | null | undefined;
  personsChanges: any[];
  isSaving?: boolean;
  /** Corrects the number at move-in. */
  onUpdateCount?: (count: number) => void;
  /** Sets the number from a day on. Without it only the number itself can be edited. */
  onAddPersonsChange?: (data: { tenantId: string; apartmentId: string; year: number; fromDate: string; count: number }) => void;
  onDeletePersonsChange?: (id: string) => void;
};

/** `from` is null for "from the start of the lease". */
type Draft = { count: string; from: string | null };

/** A new number of persons, from entering it until it is saved. */
export function usePersonsEdit({ tenant, personsChanges, isSaving, onUpdateCount, onAddPersonsChange, onDeletePersonsChange }: Options) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState(false);

  const before    = { tenant: tenant ?? {}, changes: personsChanges };
  const ranges    = personRanges(before.tenant, personsChanges);
  const current   = rangeOn(ranges);
  const start     = ranges[0].from;
  const end       = String(before.tenant["end-date"] ?? "").slice(0, 10);
  const today     = todayIso();
  const signature = JSON.stringify([tenant ? entityId(tenant) : null, ranges]);

  // The number entered stays visible until the saved one has arrived.
  useEffect(() => { setDraft(null); setSaved(false); }, [signature]);
  useEffect(() => {
    if (!saved || isSaving) return;
    const timer = setTimeout(() => { setDraft(null); setSaved(false); }, 3000);
    return () => clearTimeout(timer);
  }, [saved, isSaving]);

  // Someone moving in or out usually does so now. Before the lease, after it, or
  // without any number yet, the number is a correction of the period shown.
  const usualFrom = !onAddPersonsChange || !current.count || today < start || (end && today > end) ? current.from || null : today;

  const count     = draft && /^\d+$/.test(draft.count.trim()) ? Number(draft.count) : 0;
  const dateValid = !!draft && (draft.from === null || (draft.from >= "1900-01-01" && !(end && draft.from > end)));
  const from      = draft?.from && draft.from > start ? draft.from : start;
  const plan      = draft && count > 0 && dateValid ? setPersonsFrom(before, draft.from, count) : null;
  const previous  = rangeOn(ranges, from);
  const changes   = !!plan && previous.count !== count;
  const canSave   = changes && !saved;

  const save = () => {
    if (!plan || !canSave) return;
    const apartmentId = refId(before.tenant["apartment-id"]) ?? "";
    markPersonsEdit(apartmentId, yearsWithOtherPersonDays(before, plan));
    if (plan.fromDate) {
      onAddPersonsChange?.({ tenantId: String(entityId(tenant)), apartmentId, year: Number(plan.fromDate.slice(0, 4)), fromDate: plan.fromDate, count });
    } else {
      onUpdateCount?.(count);
    }
    setSaved(true);
  };

  const remove = (changeId: string) => {
    const change = personsChanges.find(c => String(entityId(c)) === changeId);
    // Of several entries for one day, the others must not come back.
    const sameDay = personsChanges.filter(c => refId(c["tenant-id"]) === refId(change?.["tenant-id"]) && changeDate(c) === changeDate(change));
    markPersonsEdit(before.tenant["apartment-id"], yearsWithOtherPersonDays(before, { ...before, changes: personsChanges.filter(c => !sameDay.includes(c)) }));
    sameDay.forEach(c => onDeletePersonsChange?.(String(entityId(c))));
  };

  return {
    draft, saved, ranges, current, start, end, from, canSave, dateValid, changes, previous,
    range: plan && changes ? rangeOn(personRanges(plan.tenant, plan.changes), from) : null,
    years: plan && changes ? yearsWithOtherPersonDays(before, plan) : [],
    dated: !!onAddPersonsChange,
    deletable: !!onDeletePersonsChange,
    setCount: (value: string) => {
      setSaved(false);
      if (value === String(current.count || "") && draft?.from === usualFrom) setDraft(null);
      else setDraft(d => ({ count: value, from: d ? d.from : usualFrom }));
    },
    setFrom: (value: string | null) => setDraft(d => ({ count: d?.count ?? String(current.count || ""), from: value })),
    cancel: () => setDraft(null),
    save,
    remove,
  };
}

export type PersonsEdit = ReturnType<typeof usePersonsEdit>;

/** The number of persons today, editable in place, and every period of the lease with its number. */
export function HouseholdPersonsFields({ edit, isSaving, isReadOnly, id = "residentsCount" }: {
  edit: PersonsEdit; isSaving?: boolean; isReadOnly?: boolean; id?: string;
}) {
  const { t } = useTranslation("costs");
  const { t: tTenants } = useTranslation("tenants");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();
  const { draft, saved, ranges, current, start, end } = edit;
  const open    = !!draft && !saved;
  const persons = (count: number) => t("personDays.persons", { count });
  const period  = (from: string, to: string) =>
    from && to ? `${formatDate(from)} – ${formatDate(to)}`
      : from ? t("personDays.from", { date: formatDate(from) })
      : to ? t("personDays.until", { date: formatDate(to) }) : t("personDays.always");
  const closedYears = edit.years.some(y => y < new Date().getFullYear());

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{tTenants("household.residentsCount")}</Label>
      <div className="flex items-center gap-3">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={draft ? draft.count : current.count || ""}
          onChange={e => edit.setCount(e.target.value)}
          placeholder="—"
          className="w-24"
          disabled={isReadOnly || isSaving}
        />
        {!isReadOnly && edit.dated && !open && (
          <button
            type="button"
            className="text-xs text-primary underline underline-offset-2 hover:opacity-70 transition-opacity"
            onClick={() => edit.setFrom("")}
          >
            + {t("personDays.addChange")}
          </button>
        )}
      </div>

      {open && !isReadOnly && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
          <div className="flex flex-wrap items-end gap-2">
            {edit.dated && (
              <div className="space-y-1 flex-1">
                <Label htmlFor={`${id}-from`} className="text-xs">{t("personDays.validFrom")}</Label>
                <Input
                  id={`${id}-from`}
                  type="date"
                  min={start || undefined}
                  max={end || undefined}
                  value={draft.from ?? start}
                  onChange={e => edit.setFrom(e.target.value)}
                  disabled={isSaving}
                />
              </div>
            )}
            <Button type="button" size="sm" disabled={isSaving || !edit.canSave} onClick={() => { edit.save(); toast({ title: tCommon("saved"), duration: 2000 }); }}>
              <Check className="h-3.5 w-3.5 mr-1" />
              {tCommon("save")}
            </Button>
            <Button type="button" variant="outline" size="sm" aria-label={tCommon("cancel")} onClick={edit.cancel}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>

          {edit.dated && (draft.from ?? "") !== current.from && draft.from !== null && (
            <button type="button" className="text-xs text-primary underline underline-offset-2 hover:opacity-70 transition-opacity" onClick={() => edit.setFrom(current.from || null)}>
              {current.from ? t("personDays.correctSince", { date: formatDate(current.from) }) : t("personDays.correctAlways")}
            </button>
          )}
          {draft.from && !edit.dateValid && end && draft.from > end && (
            <p className="text-xs text-destructive">{t("personDays.afterMoveOut", { date: formatDate(end) })}</p>
          )}
          {edit.range && (
            <div className="space-y-1 text-xs text-muted-foreground" role="status">
              {edit.dated && (
                <p>
                  <span className="font-medium text-foreground">{period(edit.range.from, edit.range.to)}: {persons(edit.range.count)}.</span>
                  {edit.from > edit.previous.from && ` ${t("personDays.before", { count: edit.previous.count })}`}
                </p>
              )}
              {edit.years.length > 0 && <p>{t("personDays.recalculates", { years: formatYears(edit.years) })}</p>}
              {closedYears && <p>{t("personDays.closedYears")}</p>}
            </div>
          )}
        </div>
      )}

      {(ranges.length > 1 || ranges[0].changeId) && (
        <div className="space-y-1">
          {ranges.map(r => (
            <div key={r.from} className={`flex items-center justify-between text-sm text-muted-foreground${r.afterEnd ? " opacity-60" : ""}`}>
              <span>
                {r.afterEnd ? t("personDays.notCounted", { date: formatDate(r.from) }) : period(r.from, r.to)}:{" "}
                <span className="font-medium text-foreground">{r.count ? persons(r.count) : "—"}</span>
              </span>
              {r.changeId && edit.deletable && !isReadOnly && (
                <button
                  type="button"
                  className="ml-2 hover:text-destructive transition-colors"
                  aria-label={t("personDays.removeChange", { date: formatDate(r.from) })}
                  onClick={() => edit.remove(r.changeId!)}
                  disabled={isSaving}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HouseholdPersons({ isReadOnly, id, ...options }: Options & { isReadOnly?: boolean; id?: string }) {
  return <HouseholdPersonsFields edit={usePersonsEdit(options)} isSaving={options.isSaving} isReadOnly={isReadOnly} id={id} />;
}
