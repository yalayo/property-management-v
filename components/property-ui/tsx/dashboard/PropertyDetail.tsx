import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Dialog, DialogContent } from "../ui/dialog";
import AddTenantForm from "../tenants/AddTenant";
import AddApartment from "../apartments/AddApartment";
import AddGarage from "../apartments/AddGarage";
import ApartmentsGrid from "../apartments/ApartmentsGrid";
import GaragesGrid from "../apartments/GaragesGrid";
import TenantsGrid from "../tenants/TenantsGrid";
import { getApartmentsForProperty, getTenantsForPropertyApartments } from "../../lib/propertyUtils";
import { entityId, occupancyOf } from "../../lib/occupancy";
import PropertyNebenkostenPanel from "../billing/PropertyNebenkostenPanel";
import PropertyAbrechnungenPanel from "../billing/PropertyAbrechnungenPanel";
import PropertyControllingPanel from "./PropertyControllingPanel";
import { readNavState, writeNavState } from "../../lib/navPersistence";
import { formatDate } from "../../lib/date";
import type { AptCostUpdate, CostAllocation } from "../../lib/aptCostSync";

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
  costAllocation?: CostAllocation;
  onUpdateShares?: (updates: AptCostUpdate[]) => void;
  personsChanges?: any[];
  onAddCost?: (data: { propertyId: string; line: string; name: string; year: number; value: number; schluessel?: string; sourceFile?: string }) => void;
  onUpdateCost?: (data: { id: string; value: number; schluessel?: string }) => void;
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
  onAssignGarageTenant?: (garageId: any, tenantId: string) => void;
  tenantMieten?: any[];
  onboardingsByApartment?: Record<string, { status: string; email: string }>;
  /** The same assign-tenant dialog as on the Wohnungen screen. */
  onAssignTenant?: (aptId: any) => void;
  isAssignDialogOpen?: boolean;
  onCloseAssignDialog?: () => void;
  assignDialogContent?: React.ReactNode;
  /** Objekt-Controlling — current-month liquidity dashboard. Not market-
   *  restricted; gated purely by the "section-controlling" feature flag. */
  controllingEnabled?: boolean;
  recurringExpenses?: any[];
  cashflowEntries?: any[];
  monthlyOverview?: any;
  controllingSaving?: boolean;
  initialControllingMonth?: { year: number; month: number };
  onCreateRecurringExpense?: (data: { propertyId: string; label: string; category: string; expectedAmount?: number }) => void;
  onDeleteRecurringExpense?: (id: string | number) => void;
  onCreateCashflowEntry?: (data: any) => void;
  onDeleteCashflowEntry?: (id: string | number) => void;
  onShowMonth?: (propertyId: string, year: number, month: number) => void;
};

// ── Apartments tab ────────────────────────────────────────────────────────────

function ApartmentsTab({ apartments, tenants, garages, tenantMieten, onboardingsByApartment, t, tApts, propertyId, onViewApartment, onAssignTenant, isAssignDialogOpen, onCloseAssignDialog, assignDialogContent, onAddApartment, aptsSaving, isReadOnly, autoOpenAddApartment }: {
  apartments: any[];
  tenants: any[];
  garages: any[];
  tenantMieten?: any[];
  onboardingsByApartment?: Record<string, { status: string; email: string }>;
  onAssignTenant?: (aptId: any) => void;
  isAssignDialogOpen?: boolean;
  onCloseAssignDialog?: () => void;
  assignDialogContent?: React.ReactNode;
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

  // The open dialog is kept in the persisted app state; don't let one from an earlier visit pop up.
  useEffect(() => { onCloseAssignDialog?.(); }, []);

  const [newCode, setNewCode] = useState("");
  const [newWohnflaeche, setNewWohnflaeche] = useState("");
  const [newStrom, setNewStrom] = useState("");
  const [newWasser, setNewWasser] = useState<string[]>([]);
  const [newSpecial, setNewSpecial] = useState(false);
  const [newSpecialKey, setNewSpecialKey] = useState("");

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

      <Dialog open={!!isAssignDialogOpen} onOpenChange={(open) => { if (!open) onCloseAssignDialog?.(); }}>
        <DialogContent>{assignDialogContent}</DialogContent>
      </Dialog>

      <ApartmentsGrid
        apartments={apartments}
        tenants={tenants}
        garages={garages}
        tenantMieten={tenantMieten}
        onboardingsByApartment={onboardingsByApartment}
        isReadOnly={isReadOnly}
        onSelectApartment={onViewApartment}
        onAssignTenant={onAssignTenant}
        action={!isReadOnly && onAddApartment && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {tApts("addApartment")}
          </Button>
        )}
        empty={
          <div className="text-center py-10 text-sm text-muted-foreground">
            {t("noApartmentsInProperty")}
          </div>
        }
      />
    </div>
  );
}

