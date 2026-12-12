import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, FileText, Pencil, CheckCircle2, XCircle, CalendarClock } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { generateBillingPdf, downloadPdf } from "./pdfGenerator";
import type { CostLineItem } from "./pdfGenerator";

// Which year/property/apartment/tenant was selected, persisted independently
// from the CLJS app-db's own localStorage dump (that one serializes the
// *entire* re-frame db through pr-str/read-string, so any non-EDN-safe value
// anywhere in it silently breaks restoration of everything at once — this is
// a small, plain-JSON slice that can't suffer that).
const ABRECHNUNG_NAV_KEY = "pm-abrechnung-nav";

function readAbrechnungNav(): Record<string, any> {
  try {
    const raw = localStorage.getItem(ABRECHNUNG_NAV_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAbrechnungNav(state: Record<string, any>) {
  try {
    localStorage.setItem(ABRECHNUNG_NAV_KEY, JSON.stringify(state));
  } catch {
    // localStorage unavailable (private mode, quota, ...) — selection just won't persist.
  }
}

// ── Types ─────────────────────────────────────────────────────────────────────

type NkSettlement = {
  id: string;
  "apartment-id": string;
  "tenant-id": string;
  year: number;
  amount: number | string;
  date: string;
  notes?: string;
};

type Props = {
  properties?: any[];
  apartments?: any[];
  tenants?: any[];
  costs?: any[];
  aptCosts?: any[];
  rentPayments?: any[];
  expenseTypes?: any[];
  nebenkostenSettlements?: NkSettlement[];
  costsLoading?: boolean;
  aptCostsLoading?: boolean;
  rentLoading?: boolean;
  propertySaving?: boolean;
  computeReadiness?: (data: {
    hasTenant: boolean;
    hasAllCosts: boolean;
    hasPayments: boolean;
    hasIban: boolean;
  }) => { ready: boolean; missing: string[] } | null;
  onLoadCosts?: (propertyId: string) => void;
  onLoadAptCosts?: (aptId: string) => void;
  onLoadRentPayments?: (aptId: string) => void;
  onEditProperty?: (id: string, data: any) => void;
  onAddNebenkostenSettlement?: (data: any) => void;
  onDeleteNebenkostenSettlement?: (id: string) => void;
  nkOutstandings?: any[];
  onMarkNkOutstanding?: (data: any) => void;
  onUnmarkNkOutstanding?: (id: string) => void;
  navContext?: { propertyId?: string; aptId?: string; tenantId?: string; nonce?: number } | null;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatEur(v: number) {
  return v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function costEntryFor(costs: any[], lineKey: string, year: number) {
  return costs.find((c: any) => c.line === lineKey && Number(c.year) === year) ?? null;
}

function inheritedCostFor(costs: any[], lineKey: string, year: number) {
  return [...costs]
    .filter((c: any) => c.line === lineKey && Number(c.year) < year)
    .sort((a: any, b: any) => Number(b.year) - Number(a.year))[0] ?? null;
}

function effectiveCostValue(costs: any[], lineKey: string, year: number): number | null {
  const exact = costEntryFor(costs, lineKey, year);
  if (exact) return Number(exact.value);
  const inherited = inheritedCostFor(costs, lineKey, year);
  return inherited ? Number(inherited.value) : null;
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Days the tenant occupied the apartment within the given year (clamped to Jan 1 – Dec 31). */
function tenantDaysInYear(tenant: any, year: number): number {
  const yearStart = new Date(year, 0, 1);
  const yearEnd   = new Date(year, 11, 31);
  const start = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
  const end   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
  const effStart = start < yearStart ? yearStart : start;
  const effEnd   = end   > yearEnd   ? yearEnd   : end;
  return Math.max(0, Math.round((effEnd.getTime() - effStart.getTime()) / 86400000) + 1);
}

/** Months (1-12) in which the tenant was present at least one day in the given year. */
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

function fmtGermanDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}

function tenantDisplayName(t: any): string {
  return [t["first-name"], t["last-name"]].filter(Boolean).join(" ") || t.name || "Mieter";
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function NebenkostenAbrechnung({
  properties = [],
  apartments = [],
  tenants = [],
  costs = [],
  aptCosts = [],
  rentPayments = [],
  expenseTypes = [],
  nebenkostenSettlements = [],
  costsLoading,
  aptCostsLoading,
  rentLoading,
  propertySaving,
  onLoadCosts,
  onLoadAptCosts,
  onLoadRentPayments,
  onEditProperty,
  onAddNebenkostenSettlement,
  onDeleteNebenkostenSettlement,
  nkOutstandings = [],
  onMarkNkOutstanding,
  onUnmarkNkOutstanding,
  navContext,
}: Props) {
  const { t, i18n } = useTranslation("abrechnung");

  const currentYear = new Date().getFullYear();
  const defaultBillingYear = currentYear - 1;
  // Captured once, at mount — the snapshot the selection below restores from.
  const [initialNav] = useState<Record<string, any>>(() => readAbrechnungNav());
  const [year, setYear] = useState<number>(() => initialNav.year ?? defaultBillingYear);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(() => initialNav.selectedPropertyId ?? null);
  const [selectedAptId, setSelectedAptId] = useState<string | null>(null);
  const [editingBankInfo, setEditingBankInfo] = useState(false);
  const [ibanInput, setIbanInput] = useState("");
  const [bankNameInput, setBankNameInput] = useState("");
  const [landlordNameInput, setLandlordNameInput] = useState("");
  const [landlordStreetInput, setLandlordStreetInput] = useState("");
  const [landlordPostalCityInput, setLandlordPostalCityInput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [settlementForms, setSettlementForms] = useState<Record<string, { date: string; amount: string; notes: string } | null>>({});
  const [manualPriorForms, setManualPriorForms] = useState<Record<string, { year: string; amount: string } | null>>({});

  const selectedProperty = properties.find((p: any) => String(p.id) === selectedPropertyId);
  const propertyApts     = apartments.filter((a: any) => String(a["property-id"]) === selectedPropertyId);
  const selectedApt      = apartments.find((a: any) => String(a.id) === selectedAptId);

  // Map expense-type key → localized name
  const expenseTypeMap = useMemo(() => {
    const m: Record<string, string> = {};
    expenseTypes.forEach((et: any) => {
      const name = i18n.language === "de"
        ? (et["name-de"] || et["name-en"] || et.name || et.key)
        : (et["name-en"] || et["name-de"] || et.name || et.key);
      m[et.key] = name;
    });
    return m;
  }, [expenseTypes, i18n.language]);

  // Map expense-type key → distribution method
  const expenseTypeMethodMap = useMemo(() => {
    const m: Record<string, string> = {};
    expenseTypes.forEach((et: any) => {
      m[et.key] = et["distribution-method"] ?? "living-area";
    });
    return m;
  }, [expenseTypes]);

  const lineName = (key: string) => expenseTypeMap[key] ?? key;
  const lineMethod = (key: string) => expenseTypeMethodMap[key] ?? "living-area";

  const propertyCosts = useMemo(() => {
    if (!selectedPropertyId) return [];
    return costs.filter((c: any) => String(c["property-id"]) === selectedPropertyId);
  }, [costs, selectedPropertyId]);

  // Active cost lines for selected property: unique keys that have been entered (any year ≤ selected)
  const activeCostLines = useMemo(() => {
    const keys = new Set<string>();
    propertyCosts.forEach((c: any) => {
      if (Number(c.year) <= year) keys.add(c.line);
    });
    return [...keys];
  }, [propertyCosts, year]);

  // Holds an aptId/tenantId to pre-select after the property-change effect resets that state —
  // used both for the task-widget deep link (navContext) and for restoring the previously
  // selected apartment/tenant on mount (initialNav).
  const pendingAptId = useRef<string | null>(initialNav.selectedAptId ?? null);
  const pendingTenantId = useRef<string | null>(initialNav.selectedTenantId ?? null);

  // Navigate directly to a property+apartment when triggered from the task widget
  useEffect(() => {
    if (!navContext?.nonce) return;
    if (navContext.propertyId) {
      pendingAptId.current = navContext.aptId ?? null;
      pendingTenantId.current = navContext.tenantId ?? null;
      setSelectedPropertyId(navContext.propertyId);
      setSelectedTenantId(null);
    }
  }, [navContext?.nonce]);

  useEffect(() => {
    if (selectedPropertyId) {
      onLoadCosts?.(selectedPropertyId);
    }
    if (pendingAptId.current) {
      setSelectedAptId(pendingAptId.current);
      pendingAptId.current = null;
    } else {
      setSelectedAptId(null);
    }
    if (pendingTenantId.current) {
      setSelectedTenantId(pendingTenantId.current);
      pendingTenantId.current = null;
    } else {
      setSelectedTenantId(null);
    }
  }, [selectedPropertyId, year]);

  // Keep the persisted selection in sync with what's actually on screen.
  useEffect(() => {
    writeAbrechnungNav({ year, selectedPropertyId, selectedAptId, selectedTenantId });
  }, [year, selectedPropertyId, selectedAptId, selectedTenantId]);

  useEffect(() => {
    if (selectedAptId) {
      onLoadAptCosts?.(selectedAptId);
      onLoadRentPayments?.(selectedAptId);
    }
  }, [selectedAptId]);

  useEffect(() => {
    setIbanInput(selectedProperty?.iban ?? "");
    setBankNameInput(selectedProperty?.["bank-name"] ?? "");
    setLandlordNameInput(selectedProperty?.["landlord-name"] ?? "");
    setLandlordStreetInput(selectedProperty?.["landlord-street"] ?? "");
    setLandlordPostalCityInput(selectedProperty?.["landlord-postal-city"] ?? "");
    setEditingBankInfo(false);
  }, [selectedPropertyId]);

  // ── Readiness computation ─────────────────────────────────────────────────

  /** All tenants who occupied this apartment at any point during the selected year. */
  const tenantsForApt = useMemo(() => {
    if (!selectedApt) return [] as any[];
    const yearStart = new Date(year, 0, 1);
    const yearEnd   = new Date(year, 11, 31);
    return tenants.filter((t: any) => {
      if (String(t["apartment-id"]) !== String(selectedApt.id)) return false;
      const s = t["start-date"] ? new Date(t["start-date"] + "T00:00:00") : new Date(0);
      const e = t["end-date"]   ? new Date(t["end-date"]   + "T00:00:00") : new Date(9999, 11, 31);
      return s <= yearEnd && e >= yearStart;
    });
  }, [tenants, selectedApt, year]);

  // When a specific tenant row was clicked, focus only on that tenant
  const focusedTenants = useMemo(() => {
    if (!selectedTenantId) return tenantsForApt;
    return tenantsForApt.filter((t: any) => String(t.id) === selectedTenantId);
  }, [tenantsForApt, selectedTenantId]);

  const selectedTenant = selectedTenantId
    ? (tenantsForApt.find((t: any) => String(t.id) === selectedTenantId) ?? null)
    : null;

  const hasTenant = focusedTenants.length > 0;
  const hasIban   = !!(selectedProperty?.iban);

  // Union of all months the focused tenant(s) were active
  const tenantActiveMonths = useMemo(() => {
    const monthSet = new Set<number>();
    focusedTenants.forEach((t: any) => tenantActiveMonthsFor(t, year).forEach(m => monthSet.add(m)));
    return [...monthSet].sort((a, b) => a - b);
  }, [focusedTenants, year]);

  // Cost lines missing an apt-cost entry for this exact year
  const missingCostLines = useMemo(
    () => activeCostLines.filter(key => !costEntryFor(aptCosts, key, year)),
    [activeCostLines, aptCosts, year]
  );

  // Rent payment months present in the selected year for the selected apartment
  const paidMonths = useMemo(
    () => new Set(
      rentPayments
        .filter((r: any) => Number(r.year) === year && (!selectedAptId || String(r["apartment-id"]) === selectedAptId))
        .map((r: any) => Number(r.month))
    ),
    [rentPayments, year, selectedAptId]
  );

  // Active months (union) that have no recorded rent payment
  const missingRentMonths = useMemo(
    () => tenantActiveMonths.filter(m => !paidMonths.has(m)),
    [tenantActiveMonths, paidMonths]
  );

  const isFullyReady =
    hasTenant &&
    hasIban &&
    activeCostLines.length > 0 &&
    missingCostLines.length === 0 &&
    (tenantActiveMonths.length === 0 || missingRentMonths.length === 0);

  // ── Per-tenant billing info ───────────────────────────────────────────────

  const perTenantInfo = useMemo(() => {
    const yearDays = isLeapYear(year) ? 366 : 365;
    return focusedTenants.map((tenant: any) => {
      const days   = tenantDaysInYear(tenant, year);
      const ratio  = days / yearDays;
      const months = tenantActiveMonthsFor(tenant, year);

      const missingMonths = months.filter(m => !paidMonths.has(m));

      const rc = tenant["residents-count"];
      const residents = (rc != null && !isNaN(Number(rc))) ? Number(rc) : 0;
      const tenantPersonDays = residents * days;

      // Per-line cost breakdown respecting distribution method
      const tenantId = String(tenant.id);
      const costBreakdown = activeCostLines.map(key => {
        // Prefer this tenant's entry; fall back to unscoped (legacy) entry
        const tenantEntry = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && String(c["tenant-id"]) === tenantId) ?? null;
        const baseEntry   = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && c["tenant-id"] == null) ?? null;
        const entry       = tenantEntry ?? baseEntry ?? null;
        const value    = Number(entry?.value ?? 0);
        const method   = lineMethod(key);
        const propTotal = effectiveCostValue(propertyCosts, key, year) ?? 0;
        const verteiler = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
        const anteil    = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
        const share = (() => {
          if (method === "consumed") return value;
          // A "special" apartment replaces the Verteiler/Anteil proration with a
          // fixed Besondersverteilungsschlüssel percentage of its own Anteil.
          if (selectedApt?.special) {
            const specialKey = Number(selectedApt["special-key"]);
            if (!isNaN(specialKey) && anteil > 0) return anteil * (specialKey / 100) * ratio;
          }
          // person and living-area: prorate annual apt share by tenant days
          if (propTotal > 0 && verteiler > 0 && anteil > 0) {
            return Math.min(propTotal * anteil / verteiler, propTotal) * ratio;
          }
          return value * ratio;
        })();
        return { key, name: lineName(key), method, aptValue: value, share };
      });

      const proratedTotal = costBreakdown.reduce((sum, { share }) => sum + share, 0);

      const prepayment = months
        .filter(m => paidMonths.has(m))
        .reduce((sum, m) => {
          const pmt = rentPayments.find((r: any) => Number(r.year) === year && Number(r.month) === m);
          if (pmt?.["not-paid"]) return sum;
          return sum + Number(pmt?.["nebenkosten-warm"] ?? 0);
        }, 0);
      const net = proratedTotal - prepayment;

      const canGenerate = hasIban && missingCostLines.length === 0 && missingMonths.length === 0;

      return { tenant, days, ratio, months, missingMonths, costBreakdown, proratedTotal, prepayment, net, canGenerate };
    });
  }, [focusedTenants, year, paidMonths, rentPayments, activeCostLines, aptCosts, hasIban, missingCostLines, expenseTypeMethodMap, selectedApt]);

  // ── Pending Nachzahlungen from previous years ─────────────────────────────
  // Recomputes each prior year's net (same share logic as perTenantInfo) and
  // subtracts recorded settlement payments; only positive remainders count.

  const computeTenantNetForYear = (tenant: any, y: number): number | null => {
    const days = tenantDaysInYear(tenant, y);
    if (days <= 0) return null;
    const yearDays = isLeapYear(y) ? 366 : 365;
    const ratio = days / yearDays;
    const tenantId = String(tenant.id);

    const lineKeys = new Set<string>();
    propertyCosts.forEach((c: any) => { if (Number(c.year) <= y) lineKeys.add(c.line); });
    if (lineKeys.size === 0) return null;

    let prorated = 0;
    for (const key of lineKeys) {
      const tenantEntry = aptCosts.find((c: any) => c.line === key && Number(c.year) === y && String(c["tenant-id"]) === tenantId) ?? null;
      const baseEntry   = aptCosts.find((c: any) => c.line === key && Number(c.year) === y && c["tenant-id"] == null) ?? null;
      const entry       = tenantEntry ?? baseEntry ?? null;
      const value     = Number(entry?.value ?? 0);
      const method    = lineMethod(key);
      const propTotal = effectiveCostValue(propertyCosts, key, y) ?? 0;
      const verteiler = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
      const anteil    = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
      const specialKey = Number(selectedApt?.["special-key"]);
      if (method === "consumed") prorated += value;
      else if (selectedApt?.special && !isNaN(specialKey) && anteil > 0) prorated += anteil * (specialKey / 100) * ratio;
      else if (propTotal > 0 && verteiler > 0 && anteil > 0) prorated += Math.min(propTotal * anteil / verteiler, propTotal) * ratio;
      else prorated += value * ratio;
    }

    const paidInY = new Set(
      rentPayments
        .filter((r: any) => Number(r.year) === y && (!selectedAptId || String(r["apartment-id"]) === selectedAptId))
        .map((r: any) => Number(r.month))
    );
    const prepayment = tenantActiveMonthsFor(tenant, y)
      .filter(m => paidInY.has(m))
      .reduce((sum, m) => {
        const pmt = rentPayments.find((r: any) => Number(r.year) === y && Number(r.month) === m);
        if (pmt?.["not-paid"]) return sum;
        return sum + Number(pmt?.["nebenkosten-warm"] ?? 0);
      }, 0);
    return prorated - prepayment;
  };

  /** tenantId → [{year, pending}] for prior years with an unpaid Nachzahlung.
   *  An explicit nk-outstanding marker fixes the amount at marking time and
   *  takes precedence over the recomputed net. */
  const pendingPriorByTenant = useMemo(() => {
    const result = new Map<string, { year: number; pending: number }[]>();
    if (!selectedAptId) return result;
    for (const tenant of focusedTenants) {
      const tenantId = String(tenant.id);
      const markerYears = nkOutstandings
        .filter(o => String(o["apartment-id"]) === selectedAptId && String(o["tenant-id"]) === tenantId)
        .map(o => Number(o.year));
      const priorYears = [...new Set([
        ...propertyCosts.map((c: any) => Number(c.year)),
        ...markerYears,
      ])]
        // A marker (manual or system) only applies to a year this tenant actually
        // lived here — otherwise it's stale/misattributed data from a previous
        // occupant of the same apartment and must not surface for this tenant.
        .filter(y => y >= year - 5 && y < year && tenantDaysInYear(tenant, y) > 0)
        .sort((a, b) => a - b);
      const pendings: { year: number; pending: number }[] = [];
      for (const py of priorYears) {
        const marker = nkOutstandings.find(o =>
          String(o["apartment-id"]) === selectedAptId && String(o["tenant-id"]) === tenantId && Number(o.year) === py);
        const base = marker != null ? Number(marker.amount ?? 0) : computeTenantNetForYear(tenant, py);
        if (base == null || base <= 0.005) continue;
        const settled = nebenkostenSettlements
          .filter(s => String(s["apartment-id"]) === selectedAptId && String(s["tenant-id"]) === tenantId && Number(s.year) === py)
          .reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
        const pending = base - settled;
        if (pending > 0.005) pendings.push({ year: py, pending });
      }
      if (pendings.length > 0) result.set(tenantId, pendings);
    }
    return result;
  }, [focusedTenants, selectedAptId, year, propertyCosts, aptCosts, rentPayments, nebenkostenSettlements, nkOutstandings, expenseTypeMethodMap]);

  // Keep "system"-sourced markers in sync with the live computation. Unlike a
  // manual entry (a placeholder for a year the system has no data for, meant
  // to stay fixed), a system marker was derived FROM a computation — if the
  // underlying cost/tenant data for that year is corrected afterwards, the
  // remembered amount goes stale while still feeding this and future years'
  // Nachzahlung totals. Re-upserts (persists) the fresh amount automatically.
  const syncingNkOutstanding = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!selectedAptId || !onMarkNkOutstanding) return;
    for (const marker of nkOutstandings) {
      // Markers created before the "source" field existed have no value here
      // at all — they were all created through the computed "mark unpaid"
      // flow, so treat missing source the same as "system". Only an explicit
      // "manual" is exempt from auto-sync.
      if (String(marker["apartment-id"]) !== selectedAptId || marker.source === "manual") continue;
      // Look up the tenant from the full (unfiltered-by-year) list — the
      // marker's year may be one this apartment's CURRENT tenant filter
      // doesn't include (e.g. a previous occupant's year).
      const tenant = tenants.find((t: any) => String(t.id) === String(marker["tenant-id"]));
      if (!tenant) continue;
      const my = Number(marker.year);
      if (tenantDaysInYear(tenant, my) <= 0) continue;
      const net = computeTenantNetForYear(tenant, my);
      if (net == null) continue;
      const settled = nebenkostenSettlements
        .filter(s => String(s["apartment-id"]) === selectedAptId && String(s["tenant-id"]) === String(marker["tenant-id"]) && Number(s.year) === my)
        .reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
      const live = net - settled;
      if (live <= 0.005) continue;
      const stored = Number(marker.amount ?? 0);
      const key = `${selectedAptId}:${marker["tenant-id"]}:${my}`;
      if (Math.abs(live - stored) <= 0.005) { syncingNkOutstanding.current.delete(key); continue; }
      if (syncingNkOutstanding.current.has(key)) continue;
      syncingNkOutstanding.current.add(key);
      onMarkNkOutstanding({
        apartmentId: selectedAptId,
        tenantId: String(marker["tenant-id"]),
        year: my,
        amount: live,
        date: new Date().toISOString().split("T")[0],
        source: "system",
      });
    }
  }, [nkOutstandings, tenants, selectedAptId, propertyCosts, aptCosts, rentPayments, nebenkostenSettlements, onMarkNkOutstanding]);

  // ── Bank info save ────────────────────────────────────────────────────────

  const handleSaveBankInfo = () => {
    if (!selectedProperty) return;
    onEditProperty?.(String(selectedProperty.id), {
      name:          selectedProperty.name,
      address:       selectedProperty.address,
      city:          selectedProperty.city,
      postalCode:    selectedProperty["postal-code"],
      country:       selectedProperty.country,
      units:         selectedProperty.units,
      purchasePrice: selectedProperty["purchase-price"],
      currentValue:  selectedProperty["current-value"],
      iban:               ibanInput.trim(),
      bankName:           bankNameInput.trim(),
      landlordName:       landlordNameInput.trim(),
      landlordStreet:     landlordStreetInput.trim(),
      landlordPostalCity: landlordPostalCityInput.trim(),
    });
    setEditingBankInfo(false);
  };

  // ── PDF generation ────────────────────────────────────────────────────────

  const handleGenerateForTenant = async (info: typeof perTenantInfo[0]) => {
    if (!selectedProperty || !selectedApt) return;
    setGenerating(true);
    try {
      const { tenant, days, ratio, prepayment } = info;

      const tenantIdForPdf = String(tenant.id);
      const costLines: CostLineItem[] = activeCostLines.map(key => {
        const tenantEntry = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && String(c["tenant-id"]) === tenantIdForPdf) ?? null;
        const baseEntry   = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && c["tenant-id"] == null) ?? null;
        const aptEntry    = tenantEntry ?? baseEntry ?? null;
        const method    = lineMethod(key);
        const propTotal = effectiveCostValue(propertyCosts, key, year) ?? 0;
        const verteiler = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
        const anteil    = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
        const fullShare = Number(aptEntry?.value ?? 0);
        const specialKey = Number(selectedApt?.["special-key"]);
        const share = (() => {
          if (method === "consumed") return fullShare;
          if (selectedApt?.special && !isNaN(specialKey) && anteil > 0) return anteil * (specialKey / 100) * ratio;
          if (propTotal > 0 && verteiler > 0 && anteil > 0) return Math.min(propTotal * anteil / verteiler, propTotal) * ratio;
          return fullShare * ratio;
        })();
        return {
          name:       lineName(key),
          total:      propTotal > 0 ? propTotal : null,
          share,
          verteiler:  aptEntry?.verteiler ?? null,
          schluessel: aptEntry?.schluessel ?? null,
          anteil:     aptEntry?.anteil ?? null,
        };
      });

      // Use the same person-days figure already computed for the "Anzahl Personen"
      // cost lines (correctly accounts for mid-year resident-count changes) rather
      // than a separate, often-stale guess from the household-members list.
      const personLine = costLines.find(c => c.schluessel === "Anzahl Personen");
      const personDays = personLine?.anteil != null
        ? Number(personLine.anteil)
        : Number(tenant["residents-count"] ?? 1) * days;

      const priorYearOutstanding = (pendingPriorByTenant.get(tenantIdForPdf) ?? [])
        .map(p => ({ year: p.year, amount: p.pending }));

      const street     = selectedProperty.address ?? "";
      const postalCity = [selectedProperty["postal-code"], selectedProperty.city].filter(Boolean).join(" ");
      const landlordName       = selectedProperty["landlord-name"] ?? "";
      const landlordStreet     = selectedProperty["landlord-street"] ?? "";
      const landlordPostalCity = selectedProperty["landlord-postal-city"] ?? "";

      // Clamp tenant's period to the billing year for the PDF header
      const yearStart = new Date(year, 0, 1);
      const yearEnd   = new Date(year, 11, 31);
      const tStart    = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
      const tEnd      = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
      const effStart  = tStart < yearStart ? yearStart : tStart;
      const effEnd    = tEnd   > yearEnd   ? yearEnd   : tEnd;

      const bytes = await generateBillingPdf({
        senderName:          landlordName || selectedProperty.name || "Vermieter",
        senderStreet:        landlordStreet,
        senderPostalCity:    landlordPostalCity,
        senderAddress:       [landlordStreet, landlordPostalCity].filter(Boolean).join(", "),
        city:                selectedProperty.city ?? "",
        recipientName:       tenantDisplayName(tenant),
        recipientStreet:     street,
        recipientPostalCity: postalCity,
        propertyName:        selectedProperty.name,
        propertyAddress:     [street, postalCity].filter(Boolean).join(", "),
        apartmentCode:       selectedApt.code,
        year,
        iban:                selectedProperty.iban ?? ibanInput,
        bankName:            selectedProperty["bank-name"] ?? bankNameInput,
        costLines,
        prepayment,
        closingName:         landlordName || selectedProperty.name || "Vermieter",
        billingDays:         days,
        billingPeriodStart:  fmtGermanDate(effStart),
        billingPeriodEnd:    fmtGermanDate(effEnd),
        personDays,
        priorYearOutstanding,
      });

      const fname = tenantDisplayName(tenant).replace(/\s+/g, "_");
      downloadPdf(bytes, `Nebenkostenabrechnung_${selectedApt.code}_${fname}_${year}.pdf`);
    } finally {
      setGenerating(false);
    }
  };

  // ── Render helpers ────────────────────────────────────────────────────────

  const isOffDefaultYear = year !== defaultBillingYear;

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
      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y + 1)}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );

  const YearBanner = () => isOffDefaultYear ? (
    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
      <CalendarClock className="h-4 w-4 shrink-0" />
      <span className="flex-1">{t(year < defaultBillingYear ? "yearBanner.past" : "yearBanner.future", { year })}</span>
      <button
        className="text-xs font-semibold underline underline-offset-2 whitespace-nowrap hover:text-amber-900"
        onClick={() => setYear(defaultBillingYear)}
      >
        {t("yearBanner.returnTo", { year: defaultBillingYear })}
      </button>
    </div>
  ) : null;

  // ── View: property list ───────────────────────────────────────────────────

  if (!selectedPropertyId) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <FileText className="h-5 w-5 text-muted-foreground" />
            <h2 className="text-xl font-bold">{t("title")}</h2>
          </div>
          <YearNav />
        </div>
        <YearBanner />

        {properties.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noProperties")}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {properties.map((p: any) => (
              <Card
                key={p.id}
                className="cursor-pointer hover:border-primary transition-colors"
                onClick={() => setSelectedPropertyId(String(p.id))}
              >
                <CardContent className="pt-4 pb-4">
                  <p className="font-semibold">{p.name}</p>
                  {p.address && (
                    <p className="text-xs text-muted-foreground mt-1">{p.address}</p>
                  )}
                  <div className="mt-2 flex items-center gap-1 text-xs">
                    {p.iban ? (
                      <span className="flex items-center gap-1 text-green-600">
                        <CheckCircle2 className="h-3.5 w-3.5" /> IBAN
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-amber-600">
                        <XCircle className="h-3.5 w-3.5" /> {t("missingIban")}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── View: apartment list within property ──────────────────────────────────

  if (!selectedAptId) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => setSelectedPropertyId(null)}>
              <ChevronLeft className="h-4 w-4 mr-1" />
              {t("backToProperties")}
            </Button>
            <h2 className="text-xl font-bold">{selectedProperty?.name}</h2>
          </div>
          <YearNav />
        </div>
        <YearBanner />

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
                  <p className="font-mono">{selectedProperty?.iban || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("bankName")}</p>
                  <p>{selectedProperty?.["bank-name"] || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("landlordName")}</p>
                  <p>{selectedProperty?.["landlord-name"] || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("landlordStreet")}</p>
                  <p>{selectedProperty?.["landlord-street"] || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("landlordPostalCity")}</p>
                  <p>{selectedProperty?.["landlord-postal-city"] || "—"}</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {costsLoading ? (
          <p className="text-sm text-muted-foreground">{t("loading", { ns: "costs" })}</p>
        ) : propertyApts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noApartments")}</p>
        ) : (
          <Card>
            <CardContent className="p-0">
              {propertyApts.flatMap((apt: any) => {
                const yearStart = new Date(year, 0, 1);
                const yearEnd   = new Date(year, 11, 31);
                const aptTenantsInYear = tenants.filter((te: any) => {
                  if (String(te["apartment-id"]) !== String(apt.id)) return false;
                  const s = te["start-date"] ? new Date(te["start-date"] + "T00:00:00") : new Date(0);
                  const e = te["end-date"]   ? new Date(te["end-date"]   + "T00:00:00") : new Date(9999, 11, 31);
                  return s <= yearEnd && e >= yearStart;
                });

                if (aptTenantsInYear.length === 0) {
                  return [(
                    <div
                      key={apt.id}
                      className="flex items-center gap-3 px-4 py-3 border-b last:border-b-0 hover:bg-muted/30 cursor-pointer"
                      onClick={() => { setSelectedAptId(String(apt.id)); setSelectedTenantId(null); }}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold">{apt.code}</p>
                        <p className="text-xs text-muted-foreground">{t("noTenant")}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </div>
                  )];
                }

                return aptTenantsInYear.map((tenant: any) => {
                  const tStart   = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
                  const tEnd     = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : new Date(9999, 11, 31);
                  const effStart = tStart < yearStart ? yearStart : tStart;
                  const effEnd   = tEnd   > yearEnd   ? yearEnd   : tEnd;
                  const listDays = Math.round((effEnd.getTime() - effStart.getTime()) / 86400000) + 1;
                  return (
                    <div
                      key={`${apt.id}-${tenant.id}`}
                      className="flex items-center gap-3 px-4 py-3 border-b last:border-b-0 hover:bg-muted/30 cursor-pointer"
                      onClick={() => { setSelectedAptId(String(apt.id)); setSelectedTenantId(String(tenant.id)); }}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold">
                          {apt.code} — {tenantDisplayName(tenant)}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {fmtGermanDate(effStart)} – {fmtGermanDate(effEnd)}
                          <span className="ml-1.5">({listDays} Tage)</span>
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </div>
                  );
                });
              })}
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // ── View: single apartment readiness + generate ───────────────────────────

  const isLoading = aptCostsLoading || rentLoading;

  const computeAptShare = (key: string): number | null => {
    const aptEntry  = costEntryFor(aptCosts, key, year);
    if (!aptEntry) return null;
    const method    = lineMethod(key);
    const propTotal = effectiveCostValue(propertyCosts, key, year);
    const v = Number(aptEntry.verteiler ?? 0);
    const a = Number(aptEntry.anteil   ?? 0);
    if (method === "consumed") return Number(aptEntry.value);
    if (selectedApt?.special) {
      const specialKey = Number(selectedApt["special-key"]);
      if (!isNaN(specialKey) && a > 0) return a * (specialKey / 100);
    }
    if (propTotal != null && v > 0 && a > 0) return Math.min(propTotal * a / v, propTotal);
    return Number(aptEntry.value);
  };

  const totalAnnualShare = activeCostLines.reduce((sum, key) => {
    return sum + (computeAptShare(key) ?? 0);
  }, 0);

  const totalAnnualPropertyCosts = activeCostLines.reduce((sum, key) => {
    return sum + (effectiveCostValue(propertyCosts, key, year) ?? 0);
  }, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => { setSelectedAptId(null); setSelectedTenantId(null); }}>
            <ChevronLeft className="h-4 w-4 mr-1" />
            {t("backToApartments")}
          </Button>
          <h2 className="text-xl font-bold">
            {selectedProperty?.name} — {selectedApt?.code}
            {selectedTenant && ` — ${tenantDisplayName(selectedTenant)}`}
          </h2>
        </div>
        <YearNav />
      </div>
      <YearBanner />

      {/* Tenant(s) info */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <p className="text-xs text-muted-foreground mb-2">{t("tenant")}</p>
          {focusedTenants.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noTenant")}</p>
          ) : (
            <div className="space-y-1">
              {focusedTenants.map((tenant: any, i: number) => {
                const yearStart = new Date(year, 0, 1);
                const yearEnd   = new Date(year, 11, 31);
                const tStart    = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
                const tEnd      = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
                const effStart  = tStart < yearStart ? yearStart : tStart;
                const effEnd    = tEnd   > yearEnd   ? yearEnd   : tEnd;
                const days      = tenantDaysInYear(tenant, year);
                return (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="font-medium">{tenantDisplayName(tenant)}</span>
                    <span className="text-xs text-muted-foreground">
                      {fmtGermanDate(effStart)} – {fmtGermanDate(effEnd)}
                      <span className="ml-1.5 tabular-nums">({days} Tage)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-3 pt-3 border-t grid grid-cols-2 gap-2 text-sm">
            <div>
              <p className="text-xs text-muted-foreground mb-0.5">IBAN</p>
              <p className="font-mono text-xs">{selectedProperty?.iban || "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-0.5">{t("bankName")}</p>
              <p>{selectedProperty?.["bank-name"] || "—"}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Laden...</p>
      ) : (
        <>
          {/* Readiness status */}
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold">{t("readiness")}</p>
                {isFullyReady ? (
                  <span className="flex items-center gap-1 text-xs text-green-600 font-medium">
                    <CheckCircle2 className="h-4 w-4" />
                    {t("ready")}
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-amber-600 font-medium">
                    <XCircle className="h-4 w-4" />
                    {t("notReady")}
                  </span>
                )}
              </div>
              {!isFullyReady && (
                <div className="flex flex-col gap-1.5">
                  {!hasTenant && (
                    <span className="flex items-center gap-1.5 text-xs text-amber-600">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      {t("missingTenant")}
                    </span>
                  )}
                  {!hasIban && (
                    <span className="flex items-center gap-1.5 text-xs text-amber-600">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      {t("missingIban")}
                    </span>
                  )}
                  {missingCostLines.map(key => (
                    <span key={key} className="flex items-center gap-1.5 text-xs text-amber-600">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      {t("missingShare")}: <span className="font-medium">{lineName(key)}</span>
                    </span>
                  ))}
                  {missingRentMonths.map(m => (
                    <span key={m} className="flex items-center gap-1.5 text-xs text-amber-600">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      {t("missingRentMonth")}: <span className="font-medium">
                        {new Date(year, m - 1).toLocaleString(i18n.language === "de" ? "de-DE" : "en-US", { month: "long" })}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Cost breakdown table — annual apartment-level shares */}
          <Card>
            <CardContent className="p-0">
              <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr] text-xs font-medium text-muted-foreground border-b px-4 py-2 gap-2">
                <span>{t("costLine")}</span>
                <span className="text-right">{t("total")}</span>
                <span className="text-right">{t("verteiler")}</span>
                <span className="text-right">{t("anteil", { defaultValue: "Anteil" })}</span>
                <span className="text-center">{t("schluessel")}</span>
                <span className="text-right">{t("share")}</span>
              </div>
              {activeCostLines.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {t("noCostLines")}
                </div>
              ) : (
                activeCostLines.map(key => {
                  const propTotal  = effectiveCostValue(propertyCosts, key, year);
                  const aptEntry   = costEntryFor(aptCosts, key, year);
                  const aptShare   = computeAptShare(key);
                  const verteiler  = aptEntry?.verteiler ?? "—";
                  const anteil     = aptEntry?.anteil ?? "—";
                  const schluessel = aptEntry?.schluessel ?? "—";
                  return (
                    <div key={key} className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr] text-sm px-4 py-2 border-b last:border-b-0 gap-2 items-center">
                      <span>{lineName(key)}</span>
                      <span className="text-right tabular-nums text-muted-foreground">
                        {propTotal != null ? `€ ${formatEur(propTotal)}` : "—"}
                      </span>
                      <span className="text-right tabular-nums text-muted-foreground">{verteiler}</span>
                      <span className="text-right tabular-nums text-muted-foreground">{anteil}</span>
                      <span className="text-center text-muted-foreground leading-tight">{schluessel}</span>
                      <span className="text-right tabular-nums">
                        {aptShare != null ? `€ ${formatEur(aptShare)}` : "—"}
                      </span>
                    </div>
                  );
                })
              )}
              <div className="flex items-center justify-between px-4 py-2 border-t border-dashed text-sm text-muted-foreground">
                <span>{t("totalPropertyCosts", { defaultValue: "Gesamtkosten" })}</span>
                <span className="tabular-nums">€ {formatEur(totalAnnualPropertyCosts)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2 border-t text-sm">
                <span className="font-medium">{t("totalCosts")}</span>
                <span className="tabular-nums font-medium">€ {formatEur(totalAnnualShare)}</span>
              </div>
            </CardContent>
          </Card>

          {/* Per-tenant prorated billing */}
          {perTenantInfo.length > 0 && (
            <Card>
              <CardContent className="p-0">
                <div className="grid grid-cols-[2fr_1fr_1fr_1fr_auto] text-xs font-medium text-muted-foreground border-b px-4 py-2 gap-2">
                  <span>{t("tenant")}</span>
                  <span className="text-right">{t("share")}</span>
                  <span className="text-right">{t("prepayment")}</span>
                  <span className="text-right">{t("netPayment")}</span>
                  <span />
                </div>
                {perTenantInfo.map((info, i) => {
                  const tenantId   = String(info.tenant.id ?? info.tenant["db/id"] ?? "");
                  const aptId      = String(selectedAptId ?? "");
                  const rowKey     = `${tenantId}-${year}`;
                  const tenantSettlements = nebenkostenSettlements.filter(
                    s => String(s["apartment-id"]) === aptId && String(s["tenant-id"]) === tenantId && Number(s.year) === year
                  );
                  const totalSettled = tenantSettlements.reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
                  const remaining    = info.net > 0 ? Math.max(0, info.net - totalSettled) : 0;
                  const defaultAmount = remaining > 0 ? remaining : (info.net > 0 ? info.net : 0);
                  const settlementForm = settlementForms[rowKey] ?? null;
                  const outstandingMarker = nkOutstandings.find(o =>
                    String(o["apartment-id"]) === aptId && String(o["tenant-id"]) === tenantId && Number(o.year) === year) ?? null;
                  const pendingPriorForTenant = pendingPriorByTenant.get(tenantId) ?? [];
                  const totalPendingPriorForTenant = pendingPriorForTenant.reduce((sum, p) => sum + p.pending, 0);
                  const combinedNet = info.net + totalPendingPriorForTenant;

                  return (
                    <div key={i} className="border-b last:border-b-0">
                      <div className="grid grid-cols-[2fr_1fr_1fr_1fr_auto] items-center px-4 py-3 gap-2">
                        <div>
                          <p className="text-sm font-medium">{tenantDisplayName(info.tenant)}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">{info.days} Tage ({Math.round(info.ratio * 100)}%)</p>
                        </div>
                        <span className="text-right tabular-nums text-sm">
                          € {formatEur(info.proratedTotal)}
                        </span>
                        <span className="text-right tabular-nums text-sm text-muted-foreground">
                          − € {formatEur(info.prepayment)}
                        </span>
                        <div className="text-right">
                          <span className={`tabular-nums text-sm font-semibold ${combinedNet >= 0 ? "text-destructive" : "text-green-600"}`}>
                            € {formatEur(Math.abs(combinedNet))}
                          </span>
                          <p className={`text-xs ${combinedNet >= 0 ? "text-muted-foreground" : "text-green-600"}`}>
                            {combinedNet < 0 ? "Gutschrift" : "Nachzahlung"}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          disabled={!info.canGenerate || generating}
                          onClick={() => handleGenerateForTenant(info)}
                          className="h-7 gap-1.5 shrink-0"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {generating ? t("generating") : t("generate")}
                        </Button>
                      </div>

                      {/* Outstanding balances from previous years — folded into the Nachzahlung/Gutschrift above */}
                      {pendingPriorForTenant.length > 0 && (
                        <div className="px-4 pb-1 space-y-1">
                          {pendingPriorForTenant.map(p => (
                            <div key={p.year} className="flex items-center justify-between text-sm">
                              <span className="text-muted-foreground">{t("settlement.pendingFrom", { year: p.year })}</span>
                              <span className="tabular-nums text-muted-foreground">€ {formatEur(p.pending)}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Settlement tracking — always available so a payment can be recorded for any year */}
                      <div className="px-4 pb-3 space-y-1.5">
                          {tenantSettlements.map(s => (
                            <div key={s.id} className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/40 rounded px-2 py-1">
                              <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                              <span className="flex-1">{t("settlement.paid")} {s.date}: <span className="font-medium tabular-nums text-foreground">€ {formatEur(Number(s.amount))}</span></span>
                              {s.notes && <span className="truncate max-w-[120px]">{s.notes}</span>}
                              {onDeleteNebenkostenSettlement && (
                                <button className="ml-1 hover:text-destructive" onClick={() => onDeleteNebenkostenSettlement(String(s.id))}>
                                  <XCircle className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                          {totalSettled > 0 && (
                            <div className="flex items-center gap-2 text-xs px-2">
                              <span className="text-muted-foreground">{t("settlement.remaining")}:</span>
                              <span className={`font-semibold tabular-nums ${remaining === 0 ? "text-green-600" : "text-destructive"}`}>
                                € {formatEur(remaining)}
                              </span>
                              {remaining === 0 && <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-3 mt-1">
                            {/* Nothing to collect when the tenant is owed a Gutschrift */}
                            {!settlementForm && onAddNebenkostenSettlement && combinedNet >= 0 && (
                              <button
                                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                                onClick={() => setSettlementForms(prev => ({ ...prev, [rowKey]: { date: new Date().toISOString().split("T")[0], amount: defaultAmount > 0 ? defaultAmount.toFixed(2) : "", notes: "" } }))}
                              >
                                <CalendarClock className="h-3.5 w-3.5" />
                                {t("settlement.add")}
                              </button>
                            )}
                            {outstandingMarker && (() => {
                              const isManual = outstandingMarker.source === "manual";
                              return (
                                <span
                                  className="flex items-center gap-1.5 text-xs text-amber-700 min-w-0"
                                  title={t(isManual ? "settlement.markedUnpaidManual" : "settlement.markedUnpaid", { amount: formatEur(Number(outstandingMarker.amount ?? 0)) })}
                                >
                                  <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    {t(isManual ? "settlement.markedUnpaidManualShort" : "settlement.markedUnpaidShort", { year, amount: formatEur(Number(outstandingMarker.amount ?? 0)) })}
                                  </span>
                                  {onUnmarkNkOutstanding && (
                                    <button className="underline hover:no-underline shrink-0"
                                      onClick={() => onUnmarkNkOutstanding(String(outstandingMarker.id))}>
                                      {t("settlement.unmark")}
                                    </button>
                                  )}
                                </span>
                              );
                            })()}
                            {/* No marker yet, or only a manual placeholder — the system-computed
                                remaining balance can (re)mark it, overriding any manual entry. */}
                            {(!outstandingMarker || outstandingMarker.source === "manual") &&
                              remaining > 0.005 && onMarkNkOutstanding && (
                                <button
                                  className="flex items-center gap-1 text-xs text-amber-700 hover:text-amber-900 font-medium shrink-0"
                                  title={outstandingMarker ? t("settlement.useCalculatedAmount", { amount: formatEur(remaining) }) : t("settlement.markUnpaid")}
                                  onClick={() => onMarkNkOutstanding({
                                    apartmentId: aptId,
                                    tenantId,
                                    year,
                                    amount: remaining,
                                    date: new Date().toISOString().split("T")[0],
                                    source: "system",
                                  })}
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  {outstandingMarker ? t("settlement.useCalculatedAmountShort") : t("settlement.markUnpaidShort")}
                                </button>
                              )}
                          </div>
                          {settlementForm && (
                            <div className="flex flex-wrap items-end gap-2 pt-1">
                              <div className="space-y-0.5">
                                <p className="text-[10px] text-muted-foreground">{t("settlement.date")}</p>
                                <Input className="h-7 text-xs w-32" type="date"
                                  value={settlementForm.date}
                                  onChange={e => setSettlementForms(prev => ({ ...prev, [rowKey]: { ...prev[rowKey]!, date: e.target.value } }))} />
                              </div>
                              <div className="space-y-0.5">
                                <p className="text-[10px] text-muted-foreground">{t("settlement.amount")}</p>
                                <Input className="h-7 text-xs w-24" type="number" step="0.01" min="0"
                                  value={settlementForm.amount}
                                  onChange={e => setSettlementForms(prev => ({ ...prev, [rowKey]: { ...prev[rowKey]!, amount: e.target.value } }))} />
                              </div>
                              <div className="space-y-0.5 flex-1 min-w-[100px]">
                                <p className="text-[10px] text-muted-foreground">{t("settlement.notes")}</p>
                                <Input className="h-7 text-xs" placeholder="optional"
                                  value={settlementForm.notes}
                                  onChange={e => setSettlementForms(prev => ({ ...prev, [rowKey]: { ...prev[rowKey]!, notes: e.target.value } }))} />
                              </div>
                              <Button size="sm" className="h-7 text-xs"
                                disabled={!settlementForm.date || !settlementForm.amount}
                                onClick={() => {
                                  onAddNebenkostenSettlement?.({
                                    apartmentId: aptId,
                                    tenantId,
                                    year,
                                    amount: parseFloat(settlementForm.amount),
                                    date: settlementForm.date,
                                    notes: settlementForm.notes || undefined,
                                  });
                                  setSettlementForms(prev => ({ ...prev, [rowKey]: null }));
                                }}>
                                {t("settlement.save")}
                              </Button>
                              <Button size="sm" variant="ghost" className="h-7 text-xs"
                                onClick={() => setSettlementForms(prev => ({ ...prev, [rowKey]: null }))}>
                                {t("settlement.cancel")}
                              </Button>
                            </div>
                          )}
                        </div>

                      {/* Manual opening balance from a previous year — for data the system never computed (e.g. first-time setup) */}
                      {onMarkNkOutstanding && (() => {
                        const form = manualPriorForms[tenantId] ?? null;
                        if (!form) {
                          return (
                            <div className="px-4 pb-3">
                              <button
                                className="flex items-center gap-1 text-xs text-amber-700 hover:text-amber-900 underline underline-offset-2"
                                onClick={() => setManualPriorForms(prev => ({ ...prev, [tenantId]: { year: String(year - 1), amount: "" } }))}
                              >
                                <CalendarClock className="h-3.5 w-3.5" />
                                {t("settlement.addManualPrior")}
                              </button>
                            </div>
                          );
                        }
                        const formYear = parseInt(form.year, 10);
                        // A manual entry is only meaningful for a year this tenant actually
                        // rented the apartment (per their recorded dates) — otherwise there's
                        // nothing to record a balance against, and the entry would silently
                        // never surface anywhere (pendingPriorByTenant excludes it too).
                        const noResidency = !isNaN(formYear) && tenantDaysInYear(info.tenant, formYear) <= 0;
                        return (
                          <div className="px-4 pb-3">
                              <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-2">
                                <p className="text-[11px] leading-snug text-amber-800">{t("settlement.manualPriorWarning")}</p>
                                <div className="flex flex-wrap items-end gap-2">
                                  <div className="space-y-0.5">
                                    <p className="text-[10px] text-muted-foreground">{t("settlement.year")}</p>
                                    <Input className="h-7 text-xs w-20" type="number" step="1" max={year - 1}
                                      value={form.year}
                                      onChange={e => setManualPriorForms(prev => ({ ...prev, [tenantId]: { ...prev[tenantId]!, year: e.target.value } }))} />
                                  </div>
                                  <div className="space-y-0.5">
                                    <p className="text-[10px] text-muted-foreground">{t("settlement.amount")}</p>
                                    <Input className="h-7 text-xs w-24" type="number" step="0.01" min="0"
                                      value={form.amount}
                                      onChange={e => setManualPriorForms(prev => ({ ...prev, [tenantId]: { ...prev[tenantId]!, amount: e.target.value } }))} />
                                  </div>
                                  <Button size="sm" className="h-7 text-xs"
                                    disabled={!form.year || !form.amount || isNaN(formYear) || formYear >= year || noResidency}
                                    onClick={() => {
                                      onMarkNkOutstanding({
                                        apartmentId: aptId,
                                        tenantId,
                                        year: parseInt(form.year, 10),
                                        amount: parseFloat(form.amount),
                                        date: new Date().toISOString().split("T")[0],
                                        source: "manual",
                                      });
                                      setManualPriorForms(prev => ({ ...prev, [tenantId]: null }));
                                    }}>
                                    {t("settlement.save")}
                                  </Button>
                                  <Button size="sm" variant="ghost" className="h-7 text-xs"
                                    onClick={() => setManualPriorForms(prev => ({ ...prev, [tenantId]: null }))}>
                                    {t("settlement.cancel")}
                                  </Button>
                                </div>
                                {noResidency && (
                                  <p className="text-[11px] leading-snug text-destructive">
                                    {t("settlement.manualPriorNoResidency", { year: formYear })}
                                  </p>
                                )}
                              </div>
                          </div>
                        );
                      })()}

                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
