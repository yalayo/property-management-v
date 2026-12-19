import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft, ChevronRight, Plus, Pencil, Trash2, Save, X, Info, Building2,
  FileDown, AlertTriangle, CheckCircle2, XCircle, Loader2, Search, ArrowLeft, ArrowRight,
} from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Skeleton } from "../ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { generateAnlageVPdf, downloadPdf, type AnlageVLine, type AnlageVPdfData } from "./anlageVPdf";
import { formatDate } from "../../lib/date";
import { computeAnlageVForProperty, type AnlageVCheckKey, type AnlageVWarning } from "../../lib/anlageVCalc";

type Property = {
  id: string;
  name: string;
  address?: string;
  city?: string;
  "postal-code"?: string;
  "purchase-price"?: number | string;
  "land-value"?: number | string;
  "building-value"?: number | string;
  "ownership-share"?: number | string;
  "acquisition-date"?: string;
  "landlord-name"?: string;
};

type Apartment = {
  id: string;
  "property-id": string;
  code?: string;
  wohnflaeche?: number | string | null;
  "market-rent"?: number | string | null;
};

type Garage = {
  id: string;
  "property-id"?: string;
  code?: string;
  "monthly-rent"?: number | string | null;
};

type RentPayment = {
  id: string;
  "apartment-id": string;
  year: number;
  kaltmiete?: number | string;
  "nebenkosten-warm"?: number | string;
  value?: number | string;
};

type Cost = {
  id: string;
  "property-id": string;
  year: number;
  value: number | string;
  line?: string;
  name?: string;
};

type TaxConfig = {
  id?: string;
  "property-id": string;
  "land-value"?: number | string;
  "building-value"?: number | string;
  "afa-rate"?: number | string;
  "afa-start-date"?: string;
};

type Loan = {
  id: string;
  "property-id": string;
  year: number | string;
  "lender-name"?: string;
  "annual-interest": number | string;
  notes?: string;
};

type Maintenance = {
  id: string;
  "property-id": string;
  year: number | string;
  description?: string;
  amount: number | string;
  "spread-years"?: number | string;
};

type TaxIncome = {
  id: string;
  "property-id": string;
  year: number;
  description: string;
  amount: number | string;
  category?: string;
};

type TaxExpense = {
  id: string;
  "property-id": string;
  year: number;
  description: string;
  amount: number | string;
  category?: string;
};

type Props = {
  properties?: Property[];
  apartments?: Apartment[];
  garages?: Garage[];
  allRentPayments?: RentPayment[];
  allCosts?: Cost[];
  taxConfigs?: TaxConfig[];
  loans?: Loan[];
  maintenances?: Maintenance[];
  taxIncomes?: TaxIncome[];
  taxExpenses?: TaxExpense[];
  expenseTypes?: any[];
  isReadOnly?: boolean;
  isLoading?: boolean;
  isSaving?: boolean;
  onSaveTaxConfig?: (data: any) => void;
  onAddLoan?: (data: any) => void;
  onUpdateLoan?: (data: any) => void;
  onDeleteLoan?: (id: string) => void;
  onAddMaintenance?: (data: any) => void;
  onUpdateMaintenance?: (data: any) => void;
  onDeleteMaintenance?: (id: string) => void;
};

function parseNum(v: any): number {
  if (v === null || v === undefined || v === "") return 0;
  return parseFloat(String(v).replace(",", ".")) || 0;
}

