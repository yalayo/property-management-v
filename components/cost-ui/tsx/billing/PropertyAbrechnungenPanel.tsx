import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, FileText, CheckCircle2, XCircle, ArrowUpRight, Pencil } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import ApartmentBillingPanel from "./ApartmentBillingPanel";

// ── Date helpers (kept local/duplicated from NebenkostenAbrechnung.tsx on
// purpose: they're small, stable date-range calculations, and the list view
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
  aptId: string;
  apt: any;
  tenantNames: string[];
  ready: boolean;
  missingTenant: boolean;
  missingIban: boolean;
  missingCostLines: boolean;
  missingRentMonths: boolean;
};

type Props = {
  property: any;
  apartments?: any[];
  tenants?: any[];
  costs?: any[];
  aptCosts?: any[];
  rentPayments?: any[];
  expenseTypes?: any[];
  nebenkostenSettlements?: any[];
  nkOutstandings?: any[];
  isLoading?: boolean;
  propertySaving?: boolean;
  onLoadCosts?: (propertyId: string) => void;
  onEditProperty?: (id: string, data: any) => void;
  onAddNebenkostenSettlement?: (data: any) => void;
  onDeleteNebenkostenSettlement?: (id: string) => void;
  onMarkNkOutstanding?: (data: any) => void;
  onUnmarkNkOutstanding?: (id: string) => void;
  personsChanges?: any[];
  nkExplanationViews?: any[];
  onExplanationOpened?: (data: any) => void;
};

