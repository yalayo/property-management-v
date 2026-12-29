import React, { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, CalendarClock, Copy, Pencil, Plus, Trash2, Settings2, AlertTriangle, Paperclip } from "lucide-react";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { expenseTypeName } from "../../lib/expenseTypeName";
import { COST_KEYS, costFor, countedCosts, isRefund, keyForMethod } from "../../lib/costKey";
import type { AptCostUpdate, CostAllocation } from "../../lib/aptCostSync";
import PersonDaysSummary from "./PersonDaysSummary";

type CostLine = { id: string; key: string; name?: string; "name-en"?: string; "name-de"?: string; "distribution-method"?: string };

function formatEur(v: number) {
  return v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

type Props = {
  property: any;
  expenseTypes?: CostLine[];
  costs?: any[];
  costsLoading?: boolean;
  costsSaving?: boolean;
  isReadOnly?: boolean;
  initialYear?: number;
  lockYear?: boolean;
  mandatoryKeys?: string[];
  mandatorySaving?: boolean;
  onLoadCosts?: (propertyId: string) => void;
  onLoadMandatoryKeys?: (propertyId: string) => void;
  onSetMandatoryKeys?: (propertyId: string, keys: string[]) => void;
  /** Tells which key a cost uses and what another one changes for the apartments. */
  costAllocation?: CostAllocation;
  onAddCost?: (data: { propertyId: string; line: string; name: string; year: number; value: number; schluessel?: string; sourceFile?: string }) => void;
  onUpdateCost?: (data: { id: string; value: number; schluessel?: string }) => void;
  onDeleteCost?: (id: string) => void;
  /** Saves recalculated shares of the apartments. */
  onUpdateShares?: (updates: AptCostUpdate[]) => void;
};

export default function PropertyNebenkostenPanel({
  property,
  expenseTypes = [],
  costs = [],
  costsLoading,
  costsSaving,
  isReadOnly = false,
  initialYear,
  lockYear = false,
  mandatoryKeys = [],
  mandatorySaving,
  onLoadCosts,
  onLoadMandatoryKeys,
  onSetMandatoryKeys,
  costAllocation,
  onAddCost,
  onUpdateCost,
  onDeleteCost,
  onUpdateShares,
}: Props) {
  const { t, i18n } = useTranslation("costs");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();

  const currentYear = new Date().getFullYear();
  const defaultYear = currentYear - 1;
  const [year, setYear] = useState(initialYear ?? defaultYear);
  const [inputState, setInputState] = useState<Record<string, string | null>>({});
  const [keyState, setKeyState] = useState<Record<string, string>>({});
  const [evidenceState, setEvidenceState] = useState<Record<string, string>>({});
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set());
  const [addLineOpen, setAddLineOpen] = useState(false);
  const [mandatoryOpen, setMandatoryOpen] = useState(false);

  React.useEffect(() => {
    if (property?.id && onLoadCosts) onLoadCosts(property.id);
    if (property?.id && onLoadMandatoryKeys) onLoadMandatoryKeys(property.id);
  }, [property?.id]);

  React.useEffect(() => { setInputState({}); setKeyState({}); setSavingKeys(new Set()); }, [year]);

  React.useEffect(() => {
    if (savingKeys.size === 0) return;
    const yearEntries = costs.filter((c: any) => Number(c.year) === year);
    const nowSaved = [...savingKeys].filter(k => yearEntries.some((c: any) => c.line === k));
    if (nowSaved.length > 0) {
      setInputState(prev => { const n = { ...prev }; nowSaved.forEach(k => delete n[k]); return n; });
      setSavingKeys(prev => { const n = new Set(prev); nowSaved.forEach(k => n.delete(k)); return n; });
    }
  }, [costs, year, savingKeys]);

  const costLines: CostLine[] = expenseTypes;
  const yearCostEntries = costs.filter((c: any) => Number(c.year) === year);
  const expenses = yearCostEntries.filter((c: any) => !isRefund(c));
  const savedKeys = [...new Set(expenses.map((c: any) => c.line as string))];
  const entryFor = (key: string) => expenses.find((c: any) => c.line === key) ?? null;
  /** What else is recorded for a line: refunds, and expenses the statement does not use. */
  const furtherFor = (key: string) => yearCostEntries.filter((c: any) => c.line === key && c !== entryFor(key));
  const total = countedCosts(yearCostEntries).reduce((sum: number, c: any) => sum + (Number(c.value) || 0), 0);
  const looseRefunds = yearCostEntries.filter((c: any) => isRefund(c) && !savedKeys.includes(c.line));
  const prevEntryFor = (key: string) =>
    [...costs]
      .filter((c: any) => c.line === key && Number(c.year) < year && !isRefund(c))
      .sort((a: any, b: any) => Number(b.year) - Number(a.year))[0] ?? null;

  // null: the apartments currently use different keys.
  const currentKeyOf = (line: CostLine): string | null =>
    costAllocation
      ? costAllocation.currentKey(String(property.id), line.key, year)
      : costFor(costs, line.key, year)?.schluessel ?? keyForMethod(line["distribution-method"]);

  const openEdit = (key: string, initial: string) =>
    setInputState(prev => ({ ...prev, [key]: initial }));

  const closeEdit = (key: string) => {
    setInputState(prev => { const n = { ...prev }; delete n[key]; return n; });
    setKeyState(prev => { const n = { ...prev }; delete n[key]; return n; });
    setEvidenceState(prev => { const n = { ...prev }; delete n[key]; return n; });
  };

  /** What choosing another key does to the apartments' shares; null while the key is unchanged. */
  const keyChangeOf = (line: CostLine) => {
    const schluessel = keyState[line.key];
    if (!schluessel || schluessel === currentKeyOf(line)) return null;
    const plan = costAllocation?.plan({ propertyId: String(property.id), line: line.key, year, value: 0, schluessel }) ?? null;
    return { schluessel, plan, blocked: (plan?.missing.length ?? 0) > 0 };
  };

  const commit = (line: CostLine) => {
    const raw = inputState[line.key];
    if (raw == null) return;
    const value = parseFloat(raw.replace(",", "."));
    if (isNaN(value) || value <= 0) return;
    const keyChange = keyChangeOf(line);
    if (keyChange?.blocked) return;
    const existing = entryFor(line.key);
    if (existing) {
      onUpdateCost?.({ id: existing.id, value, ...(keyChange ? { schluessel: keyChange.schluessel } : {}) });
      closeEdit(line.key);
    } else {
      const sourceFile = evidenceState[line.key]?.trim();
      const schluessel = keyChange?.schluessel ?? currentKeyOf(line);
      onAddCost?.({
        propertyId: property.id, line: line.key, name: expenseTypeName(line, i18n.language), year, value,
        ...(schluessel ? { schluessel } : {}),
        ...(sourceFile ? { sourceFile } : {}),
      });
      setSavingKeys(prev => new Set([...prev, line.key]));
      setKeyState(prev => { const n = { ...prev }; delete n[line.key]; return n; });
      setEvidenceState(prev => { const n = { ...prev }; delete n[line.key]; return n; });
    }
    toast({ title: tCommon("saved") });
  };

  const toggleMandatory = (key: string) => {
    const next = mandatoryKeys.includes(key) ? mandatoryKeys.filter(k => k !== key) : [...mandatoryKeys, key];
    onSetMandatoryKeys?.(property.id, next);
  };

  const missingMandatoryLines = year === defaultYear
    ? costLines.filter(l => mandatoryKeys.includes(l.key) && !savedKeys.includes(l.key) && inputState[l.key] == null)
    : [];

  const handleSelectLine = (key: string) => {
    const line = costLines.find(l => l.key === key);
    if (!line) return;
    const prev = prevEntryFor(line.key);
    openEdit(line.key, prev ? String(prev.value) : "");
    setAddLineOpen(false);
  };

  const pendingKeys = [...savingKeys].filter(k => !savedKeys.includes(k));
  const editingNewKeys = Object.keys(inputState).filter(k => inputState[k] != null && !savedKeys.includes(k) && !savingKeys.has(k));
  const costLineOrder = useMemo(() => new Map(costLines.map((l, i) => [l.key, i])), [costLines]);
  const activeLines = [
    ...savedKeys.map(k => costLines.find(l => l.key === k)),
    ...pendingKeys.map(k => costLines.find(l => l.key === k)),
    ...editingNewKeys.map(k => costLines.find(l => l.key === k)),
  ].filter(Boolean)
   .sort((a, b) => (costLineOrder.get(a!.key) ?? 999) - (costLineOrder.get(b!.key) ?? 999)) as CostLine[];

  const availableLines = costLines.filter(l => !savedKeys.includes(l.key) && inputState[l.key] == null && !savingKeys.has(l.key));
  const prevYearLinesToCopy = availableLines.filter(l => prevEntryFor(l.key));

  const copyFromPrevYear = () => {
    prevYearLinesToCopy.forEach(line => {
      const prev = prevEntryFor(line.key);
      const schluessel = currentKeyOf(line);
      if (prev) onAddCost?.({
        propertyId: property.id, line: line.key, name: expenseTypeName(line, i18n.language), year, value: Number(prev.value),
        ...(schluessel ? { schluessel } : {}),
      });
    });
  };

  if (costLines.length === 0) return null;

  const furtherRow = (c: any, note: string) => (
    <div key={c.id} className="flex items-center gap-3 pt-1 pl-4 text-xs text-muted-foreground">
      <span className="flex-1 min-w-0 truncate" title={c.name}>{note}{c.name && ` · ${c.name}`}</span>
      <span className="tabular-nums text-right w-28 text-sm">{isRefund(c) ? "−" : ""}€{formatEur(Math.abs(Number(c.value)))}</span>
      <span className="w-7 shrink-0" />
      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" title={tCommon("delete")} aria-label={tCommon("delete")}
        disabled={costsSaving || isReadOnly} onClick={() => { onDeleteCost?.(c.id); toast({ title: tCommon("deleted") }); }}>
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );

  const outdated = costAllocation?.outdatedPersons(String(property.id), year);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-semibold">{t("nebenkosten")}</h3>
          {onSetMandatoryKeys && (
            <Popover open={mandatoryOpen} onOpenChange={setMandatoryOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" disabled={isReadOnly}>
                  <Settings2 className="h-3.5 w-3.5 mr-1.5" />
                  {t("configureMandatory")}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-2" align="start">
                <p className="px-2 py-1 text-xs text-muted-foreground">{t("configureMandatoryHint")}</p>
                <div className="max-h-64 overflow-y-auto space-y-0.5">
                  {costLines.map(line => (
                    <label key={line.id} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted text-sm cursor-pointer">
                      <Checkbox
                        checked={mandatoryKeys.includes(line.key)}
                        disabled={mandatorySaving}
                        onCheckedChange={() => toggleMandatory(line.key)}
                      />
                      {expenseTypeName(line, i18n.language)}
                    </label>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
        {!lockYear && (
          <div className="flex items-center gap-2">
            {prevYearLinesToCopy.length > 0 && (
              <Button variant="outline" size="sm" className="h-7 text-xs" disabled={costsSaving || isReadOnly} onClick={copyFromPrevYear}>
                <Copy className="h-3 w-3 mr-1.5" />
                {t("copyFromYear", { year: year - 1 })}
              </Button>
            )}
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className={`min-w-[3rem] text-center text-sm font-semibold tabular-nums px-2 py-0.5 rounded-md border ${
                year !== defaultYear
                  ? "border-amber-400 bg-amber-50 text-amber-800"
                  : "border-transparent text-foreground"
              }`}>{year}</span>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setYear(y => y + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {!lockYear && year !== defaultYear && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <CalendarClock className="h-4 w-4 shrink-0" />
          <span className="flex-1">{t(year < defaultYear ? "yearBanner.past" : "yearBanner.future", { year })}</span>
          <button
            className="text-xs font-semibold underline underline-offset-2 whitespace-nowrap hover:text-amber-900"
            onClick={() => setYear(defaultYear)}
          >
            {t("yearBanner.returnTo", { year: defaultYear })}
          </button>
        </div>
      )}

      {costAllocation && (
        <PersonDaysSummary
          year={year}
          personDays={costAllocation.personDays(String(property.id), year)}
          outdatedCodes={outdated?.codes}
          onRecalculate={onUpdateShares && !isReadOnly ? () => {
            onUpdateShares(outdated!.updates);
            toast({ title: tCommon("saved") });
          } : undefined}
        />
      )}

      {missingMandatoryLines.length > 0 && (
        <div className="space-y-1.5">
          {missingMandatoryLines.map(line => (
            <div key={line.id} className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
              <span className="flex-1">{t("missingMandatory", { name: expenseTypeName(line, i18n.language), year })}</span>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={isReadOnly} onClick={() => openEdit(line.key, "")}>
                {t("addValue")}
              </Button>
            </div>
          ))}
        </div>
      )}

      {costsLoading ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : (
        <div className="space-y-2">
          {availableLines.length > 0 && (
            <Popover open={addLineOpen} onOpenChange={setAddLineOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-full h-8 border-dashed text-sm text-muted-foreground justify-start font-normal" disabled={isReadOnly}>
                  <Plus className="h-3.5 w-3.5 mr-2" />
                  {t("addCostLine")}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                <Command>
                  <CommandInput placeholder={t("searchCostLine")} />
                  <CommandList>
                    <CommandEmpty>{t("noMatchCostLine")}</CommandEmpty>
                    <CommandGroup>
                      {availableLines.map(line => (
                        <CommandItem
                          key={line.id}
                          value={expenseTypeName(line, i18n.language)}
                          onSelect={() => handleSelectLine(line.key)}
                        >
                          {expenseTypeName(line, i18n.language)}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          )}

          {activeLines.length + looseRefunds.length > 0 && (() => {
            return (
              <Card>
                <CardContent className="p-0">
                  {activeLines.map((line) => {
                    const entry     = entryFor(line.key);
                    const isSaving  = savingKeys.has(line.key);
                    const isEditing = inputState[line.key] != null && !isSaving;

                    if (isSaving) {
                      return (
                        <div key={line.id} className="flex items-center gap-3 px-4 py-3 text-sm border-b last:border-b-0 opacity-60">
                          <span className="flex-1 font-medium">{expenseTypeName(line, i18n.language)}</span>
                          <span className="text-xs text-muted-foreground italic">{t("save")}…</span>
                        </div>
                      );
                    }

                    const currentKey = currentKeyOf(line);
                    const keyChange  = isEditing ? keyChangeOf(line) : null;
                    const keyOptions = currentKey && !COST_KEYS.includes(currentKey) ? [...COST_KEYS, currentKey] : COST_KEYS;

                    return (
                      <div key={line.id} className="px-4 py-3 text-sm border-b last:border-b-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="flex-1 min-w-[8rem] font-medium">{expenseTypeName(line, i18n.language)}</span>
                        {isEditing ? (
                          <>
                            <Select
                              value={keyState[line.key] ?? currentKey ?? ""}
                              onValueChange={k => setKeyState(prev => ({ ...prev, [line.key]: k }))}
                            >
                              <SelectTrigger className="w-44 h-7 text-sm" aria-label={t("costKey.label")} title={t("costKey.label")}>
                                <SelectValue placeholder={t("costKey.mixed")} />
                              </SelectTrigger>
                              <SelectContent>
                                {keyOptions.map(k => <SelectItem key={k} value={k}>{t(`costKey.names.${k}`)}</SelectItem>)}
                              </SelectContent>
                            </Select>
                            <Input
                              autoFocus type="text" inputMode="decimal"
                              value={inputState[line.key]!}
                              onChange={e => setInputState(prev => ({ ...prev, [line.key]: e.target.value }))}
                              onKeyDown={e => { if (e.key === "Enter") commit(line); if (e.key === "Escape") closeEdit(line.key); }}
                              className="w-36 h-7 text-sm text-right"
                            />
                            {!entry && (
                              <Input
                                type="text"
                                placeholder={t("invoiceFileName")}
                                value={evidenceState[line.key] ?? ""}
                                onChange={e => setEvidenceState(prev => ({ ...prev, [line.key]: e.target.value }))}
                                onKeyDown={e => { if (e.key === "Enter") commit(line); if (e.key === "Escape") closeEdit(line.key); }}
                                className="w-32 h-7 text-xs"
                              />
                            )}
                            <Button size="sm" className="h-7 px-3" disabled={costsSaving || isReadOnly || keyChange?.blocked} onClick={() => commit(line)}>{t("save")}</Button>
                            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => closeEdit(line.key)}>{t("cancel")}</Button>
                          </>
                        ) : entry ? (
                          <>
                            {entry["source-file"] && (
                              <Paperclip className="h-3.5 w-3.5 text-muted-foreground shrink-0" title={entry["source-file"]} />
                            )}
                            <span className="text-xs text-muted-foreground" title={t("costKey.label")}>
                              {currentKey ? t(`costKey.names.${currentKey}`) : t("costKey.mixed")}
                            </span>
                            <span className="tabular-nums text-right w-28">€{formatEur(Number(entry.value))}</span>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              disabled={costsSaving || isReadOnly} onClick={() => openEdit(line.key, String(entry.value))}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              disabled={costsSaving || isReadOnly} onClick={() => { onDeleteCost?.(entry.id); toast({ title: tCommon("deleted") }); }}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                      {entry && furtherFor(line.key).map((c: any) => furtherRow(c, t(isRefund(c) ? "refund" : "notCounted")))}
                      {keyChange && (() => {
                        const { schluessel, plan, blocked } = keyChange;
                        const consumed = schluessel === "Verbraucht";
                        const notes = blocked
                          ? [t(`costKey.missing.${schluessel}`, { codes: plan!.missing.join(", ") })]
                          : [
                              consumed && t(plan?.removed.length ? "costKey.consumedReplaces" : "costKey.consumed", { year }),
                              !consumed && plan && plan.recalculated > 0 && t("costKey.recalculated", { count: plan.recalculated, year }),
                              plan?.replacesReadings && t("costKey.replacesReadings"),
                              plan && plan.fixed > 0 && t("costKey.fixed", { count: plan.fixed }),
                            ].filter(Boolean);
                        return notes.length > 0 && (
                          <p role="status" className={`mt-2 text-xs ${blocked ? "text-destructive" : "text-muted-foreground"}`}>
                            {notes.join(" ")}
                          </p>
                        );
                      })()}
                      </div>
                    );
                  })}
                  {looseRefunds.map((c: any) => {
                    const type = costLines.find(l => l.key === c.line);
                    return (
                      <div key={c.id} className="px-4 py-3 text-sm border-b last:border-b-0">
                        <span className="font-medium">{type ? expenseTypeName(type, i18n.language) : c.line}</span>
                        {furtherRow(c, t("refundWithoutCost"))}
                      </div>
                    );
                  })}
                  <div className="flex items-center gap-3 px-4 py-3 text-sm border-t bg-muted/40">
                    <span className="flex-1 font-semibold">{tCommon("total", { defaultValue: "Total" })}</span>
                    <span className="tabular-nums text-right w-28 font-semibold">€{formatEur(total)}</span>
                    <span className="w-[3.5rem]" />
                  </div>
                </CardContent>
              </Card>
            );
          })()}
        </div>
      )}
    </div>
  );
}
