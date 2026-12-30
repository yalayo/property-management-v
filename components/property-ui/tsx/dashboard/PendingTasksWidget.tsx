import React, { useState, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ChevronRight, ChevronDown, ClipboardList, Pencil, Ban, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Progress } from "../ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { Checkbox } from "../ui/checkbox";
import { cn } from "../../lib/utils";
import { expenseTypeName } from "../../lib/expenseTypeName";
import { countedCosts, isRefund, lineMethodFor } from "../../lib/costKey";
import { markPersonsEdit } from "../../lib/aptCostSync";
import { propertyPersonDays, yearsWithOtherPersonDays } from "../../lib/personDays";
import { isRentPayment, paymentsInMonth, recordedRentMonths } from "../../lib/rentPayments";
import AddPropertyDialog from "./AddPropertyDialog";

// ── Types ─────────────────────────────────────────────────────────────────────

type TaskCategory = "steuer" | "nebenkosten";

type Task = {
  id: string;
  category: TaskCategory;
  type: string;
  propertyId: string;
  propertyName: string;
  aptCode?: string;
  aptId?: string;
  aptTab?: string;
  tenantId?: string;
  tenantName?: string;
  garageId?: string;
  garageCode?: string;
  garageRent?: number;
  /** Tenant's actual Kaltmiete — shown as a *contrast* reference in the market-rent
   *  modal. Deliberately NOT used as the value: the §21(2) test compares the two. */
  actualKaltmiete?: number;
  navigateTo: "properties" | "abrechnung" | "apartments" | "tax";
  priority: number;
  missingMonths?: number[];
  costLineName?: string;
};

type TasksResult = {
  tasks: Task[];
  totalChecks: number;
  passedChecks: number;
};

type NavContext = {
  propertyId?: string;
  aptId?: string;
  aptTab?: string;
  /** Opens the property's own detail view (where "add apartment" lives),
   *  instead of the generic properties-list + field-edit-dialog navigation
   *  the other property-field tasks use. */
  openPropertyDetail?: boolean;
  /** Combined with openPropertyDetail: jump straight to the Apartments tab
   *  and pop the add-apartment dialog open, instead of leaving the user to
   *  find the tab and button themselves. */
  openAddApartment?: boolean;
  /** Combined with openPropertyDetail + aptId: jump straight to the Tenants
   *  tab and pop the add-tenant dialog open with this apartment preselected. */
  openAddTenant?: boolean;
};

type Props = {
  properties?: any[];
  apartments?: any[];
  tenants?: any[];
  allCosts?: any[];
  allAptCosts?: any[];
  personsChanges?: any[];
  allRentPayments?: any[];
  garages?: any[];
  garagePayments?: any[];
  taxConfigs?: any[];
  expenseTypes?: any[];
  allMandatoryExpenseConfigs?: any[];
  loans?: any[];
  year?: number;
  isLoading?: boolean;
  isSaving?: boolean;
  trialPaused?: boolean;
  isReadOnly?: boolean;
  market?: "DE" | "UK";
  onNavigate?: (tab: string, context?: NavContext) => void;
  onAddProperty?: (data: any) => void;
  onAddGaragePayments?: (data: { garageId: string; year: number; payments: { month: number; value: number }[] }) => void;
  onEditProperty?: (id: string, data: Record<string, any>) => void;
  onUpdateApartment?: (aptId: string, data: Record<string, any>) => void;
  onAddRentPayment?: (data: { apartmentId: string; year: number; month: number; kaltmiete: number; nebenkostenWarm: number; notPaid?: boolean }) => void;
  onAddRentPayments?: (data: { apartmentId: string; year: number; payments: { month: number; kaltmiete: number; nebenkostenWarm: number }[] }) => void;
  onUpdateRentPayment?: (data: { id: string; value: number; kaltmiete: number; nebenkostenWarm: number }) => void;
  onDeleteRentPayment?: (id: string) => void;
  onAddCost?: (data: { propertyId: string; line: string; name: string; year: number; value: number }) => void;
  onUpdateCost?: (data: { id: string; value: number }) => void;
  onAddAptCost?: (data: { apartmentId: string; line: string; name: string; year: number; value: number; verteiler?: number; anteil?: number; schluessel?: string }) => void;
  onUpdateAptCost?: (data: { id: string; verteiler: number; anteil?: number }) => void;
  onUpdateTenant?: (tenantId: string, data: Record<string, any>) => void;
};

// ── Task types with inline modal ───────────────────────────────────────────────

const MODAL_TYPES = new Set([
  "missing-apartment",
  "missing-iban",
  "missing-rent-payments",
  "missing-wohnflaeche",
  "missing-tenant",
  "missing-property-costs",
  "missing-mandatory-expense",
  "missing-apt-allocation",
  "missing-acquisition-date",
  "missing-land-value",
  "missing-building-value",
  "missing-ownership-share",
  "missing-year-built",
  "missing-usage",
  "missing-market-rent",
  "missing-garage-payments",
  "missing-tenant-startdate",
  "missing-tenant-miete",
  "missing-tenant-personenzahl",
]);

// ── Helpers ───────────────────────────────────────────────────────────────────

const MONTH_DE = ["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"];

function tenantActiveMonths(tenant: any, year: number): number[] {
  const yearStart = new Date(year, 0, 1);
  const yearEnd   = new Date(year, 11, 31);
  const tStart = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
  const tEnd   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    if (tStart <= new Date(year, m, 0) && tEnd >= new Date(year, m - 1, 1)) months.push(m);
  }
  return months;
}

function etName(et: any, lang = "de"): string {
  return expenseTypeName(et, lang);
}

// ── Task computation ──────────────────────────────────────────────────────────