// ── Tenants tab ───────────────────────────────────────────────────────────────

function TenantsTab({ tenants, allTenants, propertyApartments, garages, tenantMieten, t, tTenants, onViewTenant, onAddTenant, tenantsSaving, isReadOnly, autoOpenAddTenant }: {
  tenants: any[];
  allTenants: any[];
  propertyApartments: any[];
  garages: any[];
  tenantMieten?: any[];
  t: (key: string) => string;
  tTenants: (key: string, opts?: any) => string;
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

  const aptOptions = propertyApartments
    .filter((apt: any) => !occupancyOf(apt, tenants).current)
    .map((apt: any) => ({
      id: entityId(apt),
      code: apt["apartment/code"] ?? apt.code ?? "—",
    }));

  return (
    <div className="space-y-4">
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

      <TenantsGrid
        tenants={tenants}
        apartments={propertyApartments}
        garages={garages}
        tenantMieten={tenantMieten}
        onManageTenant={onViewTenant}
        action={!isReadOnly && onAddTenant && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {tTenants("addTenant")}
          </Button>
        )}
        empty={
          <div className="text-center py-10 text-sm text-muted-foreground">
            {t("noTenantsInProperty")}
          </div>
        }
      />
    </div>
  );
}

// ── Garages tab ───────────────────────────────────────────────────────────────

function GaragesTab({ garages, propertyId, apartments, tenants, properties, tGarages, onAddGarage, onViewGarage, onAssignGarageTenant, garagesSaving, isReadOnly }: {
  garages: any[];
  apartments: any[];
  tGarages: (key: string) => string;
  onAssignGarageTenant?: (garageId: any, tenantId: string) => void;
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

      <GaragesGrid
        garages={garages}
        tenants={tenants}
        apartments={apartments}
        isReadOnly={isReadOnly}
        isSaving={garagesSaving}
        onSelectGarage={onViewGarage}
        onAssignTenant={onAssignGarageTenant}
        action={!isReadOnly && onAddGarage && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {tGarages("add")}
          </Button>
        )}
        empty={
          <div className="text-center py-10 text-sm text-muted-foreground">
            {tGarages("noneInProperty")}
          </div>
        }
      />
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
  costAllocation,
  onUpdateShares,
  personsChanges,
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
  onAssignGarageTenant,
  tenantMieten,
  onboardingsByApartment,
  onAssignTenant,
  isAssignDialogOpen,
  onCloseAssignDialog,
  assignDialogContent,
  controllingEnabled = false,
  recurringExpenses,
  cashflowEntries,
  monthlyOverview,
  controllingSaving,
  initialControllingMonth,
  onCreateRecurringExpense,
  onDeleteRecurringExpense,
  onCreateCashflowEntry,
  onDeleteCashflowEntry,
  onShowMonth,
}: Props) {
  const { t, i18n } = useTranslation("costs");
  const { t: tGarages } = useTranslation("garages");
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
            {tGarages("title")}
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
            garages={garages}
            tenantMieten={tenantMieten}
            onboardingsByApartment={onboardingsByApartment}
            onAssignTenant={onAssignTenant}
            isAssignDialogOpen={isAssignDialogOpen}
            onCloseAssignDialog={onCloseAssignDialog}
            assignDialogContent={assignDialogContent}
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
            garages={garages}
            tenantMieten={tenantMieten}
            t={t}
            tTenants={tTenants}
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
            apartments={apartments}
            tGarages={tGarages}
            onAssignGarageTenant={onAssignGarageTenant}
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
            costAllocation={costAllocation}
            onUpdateShares={onUpdateShares}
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
            personsChanges={personsChanges}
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
              initialMonth={initialControllingMonth}
              isSaving={controllingSaving}
              isReadOnly={isReadOnly}
              onCreateRecurringExpense={onCreateRecurringExpense}
              onDeleteRecurringExpense={onDeleteRecurringExpense}
              onCreateCashflowEntry={onCreateCashflowEntry}
              onDeleteCashflowEntry={onDeleteCashflowEntry}
              onShowMonth={onShowMonth}
            />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