export default function PropertyAbrechnungenPanel({
  property,
  apartments = [],
  tenants = [],
  costs = [],
  aptCosts = [],
  rentPayments = [],
  expenseTypes = [],
  nebenkostenSettlements = [],
  nkOutstandings = [],
  isLoading,
  propertySaving,
  onLoadCosts,
  onEditProperty,
  onAddNebenkostenSettlement,
  onDeleteNebenkostenSettlement,
  onMarkNkOutstanding,
  onUnmarkNkOutstanding,
  personsChanges,
  nkExplanationViews,
  onExplanationOpened,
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

  // Opening an apartment stays local to this tab — "back" always returns here,
  // never to a different part of the app.
  const [selectedAptId, setSelectedAptId] = useState<string | null>(null);

  // ── Bankdaten card (mirrors the property-level card in NebenkostenAbrechnung) ──
  const [editingBankInfo, setEditingBankInfo] = useState(false);
  const [ibanInput, setIbanInput] = useState("");
  const [bankNameInput, setBankNameInput] = useState("");
  const [landlordNameInput, setLandlordNameInput] = useState("");
  const [landlordStreetInput, setLandlordStreetInput] = useState("");
  const [landlordPostalCityInput, setLandlordPostalCityInput] = useState("");

  useEffect(() => {
    setIbanInput(property?.iban ?? "");
    setBankNameInput(property?.["bank-name"] ?? "");
    setLandlordNameInput(property?.["landlord-name"] ?? "");
    setLandlordStreetInput(property?.["landlord-street"] ?? "");
    setLandlordPostalCityInput(property?.["landlord-postal-city"] ?? "");
    setEditingBankInfo(false);
  }, [property?.id]);

  const handleSaveBankInfo = () => {
    if (!property) return;
    onEditProperty?.(String(property.id), {
      name:               property.name,
      address:            property.address,
      city:               property.city,
      postalCode:         property["postal-code"],
      country:            property.country,
      units:              property.units,
      purchasePrice:      property["purchase-price"],
      currentValue:       property["current-value"],
      iban:               ibanInput.trim(),
      bankName:           bankNameInput.trim(),
      landlordName:       landlordNameInput.trim(),
      landlordStreet:     landlordStreetInput.trim(),
      landlordPostalCity: landlordPostalCityInput.trim(),
    });
    setEditingBankInfo(false);
  };

  const hasIban = !!property?.iban;

  const activeCostLines = useMemo(() => {
    const keys = new Set<string>();
    costs.forEach((c: any) => { if (Number(c.year) <= year) keys.add(c.line); });
    return [...keys];
  }, [costs, year]);

  const rows: Row[] = useMemo(() => {
    const yearStart = new Date(year, 0, 1);
    const yearEnd   = new Date(year, 11, 31);

    return apartments.map((apt: any) => {
      const aptId = String(apt.id ?? apt["db/id"]);
      const aptTenantsInYear = tenants.filter((tn: any) => {
        if (String(tn["apartment-id"]) !== aptId) return false;
        const s = tn["start-date"] ? new Date(tn["start-date"] + "T00:00:00") : new Date(0);
        const e = tn["end-date"]   ? new Date(tn["end-date"]   + "T00:00:00") : new Date(9999, 11, 31);
        return s <= yearEnd && e >= yearStart;
      });

      if (aptTenantsInYear.length === 0) {
        return {
          aptId, apt, tenantNames: [], ready: false,
          missingTenant: true, missingIban: !hasIban, missingCostLines: false, missingRentMonths: false,
        };
      }

      let anyMissingCost = false;
      let anyMissingRent = false;
      aptTenantsInYear.forEach((tenant: any) => {
        const tenantId = String(tenant.id ?? tenant["db/id"]);
        const months = tenantActiveMonthsFor(tenant, year);
        const paidMonths = new Set(
          rentPayments
            .filter((r: any) => Number(r.year) === year && String(r["apartment-id"]) === aptId)
            .map((r: any) => Number(r.month))
        );
        if (months.some(m => !paidMonths.has(m))) anyMissingRent = true;

        const missingCostLines = activeCostLines.filter(key => {
          // Skipped for this apartment — doesn't count toward readiness.
          const isSkipped = aptCosts.some((c: any) =>
            c.line === key && Number(c.year) === year && String(c["apartment-id"]) === aptId && c.skip);
          if (isSkipped) return false;
          const hasTenantEntry = aptCosts.some((c: any) =>
            c.line === key && Number(c.year) === year && String(c["apartment-id"]) === aptId && String(c["tenant-id"]) === tenantId);
          const hasBaseEntry = aptCosts.some((c: any) =>
            c.line === key && Number(c.year) === year && String(c["apartment-id"]) === aptId && c["tenant-id"] == null);
          return !hasTenantEntry && !hasBaseEntry;
        });
        if (missingCostLines.length > 0) anyMissingCost = true;
      });

      const ready = hasIban && activeCostLines.length > 0 && !anyMissingCost && !anyMissingRent;

      return {
        aptId, apt, tenantNames: aptTenantsInYear.map(tenantDisplayName), ready,
        missingTenant: false, missingIban: !hasIban, missingCostLines: anyMissingCost, missingRentMonths: anyMissingRent,
      };
    });
  }, [apartments, tenants, aptCosts, rentPayments, activeCostLines, hasIban, year]);

  const isOffDefaultYear = year !== defaultYear;

  const YearNav = () => (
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
  );

  // ── Detail view: a specific apartment's Abrechnung, same component used
  // from the apartment's own "Abrechnung" tab. Back always returns to the
  // list above, never somewhere else in the app. ─────────────────────────
  if (selectedAptId) {
    const apt = apartments.find((a: any) => String(a.id ?? a["db/id"]) === selectedAptId);
    const aptCostsForApt = aptCosts.filter((c: any) => String(c["apartment-id"]) === selectedAptId);
    const rentPaymentsForApt = rentPayments.filter((r: any) => String(r["apartment-id"]) === selectedAptId);

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => setSelectedAptId(null)}>
              <ChevronLeft className="h-4 w-4 mr-1" />
              {t("backToApartments")}
            </Button>
            <h3 className="font-semibold">{apt?.["apartment/code"] ?? apt?.code ?? "—"}</h3>
          </div>
          <YearNav />
        </div>
        <ApartmentBillingPanel
          year={year}
          property={property}
          apartment={apt}
          tenants={tenants}
          aptCosts={aptCostsForApt}
          propertyCosts={costs}
          expenseTypes={expenseTypes}
          rentPayments={rentPaymentsForApt}
          isLoading={isLoading}
          propertySaving={propertySaving}
          onEditProperty={onEditProperty}
          nebenkostenSettlements={nebenkostenSettlements}
          onAddNebenkostenSettlement={onAddNebenkostenSettlement}
          onDeleteNebenkostenSettlement={onDeleteNebenkostenSettlement}
          nkOutstandings={nkOutstandings}
          onMarkNkOutstanding={onMarkNkOutstanding}
          onUnmarkNkOutstanding={onUnmarkNkOutstanding}
          apartments={apartments}
          allAptCosts={aptCosts}
          personsChanges={personsChanges}
          nkExplanationViews={nkExplanationViews}
          onExplanationOpened={onExplanationOpened}
        />
      </div>
    );
  }

  // ── List view ────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">{t("title")}</span>
        </div>
        <YearNav />
      </div>

      {/* Bank info card */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold">{t("bankInfo")}</p>
            {!editingBankInfo && (
              <Button variant="ghost" size="sm" className="h-7 gap-1" onClick={() => setEditingBankInfo(true)}>
                <Pencil className="h-3.5 w-3.5" />
                {t("editBankInfo")}
              </Button>
            )}
          </div>
          {editingBankInfo ? (
            <div className="space-y-2">
              <div className="flex gap-2 items-center">
                <span className="text-xs w-20 text-muted-foreground">{t("iban")}</span>
                <Input
                  value={ibanInput}
                  onChange={e => setIbanInput(e.target.value)}
                  placeholder={t("ibanPlaceholder")}
                  className="h-7 text-sm flex-1"
                />
              </div>
              <div className="flex gap-2 items-center">
                <span className="text-xs w-20 text-muted-foreground">{t("bankName")}</span>
                <Input
                  value={bankNameInput}
                  onChange={e => setBankNameInput(e.target.value)}
                  placeholder={t("bankNamePlaceholder")}
                  className="h-7 text-sm flex-1"
                />
              </div>
              <div className="flex gap-2 items-center">
                <span className="text-xs w-20 text-muted-foreground">{t("landlordName")}</span>
                <Input
                  value={landlordNameInput}
                  onChange={e => setLandlordNameInput(e.target.value)}
                  placeholder={t("landlordNamePlaceholder")}
                  className="h-7 text-sm flex-1"
                />
              </div>
              <div className="flex gap-2 items-center">
                <span className="text-xs w-20 text-muted-foreground">{t("landlordStreet")}</span>
                <Input
                  value={landlordStreetInput}
                  onChange={e => setLandlordStreetInput(e.target.value)}
                  placeholder={t("landlordStreetPlaceholder")}
                  className="h-7 text-sm flex-1"
                />
              </div>
              <div className="flex gap-2 items-center">
                <span className="text-xs w-20 text-muted-foreground">{t("landlordPostalCity")}</span>
                <Input
                  value={landlordPostalCityInput}
                  onChange={e => setLandlordPostalCityInput(e.target.value)}
                  placeholder={t("landlordPostalCityPlaceholder")}
                  className="h-7 text-sm flex-1"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <Button size="sm" className="h-7 px-3" disabled={propertySaving} onClick={handleSaveBankInfo}>
                  {t("saveBankInfo")}
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => setEditingBankInfo(false)}>
                  {t("cancelEdit")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">{t("iban")}</p>
                <p className="font-mono">{property?.iban || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("bankName")}</p>
                <p>{property?.["bank-name"] || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("landlordName")}</p>
                <p>{property?.["landlord-name"] || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("landlordStreet")}</p>
                <p>{property?.["landlord-street"] || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("landlordPostalCity")}</p>
                <p>{property?.["landlord-postal-city"] || "—"}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Apartments list */}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">{tCosts("loading", { defaultValue: "Laden..." })}</p>
      ) : apartments.length === 0 ? (
        <div className="text-center py-10 text-sm text-muted-foreground">
          {t("noApartments")}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            {rows.map((row) => (
              <div
                key={row.aptId}
                className="flex items-center gap-3 px-4 py-3 border-b last:border-b-0"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">
                    {row.apt["apartment/code"] ?? row.apt.code ?? "—"}
                    {row.tenantNames.length > 0 ? ` — ${row.tenantNames.join(", ")}` : ""}
                  </p>
                  {!row.ready && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                      {row.missingTenant && (
                        <span className="text-xs text-muted-foreground">{t("missingTenant")}</span>
                      )}
                      {row.missingIban && (
                        <span className="text-xs text-amber-600">{t("missingIban")}</span>
                      )}
                      {row.missingCostLines && (
                        <span className="text-xs text-amber-600">{t("missingShare")}</span>
                      )}
                      {row.missingRentMonths && (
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
                  onClick={() => setSelectedAptId(row.aptId)}
                >
                  {t("open")}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
