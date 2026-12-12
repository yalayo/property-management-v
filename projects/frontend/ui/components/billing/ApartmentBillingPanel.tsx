import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, XCircle, FileText, Pencil, CalendarClock } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils";
import { generateBillingPdf, downloadPdf } from "./pdfGenerator";
import type { CostLineItem } from "./pdfGenerator";

// ── Helpers (mirrored from NebenkostenAbrechnung for component isolation) ──────

function formatEur(v: number) {
  return v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function costEntryForYear(costs: any[], lineKey: string, year: number) {
  return costs.find((c: any) => c.line === lineKey && Number(c.year) === year) ?? null;
}

function effectiveCostVal(costs: any[], lineKey: string, year: number): number | null {
  const exact = costEntryForYear(costs, lineKey, year);
  if (exact) return Number(exact.value);
  const inherited = [...costs]
    .filter((c: any) => c.line === lineKey && Number(c.year) < year)
    .sort((a: any, b: any) => Number(b.year) - Number(a.year))[0];
  return inherited ? Number(inherited.value) : null;
}

function isLeapYear(y: number) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function tenantDaysInYear(tenant: any, year: number): number {
  const yearStart = new Date(year, 0, 1);
  const yearEnd   = new Date(year, 11, 31);
  const start = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
  const end   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
  const effStart = start < yearStart ? yearStart : start;
  const effEnd   = end   > yearEnd   ? yearEnd   : end;
  return Math.max(0, Math.round((effEnd.getTime() - effStart.getTime()) / 86400000) + 1);
}

function tenantActiveMonthsFor(tenant: any, year: number): number[] {
  const start = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : null;
  const end   = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : null;
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const mStart   = new Date(year, m - 1, 1);
    const mEnd     = new Date(year, m, 0);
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

// ── Types ─────────────────────────────────────────────────────────────────────

type Props = {
  year: number;
  property?: any;
  apartment?: any;
  tenants?: any[];
  aptCosts?: any[];
  propertyCosts?: any[];
  expenseTypes?: any[];
  rentPayments?: any[];
  isLoading?: boolean;
  propertySaving?: boolean;
  onEditProperty?: (id: string, data: any) => void;
  nebenkostenSettlements?: any[];
  onAddNebenkostenSettlement?: (data: any) => void;
  onDeleteNebenkostenSettlement?: (id: string) => void;
  nkOutstandings?: any[];
  onMarkNkOutstanding?: (data: any) => void;
  onUnmarkNkOutstanding?: (id: string) => void;
};

// ── Component ─────────────────────────────────────────────────────────────────

export default function ApartmentBillingPanel({
  year,
  property,
  apartment,
  tenants = [],
  aptCosts = [],
  propertyCosts = [],
  expenseTypes = [],
  rentPayments = [],
  isLoading,
  propertySaving,
  onEditProperty,
  nebenkostenSettlements = [],
  onAddNebenkostenSettlement,
  onDeleteNebenkostenSettlement,
  nkOutstandings = [],
  onMarkNkOutstanding,
  onUnmarkNkOutstanding,
}: Props) {
  const { t, i18n } = useTranslation("abrechnung");
  const [generating, setGenerating] = useState(false);
  const [selectedTenantIdx, setSelectedTenantIdx] = useState(0);
  const [editingBankInfo, setEditingBankInfo] = useState(false);
  const [ibanInput, setIbanInput] = useState("");
  const [bankNameInput, setBankNameInput] = useState("");
  const [landlordNameInput, setLandlordNameInput] = useState("");
  const [landlordStreetInput, setLandlordStreetInput] = useState("");
  const [landlordPostalCityInput, setLandlordPostalCityInput] = useState("");
  const [settlementForms, setSettlementForms] = useState<Record<string, { date: string; amount: string; notes: string } | null>>({});
  const [manualPriorForms, setManualPriorForms] = useState<Record<string, { year: string; amount: string } | null>>({});

  // Reset tab when year or apartment changes
  useEffect(() => { setSelectedTenantIdx(0); }, [year, apartment?.id]);

  // Sync bank info inputs when property changes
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

  // Expense type name + method maps
  const expenseTypeMap = useMemo(() => {
    const m: Record<string, string> = {};
    expenseTypes.forEach((et: any) => {
      m[et.key] = (i18n.language === "de" ? et["name-de"] : et["name-en"]) || et.name || et.key;
    });
    return m;
  }, [expenseTypes, i18n.language]);

  const expenseTypeMethodMap = useMemo(() => {
    const m: Record<string, string> = {};
    expenseTypes.forEach((et: any) => { m[et.key] = et["distribution-method"] ?? "living-area"; });
    return m;
  }, [expenseTypes]);

  const lineName   = (key: string) => expenseTypeMap[key]       ?? key;
  const lineMethod = (key: string) => expenseTypeMethodMap[key] ?? "living-area";

  // For a "special" apartment, displayed Verteiler/Schlüssel are overridden the same
  // way as the Kosten tab: Verteiler is fixed at 100 for non-Verbrauch lines, and
  // Schlüssel always reads "Wohnfläche" there (Verbrauch lines keep "Verbraucht" and
  // their own manually-entered Verteiler/value). Non-special apartments are untouched.
  const displayVerteilerFor = (method: string, rawVerteiler: any): string | number | null => {
    if (apartment?.special && method !== "consumed") return "100";
    return rawVerteiler ?? null;
  };
  const displaySchluesselFor = (method: string, rawSchluessel: any): string | null => {
    if (apartment?.special) return method === "consumed" ? "Verbraucht" : "Wohnfläche";
    return rawSchluessel ?? null;
  };

  // Tenants for this apartment active in this year
  const tenantsForApt = useMemo(() => {
    if (!apartment) return [] as any[];
    const yearStart = new Date(year, 0, 1);
    const yearEnd   = new Date(year, 11, 31);
    return tenants.filter((tn: any) => {
      if (String(tn["apartment-id"]) !== String(apartment.id)) return false;
      const s = tn["start-date"] ? new Date(tn["start-date"] + "T00:00:00") : new Date(0);
      const e = tn["end-date"]   ? new Date(tn["end-date"]   + "T00:00:00") : new Date(9999, 11, 31);
      return s <= yearEnd && e >= yearStart;
    });
  }, [tenants, apartment, year]);

  const isMultiTenant = tenantsForApt.length > 1;

  // Unique cost lines from propertyCosts with any entry ≤ year
  const activeCostLines = useMemo(() => {
    const keys = new Set<string>();
    propertyCosts.forEach((c: any) => { if (Number(c.year) <= year) keys.add(c.line); });
    return [...keys];
  }, [propertyCosts, year]);

  // Paid months (rent payments) for this year
  const paidMonths = useMemo(
    () => new Set(rentPayments.filter((r: any) => Number(r.year) === year).map((r: any) => Number(r.month))),
    [rentPayments, year]
  );

  // Cost lines without an apt-cost entry for this exact year
  const missingCostLines = useMemo(
    () => activeCostLines.filter(key => !costEntryForYear(aptCosts, key, year)),
    [activeCostLines, aptCosts, year]
  );

  const hasTenant = tenantsForApt.length > 0;
  const hasIban   = !!(property?.iban);

  // Per-tenant billing calculation (prorated days + cost breakdown + missing months)
  const perTenantInfo = useMemo(() => {
    const yearDays = isLeapYear(year) ? 366 : 365;
    return tenantsForApt.map((tenant: any) => {
      const days   = tenantDaysInYear(tenant, year);
      const ratio  = days / yearDays;
      const months = tenantActiveMonthsFor(tenant, year);
      const missingMonths = months.filter(m => !paidMonths.has(m));
      const tenantId = String(tenant.id);
      const costBreakdown = activeCostLines.map(key => {
        const tenantEntry = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && String(c["tenant-id"]) === tenantId) ?? null;
        const baseEntry   = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && c["tenant-id"] == null) ?? null;
        const entry    = tenantEntry ?? baseEntry ?? null;
        const value    = Number(entry?.value ?? 0);
        const method   = lineMethod(key);
        const propTotal  = effectiveCostVal(propertyCosts, key, year) ?? 0;
        const verteiler  = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
        const anteil     = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
        const share = (() => {
          if (method === "consumed") return value;
          // A "special" apartment fixes Verteiler at 100 and Anteil at the
          // apartment's own (live) Besondersverteilungsschlüssel — same formula
          // as the Kosten tab, using the current value rather than a possibly
          // stale stored anteil.
          if (apartment?.special) {
            const specialKey = Number(apartment["special-key"]);
            return (!isNaN(specialKey) && propTotal > 0) ? propTotal * specialKey / 100 * ratio : 0;
          }
          if (propTotal > 0 && verteiler > 0 && anteil > 0) {
            return propTotal * anteil / verteiler * ratio;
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
  }, [tenantsForApt, year, paidMonths, rentPayments, activeCostLines, aptCosts, hasIban, missingCostLines, apartment]);

  // Selected tenant (clamped to valid range)
  const selectedInfo = perTenantInfo.length > 0
    ? perTenantInfo[Math.min(selectedTenantIdx, perTenantInfo.length - 1)]
    : null;

  // Readiness for the currently selected tenant
  const isReady =
    hasTenant &&
    hasIban &&
    activeCostLines.length > 0 &&
    missingCostLines.length === 0 &&
    (selectedInfo?.missingMonths.length ?? 0) === 0;

  // Totals (property-level, shown once in table footer)
  const totalAnnualPropertyCosts = activeCostLines.reduce(
    (sum, key) => sum + (effectiveCostVal(propertyCosts, key, year) ?? 0), 0
  );

  // ── Pending Nachzahlungen from previous years ─────────────────────────────
  // Recomputes each prior year's net (same share logic as perTenantInfo) and
  // subtracts recorded settlement payments; only positive remainders count.
  // An explicit nk-outstanding marker fixes the amount at marking time and
  // takes precedence over the recomputed net.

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
      const entry     = tenantEntry ?? baseEntry ?? null;
      const value     = Number(entry?.value ?? 0);
      const method    = lineMethod(key);
      const propTotal = effectiveCostVal(propertyCosts, key, y) ?? 0;
      const verteiler = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
      const anteil    = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
      const specialKey = Number(apartment?.["special-key"]);
      if (method === "consumed") prorated += value;
      else if (apartment?.special) {
        if (!isNaN(specialKey) && propTotal > 0) prorated += propTotal * specialKey / 100 * ratio;
      }
      else if (propTotal > 0 && verteiler > 0 && anteil > 0) prorated += propTotal * anteil / verteiler * ratio;
      else prorated += value * ratio;
    }

    const paidInY = new Set(
      rentPayments.filter((r: any) => Number(r.year) === y).map((r: any) => Number(r.month))
    );
    const prepaymentY = tenantActiveMonthsFor(tenant, y)
      .filter(m => paidInY.has(m))
      .reduce((sum, m) => {
        const pmt = rentPayments.find((r: any) => Number(r.year) === y && Number(r.month) === m);
        if (pmt?.["not-paid"]) return sum;
        return sum + Number(pmt?.["nebenkosten-warm"] ?? 0);
      }, 0);
    return prorated - prepaymentY;
  };

  /** tenantId → [{year, pending}] for prior years with an unpaid Nachzahlung. */
  const pendingPriorByTenant = useMemo(() => {
    const result = new Map<string, { year: number; pending: number }[]>();
    const aptId = apartment ? String(apartment.id) : null;
    if (!aptId) return result;
    for (const tenant of tenantsForApt) {
      const tenantId = String(tenant.id);
      const markerYears = nkOutstandings
        .filter(o => String(o["apartment-id"]) === aptId && String(o["tenant-id"]) === tenantId)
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
          String(o["apartment-id"]) === aptId && String(o["tenant-id"]) === tenantId && Number(o.year) === py);
        const base = marker != null ? Number(marker.amount ?? 0) : computeTenantNetForYear(tenant, py);
        if (base == null || base <= 0.005) continue;
        const settled = nebenkostenSettlements
          .filter(s => String(s["apartment-id"]) === aptId && String(s["tenant-id"]) === tenantId && Number(s.year) === py)
          .reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
        const pending = base - settled;
        if (pending > 0.005) pendings.push({ year: py, pending });
      }
      if (pendings.length > 0) result.set(tenantId, pendings);
    }
    return result;
  }, [tenantsForApt, apartment, year, propertyCosts, aptCosts, rentPayments, nebenkostenSettlements, nkOutstandings]);

  // Keep "system"-sourced markers in sync with the live computation. Unlike a
  // manual entry (a placeholder for a year the system has no data for, meant
  // to stay fixed), a system marker was derived FROM a computation — if the
  // underlying cost/tenant data for that year is corrected afterwards, the
  // remembered amount goes stale while still feeding this and future years'
  // Nachzahlung totals. Re-upserts (persists) the fresh amount automatically.
  const syncingNkOutstanding = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!apartment || !onMarkNkOutstanding) return;
    const aptId = String(apartment.id);
    for (const marker of nkOutstandings) {
      // Markers created before the "source" field existed have no value here
      // at all — they were all created through the computed "mark unpaid"
      // flow, so treat missing source the same as "system". Only an explicit
      // "manual" is exempt from auto-sync.
      if (String(marker["apartment-id"]) !== aptId || marker.source === "manual") continue;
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
        .filter(s => String(s["apartment-id"]) === aptId && String(s["tenant-id"]) === String(marker["tenant-id"]) && Number(s.year) === my)
        .reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
      const live = net - settled;
      if (live <= 0.005) continue;
      const stored = Number(marker.amount ?? 0);
      const key = `${aptId}:${marker["tenant-id"]}:${my}`;
      if (Math.abs(live - stored) <= 0.005) { syncingNkOutstanding.current.delete(key); continue; }
      if (syncingNkOutstanding.current.has(key)) continue;
      syncingNkOutstanding.current.add(key);
      onMarkNkOutstanding({
        apartmentId: aptId,
        tenantId: String(marker["tenant-id"]),
        year: my,
        amount: live,
        date: new Date().toISOString().split("T")[0],
        source: "system",
      });
    }
  }, [nkOutstandings, tenants, apartment, propertyCosts, aptCosts, rentPayments, nebenkostenSettlements, onMarkNkOutstanding]);

  // Prior-year outstanding balances folded into this year's Nachzahlung/Gutschrift
  const selectedPendingPrior = selectedInfo
    ? (pendingPriorByTenant.get(String(selectedInfo.tenant.id ?? "")) ?? [])
    : [];
  const selectedTotalPendingPrior = selectedPendingPrior.reduce((sum, p) => sum + p.pending, 0);
  const selectedCombinedNet = (selectedInfo?.net ?? 0) + selectedTotalPendingPrior;

  // ── PDF generation ────────────────────────────────────────────────────────

  const handleGenerateForTenant = async (info: typeof perTenantInfo[0]) => {
    if (!property || !apartment) return;
    setGenerating(true);
    try {
      const { tenant, days, ratio, prepayment } = info;
      const tenantId = String(tenant.id);
      const costLines: CostLineItem[] = activeCostLines.map(key => {
        const tenantEntry = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && String(c["tenant-id"]) === tenantId) ?? null;
        const baseEntry   = aptCosts.find((c: any) => c.line === key && Number(c.year) === year && c["tenant-id"] == null) ?? null;
        const aptEntry    = tenantEntry ?? baseEntry ?? null;
        const method    = lineMethod(key);
        const propTotal = effectiveCostVal(propertyCosts, key, year) ?? 0;
        const verteiler = Number(tenantEntry?.verteiler ?? baseEntry?.verteiler ?? 0);
        const anteil    = Number(tenantEntry?.anteil    ?? baseEntry?.anteil    ?? 0);
        const fullShare = Number(aptEntry?.value ?? 0);
        const specialKey = Number(apartment?.["special-key"]);
        const share = (() => {
          if (method === "consumed") return fullShare;
          if (apartment?.special) {
            return (!isNaN(specialKey) && propTotal > 0) ? propTotal * specialKey / 100 * ratio : 0;
          }
          if (propTotal > 0 && verteiler > 0 && anteil > 0) return propTotal * anteil / verteiler * ratio;
          return fullShare * ratio;
        })();
        return {
          name:       lineName(key),
          total:      propTotal > 0 ? propTotal : null,
          share,
          verteiler:  displayVerteilerFor(method, aptEntry?.verteiler),
          schluessel: displaySchluesselFor(method, aptEntry?.schluessel),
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

      const priorYearOutstanding = (pendingPriorByTenant.get(tenantId) ?? [])
        .map(p => ({ year: p.year, amount: p.pending }));

      const street             = property.address ?? "";
      const postalCity         = [property["postal-code"], property.city].filter(Boolean).join(" ");
      const landlordStreet     = property["landlord-street"]      || street;
      const landlordPostalCity = property["landlord-postal-city"] || postalCity;

      const yearStart = new Date(year, 0, 1);
      const yearEnd   = new Date(year, 11, 31);
      const tStart    = tenant["start-date"] ? new Date(tenant["start-date"] + "T00:00:00") : yearStart;
      const tEnd      = tenant["end-date"]   ? new Date(tenant["end-date"]   + "T00:00:00") : yearEnd;
      const effStart  = tStart < yearStart ? yearStart : tStart;
      const effEnd    = tEnd   > yearEnd   ? yearEnd   : tEnd;

      const bytes = await generateBillingPdf({
        senderName:          property.name ?? "Vermieter",
        senderStreet:        landlordStreet,
        senderPostalCity:    landlordPostalCity,
        senderAddress:       [landlordStreet, landlordPostalCity].filter(Boolean).join(", "),
        city:                property.city ?? "",
        recipientName:       tenantDisplayName(tenant),
        recipientStreet:     street,
        recipientPostalCity: postalCity,
        propertyName:        property.name,
        propertyAddress:     [street, postalCity].filter(Boolean).join(", "),
        apartmentCode:       apartment.code,
        year,
        iban:                property.iban ?? "",
        bankName:            property["bank-name"] ?? "",
        costLines,
        prepayment,
        closingName:         property["landlord-name"] || property.name || "Vermieter",
        billingDays:         days,
        billingPeriodStart:  fmtGermanDate(effStart),
        billingPeriodEnd:    fmtGermanDate(effEnd),
        personDays,
        priorYearOutstanding,
      });

      const fname = tenantDisplayName(tenant).replace(/\s+/g, "_");
      downloadPdf(bytes, `Nebenkostenabrechnung_${apartment.code}_${fname}_${year}.pdf`);
    } finally {
      setGenerating(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────

  if (isLoading) {
    return <p className="text-sm text-muted-foreground py-8 text-center">Laden…</p>;
  }

  const monthName = (m: number) =>
    new Date(year, m - 1).toLocaleString(i18n.language === "de" ? "de-DE" : "en-US", { month: "long" });

  return (
    <div className="space-y-4">
      {/* Tenant overview card */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <p className="text-xs text-muted-foreground mb-2">{t("tenant")}</p>
          {tenantsForApt.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noTenant")}</p>
          ) : (
            <div className="space-y-1">
              {tenantsForApt.map((tenant: any, i: number) => {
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
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {fmtGermanDate(effStart)} – {fmtGermanDate(effEnd)}
                      <span className="ml-1.5">({days} {t("days", { defaultValue: "Tage" })})</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-3 pt-3 border-t">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("bankInfo")}</p>
              {!editingBankInfo && (
                <Button variant="ghost" size="sm" className="h-6 gap-1 text-xs" onClick={() => setEditingBankInfo(true)}>
                  <Pencil className="h-3 w-3" />
                  {t("editBankInfo")}
                </Button>
              )}
            </div>
            {editingBankInfo ? (
              <div className="space-y-2">
                <div className="flex gap-2 items-center">
                  <span className="text-xs w-28 text-muted-foreground shrink-0">{t("iban")}</span>
                  <Input value={ibanInput} onChange={e => setIbanInput(e.target.value)} placeholder={t("ibanPlaceholder")} className="h-7 text-sm flex-1" />
                </div>
                <div className="flex gap-2 items-center">
                  <span className="text-xs w-28 text-muted-foreground shrink-0">{t("bankName")}</span>
                  <Input value={bankNameInput} onChange={e => setBankNameInput(e.target.value)} placeholder={t("bankNamePlaceholder")} className="h-7 text-sm flex-1" />
                </div>
                <div className="flex gap-2 items-center">
                  <span className="text-xs w-28 text-muted-foreground shrink-0">{t("landlordName")}</span>
                  <Input value={landlordNameInput} onChange={e => setLandlordNameInput(e.target.value)} placeholder={t("landlordNamePlaceholder")} className="h-7 text-sm flex-1" />
                </div>
                <div className="flex gap-2 items-center">
                  <span className="text-xs w-28 text-muted-foreground shrink-0">{t("landlordStreet")}</span>
                  <Input value={landlordStreetInput} onChange={e => setLandlordStreetInput(e.target.value)} placeholder={t("landlordStreetPlaceholder")} className="h-7 text-sm flex-1" />
                </div>
                <div className="flex gap-2 items-center">
                  <span className="text-xs w-28 text-muted-foreground shrink-0">{t("landlordPostalCity")}</span>
                  <Input value={landlordPostalCityInput} onChange={e => setLandlordPostalCityInput(e.target.value)} placeholder={t("landlordPostalCityPlaceholder")} className="h-7 text-sm flex-1" />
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
                  <p className="font-mono text-xs">{property?.iban || "—"}</p>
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
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground">{t("landlordPostalCity")}</p>
                  <p>{property?.["landlord-postal-city"] || "—"}</p>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Tenant tab selector — only when multiple tenants in the year */}
      {isMultiTenant && (
        <div className="flex gap-0 border-b">
          {perTenantInfo.map((info, i) => (
            <button
              key={i}
              className={cn(
                "pb-2 px-4 text-sm font-medium border-b-2 transition-colors",
                selectedTenantIdx === i
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setSelectedTenantIdx(i)}
            >
              {tenantDisplayName(info.tenant)}
              <span className="ml-1.5 text-xs opacity-60">
                ({info.days} {t("days", { defaultValue: "Tage" })})
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Status card — per tenant when multi-tenant, apartment-level when single */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold">{t("readiness")}</p>
            {isReady ? (
              <span className="flex items-center gap-1 text-xs text-green-600 font-medium">
                <CheckCircle2 className="h-4 w-4" /> {t("ready")}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs text-amber-600 font-medium">
                <XCircle className="h-4 w-4" /> {t("notReady")}
              </span>
            )}
          </div>
          {!isReady && (
            <div className="flex flex-col gap-1.5">
              {!hasTenant && <Missing label={t("missingTenant")} />}
              {!hasIban   && <Missing label={t("missingIban")} />}
              {activeCostLines.length === 0 && <Missing label={t("noCostLines")} />}
              {missingCostLines.map(key => (
                <Missing key={key} label={`${t("missingShare")}: ${lineName(key)}`} />
              ))}
              {(selectedInfo?.missingMonths ?? []).map(m => (
                <Missing key={m} label={`${t("missingRentMonth")}: ${monthName(m)}`} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cost breakdown — "Ihr Anteil" shows the selected tenant's prorated share */}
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
            <div className="px-4 py-6 text-center text-sm text-muted-foreground">{t("noCostLines")}</div>
          ) : (
            activeCostLines.map(key => {
              const propTotal = effectiveCostVal(propertyCosts, key, year);
              const aptEntry  = costEntryForYear(aptCosts, key, year);
              const method    = lineMethod(key);
              const tenantShare = selectedInfo?.costBreakdown.find(b => b.key === key)?.share ?? null;
              return (
                <div key={key} className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr] text-sm px-4 py-2 border-b last:border-b-0 gap-2 items-center">
                  <span>{lineName(key)}</span>
                  <span className="text-right tabular-nums text-muted-foreground">
                    {propTotal != null ? `€ ${formatEur(propTotal)}` : "—"}
                  </span>
                  <span className="text-right tabular-nums text-muted-foreground">{displayVerteilerFor(method, aptEntry?.verteiler) ?? "—"}</span>
                  <span className="text-right tabular-nums text-muted-foreground">{aptEntry?.anteil ?? "—"}</span>
                  <span className="text-center text-muted-foreground leading-tight">{displaySchluesselFor(method, aptEntry?.schluessel) ?? "—"}</span>
                  <span className="text-right tabular-nums">
                    {tenantShare != null ? `€ ${formatEur(tenantShare)}` : "—"}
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
            <span className="tabular-nums font-medium">
              {selectedInfo != null ? `€ ${formatEur(selectedInfo.proratedTotal)}` : "—"}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Summary + PDF for the selected tenant */}
      {selectedInfo && (
        <Card>
          <CardContent className="pt-4 pb-4 space-y-2.5">
            {isMultiTenant && (
              <p className="text-xs text-muted-foreground pb-1">
                {tenantDisplayName(selectedInfo.tenant)}
                {" · "}
                {selectedInfo.days} {t("days", { defaultValue: "Tage" })}
                {" "}
                ({Math.round(selectedInfo.ratio * 100)}%)
              </p>
            )}

            {onMarkNkOutstanding && !manualPriorForms[String(selectedInfo.tenant.id ?? "")] ? (
                <button
                  className="flex items-center gap-1 text-xs text-amber-700 hover:text-amber-900 underline underline-offset-2"
                  onClick={() => setManualPriorForms(prev => ({ ...prev, [String(selectedInfo.tenant.id ?? "")]: { year: String(year - 1), amount: "" } }))}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {t("settlement.addManualPrior")}
                </button>
              ) : <span />}

            {/* Manual opening balance from a previous year — for data the system never computed (e.g. first-time setup) */}
            {onMarkNkOutstanding && (() => {
              const tenantId = String(selectedInfo.tenant.id ?? "");
              const aptId    = String(apartment?.id ?? "");
              const form     = manualPriorForms[tenantId] ?? null;
              if (!form) return null;
              const formYear = parseInt(form.year, 10);
              // A manual entry is only meaningful for a year this tenant actually
              // rented the apartment (per their recorded dates) — otherwise there's
              // nothing to record a balance against, and the entry would silently
              // never surface anywhere (pendingPriorByTenant excludes it too).
              const noResidency = !isNaN(formYear) && tenantDaysInYear(selectedInfo.tenant, formYear) <= 0;
              return (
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
              );
            })()}

            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{t("share")}</span>
              <span className="tabular-nums">€ {formatEur(selectedInfo.proratedTotal)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{t("prepayment")}</span>
              <span className="tabular-nums text-muted-foreground">− € {formatEur(selectedInfo.prepayment)}</span>
            </div>

            {/* Outstanding balances from previous years — folded into the Nachzahlung/Gutschrift below */}
            {selectedPendingPrior.map(p => (
              <div key={p.year} className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t("settlement.pendingFrom", { year: p.year })}</span>
                <span className="tabular-nums text-muted-foreground">€ {formatEur(p.pending)}</span>
              </div>
            ))}

            <div className="flex items-center justify-between text-sm border-t pt-2.5">
              <span className="font-semibold">
                {selectedCombinedNet < 0 ? "Gutschrift" : t("netPayment")}
              </span>
              <span className={cn(
                "tabular-nums font-semibold",
                selectedCombinedNet >= 0 ? "text-destructive" : "text-green-600"
              )}>
                € {formatEur(Math.abs(selectedCombinedNet))}
              </span>
            </div>

            {/* Settlement tracking — always available so a payment can be recorded for any year */}
            {(() => {
              const tenantId = String(selectedInfo.tenant.id ?? "");
              const aptId    = String(apartment?.id ?? "");
              const rowKey   = `${tenantId}-${year}`;
              const tenantSettlements = nebenkostenSettlements.filter(
                (s: any) => String(s["apartment-id"]) === aptId && String(s["tenant-id"]) === tenantId && Number(s.year) === year
              );
              const totalSettled = tenantSettlements.reduce((sum: number, s: any) => sum + Number(s.amount ?? 0), 0);
              const remaining    = selectedInfo.net > 0 ? Math.max(0, selectedInfo.net - totalSettled) : 0;
              const defaultAmount = remaining > 0 ? remaining : (selectedInfo.net > 0 ? selectedInfo.net : 0);
              const settlementForm = settlementForms[rowKey] ?? null;
              const outstandingMarker = nkOutstandings.find((o: any) =>
                String(o["apartment-id"]) === aptId && String(o["tenant-id"]) === tenantId && Number(o.year) === year) ?? null;

              return (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 min-w-0 py-1">
                      {/* Nothing to collect when the tenant is owed a Gutschrift */}
                      {!settlementForm && onAddNebenkostenSettlement && selectedCombinedNet >= 0 && (
                        <button
                          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0"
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

                    <Button
                      size="sm"
                      disabled={!selectedInfo.canGenerate || generating}
                      onClick={() => handleGenerateForTenant(selectedInfo)}
                      className="gap-1.5 shrink-0"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {generating ? t("generating") : t("generate")}
                    </Button>
                  </div>

                  {tenantSettlements.map((s: any) => (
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
              );
            })()}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Missing({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-amber-600">
      <XCircle className="h-3.5 w-3.5 shrink-0" />
      {label}
    </span>
  );
}
