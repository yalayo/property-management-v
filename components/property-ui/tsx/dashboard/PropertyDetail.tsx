import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Building2, User, Warehouse, Search, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import AddTenantForm from "../tenants/AddTenant";
import AddApartment from "../apartments/AddApartment";
import AddGarage from "../apartments/AddGarage";
import { getApartmentsForProperty, getTenantsForPropertyApartments, getApartmentCode } from "../../lib/propertyUtils";
import PropertyNebenkostenPanel from "../billing/PropertyNebenkostenPanel";
import PropertyAbrechnungenPanel from "../billing/PropertyAbrechnungenPanel";
import PropertyControllingPanel from "./PropertyControllingPanel";
import { readNavState, writeNavState } from "../../lib/navPersistence";
import { formatDate } from "../../lib/date";

type CostLine = { id: string; key: string; name?: string; "name-en"?: string; "name-de"?: string };

function formatEur(v: number) {
  return v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

type Props = {
  property: any;
  /** "DE" | "UK" — Nebenkosten (the German utility-cost reconciliation tab)
   *  only applies to the DE market; gates the tab itself, not just the
   *  top-level nav item, since this component is reached independently of
   *  the main nav via the property drill-down. */
  market?: string;
  apartments?: any[];
  tenants?: any[];
  expenseTypes?: CostLine[];
  costs?: any[];
  costsLoading?: boolean;
  costsSaving?: boolean;
  isReadOnly?: boolean;
  onLoadCosts?: (propertyId: string) => void;
  onAddCost?: (data: { propertyId: string; line: string; name: string; year: number; value: number; sourceFile?: string }) => void;
  onUpdateCost?: (data: { id: string; value: number }) => void;
  onDeleteCost?: (id: string) => void;
  mandatoryExpenseKeys?: string[];
  mandatorySaving?: boolean;
  onLoadMandatoryExpenseKeys?: (propertyId: string) => void;
  onSetMandatoryExpenseKeys?: (propertyId: string, keys: string[]) => void;
  /** Abrechnungen tab — apartment/tenant-level cost entries and rent payments
   *  across the whole org; filtered down to this property's apartments. */
  allAptCosts?: any[];
  allRentPayments?: any[];
  nebenkostenSettlements?: any[];
  nkOutstandings?: any[];
  propertySaving?: boolean;
  onEditProperty?: (id: string, data: any) => void;
  onAddNebenkostenSettlement?: (data: any) => void;
  onDeleteNebenkostenSettlement?: (id: string) => void;
  onMarkNkOutstanding?: (data: any) => void;
  onUnmarkNkOutstanding?: (id: string) => void;
  nkExplanationViews?: any[];
  onExplanationOpened?: (data: any) => void;
  onBack: () => void;
  onViewApartment?: (aptId: any) => void;
  onViewTenant?: (tenantId: any) => void;
  onAddApartment?: (propertyId: string, data: { code: string; wohnflaeche?: string; stromZaehlerNr?: string; wasserZaehlerNrn?: string[]; special?: boolean; specialKey?: string }) => void;
  /** A changing nonce: jump straight to the Apartments tab and open the add-
   *  apartment dialog, used by the "add first apartment" onboarding task. */
  autoOpenAddApartment?: number;
  onAddTenant?: (data: any) => void;
  /** Jump straight to the Tenants tab and open the add-tenant dialog with
   *  this apartment preselected — used by the "add first tenant" task. */
  autoOpenAddTenant?: { aptId: string; nonce: number } | null;
  aptsSaving?: boolean;
  tenantsSaving?: boolean;
  garages?: any[];
  garagesSaving?: boolean;
  onAddGarage?: (propertyId: string, data: { code: string; flaeche?: string; monthlyRent?: string; tenantId?: string }) => void;
  onViewGarage?: (garageId: string) => void;
  /** Objekt-Controlling — current-month liquidity dashboard. Not market-
   *  restricted; gated purely by the "section-controlling" feature flag. */
  controllingEnabled?: boolean;
  recurringExpenses?: any[];
  cashflowEntries?: any[];
  monthlyOverview?: any;
  controllingSaving?: boolean;
  onLoadRecurringExpenses?: (propertyId: string) => void;
  onCreateRecurringExpense?: (data: { propertyId: string; label: string; category: string; expectedAmount?: number }) => void;
  onDeleteRecurringExpense?: (id: string | number) => void;
  onLoadCashflowEntries?: (propertyId: string, year: number) => void;
  onCreateCashflowEntry?: (data: any) => void;
  onDeleteCashflowEntry?: (id: string | number, propertyId: string, year: number) => void;
  onLoadMonthlyOverview?: (propertyId: string, year: number, month: number) => void;
};

// ── Apartments tab ────────────────────────────────────────────────────────────

function ApartmentsTab({ apartments, tenants, t, tApts, propertyId, onViewApartment, onAddApartment, aptsSaving, isReadOnly, autoOpenAddApartment }: {
  apartments: any[];
  tenants: any[];
  t: (key: string) => string;
  tApts: (key: string, opts?: any) => string;
  propertyId: string;
  onViewApartment?: (aptId: any) => void;
  onAddApartment?: (propertyId: string, data: { code: string; wohnflaeche?: string; stromZaehlerNr?: string; wasserZaehlerNrn?: string[]; special?: boolean; specialKey?: string }) => void;
  aptsSaving?: boolean;
  isReadOnly?: boolean;
  /** A changing nonce (not just a boolean) so the dialog re-opens even if
   *  this tab was already mounted from an earlier "add apartment" task. */
  autoOpenAddApartment?: number;
}) {
  const [addOpen, setAddOpen] = useState(() => !!autoOpenAddApartment);

  useEffect(() => {
    if (autoOpenAddApartment) setAddOpen(true);
  }, [autoOpenAddApartment]);
  const [filterText, setFilterText] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newWohnflaeche, setNewWohnflaeche] = useState("");
  const [newStrom, setNewStrom] = useState("");
  const [newWasser, setNewWasser] = useState<string[]>([]);
  const [newSpecial, setNewSpecial] = useState(false);
  const [newSpecialKey, setNewSpecialKey] = useState("");

  const lowerFilter = filterText.toLowerCase();
  const filteredApartments = filterText
    ? apartments.filter((apt: any) => {
        const code = (apt["apartment/code"] ?? apt.code ?? "").toLowerCase();
        if (code.includes(lowerFilter)) return true;
        const aptId = apt.id ?? apt["db/id"];
        const aptTenants = tenants.filter((tn: any) => {
          const raw = tn["apartment-id"];
          const tid = raw != null && typeof raw === "object" ? (raw.id ?? raw["db/id"]) : raw;
          return String(tid) === String(aptId);
        });
        const activeTenant = aptTenants.find((tn: any) => !tn["end-date"] || new Date(tn["end-date"]) >= new Date());
        if (!activeTenant) return false;
        const name = [activeTenant["first-name"], activeTenant["last-name"]].filter(Boolean).join(" ") || activeTenant.name || "";
        return name.toLowerCase().includes(lowerFilter);
      })
    : apartments;

  const resetForm = () => {
    setNewCode("");
    setNewWohnflaeche("");
    setNewStrom("");
    setNewWasser([]);
    setNewSpecial(false);
    setNewSpecialKey("");
  };

  const handleSubmit = () => {
    if (!newCode.trim()) return;
    onAddApartment?.(propertyId, {
      code: newCode.trim(),
      wohnflaeche: newWohnflaeche || undefined,
      stromZaehlerNr: newStrom || undefined,
      wasserZaehlerNrn: newWasser.length > 0 ? newWasser : undefined,
      special: newSpecial || undefined,
      specialKey: newSpecial && newSpecialKey ? newSpecialKey : undefined,
    });
    resetForm();
    setAddOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder={tApts("searchPlaceholder", { defaultValue: "Code oder Mieter…" })}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="pl-8 h-9"
          />
        </div>
        {!isReadOnly && onAddApartment && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {tApts("addApartment")}
          </Button>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={(open) => { setAddOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="sm:max-w-lg">
          <AddApartment
            apartments={apartments}
            isLoading={aptsSaving}
            code={newCode}
            wohnflaeche={newWohnflaeche}
            stromZaehlerNr={newStrom}
            wasserZaehlerNrn={newWasser}
            special={newSpecial}
            specialKey={newSpecialKey}
            initialPropertyId={propertyId}
            onChangeAddApartmentDialogClose={() => { setAddOpen(false); resetForm(); }}
            onChangeCode={(e) => setNewCode(e.target.value)}
            onChangeWohnflaeche={(e) => setNewWohnflaeche(e.target.value)}
            onChangeStromZaehlerNr={(v) => setNewStrom(v)}
            onChangeWasserZaehlerNrn={(v) => setNewWasser(v)}
            onChangeSpecial={(checked) => setNewSpecial(checked)}
            onChangeSpecialKey={(e) => setNewSpecialKey(e.target.value)}
            submitApartment={handleSubmit}
          />
        </DialogContent>
      </Dialog>

      {apartments.length === 0 ? (
        <div className="text-center py-10 text-sm text-muted-foreground">
          {t("noApartmentsInProperty")}
        </div>
      ) : filteredApartments.length === 0 ? (
        <div className="text-center py-10 text-sm text-muted-foreground">
          {t("noResults", { defaultValue: "Keine Treffer" })}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredApartments.map((apt: any, index: number) => {
            const aptId = apt.id ?? apt["db/id"];
            const code = apt["apartment/code"] ?? apt.code ?? "—";
            const aptTenants = tenants.filter((tn: any) => {
              const raw = tn["apartment-id"];
              const tid = raw != null && typeof raw === "object" ? (raw.id ?? raw["db/id"]) : raw;
              return String(tid) === String(aptId);
            });
            const today = new Date();
            // "Belegt" is derived from whether a tenant's start/end dates actually
            // cover today — not from a separately-stored apartment flag, which can
            // go stale (e.g. a lease ending without the flag being flipped back).
            const activeTenant = aptTenants.find((tn: any) =>
              (!tn["start-date"] || new Date(tn["start-date"]) <= today) &&
              (!tn["end-date"]   || new Date(tn["end-date"])   >= today));
            const occupied: boolean = !!activeTenant;

            return (
              <Card key={aptId ?? `apt-${index}`} className="overflow-hidden">
                <CardContent className="pt-4 pb-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      className="font-semibold text-left hover:underline hover:text-primary leading-tight"
                      onClick={() => onViewApartment?.(aptId)}
                    >
                      {tApts("apartment", { code })}
                    </button>
                    <Badge variant={occupied ? "default" : "secondary"} className="text-xs shrink-0 ml-2">
                      {occupied ? tApts("occupied") : tApts("available")}
                    </Badge>
                  </div>
                  {activeTenant ? (
                    <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <User className="h-3.5 w-3.5 shrink-0" />
                      <span>{[activeTenant["first-name"], activeTenant["last-name"]].filter(Boolean).join(" ") || activeTenant.name || "—"}</span>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">{tApts("vacantMessage")}</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Tenants tab ───────────────────────────────────────────────────────────────

function TenantsTab({ tenants, allTenants, propertyApartments, apartments, t, tTenants, tCommon, onViewTenant, onAddTenant, tenantsSaving, isReadOnly, autoOpenAddTenant }: {
  tenants: any[];
  allTenants: any[];
  propertyApartments: any[];
  apartments: any[];
  t: (key: string) => string;
  tTenants: (key: string, opts?: any) => string;
  tCommon: (key: string) => string;
  onViewTenant?: (tenantId: any) => void;
  onAddTenant?: (data: any) => void;
  tenantsSaving?: boolean;
  isReadOnly?: boolean;
  /** Opens the add-tenant dialog straight away, with this apartment
   *  preselected — used by the "add first tenant" onboarding task. A
   *  changing nonce so it re-opens even if this tab was already mounted. */
  autoOpenAddTenant?: { aptId: string; nonce: number } | null;
}) {
  const [addOpen, setAddOpen] = useState(() => !!autoOpenAddTenant);

  useEffect(() => {
    if (autoOpenAddTenant) setAddOpen(true);
  }, [autoOpenAddTenant?.nonce]);

  // Derive "occupied" from active tenancy dates (same rule as the Wohnungen tab),
  // not from the separately-stored apartment flag, which can go stale.
  const today = new Date();
  const isApartmentOccupiedToday = (aptId: any) => tenants.some((tn: any) => {
    const raw = tn["apartment-id"];
    const tid = raw != null && typeof raw === "object" ? (raw.id ?? raw["db/id"]) : raw;
    if (String(tid) !== String(aptId)) return false;
    return (!tn["start-date"] || new Date(tn["start-date"]) <= today)
      && (!tn["end-date"]   || new Date(tn["end-date"])   >= today);
  });

  const aptOptions = propertyApartments
    .filter((apt: any) => !isApartmentOccupiedToday(apt["db/id"] ?? apt.id))
    .map((apt: any) => ({
      id: apt["db/id"] ?? apt.id,
      code: apt["apartment/code"] ?? apt.code ?? "—",
    }));

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {!isReadOnly && onAddTenant && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {tTenants("addTenant")}
          </Button>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <AddTenantForm
            apartments={aptOptions}
            tenants={allTenants}
            isLoading={tenantsSaving}
            onClose={() => setAddOpen(false)}
            onSubmit={(data) => { onAddTenant?.(data); setAddOpen(false); }}
            initialApartmentId={autoOpenAddTenant?.aptId}
          />
        </DialogContent>
      </Dialog>

      {tenants.length === 0 ? (
        <div className="text-center py-10 text-sm text-muted-foreground">
          {t("noTenantsInProperty")}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tenants.map((tenant: any) => {
            const id = tenant["db/id"] ?? tenant.id;
            const fullName = [tenant["first-name"], tenant["last-name"]].filter(Boolean).join(" ") || tenant.name || "—";
            const aptCode = getApartmentCode(apartments, tenant["apartment-id"]);
            const isActive = !tenant["end-date"] || new Date(tenant["end-date"]) >= new Date();

            return (
              <Card key={id} className="overflow-hidden">
                <CardContent className="pt-4 pb-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <button
                      className="font-semibold text-left hover:underline hover:text-primary leading-tight"
                      onClick={() => onViewTenant?.(id)}
                    >
                      {fullName}
                    </button>
                    <Badge variant={isActive ? "default" : "secondary"} className="text-xs shrink-0 ml-2">
                      {isActive ? tTenants("active") : tTenants("past")}
                    </Badge>
                  </div>
                  {tenant.email && (
                    <p className="text-xs text-muted-foreground">{tenant.email}</p>
                  )}
                  {aptCode && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Building2 className="h-3 w-3 shrink-0" />
                      <span>{aptCode}</span>
                    </div>
                  )}
                  {tenant["start-date"] && (
                    <p className="text-xs text-muted-foreground">
                      {tenant["end-date"]
                        ? tTenants("fromTo", { from: formatDate(tenant["start-date"]), to: formatDate(tenant["end-date"]) })
                        : tTenants("from", { from: formatDate(tenant["start-date"]) })}
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Garages tab ───────────────────────────────────────────────────────────────

function GaragesTab({ garages, propertyId, tenants, properties, onAddGarage, onViewGarage, garagesSaving, isReadOnly }: {
  garages: any[];
  propertyId: string;
  tenants: any[];
  properties: any[];
  onAddGarage?: (propertyId: string, data: { code: string; flaeche?: string; monthlyRent?: string; tenantId?: string }) => void;
  onViewGarage?: (garageId: string) => void;
  garagesSaving?: boolean;
  isReadOnly?: boolean;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [code, setCode] = useState("");
  const [flaeche, setFlaeche] = useState("");
  const [monthlyRent, setMonthlyRent] = useState("");
  const [tenantId, setTenantId] = useState("");

  const reset = () => { setCode(""); setFlaeche(""); setMonthlyRent(""); setTenantId(""); };

  const handleSubmit = () => {
    if (!code.trim()) return;
    onAddGarage?.(propertyId, {
      code: code.trim(),
      flaeche: flaeche || undefined,
      monthlyRent: monthlyRent || undefined,
      tenantId: tenantId || undefined,
    });
    reset();
    setAddOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {!isReadOnly && onAddGarage && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {"Garage hinzufügen"}
          </Button>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={(open) => { setAddOpen(open); if (!open) reset(); }}>
        <DialogContent className="sm:max-w-lg">
          <AddGarage
            initialPropertyId={propertyId}
            properties={properties}
            tenants={tenants}
            isLoading={garagesSaving}
            code={code}
            flaeche={flaeche}
            monthlyRent={monthlyRent}
            selectedTenantId={tenantId}
            onClose={() => { setAddOpen(false); reset(); }}
            onChangeCode={(e) => setCode(e.target.value)}
            onChangeFlaeche={(e) => setFlaeche(e.target.value)}
            onChangeMonthlyRent={(e) => setMonthlyRent(e.target.value)}
            onChangeTenant={(id) => setTenantId(id)}
            onSubmit={handleSubmit}
          />
        </DialogContent>
      </Dialog>

      {garages.length === 0 ? (
        <div className="text-center py-10 text-sm text-muted-foreground">
          {"Noch keine Garagen für dieses Objekt"}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {garages.map((g: any) => {
            const gId       = g.id ?? g["db/id"];
            const gCode     = g.code ?? "—";
            const occupied  = !!(g.occupied);
            const flaeche   = g.flaeche != null ? parseFloat(String(g.flaeche)) : null;
            const monthlyRent = g["monthly-rent"] ?? g.monthlyRent;
            const tenantName  = g["tenant-name"] ?? null;
            return (
              <Card key={gId} className="overflow-hidden">
                <CardContent className="pt-4 pb-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <button
                      className="font-semibold text-left hover:underline hover:text-primary leading-tight flex items-center gap-1.5"
                      onClick={() => onViewGarage?.(String(gId))}
                    >
                      <Warehouse className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      {gCode}
                    </button>
                    <Badge variant={occupied ? "default" : "secondary"} className="text-xs shrink-0 ml-2">
                      {occupied ? "Belegt" : "Frei"}
                    </Badge>
                  </div>
                  {tenantName && (
                    <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <User className="h-3.5 w-3.5 shrink-0" />
                      <span>{tenantName}</span>
                    </div>
                  )}
                  {(flaeche != null || monthlyRent != null) && (
                    <div className="flex gap-3 text-xs text-muted-foreground">
                      {flaeche != null && <span>{flaeche.toLocaleString("de-DE")} m²</span>}
                      {monthlyRent != null && <span>€ {parseFloat(String(monthlyRent)).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / Mo.</span>}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Stammdaten tab ────────────────────────────────────────────────────────────

function StammdatenTab({ property, t, tProps, i18nLanguage }: {
  property: any;
  t: (key: string) => string;
  tProps: (key: string, opts?: any) => string;
  i18nLanguage: string;
}) {
  const num = (v: any) => (v === null || v === undefined || v === "" ? null : parseFloat(String(v).replace(",", ".")));
  const money = (v: any) => { const n = num(v); return n == null || isNaN(n) ? null : `€ ${formatEur(n)}`; };
  const area  = (v: any) => { const n = num(v); return n == null || isNaN(n) ? null : `${n.toLocaleString("de-DE")} m²`; };
  const pct   = (v: any) => { const n = num(v); return n == null || isNaN(n) ? null : `${(n * 100).toLocaleString("de-DE")} %`; };
  const fmtDate = (v: any) => (v ? formatDate(v) : null);
  const usageKey: Record<string, string> = {
    "full-rental": "fullRental", "partial-rental": "partialRental",
    "owner-occupied": "ownerOccupied", "mixed": "mixed",
  };
  const usageLabel = property.usage
    ? tProps(`usage.${usageKey[property.usage] ?? property.usage}`, { defaultValue: property.usage })
    : null;

  const basicFields: Array<[string, string | null]> = [
    [t("address"), property.address || null],
    [t("city"), property.city || null],
    [t("postalCode"), property["postal-code"] || null],
    [t("units"), property.units != null ? String(property.units) : null],
  ];
  const financialFields: Array<[string, string | null]> = [
    [tProps("fields.acquisitionDate"), fmtDate(property["acquisition-date"])],
    [tProps("fields.purchasePrice"), money(property["purchase-price"])],
    [tProps("fields.landValue"), money(property["land-value"])],
    [tProps("fields.buildingValue"), money(property["building-value"])],
    [tProps("fields.currentValue"), money(property["current-value"])],
  ];
  const detailFields: Array<[string, string | null]> = [
    [tProps("fields.yearBuilt"), property["year-built"] != null ? String(property["year-built"]) : null],
    [tProps("fields.ownershipShare"), pct(property["ownership-share"])],
    [tProps("fields.livingAreaM2"), area(property["living-area-m2"])],
    [tProps("fields.rentalAreaM2"), area(property["rental-area-m2"])],
    [tProps("fields.usage"), usageLabel],
  ];

  const renderFields = (fields: Array<[string, string | null]>) =>
    fields.map(([label, value]) => (
      <div key={label}>
        <p className="text-xs text-muted-foreground mb-0.5">{label}</p>
        <p>{value != null && value !== "" ? value : "—"}</p>
      </div>
    ));

  return (
    <Card>
      <CardContent className="pt-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          {renderFields(basicFields)}
        </div>

        <div className="border-t pt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-3">
            {tProps("sections.financial")}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            {renderFields(financialFields)}
          </div>
        </div>

        <div className="border-t pt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-3">
            {tProps("sections.propertyDetails")}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            {renderFields(detailFields)}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function PropertyDetail({
  property,
  market = "DE",
  apartments = [],
  tenants = [],
  expenseTypes = [],
  costs = [],
  costsLoading,
  costsSaving,
  isReadOnly = false,
  onLoadCosts,
  onAddCost,
  onUpdateCost,
  onDeleteCost,
  mandatoryExpenseKeys,
  mandatorySaving,
  onLoadMandatoryExpenseKeys,
  onSetMandatoryExpenseKeys,
  allAptCosts = [],
  allRentPayments = [],
  nebenkostenSettlements = [],
  nkOutstandings = [],
  propertySaving,
  onEditProperty,
  onAddNebenkostenSettlement,
  onDeleteNebenkostenSettlement,
  onMarkNkOutstanding,
  onUnmarkNkOutstanding,
  nkExplanationViews,
  onExplanationOpened,
  onBack,
  onViewApartment,
  onViewTenant,
  onAddApartment,
  autoOpenAddApartment,
  onAddTenant,
  autoOpenAddTenant,
  aptsSaving,
  tenantsSaving,
  garages = [],
  garagesSaving,
  onAddGarage,
  onViewGarage,
  controllingEnabled = false,
  recurringExpenses,
  cashflowEntries,
  monthlyOverview,
  controllingSaving,
  onLoadRecurringExpenses,
  onCreateRecurringExpense,
  onDeleteRecurringExpense,
  onLoadCashflowEntries,
  onCreateCashflowEntry,
  onDeleteCashflowEntry,
  onLoadMonthlyOverview,
}: Props) {
  const { t, i18n } = useTranslation("costs");
  const { t: tCommon } = useTranslation("common");
  const { t: tApts } = useTranslation("apartments");
  const { t: tTenants } = useTranslation("tenants");
  const { t: tProps } = useTranslation("properties");

  const propertyApartments = getApartmentsForProperty(apartments, property.id);
  const propertyTenants = getTenantsForPropertyApartments(propertyApartments, tenants);
  const propertyGarages = garages.filter((g: any) =>
    String(g["property-id"] ?? g.property_id ?? g.propertyId ?? "") === String(property.id)
  );

  const [activeDetailTab, setActiveDetailTab] = useState<string>(() => {
    const restored = readNavState().propertyDetailTab;
    // A stale "nebenkosten"/"controlling" tab can be restored from a
    // previous session sharing the same browser's navPersistence — don't
    // land on a tab that's hidden for this market or feature-disabled.
    const hidden = (restored === "nebenkosten" && market === "UK")
      || (restored === "abrechnungen" && market === "UK")
      || (restored === "controlling" && !controllingEnabled);
    if (autoOpenAddApartment) return "apartments";
    if (autoOpenAddTenant) return "tenants";
    return restored && !hidden ? restored : "stammdaten";
  });
  const handleDetailTabChange = (tab: string) => {
    setActiveDetailTab(tab);
    writeNavState({ propertyDetailTab: tab });
  };

  useEffect(() => {
    if (autoOpenAddApartment) setActiveDetailTab("apartments");
  }, [autoOpenAddApartment]);

  useEffect(() => {
    if (autoOpenAddTenant) setActiveDetailTab("tenants");
  }, [autoOpenAddTenant?.nonce]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft className="h-4 w-4 mr-1" />
          {t("back")}
        </Button>
        <h2 className="text-xl font-bold">{property.name}</h2>
      </div>

      <Tabs value={activeDetailTab} onValueChange={handleDetailTabChange}>
        <TabsList className="w-full">
          <TabsTrigger value="stammdaten" className="flex-1">
            {"Stammdaten"}
          </TabsTrigger>
          <TabsTrigger value="apartments" className="flex-1">
            {t("tabs.apartments")}
            {propertyApartments.length > 0 && (
              <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-xs tabular-nums">
                {propertyApartments.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="garages" className="flex-1">
            {"Garagen"}
            {propertyGarages.length > 0 && (
              <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-xs tabular-nums">
                {propertyGarages.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="tenants" className="flex-1">
            {t("tabs.tenants")}
            {propertyTenants.length > 0 && (
              <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-xs tabular-nums">
                {propertyTenants.length}
              </span>
            )}
          </TabsTrigger>
          {market !== "UK" && (
            <TabsTrigger value="nebenkosten" className="flex-1">
              {t("tabs.nebenkosten")}
            </TabsTrigger>
          )}
          {market !== "UK" && (
            <TabsTrigger value="abrechnungen" className="flex-1">
              {t("tabs.abrechnungen")}
            </TabsTrigger>
          )}
          {controllingEnabled && (
            <TabsTrigger value="controlling" className="flex-1">
              {t("tabs.controlling")}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="stammdaten" className="mt-4">
          <StammdatenTab
            property={property}
            t={t}
            tProps={tProps}
            i18nLanguage={i18n.language}
          />
        </TabsContent>

        <TabsContent value="apartments" className="mt-4">
          <ApartmentsTab
            apartments={propertyApartments}
            tenants={tenants}
            t={t}
            tApts={tApts}
            propertyId={String(property.id)}
            onViewApartment={onViewApartment}
            onAddApartment={onAddApartment}
            aptsSaving={aptsSaving}
            isReadOnly={isReadOnly}
            autoOpenAddApartment={autoOpenAddApartment}
          />
        </TabsContent>

        <TabsContent value="tenants" className="mt-4">
          <TenantsTab
            tenants={propertyTenants}
            allTenants={tenants}
            propertyApartments={propertyApartments}
            apartments={apartments}
            t={t}
            tTenants={tTenants}
            tCommon={tCommon}
            onViewTenant={onViewTenant}
            onAddTenant={onAddTenant}
            tenantsSaving={tenantsSaving}
            isReadOnly={isReadOnly}
            autoOpenAddTenant={autoOpenAddTenant}
          />
        </TabsContent>

        <TabsContent value="garages" className="mt-4">
          <GaragesTab
            garages={propertyGarages}
            propertyId={String(property.id)}
            tenants={tenants}
            properties={[{ id: property.id, name: property.name }]}
            onAddGarage={onAddGarage}
            onViewGarage={onViewGarage}
            garagesSaving={garagesSaving}
            isReadOnly={isReadOnly}
          />
        </TabsContent>

        <TabsContent value="nebenkosten" className="mt-4" hidden={market === "UK"}>
          <PropertyNebenkostenPanel
            property={property}
            expenseTypes={expenseTypes}
            costs={costs}
            costsLoading={costsLoading}
            costsSaving={costsSaving}
            isReadOnly={isReadOnly}
            onLoadCosts={onLoadCosts}
            onAddCost={onAddCost}
            onUpdateCost={onUpdateCost}
            onDeleteCost={onDeleteCost}
            mandatoryKeys={mandatoryExpenseKeys}
            mandatorySaving={mandatorySaving}
            onLoadMandatoryKeys={onLoadMandatoryExpenseKeys}
            onSetMandatoryKeys={onSetMandatoryExpenseKeys}
          />
        </TabsContent>

        <TabsContent value="abrechnungen" className="mt-4" hidden={market === "UK"}>
          <PropertyAbrechnungenPanel
            property={property}
            apartments={propertyApartments}
            tenants={propertyTenants}
            costs={costs}
            aptCosts={allAptCosts.filter((c: any) =>
              propertyApartments.some((a: any) => String(a.id ?? a["db/id"]) === String(c["apartment-id"])))}
            rentPayments={allRentPayments.filter((r: any) =>
              propertyApartments.some((a: any) => String(a.id ?? a["db/id"]) === String(r["apartment-id"])))}
            expenseTypes={expenseTypes}
            nebenkostenSettlements={nebenkostenSettlements}
            nkOutstandings={nkOutstandings}
            isLoading={costsLoading}
            propertySaving={propertySaving}
            onLoadCosts={onLoadCosts}
            onEditProperty={onEditProperty}
            onAddNebenkostenSettlement={onAddNebenkostenSettlement}
            onDeleteNebenkostenSettlement={onDeleteNebenkostenSettlement}
            onMarkNkOutstanding={onMarkNkOutstanding}
            onUnmarkNkOutstanding={onUnmarkNkOutstanding}
            nkExplanationViews={nkExplanationViews}
            onExplanationOpened={onExplanationOpened}
          />
        </TabsContent>

        {controllingEnabled && (
          <TabsContent value="controlling" className="mt-4">
            <PropertyControllingPanel
              propertyId={String(property.id)}
              recurringExpenses={recurringExpenses}
              cashflowEntries={cashflowEntries}
              overview={monthlyOverview}
              isSaving={controllingSaving}
              isReadOnly={isReadOnly}
              onLoadRecurringExpenses={onLoadRecurringExpenses}
              onCreateRecurringExpense={onCreateRecurringExpense}
              onDeleteRecurringExpense={onDeleteRecurringExpense}
              onLoadCashflowEntries={onLoadCashflowEntries}
              onCreateCashflowEntry={onCreateCashflowEntry}
              onDeleteCashflowEntry={onDeleteCashflowEntry}
              onLoadMonthlyOverview={onLoadMonthlyOverview}
            />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