function computeTasks(
  { properties, apartments, tenants, allCosts, allAptCosts, allRentPayments, garages, garagePayments, taxConfigs, expenseTypes, allMandatoryExpenseConfigs }: Required<
    Pick<Props, "properties" | "apartments" | "tenants" | "allCosts" | "allAptCosts" | "allRentPayments" | "garages" | "garagePayments" | "taxConfigs">
  > & Pick<Props, "expenseTypes" | "allMandatoryExpenseConfigs">,
  year: number,
  lang: string
): TasksResult {
  const expenseTypesList = expenseTypes ?? [];
  const mandatoryConfigs = allMandatoryExpenseConfigs ?? [];
  const expenseTypeByKey = new Map(expenseTypesList.map((et: any) => [et.key, et]));
  const tasks: Task[] = [];
  let totalChecks = 0, passedChecks = 0;

  // Payments can only be expected for months that have already fully elapsed.
  // For the current year that means Jan..(current month - 1); for past years the
  // whole year. In January of the current year nothing is due yet (maxMonth 0).
  const now = new Date();
  const maxPaidMonth = year === now.getFullYear() ? now.getMonth() : 12;

  function check(passing: boolean, task: Task) {
    totalChecks++;
    if (passing) passedChecks++;
    else tasks.push(task);
  }

  const yearStart = new Date(year, 0, 1);
  const yearEnd   = new Date(year, 11, 31);

  // An apartment counts as rented for the year when at least one tenancy
  // overlaps it.
  const activeTenantsFor = (aptId: string) => tenants.filter(t => {
    if (String(t["apartment-id"]) !== aptId) return false;
    const s = t["start-date"] ? new Date(t["start-date"] + "T00:00:00") : null;
    const e = t["end-date"]   ? new Date(t["end-date"]   + "T00:00:00") : null;
    return (!s || s <= yearEnd) && (!e || e >= yearStart);
  });

  for (const property of properties) {
    const propId   = String(property.id);
    const propName = property.name || propId;

    const propertyApts = apartments.filter(a => String(a["property-id"]) === propId);

    // Onboarding nudge: a property with zero apartments can't be rented at
    // all yet, so this takes priority over every other check for it.
    check(propertyApts.length > 0, {
      id: `nk-${propId}-apartment`, category: "nebenkosten", type: "missing-apartment",
      propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 3,
    });

    // A Nebenkostenabrechnung only exists where something is actually let. If
    // every unit is vacant for this year there is nothing to bill, so the
    // property-level billing checks are suppressed — they reappear as soon as a
    // unit is occupied again.
    const propertyRented = propertyApts.some(a => activeTenantsFor(String(a.id)).length > 0);

    // Steuer checks
    check(!!property["acquisition-date"],      { id: `steuer-${propId}-acquisition-date`, category: "steuer", type: "missing-acquisition-date", propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 20 });
    check(property["land-value"] != null,      { id: `steuer-${propId}-land-value`,        category: "steuer", type: "missing-land-value",        propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 21 });
    check(property["building-value"] != null,  { id: `steuer-${propId}-building-value`,    category: "steuer", type: "missing-building-value",     propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 22 });
    check(property["ownership-share"] != null, { id: `steuer-${propId}-ownership-share`,   category: "steuer", type: "missing-ownership-share",    propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 23 });
    check(property["year-built"] != null,      { id: `steuer-${propId}-year-built`,         category: "steuer", type: "missing-year-built",         propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 24 });
    check(!!property.usage,                    { id: `steuer-${propId}-usage`,              category: "steuer", type: "missing-usage",              propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 25 });

    const taxConfig = taxConfigs.find(c => String(c["property-id"]) === propId);
    check(!!(taxConfig && taxConfig["building-value"] != null), { id: `steuer-${propId}-afa-config`, category: "steuer", type: "missing-afa-config", propertyId: propId, propertyName: propName, navigateTo: "tax", priority: 26 });

    // Still needed below to pick the apartment cost-allocation task type, even
    // when the billing checks themselves are suppressed.
    const hasPropertyCosts = allCosts.some(c => !isRefund(c) && String(c["property-id"]) === propId && Number(c.year) === year);

    // Property-level billing checks — only meaningful with at least one let unit
    if (propertyRented) {
      check(!!property.iban, { id: `nk-${propId}-iban`, category: "nebenkosten", type: "missing-iban", propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 10 });
      check(hasPropertyCosts, { id: `nk-${propId}-costs-${year}`, category: "nebenkosten", type: "missing-property-costs", propertyId: propId, propertyName: propName, navigateTo: "properties", priority: 13 });
    }

    // Mandatory-expense completeness — applies regardless of occupancy (e.g.
    // property tax/insurance are owed whether or not a unit is let).
    const mandatoryKeysForProperty = mandatoryConfigs
      .filter((c: any) => String(c["property-id"]) === propId)
      .map((c: any) => c["expense-type-key"]);
    for (const key of mandatoryKeysForProperty) {
      const hasValue = allCosts.some(c => !isRefund(c) && String(c["property-id"]) === propId && Number(c.year) === year && c.line === key);
      const et = expenseTypeByKey.get(key);
      check(hasValue, {
        id: `nk-${propId}-mandatory-${key}-${year}`,
        category: "nebenkosten", type: "missing-mandatory-expense",
        propertyId: propId, propertyName: propName,
        costLineName: et ? etName(et, lang) : key,
        navigateTo: "properties", priority: 12,
      });
    }

    // Per-apartment checks
    for (const apt of propertyApts) {
      const aptId   = String(apt.id);
      const aptCode = apt.code || aptId;

      // Fundamental data — all apartments
      check(apt.wohnflaeche != null, {
        id: `nk-${aptId}-wohnflaeche`, category: "nebenkosten", type: "missing-wohnflaeche",
        propertyId: propId, propertyName: propName, aptCode, aptId, aptTab: "info",
        navigateTo: "apartments", priority: 7,
      });

      const aptTenants = activeTenantsFor(aptId);

      check(aptTenants.length > 0 || !!apt.leerstand, {
        id: `nk-${aptId}-tenant-${year}`, category: "nebenkosten", type: "missing-tenant",
        propertyId: propId, propertyName: propName, aptCode, aptId, aptTab: "tenants",
        navigateTo: "apartments", priority: 8,
      });

      if (!aptTenants.length) continue;

      // Steuer: comparable (ortsübliche) rent for the §21(2) 66% check — only
      // meaningful for rented units, which is why it sits after the tenant gate.
      // This is the LOCAL COMPARABLE rent (Mietspiegel), NOT the tenant's rent:
      // §21(2) compares the tenant's actual Kaltmiete *against* it, so deriving
      // one from the other would pin the ratio at 100% and disable the check.
      const aptActualKalt = aptTenants.reduce(
        (s, t) => s + (t.kaltmiete != null ? parseFloat(String(t.kaltmiete)) || 0 : 0), 0);
      check(apt["market-rent"] != null && apt["market-rent"] !== "", {
        id: `steuer-${aptId}-market-rent`, category: "steuer", type: "missing-market-rent",
        propertyId: propId, propertyName: propName, aptCode, aptId, aptTab: "info",
        actualKaltmiete: aptActualKalt > 0 ? aptActualKalt : undefined,
        navigateTo: "apartments", priority: 27,
      });

      // Rent payments — only for months that have already elapsed
      const activeMonths = new Set<number>();
      for (const t of aptTenants) {
        for (const m of tenantActiveMonths(t, year)) {
          if (m <= maxPaidMonth) activeMonths.add(m);
        }
      }
      const paidMonths = recordedRentMonths(allRentPayments, year, aptId);
      const missingMonths = [...activeMonths].filter(m => !paidMonths.has(m)).sort((a, b) => a - b);
      if (activeMonths.size > 0) {
        check(missingMonths.length === 0, {
          id: `nk-${aptId}-rent-${year}`, category: "nebenkosten", type: "missing-rent-payments",
          propertyId: propId, propertyName: propName, aptCode, aptId, aptTab: "rent",
          navigateTo: "apartments", priority: 11, missingMonths,
        });
      }

      // Cost allocation — modal when property costs exist, navigate otherwise
      const aptCostType = hasPropertyCosts ? "missing-apt-allocation" : "missing-apt-costs";
      const allCostsCovered = hasPropertyCosts
        ? (() => {
            const propLines = allCosts
              .filter(c => !isRefund(c) && String(c["property-id"]) === propId && Number(c.year) === year)
              .map(c => String(c.line));
            const aptLines = new Set(
              allAptCosts
                .filter(c => String(c["apartment-id"]) === aptId && Number(c.year) === year)
                .map(c => String(c.line))
            );
            return propLines.every(l => aptLines.has(l));
          })()
        : allAptCosts.some(c => String(c["apartment-id"]) === aptId && Number(c.year) === year);
      check(allCostsCovered, {
        id: `nk-${aptId}-aptcosts-${year}`, category: "nebenkosten", type: aptCostType,
        propertyId: propId, propertyName: propName, aptCode, aptId, aptTab: "costs",
        navigateTo: "apartments", priority: 12,
      });
    }

    // Garage rent payments — for rented garages with a monthly rent, every
    // elapsed month of the year needs a recorded payment.
    for (const garage of garages.filter(g => String(g["property-id"]) === propId)) {
      const garageId   = String(garage.id);
      const garageCode = garage.code || garageId;
      const rent       = garage["monthly-rent"] != null ? parseFloat(String(garage["monthly-rent"])) : 0;
      const rented     = !!garage["tenant-id"] || !!garage.occupied;
      if (!rented || !(rent > 0) || maxPaidMonth < 1) continue;

      const paid = new Set<number>(
        garagePayments
          .filter(p => String(p["garage-id"]) === garageId && Number(p.year) === year)
          .map(p => Number(p.month))
      );
      const missing: number[] = [];
      for (let m = 1; m <= maxPaidMonth; m++) if (!paid.has(m)) missing.push(m);

      check(missing.length === 0, {
        id: `nk-${garageId}-garage-rent-${year}`, category: "nebenkosten", type: "missing-garage-payments",
        propertyId: propId, propertyName: propName,
        garageId, garageCode, garageRent: rent,
        navigateTo: "apartments", priority: 11, missingMonths: missing,
      });
    }
  }

  // Per-tenant completeness checks
  for (const tenant of tenants) {
    const tenantId   = String(tenant.id);
    const tenantName = [tenant["first-name"], tenant["last-name"]].filter(Boolean).join(" ") || tenantId;
    const s = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : null;
    const e = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : null;
    if (s && s > yearEnd)   continue;
    if (e && e < yearStart) continue;

    const aptId   = tenant["apartment-id"] != null ? String(tenant["apartment-id"]) : undefined;
    const apt     = aptId ? apartments.find(a => String(a.id) === aptId) : undefined;
    const aptCode = apt?.code ?? aptId ?? "";
    const propId  = apt ? String(apt["property-id"]) : "";
    const propName = properties.find(p => String(p.id) === propId)?.name ?? propId;
    const base    = { category: "nebenkosten" as TaskCategory, propertyId: propId, propertyName: propName, aptCode, aptId, tenantId, tenantName, navigateTo: "apartments" as const };

    check(!!tenant["start-date"], {
      ...base, id: `t-${tenantId}-startdate`, type: "missing-tenant-startdate", aptTab: "tenants", priority: 5,
    });
    check(
      (tenant.kaltmiete != null && tenant.kaltmiete !== "") &&
      (tenant["nebenkosten-warm"] != null && tenant["nebenkosten-warm"] !== ""),
      { ...base, id: `t-${tenantId}-miete`, type: "missing-tenant-miete", aptTab: "tenants", priority: 6 }
    );
    check(tenant["residents-count"] != null && tenant["residents-count"] !== "", {
      ...base, id: `t-${tenantId}-personenzahl`, type: "missing-tenant-personenzahl", aptTab: "tenants", priority: 6,
    });
  }

  return { tasks: tasks.sort((a, b) => a.priority - b.priority), totalChecks, passedChecks };
}

// ── Modals ────────────────────────────────────────────────────────────────────

