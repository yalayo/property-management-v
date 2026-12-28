import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Users } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "../../lib/utils";
import type { PropertyPersonDays } from "../../lib/personDays";

type Props = {
  year: number;
  personDays: PropertyPersonDays;
  /** Highlights this apartment next to the total. */
  apartmentId?: string;
  /** Apartments whose saved shares were split by other person-days. */
  outdatedCodes?: string[];
  onRecalculate?: () => void;
  isSaving?: boolean;
};

/** The number "Anzahl Personen" divides by: the whole property's person-days, and where they come from. */
export default function PersonDaysSummary({ year, personDays, apartmentId, outdatedCodes = [], onRecalculate, isSaving }: Props) {
  const { t } = useTranslation("costs");
  const [open, setOpen] = useState(false);
  if (personDays.total <= 0) return null;

  const days    = (v: number) => t("personDays.days", { count: v, formatted: v.toLocaleString("de-DE") });
  const persons = (v: number) => {
    const rounded = Math.round(v * 100) / 100;
    return t("personDays.average", { count: rounded, formatted: rounded.toLocaleString("de-DE") });
  };
  const own = personDays.apartments.find(a => a.id === apartmentId);

  return (
    <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
      <button type="button" className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-left" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{t("personDays.title", { year })}</span>
        <span className="tabular-nums">{days(personDays.total)}</span>
        <span className="text-xs text-muted-foreground tabular-nums">({persons(personDays.average)})</span>
        {own && (
          <span className="text-xs text-muted-foreground tabular-nums">
            · {t("personDays.thisApartment")} {days(own.personDays)}
          </span>
        )}
        <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="mt-2 border-t pt-2">
          <p className="mb-1.5 text-xs text-muted-foreground">{t("personDays.hint")}</p>
          {personDays.apartments.map(a => (
            <div key={a.id} className={cn("flex items-center justify-between gap-3 py-0.5 tabular-nums", a.id === apartmentId && "font-medium")}>
              <span>{a.code}</span>
              <span>
                {days(a.personDays)}
                <span className="ml-2 text-xs font-normal text-muted-foreground">{persons(a.average)}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      {outdatedCodes.length > 0 && (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <span className="flex-1 min-w-[14rem]">{t("personDays.outdated", { codes: outdatedCodes.join(", "), year })}</span>
          {onRecalculate && (
            <Button variant="outline" size="sm" className="h-7 text-xs" disabled={isSaving} onClick={onRecalculate}>
              {t("personDays.recalculate")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
