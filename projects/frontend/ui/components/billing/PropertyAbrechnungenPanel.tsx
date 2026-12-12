import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, FileText, CheckCircle2, XCircle, ArrowUpRight } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Badge } from "../ui/badge";

// ── Date helpers (kept local/duplicated from NebenkostenAbrechnung.tsx on
// purpose: they're small, stable date-range calculations, and this panel
// only needs readiness, not the full proration math that lives there). ────

function tenantActiveMonthsFor(tenant: any, year: number): number[] {
  const start = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : null;
  const end   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : null;
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const mStart  = new Date(year, m - 1, 1);
    const mEnd    = new Date(year, m, 0);
    const effStart = start ?? new Date(year, 0, 1);
    const effEnd   = end   ?? new Date(9999, 11, 31);
    if (effStart <= mEnd && effEnd >= mStart) months.push(m);
  }
  return months;
}

function tenantDisplayName(t: any): string {
  return [t["first-name"], t["last-name"]].filter(Boolean).join(" ") || t.name || "Mieter";
}

type Row = {
  key: string;
  apt: any;
  tenant: any | null;
  ready: boolean;
  missingIban: boolean;
  missingCostLines: number;
  missingRentMonths: number;
};

type Props = {
  property: any;
  apartments?: any[];
  tenants?: any[];
  costs?: any[];
  aptCosts?: any[];
  rentPayments?: any[];
  isLoading?: boolean;
  onLoadCosts?: (propertyId: string) => void;
  onOpen?: (aptId: string, tenantId?: string) => void;
};

export default function PropertyAbrechnungenPanel({
  property,
  apartments = [],
  tenants = [],
  costs = [],
  aptCosts = [],
  rentPayments = [],
  isLoading,
  onLoadCosts,
  onOpen,
}: Props) {
  const { t } = useTranslation("abrechnung");
  const { t: tCosts } = useTranslation("costs");

  // Nebenkosten (property-level cost line) data is loaded lazily, normally
  // when the Nebenkosten tab mounts — request it here too so Abrechnungen
  // readiness is correct even if this tab is opened first.
  useEffect(() => {
    if (property?.id && onLoadCosts) onLoadCosts(property.id);
  }, [property?.id]);

  const currentYear = new Date().getFullYear();
  const defaultYear = currentYear - 1;
  const [year, setYear] = useState(defaultYear);

  const hasIban = !!property?.iban;

  const activeCostLines = useMemo(() => {
    const keys = new Set<string>();
    costs.forEach((c: any) => { if (Number(c.year) <= year) keys.add(c.line); });
    return [...keys];
  }, [costs, year]);

  const rows: Row[] = useMemo(() => {
    const yearStart = new Date(year, 0, 1);
    const yearEnd   = new Date(year, 11, 31);
    const result: Row[] = [];

    apartments.forEach((apt: any) => {
      const aptId = String(apt.id ?? apt["db/id"]);
      const aptTenantsInYear = tenants.filter((tn: any) => {
        if (String(tn["apartment-id"]) !== aptId) return false;
        const s = tn["start-date"] ? new Date(tn["start-date"] + "T00:00:00") : new Date(0);
        const e = tn["end-date"]   ? new Date(tn["end-date"]   + "T00:00:00") : new Date(9999, 11, 31);
        return s <= yearEnd && e >= yearStart;
      });

      if (aptTenantsInYear.length === 0) {
        result.push({ key: aptId, apt, tenant: null, ready: false, missingIban: !hasIban, missingCostLines: 0, missingRentMonths: 0 });
        return;
      }

      aptTenantsInYear.forEach((tenant: any) => {
        const tenantId = String(tenant.id ?? tenant["db/id"]);
        const months = tenantActiveMonthsFor(tenant, year);
        const paidMonths = new Set(
          rentPayments
            .filter((r: any) => Number(r.year) === year && String(r["apartment-id"]) === aptId)
            .map((r: any) => Number(r.month))
        );
        const missingRentMonths = months.filter(m => !paidMonths.has(m)).length;

        const missingCostLines = activeCostLines.filter(key => {
          const hasTenantEntry = aptCosts.some((c: any) =>
            c.line === key && Number(c.year) === year && String(c["apartment-id"]) === aptId && String(c["tenant-id"]) === tenantId);
          const hasBaseEntry = aptCosts.some((c: any) =>
            c.line === key && Number(c.year) === year && String(c["apartment-id"]) === aptId && c["tenant-id"] == null);
          return !hasTenantEntry && !hasBaseEntry;
        }).length;

        const ready = hasIban && activeCostLines.length > 0 && missingCostLines === 0 && missingRentMonths === 0;

        result.push({
          key: `${aptId}-${tenantId}`,
          apt,
          tenant,
          ready,
          missingIban: !hasIban,
          missingCostLines,
          missingRentMonths,
        });
      });
    });

    return result;
  }, [apartments, tenants, aptCosts, rentPayments, activeCostLines, hasIban, year]);

  const isOffDefaultYear = year !== defaultYear;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">{t("title")}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className={`min-w-[3.5rem] text-center text-sm font-semibold tabular-nums px-2 py-0.5 rounded-md border ${
            isOffDefaultYear
              ? "border-amber-400 bg-amber-50 text-amber-800"
              : "border-transparent text-foreground"
          }`}>{year}</span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y + 1)} disabled={year >= currentYear}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{tCosts("loading", { defaultValue: "Laden..." })}</p>
      ) : apartments.length === 0 ? (
        <div className="text-center py-10 text-sm text-muted-foreground">
          {t("noApartments")}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            {rows.map((row) => {
              const aptId = String(row.apt.id ?? row.apt["db/id"]);
              const aptCode = row.apt["apartment/code"] ?? row.apt.code ?? "—";
              const tenantId = row.tenant ? String(row.tenant.id ?? row.tenant["db/id"]) : undefined;
              return (
                <div
                  key={row.key}
                  className="flex items-center gap-3 px-4 py-3 border-b last:border-b-0"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold">
                      {aptCode}{row.tenant ? ` — ${tenantDisplayName(row.tenant)}` : ""}
                    </p>
                    {!row.ready && (
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                        {!row.tenant && (
                          <span className="text-xs text-muted-foreground">{t("missingTenant")}</span>
                        )}
                        {row.missingIban && (
                          <span className="text-xs text-amber-600">{t("missingIban")}</span>
                        )}
                        {row.missingCostLines > 0 && (
                          <span className="text-xs text-amber-600">{t("missingShare")}</span>
                        )}
                        {row.missingRentMonths > 0 && (
                          <span className="text-xs text-amber-600">{t("missingRentMonth")}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <Badge variant={row.ready ? "default" : "secondary"} className="text-xs shrink-0 gap-1">
                    {row.ready ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    {row.ready ? t("ready") : t("notReady")}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 shrink-0"
                    onClick={() => onOpen?.(aptId, tenantId)}
                  >
                    {t("open")}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
