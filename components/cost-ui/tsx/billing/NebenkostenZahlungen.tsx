import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, ChevronLeft, ChevronRight, CheckCircle2, XCircle, CalendarClock, ArrowLeft } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader } from "../ui/card";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import { formatDate } from "../../lib/date";
import { isRefund } from "../../lib/costKey";
import {
  tenantDaysInYear, computeTenantYearNet, tenantDisplayName,
} from "../../lib/nebenkostenCalc";

function formatEur(v: number) {
  return v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const PAGE_SIZE = 10;

type SettlementForm = { date: string; amount: string; notes: string };

type Props = {
  tenants?: any[];
  apartments?: any[];
  properties?: any[];
  costs?: any[];
  aptCosts?: any[];
  rentPayments?: any[];
  expenseTypes?: any[];
  nebenkostenSettlements?: any[];
  nkOutstandings?: any[];
  onAddNebenkostenSettlement?: (data: any) => void;
  onDeleteNebenkostenSettlement?: (id: string) => void;
  onUnmarkNkOutstanding?: (id: string, reason: string) => void;
};

export default function NebenkostenZahlungen({
  tenants = [],
  apartments = [],
  properties = [],
  costs = [],
  aptCosts = [],
  rentPayments = [],
  expenseTypes = [],
  nebenkostenSettlements = [],
  nkOutstandings = [],
  onAddNebenkostenSettlement,
  onDeleteNebenkostenSettlement,
  onUnmarkNkOutstanding,
}: Props) {
  const { t } = useTranslation("abrechnung");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [settlementForms, setSettlementForms] = useState<Record<string, SettlementForm | null>>({});
  const [unmarkForms, setUnmarkForms] = useState<Record<string, string | null>>({});

  useEffect(() => { setPage(0); }, [search]);

  const expenseTypeMethodMap = useMemo(() => {
    const m: Record<string, string> = {};
    expenseTypes.forEach((et: any) => { m[et.key] = et["distribution-method"] ?? "living-area"; });
    return m;
  }, [expenseTypes]);
  const lineMethod = (key: string) => expenseTypeMethodMap[key] ?? "living-area";

  // ── Tenant list (every tenant, its apartment and property) ───────────────

  const rows = useMemo(() => {
    return tenants.map((tenant: any) => {
      const apartment = apartments.find((a: any) => String(a.id) === String(tenant["apartment-id"])) ?? null;
      const property  = apartment ? (properties.find((p: any) => String(p.id) === String(apartment["property-id"])) ?? null) : null;
      return { tenant, apartment, property };
    });
  }, [tenants, apartments, properties]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(({ tenant, apartment, property }) => {
      const haystack = [tenantDisplayName(tenant), apartment?.code, property?.name, property?.address]
        .filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, search]);

  const pageCount  = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const clampedPage = Math.min(page, pageCount - 1);
  const pagedRows  = filteredRows.slice(clampedPage * PAGE_SIZE, clampedPage * PAGE_SIZE + PAGE_SIZE);

  // ── Selected tenant's full payment history, year by year ─────────────────

  const selectedDetail = useMemo(() => {
    if (!selectedTenantId) return null;
    const row = rows.find(r => String(r.tenant.id) === selectedTenantId) ?? null;
    if (!row || !row.apartment) return row ? { ...row, aptId: null, yearInfos: [] } : null;
    const { tenant, apartment, property } = row;
    const aptId  = String(apartment.id);
    const propId = property ? String(property.id) : null;

    const propertyCosts     = propId ? costs.filter((c: any) => String(c["property-id"]) === propId) : [];
    const aptCostsForApt    = aptCosts.filter((c: any) => String(c["apartment-id"]) === aptId);
    const rentPaymentsForApt = rentPayments.filter((r: any) => String(r["apartment-id"]) === aptId);
    const tenantId = String(tenant.id);

    const markerYears = nkOutstandings
      .filter((o: any) => String(o["apartment-id"]) === aptId && String(o["tenant-id"]) === tenantId)
      .map((o: any) => Number(o.year));
    const currentYear = new Date().getFullYear();
    const years = [...new Set([...propertyCosts.filter((c: any) => !isRefund(c)).map((c: any) => Number(c.year)), ...markerYears])]
      .filter(y => y <= currentYear && tenantDaysInYear(tenant, y) > 0)
      .sort((a, b) => b - a);

    const yearInfos = years.map(y => {
      const marker = nkOutstandings.find((o: any) =>
        String(o["apartment-id"]) === aptId && String(o["tenant-id"]) === tenantId && Number(o.year) === y) ?? null;
      const computed = computeTenantYearNet({
        tenant, apartment, tenants, year: y, propertyCosts, aptCosts: aptCostsForApt, rentPayments: rentPaymentsForApt, lineMethod,
      });
      const owed = marker ? Number(marker.amount ?? 0) : (computed ?? 0);
      const settlements = nebenkostenSettlements.filter((s: any) =>
        String(s["apartment-id"]) === aptId && String(s["tenant-id"]) === tenantId && Number(s.year) === y);
      const settled   = settlements.reduce((sum: number, s: any) => sum + Number(s.amount ?? 0), 0);
      const remaining = owed - settled;
      let status: "paid" | "partial" | "pending" | "credit" = "paid";
      if (owed > 0.005 && remaining > 0.005) status = settled > 0.005 ? "partial" : "pending";
      else if (owed < -0.005) status = "credit";
      return { year: y, owed, settled, remaining, status, settlements, marker };
    });

    return { tenant, apartment, property, aptId, yearInfos };
  }, [selectedTenantId, rows, costs, aptCosts, rentPayments, nebenkostenSettlements, nkOutstandings, expenseTypeMethodMap]);

  const rowKey = (tenantId: string, year: number) => `${tenantId}-${year}`;

  const statusBadge = (status: "paid" | "partial" | "pending" | "credit") => {
    switch (status) {
      case "paid":    return <Badge variant="secondary" className="text-green-700 bg-green-100">{t("payments.statusPaid")}</Badge>;
      case "partial": return <Badge variant="secondary" className="text-amber-700 bg-amber-100">{t("payments.statusPartial")}</Badge>;
      case "credit":  return <Badge variant="outline" className="text-blue-700 border-blue-300">{t("payments.statusCredit")}</Badge>;
      default:        return <Badge variant="secondary" className="text-destructive bg-destructive/10">{t("payments.statusPending")}</Badge>;
    }
  };

  // ── Detail view ────────────────────────────────────────────────────────────

  if (selectedDetail) {
    const { tenant, apartment, property, aptId, yearInfos } = selectedDetail;
    const tenantId = String(tenant.id);
    return (
      <div className="space-y-4">
        <button
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          onClick={() => setSelectedTenantId(null)}
        >
          <ArrowLeft className="h-4 w-4" />
          {t("payments.back")}
        </button>

        <Card>
          <CardHeader className="pb-2">
            <h2 className="text-lg font-semibold">{tenantDisplayName(tenant)}</h2>
            <p className="text-sm text-muted-foreground">
              {apartment?.code ?? t("payments.noApartment")}
              {property?.name ? ` · ${property.name}` : ""}
            </p>
          </CardHeader>
        </Card>

        {yearInfos.length === 0 ? (
          <Card><CardContent className="pt-6 pb-6 text-center text-sm text-muted-foreground">{t("payments.noYears")}</CardContent></Card>
        ) : (
          yearInfos.map(info => {
            const key = rowKey(tenantId, info.year);
            const form = settlementForms[key] ?? null;
            const defaultAmount = info.remaining > 0 ? info.remaining : 0;
            return (
              <Card key={info.year}>
                <CardContent className="pt-4 pb-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{info.year}</span>
                    {statusBadge(info.status)}
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{t("payments.owed")}</span>
                    <span className="tabular-nums">€ {formatEur(info.owed)}</span>
                  </div>
                  {info.marker && (info.status === "pending" || info.status === "partial") && (
                    unmarkForms[key] == null ? (
                      onUnmarkNkOutstanding && (
                        <button
                          className="flex items-center gap-1 text-xs text-amber-700 hover:text-amber-900 underline underline-offset-2"
                          onClick={() => setUnmarkForms(prev => ({ ...prev, [key]: "" }))}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {t("settlement.unmark")}
                        </button>
                      )
                    ) : (
                      <div className="flex flex-wrap items-end gap-2 rounded border border-amber-300 bg-amber-50 p-2">
                        <div className="space-y-0.5 flex-1 min-w-[140px]">
                          <p className="text-[10px] text-muted-foreground">{t("settlement.unmarkReason")}</p>
                          <Input
                            className="h-7 text-xs"
                            value={unmarkForms[key] ?? ""}
                            onChange={e => setUnmarkForms(prev => ({ ...prev, [key]: e.target.value }))}
                          />
                        </div>
                        <Button
                          size="sm" variant="destructive" className="h-7 text-xs"
                          disabled={!unmarkForms[key]}
                          onClick={() => {
                            onUnmarkNkOutstanding?.(String(info.marker.id), unmarkForms[key]!);
                            setUnmarkForms(prev => ({ ...prev, [key]: null }));
                          }}
                        >
                          {t("settlement.unmarkConfirm")}
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setUnmarkForms(prev => ({ ...prev, [key]: null }))}>
                          {t("settlement.cancel")}
                        </Button>
                      </div>
                    )
                  )}
                  {info.settlements.length > 0 && (
                    <div className="space-y-1.5">
                      {info.settlements.map((s: any) => (
                        <div key={s.id} className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/40 rounded px-2 py-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                          <span className="flex-1">
                            {t("settlement.paid")} {formatDate(s.date)}:{" "}
                            <span className="font-medium tabular-nums text-foreground">€ {formatEur(Number(s.amount))}</span>
                          </span>
                          {s.notes && <span className="truncate max-w-[140px]">{s.notes}</span>}
                          {onDeleteNebenkostenSettlement && (
                            <button className="ml-1 hover:text-destructive" onClick={() => onDeleteNebenkostenSettlement(String(s.id))}>
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {info.status !== "paid" && info.status !== "credit" && (
                    <div className="flex items-center justify-between text-sm border-t pt-2">
                      <span className="text-muted-foreground">{t("settlement.remaining")}</span>
                      <span className="font-semibold tabular-nums text-destructive">€ {formatEur(info.remaining)}</span>
                    </div>
                  )}

                  {info.status !== "paid" && info.status !== "credit" && (
                    !form ? (
                      onAddNebenkostenSettlement && (
                        <button
                          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => setSettlementForms(prev => ({
                            ...prev,
                            [key]: { date: new Date().toISOString().split("T")[0], amount: defaultAmount > 0 ? defaultAmount.toFixed(2) : "", notes: "" },
                          }))}
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          {t("settlement.add")}
                        </button>
                      )
                    ) : (
                      <div className="flex flex-wrap items-end gap-2 pt-1">
                        <div className="space-y-0.5">
                          <p className="text-[10px] text-muted-foreground">{t("settlement.date")}</p>
                          <Input className="h-7 text-xs w-32" type="date"
                            value={form.date}
                            onChange={e => setSettlementForms(prev => ({ ...prev, [key]: { ...prev[key]!, date: e.target.value } }))} />
                        </div>
                        <div className="space-y-0.5">
                          <p className="text-[10px] text-muted-foreground">{t("settlement.amount")}</p>
                          <Input className="h-7 text-xs w-24" type="number" step="0.01" min="0"
                            value={form.amount}
                            onChange={e => setSettlementForms(prev => ({ ...prev, [key]: { ...prev[key]!, amount: e.target.value } }))} />
                        </div>
                        <div className="space-y-0.5 flex-1 min-w-[100px]">
                          <p className="text-[10px] text-muted-foreground">{t("settlement.notes")}</p>
                          <Input className="h-7 text-xs" placeholder="optional"
                            value={form.notes}
                            onChange={e => setSettlementForms(prev => ({ ...prev, [key]: { ...prev[key]!, notes: e.target.value } }))} />
                        </div>
                        <Button size="sm" className="h-7 text-xs"
                          disabled={!form.date || !form.amount}
                          onClick={() => {
                            onAddNebenkostenSettlement?.({
                              apartmentId: aptId,
                              tenantId,
                              year: info.year,
                              amount: parseFloat(form.amount),
                              date: form.date,
                              notes: form.notes || undefined,
                            });
                            setSettlementForms(prev => ({ ...prev, [key]: null }));
                          }}>
                          {t("settlement.save")}
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 text-xs"
                          onClick={() => setSettlementForms(prev => ({ ...prev, [key]: null }))}>
                          {t("settlement.cancel")}
                        </Button>
                      </div>
                    )
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    );
  }

  // ── Tenant list view ───────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("payments.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("payments.subtitle")}</p>
      </div>

      <Card>
        <CardContent className="pt-4 pb-2">
          <div className="relative mb-3">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder={t("payments.searchPlaceholder")}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>

          {pagedRows.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-muted-foreground">{t("payments.noTenants")}</div>
          ) : (
            <div className="divide-y">
              {pagedRows.map(({ tenant, apartment, property }) => (
                <button
                  key={tenant.id}
                  className="w-full flex items-center justify-between px-2 py-2.5 text-left hover:bg-muted/50 rounded"
                  onClick={() => setSelectedTenantId(String(tenant.id))}
                >
                  <span className="font-medium text-sm">{tenantDisplayName(tenant)}</span>
                  <span className="text-xs text-muted-foreground">
                    {apartment?.code ?? t("payments.noApartment")}
                    {property?.name ? ` · ${property.name}` : ""}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t mt-2">
            <span className="text-xs text-muted-foreground">
              {t("payments.page", { page: clampedPage + 1, count: pageCount })}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                disabled={clampedPage <= 0}
                onClick={() => setPage(p => Math.max(0, p - 1))}>
                <ChevronLeft className="h-3.5 w-3.5" />
                {t("payments.previous")}
              </Button>
              <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                disabled={clampedPage >= pageCount - 1}
                onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))}>
                {t("payments.next")}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