function fmt(n: number): string {
  return n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Translated label + a short plain-language explanation for each readiness check. */
function checkCopy(t: (k: string, o?: any) => string, key: AnlageVCheckKey): { label: string; hint: string } {
  switch (key) {
    case "buildingValue":
      return {
        label: t("ready.buildingValue", { defaultValue: "Gebäudewert für AfA hinterlegt" }),
        hint: t("ready.buildingValueHint", { defaultValue: "Ohne Gebäudewert (Kaufpreis abzüglich Grundstücksanteil) kann keine jährliche Abschreibung (AfA) berechnet werden. Im Tab „AfA-Konfiguration\" hinterlegen." }),
      };
    case "acqDate":
      return {
        label: t("ready.acqDate", { defaultValue: "Anschaffungsdatum erfasst" }),
        hint: t("ready.acqDateHint", { defaultValue: "Das Kaufdatum bestimmt, ab wann abgeschrieben werden darf, und ob Erhaltungsaufwand der ersten 3 Jahre als anschaffungsnahe Herstellungskosten gilt. Bei „Immobilien\" hinterlegen." }),
      };
    case "afaStartDate":
      return {
        label: t("ready.afaStartDate", { defaultValue: "AfA-Beginn festgelegt" }),
        hint: t("ready.afaStartDateHint", { defaultValue: "Legt fest, ab welchem Monat/Jahr abgeschrieben wird — im ersten Jahr wird die AfA monatsgenau (zeitanteilig) berechnet. Im Tab „AfA-Konfiguration\" hinterlegen." }),
      };
    case "income":
      return {
        label: t("ready.income", { defaultValue: "Mieteinnahmen erfasst" }),
        hint: t("ready.incomeHint", { defaultValue: "Es wurden für das gewählte Jahr noch keine Mietzahlungen gefunden. Erfassen Sie diese unter der jeweiligen Wohnung im Tab „Miete\"." }),
      };
    case "marketRent":
      return {
        label: t("ready.marketRent", { defaultValue: "Ortsübliche Miete für 66-%-Prüfung hinterlegt" }),
        hint: t("ready.marketRentHint", { defaultValue: "Ohne ortsübliche Vergleichsmiete kann nicht geprüft werden, ob verbilligt vermietet wurde (§21 Abs. 2 EStG) — das kann den Werbungskostenabzug begrenzen. Je Wohnung in „Einstellungen\" hinterlegen." }),
      };
  }
}

function warningText(t: (k: string, o?: any) => string, w: AnlageVWarning): string {
  switch (w.code) {
    case "below50":
      return t("warn.below50", { pct: w.pct, factor: w.pct, defaultValue: `Miete ${w.pct}% der ortsüblichen Miete (< 50%): Werbungskosten nur anteilig (${w.pct}%) abziehbar.` });
    case "below66":
      return t("warn.below66", { pct: w.pct, defaultValue: `Miete ${w.pct}% der ortsüblichen Miete (50–66%): voller Abzug nur bei positiver Totalüberschussprognose.` });
    case "herstellung":
      return t("warn.herstellung", {
        sum: fmt(w.sum), threshold: fmt(w.threshold),
        defaultValue: `Erhaltungsaufwand der ersten 3 Jahre (€ ${fmt(w.sum)}) übersteigt 15% des Gebäudewerts (€ ${fmt(w.threshold)}). Mögliche anschaffungsnahe Herstellungskosten — nur über AfA absetzbar.`,
      });
  }
}

export default function AnlageV({
  properties = [],
  apartments = [],
  garages = [],
  allRentPayments = [],
  allCosts = [],
  taxConfigs = [],
  loans = [],
  maintenances = [],
  taxIncomes = [],
  taxExpenses = [],
  isReadOnly = false,
  isLoading = false,
  isSaving = false,
  onSaveTaxConfig,
  onAddLoan,
  onUpdateLoan,
  onDeleteLoan,
  onAddMaintenance,
  onUpdateMaintenance,
  onDeleteMaintenance,
}: Props) {
  const { t } = useTranslation("tax");
  const { t: tCommon } = useTranslation("common");

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear - 1);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(
    properties.length > 0 ? String(properties[0].id) : ""
  );
  const [activeTab, setActiveTab] = useState<"overview" | "summary" | "config" | "loans" | "maintenance">(
    properties.length > 1 ? "overview" : "summary"
  );
  const [overviewSearch, setOverviewSearch] = useState("");
  const [generating, setGenerating] = useState(false);

  // Config edit state
  const [editingConfig, setEditingConfig] = useState(false);
  const [cfgForm, setCfgForm] = useState({ landValue: "", buildingValue: "", afaRate: "2", afaStartDate: "" });

  // Loan edit state
  const [addingLoan, setAddingLoan] = useState(false);
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null);
  const [loanForm, setLoanForm] = useState({ lenderName: "", year: String(currentYear - 1), annualInterest: "", notes: "" });

  // Maintenance edit state
  const [addingMaint, setAddingMaint] = useState(false);
  const [editingMaintId, setEditingMaintId] = useState<string | null>(null);
  const [maintForm, setMaintForm] = useState({ description: "", year: String(currentYear - 1), amount: "", spreadYears: "1" });

  useEffect(() => {
    if (!selectedPropertyId && properties.length > 0) {
      setSelectedPropertyId(String(properties[0].id));
    }
  }, [properties]);

  if (properties.length === 0 && !isLoading) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <Building2 className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground font-medium">{t("noProperties")}</p>
        </CardContent>
      </Card>
    );
  }

  const selectedProperty = properties.find(p => String(p.id) === selectedPropertyId);

  // ── All-properties computation for the selected year (overview list +
  // the detail view both read from this, so the numbers can never drift
  // between the two) ──────────────────────────────────────────────────────
  const calcInputs = { apartments, garages, allRentPayments, allCosts, taxConfigs, loans, maintenances, taxIncomes, taxExpenses, year };
  const allComputations = useMemo(
    () => properties.map(property => ({ property, calc: computeAnlageVForProperty({ property, ...calcInputs }) })),
    [properties, apartments, garages, allRentPayments, allCosts, taxConfigs, loans, maintenances, taxIncomes, taxExpenses, year]
  );
  const calc = useMemo(
    () => selectedProperty ? computeAnlageVForProperty({ property: selectedProperty, ...calcInputs }) : null,
    [selectedProperty, apartments, garages, allRentPayments, allCosts, taxConfigs, loans, maintenances, taxIncomes, taxExpenses, year]
  );

  // ── Structured line model (display + PDF) — built from the shared calc
  // result, translated labels only live here. ────────────────────────────
  const incomeLines: AnlageVLine[] = [];
  const deductionLines: AnlageVLine[] = [];
  if (calc) {
    if (calc.totalKaltmiete > 0)     incomeLines.push({ zeile: "9",  label: t("summary.income.kaltmiete"), amount: calc.totalKaltmiete });
    if (calc.totalValueFallback > 0) incomeLines.push({ zeile: "9",  label: t("summary.income.rent"), amount: calc.totalValueFallback });
    if (calc.totalNK > 0)            incomeLines.push({ zeile: "13", label: t("summary.income.nebenkosten"), amount: calc.totalNK });
    if (calc.garageIncome > 0)       incomeLines.push({ zeile: "15", label: t("summary.income.garages", { defaultValue: "Garagen / Stellplätze" }), amount: calc.garageIncome });
    if (calc.otherIncomeTotal > 0)   incomeLines.push({ zeile: "21", label: t("summary.income.other", { defaultValue: "Sonstige Einnahmen" }), amount: calc.otherIncomeTotal });

    let afaNoteText = "";
    if (calc.afaNote?.code === "notYet")  afaNoteText = t("afaNotYet", { defaultValue: "vor AfA-Beginn" });
    if (calc.afaNote?.code === "done")    afaNoteText = t("afaDone", { defaultValue: "vollständig abgeschrieben" });
    if (calc.afaNote?.code === "proRata") afaNoteText = t("afaProRata", { months: calc.afaNote.months, defaultValue: `zeitanteilig ${calc.afaNote.months}/12` });

    if (calc.afaAmount > 0)        deductionLines.push({ zeile: "33", label: t("summary.deductions.afa"), amount: calc.afaAmount, note: afaNoteText || `${calc.afaRate}% × € ${fmt(calc.buildingValue)}` });
    if (calc.totalInterest > 0)    deductionLines.push({ zeile: "37", label: t("summary.deductions.interest"), amount: calc.totalInterest });
    if (calc.erhaltungThisYear > 0) deductionLines.push({ zeile: "40", label: t("summary.deductions.erhaltung", { defaultValue: "Erhaltungsaufwand" }), amount: calc.erhaltungThisYear });
    if (calc.betriebskostenSum > 0) deductionLines.push({ zeile: "50", label: t("summary.deductions.betriebskosten", { defaultValue: "Laufende Betriebskosten" }), amount: calc.betriebskostenSum });
    if (calc.verwaltungSum > 0)    deductionLines.push({ zeile: "51", label: t("summary.deductions.verwaltung", { defaultValue: "Verwaltungskosten" }), amount: calc.verwaltungSum });
    if (calc.sonstigeSum > 0)      deductionLines.push({ zeile: "52", label: t("summary.deductions.sonstige", { defaultValue: "Sonstige Werbungskosten" }), amount: calc.sonstigeSum });
    if (calc.otherExpensesTotal > 0) deductionLines.push({ zeile: "52", label: t("summary.deductions.sonstWerbung", { defaultValue: "Sonstige Werbungskosten (Einnahmen & Ausgaben)" }), amount: calc.otherExpensesTotal });
  }

  const warnings = calc ? calc.warnings.map(w => warningText(t, w)) : [];
  const checks = calc ? calc.checks.map(c => ({ ...checkCopy(t, c.key), ok: c.ok })) : [];
  const allReady = calc?.allReady ?? false;
  const taxConfig = selectedProperty ? taxConfigs.find(c => String(c["property-id"]) === String(selectedProperty.id)) : undefined;

  // All loans / maintenances for tabs
  const propertyLoans = loans
    .filter(l => String(l["property-id"]) === selectedPropertyId)
    .sort((a, b) => Number(b.year) - Number(a.year));
  const propertyMaints = maintenances.filter(m => String(m["property-id"]) === selectedPropertyId);
  const sortedMaints = propertyMaints.slice().sort((a, b) => Number(b.year) - Number(a.year));

  // ── Config actions ──────────────────────────────────────────────────────────
  function startEditConfig() {
    setCfgForm({
      landValue: String(taxConfig?.["land-value"] ?? selectedProperty?.["land-value"] ?? ""),
      buildingValue: String(taxConfig?.["building-value"] ?? selectedProperty?.["building-value"] ?? ""),
      afaRate: String(taxConfig?.["afa-rate"] ?? "2"),
      afaStartDate: taxConfig?.["afa-start-date"] ?? selectedProperty?.["acquisition-date"] ?? "",
    });
    setEditingConfig(true);
  }
  function saveConfig() {
    if (!selectedPropertyId) return;
    onSaveTaxConfig?.({
      propertyId: selectedPropertyId,
      landValue: parseNum(cfgForm.landValue),
      buildingValue: parseNum(cfgForm.buildingValue),
      afaRate: parseNum(cfgForm.afaRate) || 2,
      afaStartDate: cfgForm.afaStartDate || null,
    });
    setEditingConfig(false);
  }

  // ── Loan actions ────────────────────────────────────────────────────────────
  function startAddLoan() {
    setLoanForm({ lenderName: "", year: String(year), annualInterest: "", notes: "" });
    setAddingLoan(true);
    setEditingLoanId(null);
  }
  function startEditLoan(loan: Loan) {
    setLoanForm({
      lenderName: loan["lender-name"] ?? "",
      year: String(loan.year),
      annualInterest: String(loan["annual-interest"] ?? ""),
      notes: loan.notes ?? "",
    });
    setEditingLoanId(String(loan.id));
    setAddingLoan(false);
  }
  function saveLoan() {
    const data = {
      propertyId: selectedPropertyId,
      lenderName: loanForm.lenderName || null,
      year: parseInt(loanForm.year) || year,
      annualInterest: parseNum(loanForm.annualInterest),
      notes: loanForm.notes || null,
    };
    if (editingLoanId) { onUpdateLoan?.({ id: editingLoanId, ...data }); setEditingLoanId(null); }
    else { onAddLoan?.(data); setAddingLoan(false); }
    setLoanForm({ lenderName: "", year: String(year), annualInterest: "", notes: "" });
  }
  function cancelLoanEdit() {
    setAddingLoan(false); setEditingLoanId(null);
    setLoanForm({ lenderName: "", year: String(year), annualInterest: "", notes: "" });
  }

  // ── Maintenance actions ─────────────────────────────────────────────────────
  function startAddMaint() {
    setMaintForm({ description: "", year: String(year), amount: "", spreadYears: "1" });
    setAddingMaint(true);
    setEditingMaintId(null);
  }
  function startEditMaint(m: Maintenance) {
    setMaintForm({
      description: m.description ?? "",
      year: String(m.year),
      amount: String(m.amount ?? ""),
      spreadYears: String(m["spread-years"] ?? "1"),
    });
    setEditingMaintId(String(m.id));
    setAddingMaint(false);
  }
  function saveMaint() {
    const data = {
      propertyId: selectedPropertyId,
      description: maintForm.description || null,
      year: parseInt(maintForm.year) || year,
      amount: parseNum(maintForm.amount),
      spreadYears: Math.max(1, Math.min(5, parseInt(maintForm.spreadYears) || 1)),
    };
    if (editingMaintId) { onUpdateMaintenance?.({ id: editingMaintId, ...data }); setEditingMaintId(null); }
    else { onAddMaintenance?.(data); setAddingMaint(false); }
    setMaintForm({ description: "", year: String(year), amount: "", spreadYears: "1" });
  }
  function cancelMaintEdit() {
    setAddingMaint(false); setEditingMaintId(null);
    setMaintForm({ description: "", year: String(year), amount: "", spreadYears: "1" });
  }

  function openPropertyDetail(propertyId: string) {
    setSelectedPropertyId(propertyId);
    setActiveTab("summary");
  }

  // ── PDF ──────────────────────────────────────────────────────────────────────
  async function handleGeneratePdf() {
    if (!selectedProperty || !calc) return;
    setGenerating(true);
    try {
      const pdfData: AnlageVPdfData = {
        year,
        ownerName: selectedProperty["landlord-name"] ?? null,
        taxNumber: null,
        propertyName: selectedProperty.name,
        propertyAddress: [selectedProperty.address, [selectedProperty["postal-code"], selectedProperty.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
        ownershipSharePct: calc.sharePct,
        income: incomeLines,
        totalIncome: calc.totalIncome,
        deductions: deductionLines,
        totalDeductions: calc.totalDeductionsEffective,
        result: calc.result,
        ownerResult: calc.ownerResult,
        deductibleFactorPct: Math.round(calc.deductibleFactor * 1000) / 10,
        warnings,
      };
      const bytes = await generateAnlageVPdf(pdfData);
      downloadPdf(bytes, `AnlageV_${selectedProperty.name.replace(/\s+/g, "_")}_${year}.pdf`);
    } finally {
      setGenerating(false);
    }
  }

  // ── Reusable sub-forms ──────────────────────────────────────────────────────
  const LoanForm = () => (
    <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label className="text-xs">{t("loans.lenderName")}</Label>
          <Input value={loanForm.lenderName} onChange={e => setLoanForm(f => ({ ...f, lenderName: e.target.value }))} placeholder={t("loans.lenderPlaceholder")} className="mt-1" />
        </div>
        <div>
          <Label className="text-xs">{t("loans.yearLabel")}</Label>
          <Input type="number" value={loanForm.year} onChange={e => setLoanForm(f => ({ ...f, year: e.target.value }))} className="mt-1" />
        </div>
        <div>
          <Label className="text-xs">{t("loans.annualInterest")} (€)</Label>
          <Input value={loanForm.annualInterest} onChange={e => setLoanForm(f => ({ ...f, annualInterest: e.target.value }))} placeholder="0,00" className="mt-1" />
        </div>
        <div>
          <Label className="text-xs">{t("loans.notes")}</Label>
          <Input value={loanForm.notes} onChange={e => setLoanForm(f => ({ ...f, notes: e.target.value }))} className="mt-1" />
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={saveLoan} disabled={isSaving}><Save className="h-3.5 w-3.5 mr-1.5" />{isSaving ? tCommon("saving") : tCommon("save")}</Button>
        <Button size="sm" variant="ghost" onClick={cancelLoanEdit}><X className="h-3.5 w-3.5 mr-1" />{tCommon("cancel")}</Button>
      </div>
    </div>
  );

  const MaintForm = () => (
    <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label className="text-xs">{t("maintenance.description", { defaultValue: "Beschreibung" })}</Label>
          <Input value={maintForm.description} onChange={e => setMaintForm(f => ({ ...f, description: e.target.value }))} placeholder={t("maintenance.descPlaceholder", { defaultValue: "z. B. Dachsanierung" })} className="mt-1" />
        </div>
        <div>
          <Label className="text-xs">{t("maintenance.yearLabel", { defaultValue: "Jahr der Zahlung" })}</Label>
          <Input type="number" value={maintForm.year} onChange={e => setMaintForm(f => ({ ...f, year: e.target.value }))} className="mt-1" />
        </div>
        <div>
          <Label className="text-xs">{t("maintenance.amount", { defaultValue: "Betrag" })} (€)</Label>
          <Input value={maintForm.amount} onChange={e => setMaintForm(f => ({ ...f, amount: e.target.value }))} placeholder="0,00" className="mt-1" />
        </div>
        <div>
          <Label className="text-xs">{t("maintenance.spreadYears", { defaultValue: "Verteilung auf Jahre" })}</Label>
          <Select value={maintForm.spreadYears} onValueChange={v => setMaintForm(f => ({ ...f, spreadYears: v }))}>
            <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[1, 2, 3, 4, 5].map(n => (
                <SelectItem key={n} value={String(n)}>{n === 1 ? t("maintenance.spreadNone", { defaultValue: "Sofort (1 Jahr)" }) : t("maintenance.spreadN", { n, defaultValue: `${n} Jahre (§82b EStDV)` })}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {parseNum(maintForm.amount) > 0 && parseInt(maintForm.spreadYears) > 1 && (
        <p className="text-xs text-muted-foreground">
          {t("maintenance.perYearHint", {
            amount: fmt(parseNum(maintForm.amount) / (parseInt(maintForm.spreadYears) || 1)),
            defaultValue: `€ ${fmt(parseNum(maintForm.amount) / (parseInt(maintForm.spreadYears) || 1))} pro Jahr abziehbar.`,
          })}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={saveMaint} disabled={isSaving}><Save className="h-3.5 w-3.5 mr-1.5" />{isSaving ? tCommon("saving") : tCommon("save")}</Button>
        <Button size="sm" variant="ghost" onClick={cancelMaintEdit}><X className="h-3.5 w-3.5 mr-1" />{tCommon("cancel")}</Button>
      </div>
    </div>
  );

  const inOverview = properties.length > 1 && activeTab === "overview";
  const tabs = ["summary", "config", "loans", "maintenance"] as const;

  // ── Overview rows (search across all properties) ────────────────────────
  const overviewRows = useMemo(() => {
    const q = overviewSearch.trim().toLowerCase();
    return allComputations.filter(({ property }) => {
      if (!q) return true;
      return [property.name, property.address, property.city].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }, [allComputations, overviewSearch]);
  const readyCount = allComputations.filter(c => c.calc.allReady).length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("title")}</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                {activeTab === "overview" ? t("overview.subtitle", { defaultValue: "Alle Immobilien im Überblick — Bereitschaft, Einnahmen, Abzüge und Ergebnis für das gewählte Jahr." })
                  : selectedProperty ? selectedProperty.name : t("selectProperty")}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {activeTab !== "overview" && properties.length > 1 && (
                <Select value={selectedPropertyId} onValueChange={setSelectedPropertyId}>
                  <SelectTrigger className="w-48 h-8 text-sm"><SelectValue placeholder={t("selectProperty")} /></SelectTrigger>
                  <SelectContent>
                    {properties.map(p => <SelectItem key={String(p.id)} value={String(p.id)}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <div className="flex items-center gap-0.5 border rounded-lg px-1">
                <button type="button" className="p-1 hover:bg-muted rounded transition-colors" onClick={() => setYear(y => y - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-semibold px-2 min-w-[3.5rem] text-center tabular-nums">{year}</span>
                <button type="button" className="p-1 hover:bg-muted rounded transition-colors" onClick={() => setYear(y => y + 1)} disabled={year >= currentYear - 1}>
                  <ChevronRight className="h-4 w-4 disabled:opacity-40" />
                </button>
              </div>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Tab bar — hidden on the Overview screen; once a property is opened,
          these are the only tabs shown (back to Overview is the explicit
          link below, not a tab). */}
      {!inOverview && (
        <div className="bg-muted rounded-lg p-1 flex">
          {tabs.map(tab => (
            <button key={tab} type="button"
              className={`flex-1 px-2 py-1.5 text-sm font-medium rounded-md transition-all text-center ${activeTab === tab ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setActiveTab(tab)}>
              {t(`tabs.${tab}`, { defaultValue: tab })}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3"><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-40 rounded-xl" /></div>
      ) : (
        <>
          {/* ── Overview tab — all properties at a glance ───────────────── */}
          {activeTab === "overview" && (
            <>
              <Card>
                <CardContent className="pt-4 pb-4">
                  <div className="flex items-center justify-between mb-3 text-sm">
                    <span className="text-muted-foreground">{t("overview.readyCount", { ready: readyCount, total: properties.length, year, defaultValue: `${readyCount} von ${properties.length} Immobilien bereit für ${year}` })}</span>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                    <Input
                      placeholder={t("overview.searchPlaceholder", { defaultValue: "Immobilie suchen…" })}
                      value={overviewSearch}
                      onChange={e => setOverviewSearch(e.target.value)}
                      className="pl-8"
                    />
                  </div>
                </CardContent>
              </Card>

              {overviewRows.length === 0 ? (
                <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">{t("overview.noMatch", { defaultValue: "Keine Immobilie gefunden." })}</CardContent></Card>
              ) : (
                <div className="space-y-2">
                  {overviewRows.map(({ property, calc: rowCalc }) => (
                    <button
                      key={String(property.id)}
                      type="button"
                      className="w-full text-left rounded-xl border bg-card p-4 hover:border-primary/40 hover:bg-primary/5 transition-colors"
                      onClick={() => openPropertyDetail(String(property.id))}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{property.name}</p>
                          {property.address && <p className="text-xs text-muted-foreground truncate">{property.address}</p>}
                        </div>
                        {rowCalc.allReady ? (
                          <span className="shrink-0 flex items-center gap-1 text-xs text-green-600 font-medium"><CheckCircle2 className="h-3.5 w-3.5" />{t("ready.ready", { defaultValue: "Vollständig" })}</span>
                        ) : (
                          <span className="shrink-0 flex items-center gap-1 text-xs text-amber-600 font-medium"><XCircle className="h-3.5 w-3.5" />{t("overview.missingCount", { count: rowCalc.checks.filter(c => !c.ok).length, defaultValue: `${rowCalc.checks.filter(c => !c.ok).length} fehlend` })}</span>
                        )}
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("summary.income.total")}</p>
                          <p className="tabular-nums text-green-700">€ {fmt(rowCalc.totalIncome)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("summary.deductions.total")}</p>
                          <p className="tabular-nums text-red-700">€ {fmt(rowCalc.totalDeductionsEffective)}</p>
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{rowCalc.result >= 0 ? t("summary.result.profit") : t("summary.result.loss")}</p>
                            <p className={`tabular-nums font-semibold ${rowCalc.result >= 0 ? "text-amber-700" : "text-green-700"}`}>€ {fmt(rowCalc.result)}</p>
                          </div>
                          <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ── Summary tab ─────────────────────────────────────────────── */}
          {activeTab === "summary" && calc && (
            <>
              {properties.length > 1 && (
                <button
                  className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => setActiveTab("overview")}
                >
                  <ArrowLeft className="h-4 w-4" />
                  {t("overview.back", { defaultValue: "Zurück zur Übersicht" })}
                </button>
              )}

              <p className="text-xs text-muted-foreground -mt-1">
                {t("summary.explainer", { defaultValue: "Fasst die steuerlich relevanten Einnahmen und Werbungskosten dieser Immobilie für ein Jahr zusammen — Grundlage für die Anlage V Ihrer Einkommensteuererklärung." })}
              </p>

              {/* Readiness */}
              <Card>
                <CardContent className="pt-4 pb-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-sm font-semibold">{t("ready.title", { defaultValue: "Bereitschaft" })}</p>
                    {allReady ? (
                      <span className="flex items-center gap-1 text-xs text-green-600 font-medium"><CheckCircle2 className="h-4 w-4" />{t("ready.ready", { defaultValue: "Vollständig" })}</span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-amber-600 font-medium"><XCircle className="h-4 w-4" />{t("ready.incomplete", { defaultValue: "Unvollständig" })}</span>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    {checks.map((c, i) => (
                      <div key={i} className={`flex items-start gap-1.5 text-xs ${c.ok ? "text-green-600" : "text-amber-700"}`}>
                        {c.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" /> : <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />}
                        <div>
                          <p className="font-medium">{c.label}</p>
                          {!c.ok && <p className="text-muted-foreground">{c.hint}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5 space-y-5">
                  {/* Income */}
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">{t("summary.income.title")}</p>
                    <div className="space-y-1.5">
                      {incomeLines.map((l, i) => (
                        <div key={i} className="flex justify-between text-sm">
                          <span className="text-muted-foreground">{l.zeile && <span className="text-[10px] text-muted-foreground/70 mr-1.5">Z.{l.zeile}</span>}{l.label}</span>
                          <span className="tabular-nums">€ {fmt(l.amount)}</span>
                        </div>
                      ))}
                      {calc.totalIncome === 0 && <p className="text-sm text-muted-foreground">{t("summary.income.empty")}</p>}
                      <div className="flex justify-between text-sm font-semibold border-t pt-1.5 mt-1">
                        <span>{t("summary.income.total")}</span>
                        <span className="tabular-nums">€ {fmt(calc.totalIncome)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Deductions */}
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">{t("summary.deductions.title")}</p>
                    <div className="space-y-1.5">
                      {deductionLines.map((l, i) => (
                        <div key={i} className="flex justify-between text-sm">
                          <span className="text-muted-foreground">
                            {l.zeile && <span className="text-[10px] text-muted-foreground/70 mr-1.5">Z.{l.zeile}</span>}{l.label}
                            {l.note && <span className="text-xs text-muted-foreground/70 ml-1">({l.note})</span>}
                          </span>
                          <span className="tabular-nums">€ {fmt(l.amount)}</span>
                        </div>
                      ))}
                      {calc.totalDeductionsRaw === 0 && <p className="text-sm text-muted-foreground">{t("summary.deductions.empty")}</p>}
                      {calc.deductibleFactor < 1 && (
                        <div className="flex justify-between text-xs text-amber-600">
                          <span>{t("summary.deductions.limited", { pct: Math.round(calc.deductibleFactor * 1000) / 10, defaultValue: `Abziehbar §21(2): ${Math.round(calc.deductibleFactor * 1000) / 10}%` })}</span>
                          <span className="tabular-nums">× {Math.round(calc.deductibleFactor * 1000) / 10}%</span>
                        </div>
                      )}
                      {calc.totalDeductionsRaw > 0 && (
                        <div className="flex justify-between text-sm font-semibold border-t pt-1.5 mt-1">
                          <span>{t("summary.deductions.total")}</span>
                          <span className="tabular-nums">€ {fmt(calc.totalDeductionsEffective)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Result */}
                  <div className={`rounded-xl border-2 p-3 ${calc.result >= 0 ? "border-amber-200 bg-amber-50 dark:bg-amber-950/20" : "border-green-200 bg-green-50 dark:bg-green-950/20"}`}>
                    <div className="flex justify-between items-center">
                      <span className="font-semibold text-sm">{calc.result >= 0 ? t("summary.result.profit") : t("summary.result.loss")}</span>
                      <span className={`tabular-nums font-bold text-lg ${calc.result >= 0 ? "text-amber-700" : "text-green-700"}`}>€ {fmt(calc.result)}</span>
                    </div>
                    {calc.sharePct !== 100 && (
                      <div className="flex justify-between items-center mt-1.5 pt-1.5 border-t border-current/10">
                        <span className="text-xs text-muted-foreground">{t("summary.result.ownerShare", { pct: calc.sharePct, defaultValue: `Ihr Anteil (${calc.sharePct}%)` })}</span>
                        <span className="tabular-nums font-semibold text-sm">€ {fmt(calc.ownerResult)}</span>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">{t("summary.result.hint")}</p>
                  </div>

                  {/* Warnings */}
                  {warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/20 p-3">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                      <p className="text-sm text-amber-700 dark:text-amber-300">{w}</p>
                    </div>
                  ))}

                  {!taxConfig && (
                    <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 dark:bg-blue-950/20 p-3">
                      <Info className="h-4 w-4 mt-0.5 shrink-0 text-blue-600" />
                      <p className="text-sm text-blue-700 dark:text-blue-300">{t("summary.configHint")}</p>
                    </div>
                  )}

                  {/* PDF export — disabled until the readiness checklist above is complete,
                      same gating philosophy as the Nebenkostenabrechnung's per-tenant "Erstellen" button. */}
                  <div className="flex flex-col items-end gap-1.5 pt-1">
                    <Button onClick={handleGeneratePdf} disabled={generating || !allReady}>
                      {generating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileDown className="h-4 w-4 mr-2" />}
                      {t("exportPdf", { defaultValue: "Anlage V als PDF" })}
                    </Button>
                    {!allReady && (
                      <p className="text-xs text-muted-foreground">{t("summary.exportDisabledHint", { defaultValue: "Erst möglich, sobald alle Punkte unter „Bereitschaft\" erfüllt sind." })}</p>
                    )}
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {/* ── AfA Config tab ───────────────────────────────────────────── */}
          {activeTab === "config" && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base">{t("config.title")}</CardTitle>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t("config.explainer", { defaultValue: "AfA (Absetzung für Abnutzung) ist die jährliche, lineare Abschreibung des Gebäudewerts — der Grundstücksanteil selbst nutzt sich nicht ab und wird nie abgeschrieben. Üblich sind 2% pro Jahr (Baujahr nach 1924), abhängig vom Baujahr auch 2,5% oder 3%." })}
                    </p>
                  </div>
                  {!editingConfig && !isReadOnly && (
                    <Button variant="outline" size="sm" onClick={startEditConfig} className="shrink-0">
                      <Pencil className="h-3.5 w-3.5 mr-1.5" />{taxConfig ? tCommon("edit") : t("config.setup")}
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {editingConfig ? (
                  <div className="space-y-4">
                    {selectedProperty?.["purchase-price"] && (
                      <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm flex justify-between">
                        <span className="text-muted-foreground">{t("config.purchasePrice")}</span>
                        <span className="font-medium tabular-nums">€ {fmt(parseNum(selectedProperty["purchase-price"]))}</span>
                      </div>
                    )}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <Label className="text-xs">{t("config.landValue")} (€)</Label>
                        <Input value={cfgForm.landValue} onChange={e => {
                          const lv = e.target.value;
                          const pp = parseNum(selectedProperty?.["purchase-price"]);
                          const lvNum = parseNum(lv);
                          setCfgForm(f => ({ ...f, landValue: lv, buildingValue: pp > 0 && lvNum >= 0 ? String(Math.max(0, pp - lvNum)) : f.buildingValue }));
                        }} placeholder="0" className="mt-1" />
                      </div>
                      <div>
                        <Label className="text-xs">{t("config.buildingValue")} (€)</Label>
                        <Input value={cfgForm.buildingValue} onChange={e => setCfgForm(f => ({ ...f, buildingValue: e.target.value }))} placeholder="0" className="mt-1" />
                        <p className="text-xs text-muted-foreground mt-1">{t("config.buildingValueHint")}</p>
                      </div>
                      <div>
                        <Label className="text-xs">{t("config.afaRate")} (%)</Label>
                        <Input value={cfgForm.afaRate} onChange={e => setCfgForm(f => ({ ...f, afaRate: e.target.value }))} placeholder="2" className="mt-1" />
                        <p className="text-xs text-muted-foreground mt-1">{t("config.afaRateHint")}</p>
                      </div>
                      <div>
                        <Label className="text-xs">{t("config.afaStartDate")}</Label>
                        <Input type="date" value={cfgForm.afaStartDate} onChange={e => setCfgForm(f => ({ ...f, afaStartDate: e.target.value }))} className="mt-1" />
                        <p className="text-xs text-muted-foreground mt-1">{t("config.afaStartHint", { defaultValue: "Im ersten Jahr wird die AfA monatsgenau berechnet." })}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={saveConfig} disabled={isSaving}><Save className="h-3.5 w-3.5 mr-1.5" />{isSaving ? tCommon("saving") : tCommon("save")}</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditingConfig(false)}><X className="h-3.5 w-3.5 mr-1" />{tCommon("cancel")}</Button>
                    </div>
                  </div>
                ) : taxConfig ? (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("config.landValue")}</p>
                        <p className="text-sm mt-0.5 tabular-nums">€ {fmt(parseNum(taxConfig["land-value"]))}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("config.buildingValue")}</p>
                        <p className="text-sm mt-0.5 tabular-nums">€ {fmt(parseNum(taxConfig["building-value"]))}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("config.afaRate")}</p>
                        <p className="text-sm mt-0.5">{taxConfig["afa-rate"] ?? 2} %</p>
                      </div>
                      {taxConfig["afa-start-date"] && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("config.afaStartDate")}</p>
                          <p className="text-sm mt-0.5">{formatDate(taxConfig["afa-start-date"])}</p>
                        </div>
                      )}
                    </div>
                    {calc && calc.buildingValue > 0 && (
                      <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm flex justify-between">
                        <span className="text-muted-foreground">
                          AfA {year} ({calc.afaRate}% × € {fmt(calc.buildingValue)})
                          {calc.afaNote?.code === "notYet" && ` · ${t("afaNotYet", { defaultValue: "vor AfA-Beginn" })}`}
                          {calc.afaNote?.code === "done" && ` · ${t("afaDone", { defaultValue: "vollständig abgeschrieben" })}`}
                          {calc.afaNote?.code === "proRata" && ` · ${t("afaProRata", { months: calc.afaNote.months, defaultValue: `zeitanteilig ${calc.afaNote.months}/12` })}`}
                        </span>
                        <span className="font-semibold tabular-nums">€ {fmt(calc.afaAmount)}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <p className="text-sm text-muted-foreground">{t("config.empty")}</p>
                    {!isReadOnly && <Button size="sm" className="mt-3" onClick={startEditConfig}><Plus className="h-3.5 w-3.5 mr-1.5" />{t("config.setup")}</Button>}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* ── Loans tab ────────────────────────────────────────────────── */}
          {activeTab === "loans" && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base">{t("loans.title")}</CardTitle>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t("loans.explainer", { defaultValue: "Nur die gezahlten Zinsen eines Darlehens sind als Werbungskosten abziehbar — die Tilgung (Rückzahlung des Darlehensbetrags selbst) nicht. Tragen Sie hier den jährlichen Zinsbetrag laut Ihrer Bank-/Finanzierungsübersicht ein." })}
                    </p>
                  </div>
                  {!isReadOnly && !addingLoan && !editingLoanId && (
                    <Button size="sm" onClick={startAddLoan} className="shrink-0"><Plus className="h-3.5 w-3.5 mr-1.5" />{t("loans.add")}</Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {addingLoan && LoanForm()}
                {propertyLoans.length === 0 && !addingLoan ? (
                  <div className="text-center py-8">
                    <p className="text-sm text-muted-foreground">{t("loans.empty")}</p>
                    {!isReadOnly && <Button size="sm" variant="outline" className="mt-3" onClick={startAddLoan}><Plus className="h-3.5 w-3.5 mr-1.5" />{t("loans.add")}</Button>}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {propertyLoans.map(loan => editingLoanId === String(loan.id) ? (
                      <React.Fragment key={String(loan.id)}>{LoanForm()}</React.Fragment>
                    ) : (
                      <div key={String(loan.id)} className="flex items-center justify-between rounded-xl border p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{loan["lender-name"] || t("loans.unnamed")}</p>
                          <p className="text-xs text-muted-foreground">{t("loans.yearLabel")}: {loan.year}</p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="tabular-nums font-medium text-sm">€ {fmt(parseNum(loan["annual-interest"]))}</span>
                          {!isReadOnly && (
                            <div className="flex gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEditLoan(loan)}><Pencil className="h-3.5 w-3.5" /></Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => onDeleteLoan?.(String(loan.id))}><Trash2 className="h-3.5 w-3.5" /></Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* ── Maintenance (Erhaltungsaufwand) tab ──────────────────────── */}
          {activeTab === "maintenance" && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{t("maintenance.title", { defaultValue: "Erhaltungsaufwand" })}</CardTitle>
                  {!isReadOnly && !addingMaint && !editingMaintId && (
                    <Button size="sm" onClick={startAddMaint}><Plus className="h-3.5 w-3.5 mr-1.5" />{t("maintenance.add", { defaultValue: "Hinzufügen" })}</Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  {t("maintenance.hint", { defaultValue: "Größere Reparaturen/Renovierungen können auf 2–5 Jahre verteilt abgesetzt werden (§82b EStDV)." })}{" "}
                  {t("maintenance.hint2", { defaultValue: "Achtung: Erhaltungsaufwand in den ersten 3 Jahren nach dem Kauf, der 15% des Gebäudewerts übersteigt, gilt als anschaffungsnahe Herstellungskosten und darf nicht sofort abgesetzt werden, sondern nur über die AfA." })}
                </p>
                {addingMaint && MaintForm()}
                {sortedMaints.length === 0 && !addingMaint ? (
                  <div className="text-center py-8">
                    <p className="text-sm text-muted-foreground">{t("maintenance.empty", { defaultValue: "Noch kein Erhaltungsaufwand erfasst." })}</p>
                    {!isReadOnly && <Button size="sm" variant="outline" className="mt-3" onClick={startAddMaint}><Plus className="h-3.5 w-3.5 mr-1.5" />{t("maintenance.add", { defaultValue: "Hinzufügen" })}</Button>}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {sortedMaints.map(m => editingMaintId === String(m.id) ? (
                      <React.Fragment key={String(m.id)}>{MaintForm()}</React.Fragment>
                    ) : (
                      <div key={String(m.id)} className="flex items-center justify-between rounded-xl border p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{m.description || t("maintenance.unnamed", { defaultValue: "Erhaltungsaufwand" })}</p>
                          <p className="text-xs text-muted-foreground">
                            {m.year}
                            {parseNum(m["spread-years"]) > 1 ? ` · ${t("maintenance.spreadBadge", { n: Math.round(parseNum(m["spread-years"])), defaultValue: `auf ${Math.round(parseNum(m["spread-years"]))} Jahre` })}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="tabular-nums font-medium text-sm">€ {fmt(parseNum(m.amount))}</span>
                          {!isReadOnly && (
                            <div className="flex gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEditMaint(m)}><Pencil className="h-3.5 w-3.5" /></Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => onDeleteMaintenance?.(String(m.id))}><Trash2 className="h-3.5 w-3.5" /></Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