function IbanModal({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (data: Record<string, any>) => void }) {
  const [iban, setIban]                             = useState("");
  const [bankName, setBankName]                     = useState("");
  const [landlordName, setLandlordName]             = useState("");
  const [landlordStreet, setLandlordStreet]         = useState("");
  const [landlordPostalCity, setLandlordPostalCity] = useState("");
  const valid = iban.trim().length >= 15;
  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>IBAN eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName}</p>
      </DialogHeader>
      <div className="space-y-3 py-2">
        <div className="space-y-1">
          <Label className="text-xs">IBAN *</Label>
          <Input value={iban} onChange={e => setIban(e.target.value)} placeholder="DE89 3704 0044 …" className="font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Bankname</Label>
          <Input value={bankName} onChange={e => setBankName(e.target.value)} placeholder="Deutsche Bank" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Vermieter Name</Label>
          <Input value={landlordName} onChange={e => setLandlordName(e.target.value)} placeholder="Max Mustermann" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Straße (Vermieter)</Label>
          <Input value={landlordStreet} onChange={e => setLandlordStreet(e.target.value)} placeholder="Musterstraße 12" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">PLZ + Ort (Vermieter)</Label>
          <Input value={landlordPostalCity} onChange={e => setLandlordPostalCity(e.target.value)} placeholder="12345 Berlin" />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!valid} onClick={() => { onSave({ iban: iban.replace(/\s/g, ""), bankName, landlordName, landlordStreet, landlordPostalCity }); onClose(); }}>Speichern</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function CostRow({ et, inputs, setInputs, existing, isEditing, onStartEdit, onCancelEdit, onCommitEdit }: {
  et: any;
  inputs: Record<string, string>;
  setInputs: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  existing?: any;
  isEditing?: boolean;
  onStartEdit?: () => void;
  onCancelEdit?: () => void;
  onCommitEdit?: () => void;
}) {
  const { i18n } = useTranslation();
  // A line that's already saved for this property/year is shown read-only
  // by default — the value only becomes editable after an explicit click,
  // so a dialog reopened for a second missing line never looks like it's
  // asking you to re-enter costs you already set.
  if (existing && !isEditing) {
    return (
      <div className="flex items-center gap-3">
        <span className="text-sm flex-1 truncate">{etName(et, i18n.language)}</span>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-sm tabular-nums w-24 text-right">
            {Number(existing.value).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
          </span>
          <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={onStartEdit}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm flex-1 truncate">{etName(et, i18n.language)}</span>
      <div className="flex items-center gap-1 shrink-0">
        <Input
          type="number"
          min="0"
          step="0.01"
          autoFocus={isEditing}
          className="h-7 w-28 text-sm text-right"
          placeholder="0,00"
          value={inputs[et.key] ?? ""}
          onChange={e => setInputs(prev => ({ ...prev, [et.key]: e.target.value }))}
          onKeyDown={existing ? (e => { if (e.key === "Enter") onCommitEdit?.(); if (e.key === "Escape") onCancelEdit?.(); }) : undefined}
        />
        <span className="text-xs text-muted-foreground w-3">€</span>
        {existing && (
          <>
            <Button size="sm" className="h-7 px-2 text-xs" onClick={onCommitEdit}>Speichern</Button>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onCancelEdit}>Abbrechen</Button>
          </>
        )}
      </div>
    </div>
  );
}

function PropertyCostsModal({ task, targetYear, expenseTypes, allCosts, allMandatoryExpenseConfigs, onClose, onSave, onUpdateCost }: {
  task: Task;
  targetYear: number;
  expenseTypes: any[];
  allCosts: any[];
  allMandatoryExpenseConfigs: any[];
  onClose: () => void;
  onSave: (costs: Array<{ line: string; name: string; value: number }>) => void;
  onUpdateCost?: (data: { id: string; value: number }) => void;
}) {
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [reusedKeys, setReusedKeys] = useState<Set<string>>(new Set());
  const [editingKeys, setEditingKeys] = useState<Set<string>>(new Set());

  // Only the cost lines this property actually requires — not every cost
  // category configured org-wide (see mandatory-expense-config / Settings2
  // toggle on PropertyNebenkostenPanel, the per-property "configure
  // mandatory" picker this task's checklist item is driven from).
  const mandatoryKeysForProperty = useMemo(
    () => new Set(
      allMandatoryExpenseConfigs
        .filter(c => String(c["property-id"]) === task.propertyId)
        .map(c => c["expense-type-key"])
    ),
    [allMandatoryExpenseConfigs, task.propertyId]
  );
  const mandatoryExpenseTypes = useMemo(
    () => expenseTypes.filter(et => mandatoryKeysForProperty.has(et.key)),
    [expenseTypes, mandatoryKeysForProperty]
  );

  const yearCosts = useMemo(
    () => allCosts.filter(c => !isRefund(c) && String(c["property-id"]) === task.propertyId && Number(c.year) === targetYear),
    [allCosts, task.propertyId, targetYear]
  );
  const entryFor = (key: string) => yearCosts.find(c => c.line === key) ?? null;

  const prevYearCosts = useMemo(
    () => allCosts.filter(c => String(c["property-id"]) === task.propertyId && Number(c.year) === targetYear - 1),
    [allCosts, task.propertyId, targetYear]
  );

  const applyPrevYear = () => {
    const next: Record<string, string> = { ...inputs };
    const keys = new Set<string>();
    for (const c of prevYearCosts) {
      if (entryFor(c.line)) continue; // already set for this year — never overwrite a saved value
      const v = typeof c.value === "number" ? c.value : parseFloat(c.value);
      if (!isNaN(v) && v > 0) { next[c.line] = String(v); keys.add(c.line); }
    }
    setInputs(next);
    setReusedKeys(keys);
  };

  const prevYearTypes = reusedKeys.size > 0 ? mandatoryExpenseTypes.filter(et => reusedKeys.has(et.key)) : [];
  const otherTypes    = reusedKeys.size > 0 ? mandatoryExpenseTypes.filter(et => !reusedKeys.has(et.key)) : mandatoryExpenseTypes;

  // Already-saved lines are updated immediately via their own inline
  // save/cancel (see CostRow) — the batch "Speichern" button below only
  // ever creates lines that don't have a value yet.
  const filled = mandatoryExpenseTypes.filter(et => {
    if (entryFor(et.key)) return false;
    const v = inputs[et.key];
    return v && v.trim() !== "" && !isNaN(parseFloat(v.replace(",", "."))) && parseFloat(v.replace(",", ".")) > 0;
  });

  const startEdit = (key: string, existingValue: number) => {
    setInputs(prev => ({ ...prev, [key]: String(existingValue) }));
    setEditingKeys(prev => new Set(prev).add(key));
  };
  const cancelEdit = (key: string) => {
    setInputs(prev => { const n = { ...prev }; delete n[key]; return n; });
    setEditingKeys(prev => { const n = new Set(prev); n.delete(key); return n; });
  };
  const commitEdit = (key: string, existingId: string) => {
    const raw = inputs[key];
    const v = raw != null ? parseFloat(raw.replace(",", ".")) : NaN;
    if (isNaN(v) || v < 0) return;
    onUpdateCost?.({ id: existingId, value: v });
    cancelEdit(key);
  };

  const renderRow = (et: any) => {
    const existing = entryFor(et.key);
    return (
      <CostRow
        key={et.key}
        et={et}
        inputs={inputs}
        setInputs={setInputs}
        existing={existing}
        isEditing={editingKeys.has(et.key)}
        onStartEdit={existing ? () => startEdit(et.key, Number(existing.value)) : undefined}
        onCancelEdit={() => cancelEdit(et.key)}
        onCommitEdit={existing ? () => commitEdit(et.key, String(existing.id)) : undefined}
      />
    );
  };

  return (
    <DialogContent className="max-w-md flex flex-col max-h-[90vh]">
      <DialogHeader className="shrink-0">
        <DialogTitle>Kosten hinzufügen</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {targetYear}</p>
      </DialogHeader>

      {prevYearCosts.length > 0 && reusedKeys.size === 0 && (
        <div className="shrink-0 flex items-center justify-between rounded-md border bg-muted/50 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Vorjahr ({targetYear - 1}) übernehmen?</span>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={applyPrevYear}>
            Übernehmen
          </Button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto pr-1 py-1 space-y-1 min-h-0">
        {mandatoryExpenseTypes.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">Keine Pflicht-Kostenarten für dieses Objekt konfiguriert.</p>
        )}

        {prevYearTypes.length > 0 && (
          <>
            <div className="flex items-center gap-2 py-1">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Vorjahr {targetYear - 1}</span>
              <div className="flex-1 border-t" />
              <Button variant="ghost" size="sm" className="h-5 px-1 text-xs text-muted-foreground" onClick={() => setReusedKeys(new Set())}>
                Zurücksetzen
              </Button>
            </div>
            {prevYearTypes.map(renderRow)}

            {otherTypes.length > 0 && (
              <div className="flex items-center gap-2 pt-2 pb-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Weitere Positionen</span>
                <div className="flex-1 border-t" />
              </div>
            )}
          </>
        )}

        {otherTypes.map(renderRow)}
      </div>

      <DialogFooter className="shrink-0 pt-2 border-t">
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button
          disabled={filled.length === 0}
          onClick={() => {
            const costs = filled.map(et => ({
              line: et.key,
              name: etName(et),
              value: parseFloat(inputs[et.key].replace(",", ".")),
            }));
            onSave(costs);
            onClose();
          }}
        >
          Speichern ({filled.length} {filled.length === 1 ? "Position" : "Positionen"})
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

type AllocationLine = {
  line: string;
  name: string;
  label: string;
  total: number;
  verteiler: number | null;
  schluessel: string;
  defaultAnteil: number | null;
  missingReq: string | null;
  manual: boolean;
};

function AptAllocationModal({ task, targetYear, allCosts, allAptCosts, properties, apartments, tenants, personsChanges, expenseTypes, onClose, onSave }: {
  task: Task;
  targetYear: number;
  allCosts: any[];
  allAptCosts: any[];
  properties: any[];
  apartments: any[];
  tenants: any[];
  personsChanges: any[];
  expenseTypes: any[];
  onClose: () => void;
  onSave: (items: Array<{ line: string; name: string; value: number; verteiler?: number; anteil?: number; schluessel?: string }>) => void;
}) {
  const { i18n } = useTranslation();
  const savedAptLines = new Set(
    allAptCosts
      .filter(c => String(c["apartment-id"]) === task.aptId && Number(c.year) === targetYear)
      .map(c => String(c.line))
  );
  const costsOfProperty = allCosts.filter(c => String(c["property-id"]) === task.propertyId);
  const propertyCosts = countedCosts(costsOfProperty)
    .filter(c => Number(c.year) === targetYear)
    .filter(c => !savedAptLines.has(String(c.line)));
  const property  = properties.find(p => String(p.id) === task.propertyId);
  const apt       = apartments.find(a => String(a.id) === task.aptId);
  const propApts  = apartments.filter(a => String(a["property-id"]) === task.propertyId);

  const aptWohnflaeche  = apt?.wohnflaeche != null ? parseFloat(String(apt.wohnflaeche)) : null;
  const propWohnflaeche = property?.["living-area-m2"] != null
    ? parseFloat(String(property["living-area-m2"]))
    : propApts.filter(a => a.wohnflaeche != null).reduce((s, a) => s + parseFloat(String(a.wohnflaeche)), 0) || null;

  const personDays    = propertyPersonDays({ apartments, tenants, personsChanges }, task.propertyId, targetYear);
  const aptPersonDays = personDays.apartments.find(a => a.id === task.aptId)?.personDays || null;

  const lines: AllocationLine[] = useMemo(() => propertyCosts.map(c => {
    const et     = expenseTypes.find(e => e.key === c.line);
    const method = lineMethodFor(costsOfProperty, c.line, targetYear, et?.["distribution-method"]);
    const total  = typeof c.value === "number" ? c.value : parseFloat(String(c.value));
    // `name` is saved with the cost, so it stays German; `label` is only shown.
    const name   = et ? etName(et) : (c.name || c.line);
    const label  = et ? etName(et, i18n.language) : name;

    switch (method) {
      case "living-area":
        return {
          line: c.line, name, label, total,
          verteiler: propWohnflaeche, schluessel: "Wohnfläche",
          defaultAnteil: aptWohnflaeche,
          missingReq: !aptWohnflaeche ? "Wohnfläche (m²)" : !propWohnflaeche ? "Gesamt-Wohnfläche" : null,
          manual: false,
        };
      case "person":
        return {
          line: c.line, name, label, total,
          verteiler: personDays.total || null, schluessel: "Anzahl Personen",
          defaultAnteil: aptPersonDays,
          missingReq: !aptPersonDays ? "Anzahl Personen" : null,
          manual: false,
        };
      case "units":
        return {
          line: c.line, name, label, total,
          verteiler: propApts.length, schluessel: "Wohneinheiten",
          defaultAnteil: 1,
          missingReq: null, manual: false,
        };
      default:
        return {
          line: c.line, name, label, total,
          verteiler: null, schluessel: "Manuell",
          defaultAnteil: null, missingReq: null, manual: true,
        };
    }
  }), [propertyCosts, aptWohnflaeche, propWohnflaeche, aptPersonDays, personDays.total, propApts.length, i18n.language]);

  const [anteilInputs, setAnteilInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map(l => [l.line, l.defaultAnteil != null ? String(l.defaultAnteil) : ""]))
  );

  const getBetrag = (l: AllocationLine): number | null => {
    if (l.missingReq) return null;
    const v = parseFloat(anteilInputs[l.line]);
    if (isNaN(v) || v < 0) return null;
    if (l.manual || !l.verteiler) return v;
    return Math.min(l.total * v / l.verteiler, l.total);
  };

  const fmtEur = (v: number) => "€ " + v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const missingLines  = lines.filter(l => l.missingReq);
  const readyLines    = lines.filter(l => !l.missingReq && getBetrag(l) != null);
  const canSave       = missingLines.length === 0 && readyLines.length > 0;
  const grandTotal    = lines.reduce((s, l) => { const b = getBetrag(l); return s + (b ?? 0); }, 0);

  if (propertyCosts.length === 0) {
    return (
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Kostenumlage</DialogTitle>
          <p className="text-sm text-muted-foreground">{task.propertyName} · {task.aptCode}</p>
        </DialogHeader>
        <p className="py-3 text-sm text-muted-foreground">Keine Eigentumskosten für {targetYear} gefunden. Bitte zuerst Kosten beim Objekt hinzufügen.</p>
        <DialogFooter><Button variant="outline" onClick={onClose}>Schließen</Button></DialogFooter>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="max-w-3xl flex flex-col max-h-[90vh]">
      <DialogHeader className="shrink-0">
        <DialogTitle>Kostenumlage eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {task.aptCode} · {targetYear}</p>
      </DialogHeader>

      <div className="flex-1 overflow-auto min-h-0">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b">
              <th className="text-left text-xs font-medium text-muted-foreground pb-2 pr-3">Kostenart</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 px-2">Gesamtkosten</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 px-2">Verteiler</th>
              <th className="text-left text-xs font-medium text-muted-foreground pb-2 px-2">Schlüssel</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 px-2">Anteil</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 pl-3">Betrag</th>
              <th className="w-4 pb-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map(l => {
              const betrag  = getBetrag(l);
              const missing = !!l.missingReq;
              return (
                <tr key={l.line} className={cn("border-b last:border-b-0", missing && "opacity-50")}>
                  <td className="py-2.5 pr-3 font-medium">{l.label}</td>
                  <td className="py-2.5 px-2 text-right text-muted-foreground tabular-nums">
                    {fmtEur(l.total)}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums">
                    {l.verteiler != null ? l.verteiler : "—"}
                  </td>
                  <td className="py-2.5 px-2 text-muted-foreground text-xs max-w-[90px] truncate">
                    {l.schluessel}
                  </td>
                  <td className="py-2.5 px-2">
                    {missing ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <Input
                        type="number"
                        min="0"
                        max={!l.manual && l.verteiler != null ? l.verteiler : undefined}
                        step="0.01"
                        className="h-7 w-20 text-right text-sm ml-auto block"
                        value={anteilInputs[l.line] ?? ""}
                        onChange={e => setAnteilInputs(prev => ({ ...prev, [l.line]: e.target.value }))}
                      />
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-medium tabular-nums">
                    {betrag != null ? fmtEur(betrag) : "—"}
                  </td>
                  <td className="py-2.5 pl-1 text-muted-foreground/40 text-xs">
                    {betrag != null && !missing ? "✓" : ""}
                  </td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={5} className="pt-3 text-sm font-medium text-muted-foreground">Gesamt</td>
              <td className="pt-3 pl-3 text-right font-semibold tabular-nums">{fmtEur(grandTotal)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      {missingLines.length > 0 && (
        <div className="shrink-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 mt-2">
          <p className="font-medium text-xs mb-1">Fehlende Voraussetzungen — bitte zuerst ergänzen:</p>
          <ul className="list-disc list-inside space-y-0.5 text-xs">
            {missingLines.map(l => (
              <li key={l.line}><span className="font-medium">{l.label}:</span> {l.missingReq} fehlt</li>
            ))}
          </ul>
        </div>
      )}

      <DialogFooter className="shrink-0 pt-2 border-t mt-2">
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!canSave} onClick={() => {
          const items = readyLines.map(l => ({
            line: l.line,
            name: l.name,
            value: getBetrag(l)!,
            ...(l.verteiler != null && !l.manual ? { verteiler: l.verteiler } : {}),
            ...(!l.manual && anteilInputs[l.line] ? { anteil: parseFloat(anteilInputs[l.line]) } : {}),
            ...(l.schluessel && !l.manual ? { schluessel: l.schluessel } : {}),
          }));
          onSave(items);
          onClose();
        }}>
          Speichern ({readyLines.length} {readyLines.length === 1 ? "Position" : "Positionen"})
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

const TENANT_FIELD_CONFIG: Record<string, { label: string; inputType: "date" | "number"; unit?: string; dataKey: string }> = {
  "missing-tenant-startdate":    { label: "Startdatum",           inputType: "date",   dataKey: "startDate" },
  "missing-tenant-personenzahl": { label: "Personen im Haushalt", inputType: "number", dataKey: "residentsCount" },
};

function TenantFieldModal({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (tenantId: string, data: Record<string, any>) => void }) {
  const cfg = TENANT_FIELD_CONFIG[task.type];
  const [value, setValue] = useState("");
  if (!cfg) return null;

  const isValid = value.trim() !== "" && (cfg.inputType !== "number" || (!isNaN(parseFloat(value)) && parseFloat(value) >= 0));

  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>{cfg.label} eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {task.tenantName} · {task.propertyName} · {task.aptCode}
        </p>
      </DialogHeader>
      <div className="py-2 space-y-1">
        <Label className="text-xs">{cfg.label} *</Label>
        <div className="flex items-center gap-2">
          <Input
            type={cfg.inputType}
            min={cfg.inputType === "number" ? "0" : undefined}
            step={cfg.inputType === "number" ? (cfg.dataKey === "residentsCount" ? "1" : "0.01") : undefined}
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder={cfg.inputType === "date" ? "JJJJ-MM-TT" : ""}
            className="flex-1"
          />
          {cfg.unit && <span className="text-sm text-muted-foreground shrink-0">{cfg.unit}</span>}
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!isValid} onClick={() => {
          const parsed = cfg.inputType === "number" ? parseFloat(value) : value;
          onSave(task.tenantId!, { [cfg.dataKey]: parsed });
          onClose();
        }}>Speichern</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function TenantMieteModal({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (tenantId: string, data: Record<string, any>) => void }) {
  const [kaltmiete, setKaltmiete]         = useState("");
  const [nebenkostenWarm, setNebenkostenWarm] = useState("");
  const kv = parseFloat(kaltmiete.replace(",", "."));
  const nv = parseFloat(nebenkostenWarm.replace(",", "."));
  const valid = !isNaN(kv) && kv >= 0 && !isNaN(nv) && nv >= 0 && (kaltmiete.trim() !== "" || nebenkostenWarm.trim() !== "");

  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>Mietangaben eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {task.tenantName} · {task.propertyName} · {task.aptCode}
        </p>
      </DialogHeader>
      <div className="py-2 space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">Kaltmiete *</Label>
          <div className="flex items-center gap-2">
            <Input type="number" min="0" step="0.01" className="flex-1" placeholder="0,00"
              value={kaltmiete} onChange={e => setKaltmiete(e.target.value)} />
            <span className="text-sm text-muted-foreground shrink-0">€</span>
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Nebenkosten warm *</Label>
          <div className="flex items-center gap-2">
            <Input type="number" min="0" step="0.01" className="flex-1" placeholder="0,00"
              value={nebenkostenWarm} onChange={e => setNebenkostenWarm(e.target.value)} />
            <span className="text-sm text-muted-foreground shrink-0">€</span>
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!valid} onClick={() => {
          const data: Record<string, any> = {};
          if (kaltmiete.trim() !== "" && !isNaN(kv)) data.kaltmiete = kv;
          if (nebenkostenWarm.trim() !== "" && !isNaN(nv)) data.nebenkostenWarm = nv;
          onSave(task.tenantId!, data);
          onClose();
        }}>Speichern</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function WohnflaecheModal({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (aptId: string, data: Record<string, any>) => void }) {
  const [value, setValue] = useState("");
  const num = parseFloat(value.replace(",", "."));
  const valid = value.trim() !== "" && !isNaN(num) && num > 0;
  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>Wohnfläche eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {task.aptCode}</p>
      </DialogHeader>
      <div className="py-2 space-y-1">
        <Label className="text-xs">Wohnfläche *</Label>
        <div className="flex items-center gap-2">
          <Input type="number" min="1" step="0.1" value={value} onChange={e => setValue(e.target.value)} placeholder="z.B. 65,5" className="flex-1" />
          <span className="text-sm text-muted-foreground shrink-0">m²</span>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!valid} onClick={() => { onSave(task.aptId!, { wohnflaeche: num }); onClose(); }}>Speichern</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function MarketRentModal({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (aptId: string, data: Record<string, any>) => void }) {
  const [value, setValue] = useState("");
  const num = parseFloat(value.replace(",", "."));
  const valid = value.trim() !== "" && !isNaN(num) && num > 0;

  const actual = task.actualKaltmiete;
  const fmtEur = (v: number) => "€ " + v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Live §21(2) preview: actual rent as a share of the comparable rent.
  const ratio = valid && actual != null && actual > 0 ? actual / num : null;
  const pct = ratio != null ? Math.round(ratio * 1000) / 10 : null;

  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>Ortsübliche Vergleichsmiete eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {task.aptCode}</p>
      </DialogHeader>

      <div className="py-2 space-y-3">
        {actual != null && (
          <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Kaltmiete Ihres Mieters</span>
              <span className="font-medium tabular-nums">{fmtEur(actual)} / Mon.</span>
            </div>
            <p className="text-muted-foreground mt-1">Nur zum Vergleich — nicht hier eintragen.</p>
          </div>
        )}

        <div className="space-y-1">
          <Label className="text-xs">Ortsübliche Vergleichsmiete (kalt) *</Label>
          <div className="flex items-center gap-2">
            <Input type="number" min="1" step="0.01" value={value} onChange={e => setValue(e.target.value)} placeholder="z.B. 850,00" className="flex-1" autoFocus />
            <span className="text-sm text-muted-foreground shrink-0">€ / Mon.</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Die <span className="font-medium">ortsübliche</span> Kaltmiete für eine vergleichbare Wohnung
            (z. B. laut Mietspiegel) — <span className="font-medium">nicht</span> die Miete Ihres Mieters.
            Grundlage der 66-%-Prüfung nach §21 Abs. 2 EStG.
          </p>
        </div>

        {pct != null && (
          <div className={`rounded-md border px-3 py-2 text-xs ${
            pct < 50 ? "border-red-200 bg-red-50 text-red-700"
            : pct < 66 ? "border-amber-200 bg-amber-50 text-amber-700"
            : "border-green-200 bg-green-50 text-green-700"
          }`}>
            Ihre Miete beträgt <span className="font-semibold">{pct} %</span> der ortsüblichen Miete.
            {pct < 50 && " Unter 50 %: Werbungskosten nur anteilig abziehbar."}
            {pct >= 50 && pct < 66 && " 50–66 %: voller Abzug nur bei positiver Totalüberschussprognose."}
            {pct >= 66 && " Ab 66 %: Werbungskosten voll abziehbar."}
          </div>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!valid} onClick={() => { onSave(task.aptId!, { marketRent: num }); onClose(); }}>Speichern</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function TenantModal({ task, onClose, onNavigate, onDeclareVacant }: {
  task: Task; onClose: () => void; onNavigate: () => void; onDeclareVacant: (aptId: string) => void;
}) {
  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>Kein Mieter eingetragen</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {task.aptCode}</p>
      </DialogHeader>
      <p className="py-2 text-sm text-muted-foreground">
        Diese Wohnung hat keinen Mieter für diesen Zeitraum. Bitte fügen Sie einen Mieter hinzu oder bestätigen Sie den Leerstand.
      </p>
      <DialogFooter className="flex-col gap-2 sm:flex-col">
        <Button className="w-full" onClick={() => { onNavigate(); onClose(); }}>
          Mieter hinzufügen <ChevronRight className="ml-1 h-3.5 w-3.5" />
        </Button>
        <Button variant="outline" className="w-full" onClick={() => { onDeclareVacant(task.aptId!); onClose(); }}>
          Wohnung ist leer (Leerstand bestätigen)
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function ApartmentNeededModal({ task, onClose, onNavigate }: {
  task: Task; onClose: () => void; onNavigate: () => void;
}) {
  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>Keine Wohnung vorhanden</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName}</p>
      </DialogHeader>
      <p className="py-2 text-sm text-muted-foreground">
        Diese Immobilie hat noch keine Wohnung. Legen Sie die erste Wohnung an, um anschließend Mieter und Mietzahlungen erfassen zu können.
      </p>
      <DialogFooter>
        <Button className="w-full" onClick={() => { onNavigate(); onClose(); }}>
          Wohnung hinzufügen <ChevronRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

const MONTH_FULL = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];

function RentPaymentsModal({ task, year, tenants, allRentPayments, onClose, onSave, onSaveAll, onMarkNotPaid, onUpdate, onDelete }: {
  task: Task;
  year: number;
  tenants: any[];
  allRentPayments: any[];
  onClose: () => void;
  onSave: (month: number, kalt: number, nk: number) => void;
  onSaveAll?: (payments: { month: number; kalt: number; nk: number }[]) => void;
  onMarkNotPaid?: (month: number) => void;
  onUpdate?: (data: { id: string; value: number; kaltmiete: number; nebenkostenWarm: number }) => void;
  onDelete?: (id: string) => void;
}) {
  const now = new Date();
  // Same cutoff the pending-task check itself uses (see computeTasks's
  // maxPaidMonth): only months that have already elapsed.
  const maxElapsedMonth = year === now.getFullYear() ? now.getMonth() : 12;

  const aptTenants = useMemo(
    () => tenants.filter(t => String(t["apartment-id"]) === task.aptId),
    [tenants, task.aptId]
  );

  // Every month the apartment had an active tenant, up to the last elapsed
  // month — not just the still-missing ones — so already-recorded months
  // show up here too, read-only, instead of being silently left out.
  const months = useMemo(() => {
    const s = new Set<number>();
    for (const t of aptTenants) {
      for (const m of tenantActiveMonths(t, year)) {
        if (m <= maxElapsedMonth) s.add(m);
      }
    }
    return Array.from(s).sort((a, b) => a - b);
  }, [aptTenants, year, maxElapsedMonth]);

  const paymentsOf = (m: number) => paymentsInMonth(allRentPayments, year, m, task.aptId).filter(isRentPayment);

  const emptyMonths = useMemo(() => months.filter(m => paymentsOf(m).length === 0), [months, allRentPayments]);

  const activeTenant = useMemo(() => {
    const yearStart = new Date(year, 0, 1);
    const yearEnd   = new Date(year, 11, 31);
    return tenants.find(t => {
      if (String(t["apartment-id"]) !== task.aptId) return false;
      const s = t["start-date"] ? new Date(t["start-date"] + "T00:00:00") : null;
      const e = t["end-date"]   ? new Date(t["end-date"]   + "T00:00:00") : null;
      return (!s || s <= yearEnd) && (!e || e >= yearStart);
    });
  }, [tenants, task.aptId, year]);

  const tenantKalt = activeTenant?.kaltmiete != null ? parseFloat(String(activeTenant.kaltmiete)) : 0;
  const tenantNk   = activeTenant?.["nebenkosten-warm"] != null ? parseFloat(String(activeTenant["nebenkosten-warm"])) : 0;
  const hasTenantValues = tenantKalt + tenantNk > 0;

  const [inputs, setInputs] = useState<Record<number, { kalt: string; nk: string }>>(() =>
    Object.fromEntries(emptyMonths.map(m => [m, { kalt: "", nk: "" }]))
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<{ kalt: string; nk: string }>({ kalt: "", nk: "" });

  const getKalt  = (m: number) => { const v = parseFloat(inputs[m]?.kalt ?? ""); return isNaN(v) ? 0 : v; };
  const getNk    = (m: number) => { const v = parseFloat(inputs[m]?.nk   ?? ""); return isNaN(v) ? 0 : v; };
  const getTotal = (m: number) => getKalt(m) + getNk(m);

  const filledMonths  = emptyMonths.filter(m => getTotal(m) > 0);
  const grandTotal    = filledMonths.reduce((s, m) => s + getTotal(m), 0);

  const fillAllFromTenant = () =>
    setInputs(Object.fromEntries(emptyMonths.map(m => [m, {
      kalt: tenantKalt > 0 ? tenantKalt.toFixed(2) : "",
      nk:   tenantNk   > 0 ? tenantNk.toFixed(2)   : "",
    }])));

  const fmtEur = (v: number) => "€ " + v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function startEdit(entry: any) {
    setEditingId(String(entry.id));
    setEditValues({
      kalt: entry.kaltmiete != null ? String(entry.kaltmiete) : (entry.value != null ? String(entry.value) : ""),
      nk:   entry["nebenkosten-warm"] != null ? String(entry["nebenkosten-warm"]) : "",
    });
  }
  function cancelEdit() { setEditingId(null); }
  function commitEdit(entry: any) {
    const kalt = parseFloat(editValues.kalt.replace(",", ".")) || 0;
    const nk   = parseFloat(editValues.nk.replace(",", ".")) || 0;
    onUpdate?.({ id: entry.id, value: kalt + nk, kaltmiete: kalt, nebenkostenWarm: nk });
    setEditingId(null);
  }

  return (
    <DialogContent className="max-w-2xl flex flex-col max-h-[85vh] overflow-hidden">
      <DialogHeader className="shrink-0">
        <DialogTitle>Mietzahlungen eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {task.aptCode} · {year}</p>
      </DialogHeader>

      {hasTenantValues && emptyMonths.length > 0 && (
        <div className="shrink-0 flex items-center justify-between rounded-md border bg-muted/50 px-3 py-2">
          <span className="text-xs text-muted-foreground">
            Mietvertrag: Kaltmiete {tenantKalt > 0 ? fmtEur(tenantKalt) : "—"} · NK warm {tenantNk > 0 ? fmtEur(tenantNk) : "—"}
          </span>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={fillAllFromTenant}>
            Alle Monate übernehmen
          </Button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto min-h-0 -mx-6 px-6">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b">
              <th className="text-left text-xs font-medium text-muted-foreground pb-2 pr-3">Monat</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 px-2">Kaltmiete</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 px-2">NK warm</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 pl-3">Gesamt</th>
              <th className="w-20 pb-2" />
            </tr>
          </thead>
          <tbody>
            {months.flatMap(m => { const paid = paymentsOf(m); return (paid.length ? paid : [null]).map(entry => ({ m, entry })); }).map(({ m, entry }) => {
              // ── Already recorded ───────────────────────────────────────
              if (entry) {
                if (editingId === String(entry.id)) {
                  const kalt  = parseFloat(editValues.kalt.replace(",", ".")) || 0;
                  const nk    = parseFloat(editValues.nk.replace(",", ".")) || 0;
                  const total = kalt + nk;
                  return (
                    <tr key={entry.id} className="border-b last:border-b-0">
                      <td className="py-2.5 pr-3 font-medium">{MONTH_FULL[m - 1]}</td>
                      <td className="py-2.5 px-2">
                        <Input autoFocus type="number" min="0" step="0.01" className="h-7 w-28 text-right text-sm ml-auto block"
                          value={editValues.kalt} onChange={e => setEditValues(v => ({ ...v, kalt: e.target.value }))}
                          onKeyDown={e => { if (e.key === "Enter") commitEdit(entry); if (e.key === "Escape") cancelEdit(); }} />
                      </td>
                      <td className="py-2.5 px-2">
                        <Input type="number" min="0" step="0.01" className="h-7 w-28 text-right text-sm ml-auto block"
                          value={editValues.nk} onChange={e => setEditValues(v => ({ ...v, nk: e.target.value }))}
                          onKeyDown={e => { if (e.key === "Enter") commitEdit(entry); if (e.key === "Escape") cancelEdit(); }} />
                      </td>
                      <td className="py-2.5 pl-3 text-right font-medium tabular-nums">{total > 0 ? fmtEur(total) : "—"}</td>
                      <td className="py-2.5 pl-1">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" className="h-7 px-2 text-xs" onClick={() => commitEdit(entry)}>Speichern</Button>
                          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={cancelEdit}>Abbrechen</Button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                if (entry["not-paid"]) {
                  return (
                    <tr key={entry.id} className="border-b last:border-b-0">
                      <td className="py-2.5 pr-3 font-medium">{MONTH_FULL[m - 1]}</td>
                      <td colSpan={2} className="py-2.5 px-2 text-right">
                        <span className="inline-flex items-center gap-1 text-amber-700 text-xs font-medium">
                          <Ban className="h-3.5 w-3.5" />Nicht bezahlt
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right text-muted-foreground">—</td>
                      <td className="py-2.5 pl-1">
                        <div className="flex items-center justify-end">
                          <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            title="Markierung aufheben" onClick={() => onDelete?.(entry.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                const hasBreakdown = entry.kaltmiete != null || entry["nebenkosten-warm"] != null;
                const total = Number(entry.value ?? (Number(entry.kaltmiete ?? 0) + Number(entry["nebenkosten-warm"] ?? 0)));
                return (
                  <tr key={entry.id} className="border-b last:border-b-0">
                    <td className="py-2.5 pr-3 font-medium">{MONTH_FULL[m - 1]}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums">{hasBreakdown ? fmtEur(Number(entry.kaltmiete ?? 0)) : "—"}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums">{hasBreakdown ? fmtEur(Number(entry["nebenkosten-warm"] ?? 0)) : "—"}</td>
                    <td className="py-2.5 pl-3 text-right font-medium tabular-nums">{fmtEur(total)}</td>
                    <td className="py-2.5 pl-1">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground"
                          title="Bearbeiten" onClick={() => startEdit(entry)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          title="Löschen" onClick={() => onDelete?.(entry.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              }

              // ── Not yet recorded — editable ─────────────────────────────
              const total = getTotal(m);
              return (
                <tr key={m} className="border-b last:border-b-0">
                  <td className="py-2.5 pr-3 font-medium">{MONTH_FULL[m - 1]}</td>
                  <td className="py-2.5 px-2">
                    <Input
                      type="number" min="0" step="0.01"
                      className="h-7 w-28 text-right text-sm ml-auto block"
                      placeholder="0,00"
                      value={inputs[m]?.kalt ?? ""}
                      onChange={e => setInputs(prev => ({ ...prev, [m]: { ...prev[m], kalt: e.target.value } }))}
                    />
                  </td>
                  <td className="py-2.5 px-2">
                    <Input
                      type="number" min="0" step="0.01"
                      className="h-7 w-28 text-right text-sm ml-auto block"
                      placeholder="0,00"
                      value={inputs[m]?.nk ?? ""}
                      onChange={e => setInputs(prev => ({ ...prev, [m]: { ...prev[m], nk: e.target.value } }))}
                    />
                  </td>
                  <td className="py-2.5 pl-3 text-right font-medium tabular-nums">
                    {total > 0 ? fmtEur(total) : "—"}
                  </td>
                  <td className="py-2.5 pl-1">
                    <div className="flex items-center justify-end gap-1">
                      {hasTenantValues && (
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground"
                          title="Aus Mietvertrag übernehmen"
                          onClick={() => setInputs(prev => ({ ...prev, [m]: {
                            kalt: tenantKalt > 0 ? tenantKalt.toFixed(2) : "",
                            nk:   tenantNk   > 0 ? tenantNk.toFixed(2)   : "",
                          } }))}>
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-amber-700"
                        title="Nicht bezahlt"
                        onClick={() => onMarkNotPaid?.(m)}>
                        <Ban className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filledMonths.length > 0 && (
              <tr>
                <td colSpan={3} className="pt-3 text-sm font-medium text-muted-foreground">Neu erfasst</td>
                <td className="pt-3 pl-3 text-right font-semibold tabular-nums">{fmtEur(grandTotal)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <DialogFooter className="shrink-0 pt-2 border-t">
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={filledMonths.length === 0} onClick={() => {
          if (onSaveAll) {
            onSaveAll(filledMonths.map(m => ({ month: m, kalt: getKalt(m), nk: getNk(m) })));
          } else {
            for (const m of filledMonths) onSave(m, getKalt(m), getNk(m));
          }
          onClose();
        }}>
          Speichern ({filledMonths.length} {filledMonths.length === 1 ? "Monat" : "Monate"})
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function GaragePaymentsModal({ task, year, garagePayments, onClose, onSaveAll }: {
  task: Task;
  year: number;
  garagePayments: any[];
  onClose: () => void;
  onSaveAll: (payments: { month: number; value: number }[]) => void;
}) {
  const paidMonths = useMemo(() => new Set(
    garagePayments
      .filter(p => String(p["garage-id"]) === task.garageId && Number(p.year) === year)
      .map(p => Number(p.month))
  ), [garagePayments, task.garageId, year]);

  const months = (task.missingMonths ?? []).filter(m => !paidMonths.has(m));
  const rent = task.garageRent ?? 0;

  const [inputs, setInputs] = useState<Record<number, string>>(() =>
    Object.fromEntries(months.map(m => [m, rent > 0 ? rent.toFixed(2) : ""]))
  );

  const getVal = (m: number) => { const v = parseFloat(inputs[m] ?? ""); return isNaN(v) ? 0 : v; };
  const filled = months.filter(m => getVal(m) > 0);
  const total  = filled.reduce((s, m) => s + getVal(m), 0);

  const fmtEur = (v: number) => "€ " + v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const fillAll = () =>
    setInputs(Object.fromEntries(months.map(m => [m, rent > 0 ? rent.toFixed(2) : ""])));

  return (
    <DialogContent className="max-w-md flex flex-col max-h-[85vh]">
      <DialogHeader className="shrink-0">
        <DialogTitle>Garagenmiete eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName} · {task.garageCode} · {year}</p>
      </DialogHeader>

      {rent > 0 && (
        <div className="shrink-0 flex items-center justify-between rounded-md border bg-muted/50 px-3 py-2">
          <span className="text-xs text-muted-foreground">Monatsmiete: {fmtEur(rent)}</span>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={fillAll}>
            Alle Monate übernehmen
          </Button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto min-h-0 py-1">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b">
              <th className="text-left text-xs font-medium text-muted-foreground pb-2 pr-3">Monat</th>
              <th className="text-right text-xs font-medium text-muted-foreground pb-2 px-2">Betrag</th>
              <th className="w-4 pb-2" />
            </tr>
          </thead>
          <tbody>
            {months.map(m => (
              <tr key={m} className="border-b last:border-b-0">
                <td className="py-2.5 pr-3 font-medium">{MONTH_FULL[m - 1]}</td>
                <td className="py-2.5 px-2">
                  <Input
                    type="number" min="0" step="0.01"
                    className="h-7 w-28 text-right text-sm ml-auto block"
                    placeholder="0,00"
                    value={inputs[m] ?? ""}
                    onChange={e => setInputs(prev => ({ ...prev, [m]: e.target.value }))}
                  />
                </td>
                <td className="py-2.5 pl-1 text-xs text-muted-foreground/40">{getVal(m) > 0 ? "✓" : ""}</td>
              </tr>
            ))}
            {filled.length > 0 && (
              <tr>
                <td className="pt-3 text-sm font-medium text-muted-foreground">Gesamt</td>
                <td className="pt-3 px-2 text-right font-semibold tabular-nums">{fmtEur(total)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <DialogFooter className="shrink-0 pt-2 border-t">
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={filled.length === 0} onClick={() => {
          onSaveAll(filled.map(m => ({ month: m, value: getVal(m) })));
          onClose();
        }}>
          Speichern ({filled.length} {filled.length === 1 ? "Monat" : "Monate"})
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

const PROPERTY_FIELD_CONFIG: Record<string, { label: string; fieldKey: string; inputType: "date" | "number" | "select"; unit?: string; options?: { value: string; label: string }[] }> = {
  "missing-acquisition-date": { label: "Anschaffungsdatum", fieldKey: "acquisitionDate", inputType: "date" },
  "missing-land-value":       { label: "Bodenwert (€)",     fieldKey: "landValue",        inputType: "number", unit: "€" },
  "missing-building-value":   { label: "Gebäudewert (€)",   fieldKey: "buildingValue",    inputType: "number", unit: "€" },
  "missing-ownership-share":  { label: "Eigentumsanteil (%)", fieldKey: "ownershipShare", inputType: "number", unit: "%" },
  "missing-year-built":       { label: "Baujahr",           fieldKey: "yearBuilt",        inputType: "number" },
  "missing-usage":            { label: "Nutzungsart",       fieldKey: "usage",            inputType: "select",
    options: [
      { value: "full-rental",    label: "Vollvermietung" },
      { value: "partial-rental", label: "Teilvermietung" },
      { value: "owner-occupied", label: "Eigennutzung" },
      { value: "mixed",          label: "Gemischte Nutzung" },
    ],
  },
};

function PropertyFieldModal({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: (data: Record<string, any>) => void }) {
  const cfg = PROPERTY_FIELD_CONFIG[task.type];
  const [value, setValue] = useState("");
  if (!cfg) return null;

  const isValid = value.trim() !== "" && (cfg.inputType !== "number" || !isNaN(parseFloat(value)));

  const handleSave = () => {
    const parsed = cfg.inputType === "number" ? parseFloat(value) : value;
    onSave({ [cfg.fieldKey]: parsed });
    onClose();
  };

  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>{cfg.label} eingeben</DialogTitle>
        <p className="text-sm text-muted-foreground">{task.propertyName}</p>
      </DialogHeader>
      <div className="py-2 space-y-1">
        <Label className="text-xs">{cfg.label} *</Label>
        {cfg.inputType === "select" ? (
          <Select value={value} onValueChange={setValue}>
            <SelectTrigger><SelectValue placeholder="Auswählen …" /></SelectTrigger>
            <SelectContent>
              {cfg.options!.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <div className="flex items-center gap-2">
            <Input type={cfg.inputType} value={value} onChange={e => setValue(e.target.value)}
              placeholder={cfg.inputType === "date" ? "JJJJ-MM-TT" : cfg.unit ? `0 ${cfg.unit}` : ""}
              className="flex-1"
            />
            {cfg.unit && <span className="text-sm text-muted-foreground shrink-0">{cfg.unit}</span>}
          </div>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Abbrechen</Button>
        <Button disabled={!isValid} onClick={handleSave}>Speichern</Button>
      </DialogFooter>
    </DialogContent>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

const VISIBLE_COUNT = 5;

export default function PendingTasksWidget({
  properties = [],
  apartments = [],
  tenants = [],
  allCosts = [],
  allAptCosts = [],
  personsChanges = [],
  allRentPayments = [],
  garages = [],
  garagePayments = [],
  taxConfigs = [],
  expenseTypes = [],
  allMandatoryExpenseConfigs = [],
  loans = [],
  year,
  isLoading = false,
  isSaving = false,
  trialPaused = false,
  isReadOnly = false,
  market = "DE",
  onNavigate,
  onAddProperty,
  onAddGaragePayments,
  onEditProperty,
  onUpdateApartment,
  onAddRentPayment,
  onAddRentPayments,
  onUpdateRentPayment,
  onDeleteRentPayment,
  onAddCost,
  onUpdateCost,
  onAddAptCost,
  onUpdateAptCost,
  onUpdateTenant,
}: Props) {
  const { t, i18n } = useTranslation("tasks");
  const [showAll, setShowAll]       = useState(false);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>("all");
  const [showSteuer, setShowSteuer] = useState(false);
  const [addPropertyOpen, setAddPropertyOpen] = useState(false);

  const targetYear = year ?? new Date().getFullYear() - 1;

  const { tasks, totalChecks, passedChecks } = useMemo(
    () => computeTasks({ properties, apartments, tenants, allCosts, allAptCosts, allRentPayments, garages, garagePayments, taxConfigs, expenseTypes, allMandatoryExpenseConfigs }, targetYear, i18n.language),
    [properties, apartments, tenants, allCosts, allAptCosts, allRentPayments, garages, garagePayments, taxConfigs, expenseTypes, allMandatoryExpenseConfigs, targetYear, i18n.language]
  );

  // Steuer tasks (Anlage V prep) are noisier and less urgent than Abrechnung
  // ones, so they stay hidden until the user opts in via the checkbox.
  const steuerCount = useMemo(() => tasks.filter(t => t.category === "steuer").length, [tasks]);
  const displayTasks = useMemo(
    () => showSteuer ? tasks : tasks.filter(t => t.category !== "steuer"),
    [tasks, showSteuer]
  );

  // Group tasks by property so the user can work through one property's
  // Aufgaben at a time instead of one long mixed list.
  const propertiesWithTasks = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of displayTasks) counts.set(task.propertyId, (counts.get(task.propertyId) ?? 0) + 1);
    return properties
      .filter(p => counts.has(String(p.id)))
      .map(p => ({ id: String(p.id), name: p.name || String(p.id), count: counts.get(String(p.id))! }));
  }, [displayTasks, properties]);

  // Fall back to "all" once the selected property's tasks are all resolved
  // (or it's no longer in the list for any other reason).
  useEffect(() => {
    if (selectedPropertyId !== "all" && !propertiesWithTasks.some(p => p.id === selectedPropertyId)) {
      setSelectedPropertyId("all");
    }
  }, [propertiesWithTasks, selectedPropertyId]);

  const handleSelectProperty = (id: string) => {
    setSelectedPropertyId(id);
    setShowAll(false);
  };

  const scopedTasks  = selectedPropertyId === "all" ? displayTasks : displayTasks.filter(t => t.propertyId === selectedPropertyId);
  const progressPct  = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : 100;
  const visibleTasks = showAll ? scopedTasks : scopedTasks.slice(0, VISIBLE_COUNT);

  // While the trial is paused the account is frozen — don't prompt for data entry.
  if (trialPaused) return null;

  // Nothing to manage yet — show a single onboarding task to create the first
  // property instead of the usual checklist. Disappears as soon as one exists.
  // The create form opens right here, without navigating to the Properties tab.
  if (properties.length === 0) {
    if (isReadOnly) return null;
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
            {t("title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div
            className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5 transition-colors hover:bg-primary/5 hover:border-primary/30"
            onClick={() => setAddPropertyOpen(true)}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-primary/10 text-primary">
                {t("categories.start", { defaultValue: "Start" })}
              </span>
              <p className="text-sm font-medium truncate leading-tight">
                {t("types.no-properties", { defaultValue: "Kein Objekt vorhanden — erstes Objekt anlegen" })}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 h-7 px-2 gap-1 text-xs text-primary"
              onClick={e => { e.stopPropagation(); setAddPropertyOpen(true); }}
            >
              <Pencil className="h-3 w-3" />{t("enter", { defaultValue: "Eingeben" })}
            </Button>
          </div>
        </CardContent>
        <AddPropertyDialog
          open={addPropertyOpen}
          onOpenChange={setAddPropertyOpen}
          properties={properties}
          isSaving={isSaving}
          market={market}
          onAddProperty={onAddProperty}
        />
      </Card>
    );
  }

  if (tasks.length === 0) return null;

  const categoryColor: Record<TaskCategory, string> = {
    steuer:      "bg-blue-100 text-blue-700",
    nebenkosten: "bg-amber-100 text-amber-700",
  };

  const handleTaskClick = (task: Task) => {
    if (MODAL_TYPES.has(task.type)) {
      setActiveTask(task);
    } else {
      onNavigate?.(task.navigateTo, { propertyId: task.propertyId, aptId: task.aptId, aptTab: task.aptTab });
    }
  };

  const handleEditPropertySave = (data: Record<string, any>) => {
    if (!activeTask) return;
    onEditProperty?.(activeTask.propertyId, data);
  };

  const handleUpdateApartmentSave = (aptId: string, data: Record<string, any>) => {
    onUpdateApartment?.(aptId, data);
  };

  const handleDeclareVacant = (aptId: string) => {
    onUpdateApartment?.(aptId, { leerstand: true });
  };

  const handleAddRentPaymentSave = (month: number, kalt: number, nk: number) => {
    if (!activeTask?.aptId) return;
    onAddRentPayment?.({ apartmentId: activeTask.aptId, year: targetYear, month, kaltmiete: kalt, nebenkostenWarm: nk });
  };

  const handleMarkRentNotPaid = (month: number) => {
    if (!activeTask?.aptId) return;
    onAddRentPayment?.({ apartmentId: activeTask.aptId, year: targetYear, month, kaltmiete: 0, nebenkostenWarm: 0, notPaid: true });
  };

  const handleAddAllRentPaymentsSave = (payments: { month: number; kalt: number; nk: number }[]) => {
    if (!activeTask?.aptId) return;
    onAddRentPayments?.({
      apartmentId: activeTask.aptId,
      year: targetYear,
      payments: payments.map(p => ({ month: p.month, kaltmiete: p.kalt, nebenkostenWarm: p.nk })),
    });
  };

  const handlePropertyCostsSave = (costs: Array<{ line: string; name: string; value: number }>) => {
    if (!activeTask) return;
    for (const c of costs) {
      onAddCost?.({ propertyId: activeTask.propertyId, line: c.line, name: c.name, year: targetYear, value: c.value });
    }
  };

  const handleAptAllocationSave = (items: Array<{ line: string; name: string; value: number; verteiler?: number; anteil?: number; schluessel?: string }>) => {
    if (!activeTask?.aptId) return;

    for (const item of items) {
      onAddAptCost?.({ apartmentId: activeTask.aptId, line: item.line, name: item.name, year: targetYear, value: item.value, verteiler: item.verteiler, anteil: item.anteil, schluessel: item.schluessel });
    }

    // Propagate the new verteiler to existing entries of all other apartments in the same property
    if (onUpdateAptCost) {
      const otherAptIds = new Set(
        (apartments ?? [])
          .filter(a => String(a["property-id"]) === activeTask.propertyId && String(a.id) !== activeTask.aptId)
          .map(a => String(a.id))
      );
      const personDays = new Map(
        propertyPersonDays({ apartments, tenants, personsChanges }, activeTask.propertyId, targetYear).apartments.map(a => [a.id, a.personDays]));
      for (const item of items) {
        if (item.verteiler == null || !item.schluessel || item.schluessel === "Manuell") continue;
        const toUpdate = (allAptCosts ?? []).filter(c =>
          otherAptIds.has(String(c["apartment-id"])) &&
          String(c.line) === item.line &&
          Number(c.year) === targetYear &&
          c["tenant-id"] == null
        );
        for (const entry of toUpdate) {
          // Person-days only divide correctly if the other apartments count in person-days too.
          const anteil = item.schluessel === "Anzahl Personen" ? personDays.get(String(entry["apartment-id"])) : undefined;
          if (anteil != null && entry.schluessel !== item.schluessel) continue;
          onUpdateAptCost({ id: String(entry.id), verteiler: item.verteiler, ...(anteil != null ? { anteil } : {}) });
        }
      }
    }
  };

  const handleTenantFieldSave = (tenantId: string, data: Record<string, any>) => {
    const tenant = tenants.find(tn => String(tn.id) === tenantId);
    if (tenant && data.residentsCount != null) {
      const before = { tenant, changes: personsChanges };
      markPersonsEdit(tenant["apartment-id"], yearsWithOtherPersonDays(before, { ...before, tenant: { ...tenant, "residents-count": data.residentsCount } }));
    }
    onUpdateTenant?.(tenantId, data);
  };

  const handleGaragePaymentsSave = (payments: { month: number; value: number }[]) => {
    if (!activeTask?.garageId) return;
    onAddGaragePayments?.({ garageId: activeTask.garageId, year: targetYear, payments });
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
            {t("title")} {targetYear}
          </CardTitle>
          <span className="text-sm font-semibold tabular-nums">{progressPct}%</span>
        </div>
        <div className="mt-2 space-y-1">
          <Progress value={progressPct} className="h-2" />
          <p className="text-xs text-muted-foreground">
            {tasks.length === 0 ? t("allDone") : t("progress", { done: passedChecks, total: totalChecks })}
          </p>
        </div>
        {steuerCount > 0 && (
          <div className="mt-2 flex items-center gap-2">
            <Checkbox
              id={`show-steuer-${targetYear}`}
              checked={showSteuer}
              onCheckedChange={v => setShowSteuer(v === true)}
            />
            <Label htmlFor={`show-steuer-${targetYear}`} className="text-xs font-normal text-muted-foreground cursor-pointer">
              {t("showSteuerTasks", { count: steuerCount })}
            </Label>
          </div>
        )}
      </CardHeader>

      <CardContent className="pt-0">
        {isLoading && tasks.length === 0 ? (
          <div className="space-y-2">
            {[...Array(3)].map((_, i) => <div key={i} className="h-12 bg-muted animate-pulse rounded-lg" />)}
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <CheckCircle2 className="h-8 w-8 text-green-500" />
            <p className="text-sm font-medium text-green-700">{t("allDone")}</p>
            <p className="text-xs text-muted-foreground">{t("allDoneDesc", { year: targetYear })}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {propertiesWithTasks.length > 1 && (
              <Tabs value={selectedPropertyId} onValueChange={handleSelectProperty}>
                <div className="-mx-1 overflow-x-auto pb-1">
                  <TabsList className="w-max">
                    <TabsTrigger value="all">{t("allProperties")} ({displayTasks.length})</TabsTrigger>
                    {propertiesWithTasks.map(p => (
                      <TabsTrigger key={p.id} value={p.id}>{p.name} ({p.count})</TabsTrigger>
                    ))}
                  </TabsList>
                </div>
              </Tabs>
            )}
            {scopedTasks.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <CheckCircle2 className="h-8 w-8 text-green-500" />
                <p className="text-sm font-medium text-green-700">{t("allDone")}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {visibleTasks.map(task => {
                  const hasModal = MODAL_TYPES.has(task.type);
                  return (
                    <div
                      key={task.id}
                      className={cn(
                        "flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5 transition-colors",
                        hasModal ? "cursor-pointer hover:bg-primary/5 hover:border-primary/30" : "hover:bg-muted/50"
                      )}
                      onClick={() => handleTaskClick(task)}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", categoryColor[task.category])}>
                          {t(`categories.${task.category}`)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate leading-tight">
                            {t(`types.${task.type}`, { property: task.propertyName, apt: task.aptCode ?? "", tenant: task.tenantName ?? "", garage: task.garageCode ?? "", year: targetYear, costLine: task.costLineName ?? "" })}
                          </p>
                          {(task.aptCode || task.garageCode) && (
                            <p className="text-xs text-muted-foreground truncate">{task.propertyName} · {task.aptCode ?? task.garageCode}</p>
                          )}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn("shrink-0 h-7 px-2 gap-1 text-xs", hasModal && "text-primary")}
                        onClick={e => { e.stopPropagation(); handleTaskClick(task); }}
                      >
                        {hasModal ? (
                          <><Pencil className="h-3 w-3" />{t("enter", { defaultValue: "Eingeben" })}</>
                        ) : (
                          <>{t("go")}<ChevronRight className="h-3.5 w-3.5" /></>
                        )}
                      </Button>
                    </div>
                  );
                })}

                {scopedTasks.length > VISIBLE_COUNT && (
                  <Button variant="ghost" size="sm" className="w-full mt-1 text-xs text-muted-foreground" onClick={() => setShowAll(v => !v)}>
                    {showAll ? t("showLess") : <><ChevronDown className="h-3.5 w-3.5 mr-1" />{t("showAll", { count: scopedTasks.length - VISIBLE_COUNT })}</>}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={activeTask !== null} onOpenChange={open => { if (!open) setActiveTask(null); }}>
        {activeTask?.type === "missing-apartment" && (
          <ApartmentNeededModal
            task={activeTask}
            onClose={() => setActiveTask(null)}
            onNavigate={() => onNavigate?.(activeTask.navigateTo, { propertyId: activeTask.propertyId, openPropertyDetail: true, openAddApartment: true })}
          />
        )}
        {activeTask?.type === "missing-iban" && (
          <IbanModal task={activeTask} onClose={() => setActiveTask(null)} onSave={handleEditPropertySave} />
        )}
        {(activeTask?.type === "missing-property-costs" || activeTask?.type === "missing-mandatory-expense") && (
          <PropertyCostsModal
            task={activeTask}
            targetYear={targetYear}
            expenseTypes={expenseTypes}
            allCosts={allCosts}
            allMandatoryExpenseConfigs={allMandatoryExpenseConfigs}
            onClose={() => setActiveTask(null)}
            onSave={handlePropertyCostsSave}
            onUpdateCost={onUpdateCost}
          />
        )}
        {activeTask?.type === "missing-apt-allocation" && (
          <AptAllocationModal
            task={activeTask}
            targetYear={targetYear}
            allCosts={allCosts}
            allAptCosts={allAptCosts}
            properties={properties}
            apartments={apartments}
            tenants={tenants}
            personsChanges={personsChanges}
            expenseTypes={expenseTypes}
            onClose={() => setActiveTask(null)}
            onSave={handleAptAllocationSave}
          />
        )}
        {activeTask?.type === "missing-wohnflaeche" && (
          <WohnflaecheModal task={activeTask} onClose={() => setActiveTask(null)} onSave={handleUpdateApartmentSave} />
        )}
        {activeTask?.type === "missing-market-rent" && (
          <MarketRentModal task={activeTask} onClose={() => setActiveTask(null)} onSave={handleUpdateApartmentSave} />
        )}
        {activeTask?.type === "missing-tenant" && (
          <TenantModal
            task={activeTask}
            onClose={() => setActiveTask(null)}
            onNavigate={() => onNavigate?.("properties", { propertyId: activeTask.propertyId, aptId: activeTask.aptId, openPropertyDetail: true, openAddTenant: true })}
            onDeclareVacant={handleDeclareVacant}
          />
        )}
        {activeTask?.type === "missing-rent-payments" && (
          <RentPaymentsModal
            task={activeTask} year={targetYear} tenants={tenants} allRentPayments={allRentPayments}
            onClose={() => setActiveTask(null)}
            onSave={handleAddRentPaymentSave}
            onSaveAll={handleAddAllRentPaymentsSave}
            onMarkNotPaid={handleMarkRentNotPaid}
            onUpdate={onUpdateRentPayment}
            onDelete={onDeleteRentPayment}
          />
        )}
        {activeTask?.type === "missing-garage-payments" && (
          <GaragePaymentsModal task={activeTask} year={targetYear} garagePayments={garagePayments} onClose={() => setActiveTask(null)} onSaveAll={handleGaragePaymentsSave} />
        )}
        {activeTask && PROPERTY_FIELD_CONFIG[activeTask.type] && (
          <PropertyFieldModal task={activeTask} onClose={() => setActiveTask(null)} onSave={handleEditPropertySave} />
        )}
        {activeTask?.type === "missing-tenant-miete" && (
          <TenantMieteModal task={activeTask} onClose={() => setActiveTask(null)} onSave={handleTenantFieldSave} />
        )}
        {activeTask && TENANT_FIELD_CONFIG[activeTask.type] && (
          <TenantFieldModal task={activeTask} onClose={() => setActiveTask(null)} onSave={handleTenantFieldSave} />
        )}
      </Dialog>
    </Card>
  );
}
