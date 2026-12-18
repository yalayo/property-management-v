import React, { useState } from "react";
import { Plus, Trash2, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

type WirtschaftsplanLine = {
  id: number;
  line?: string;
  amount?: number | string;
};

type Wirtschaftsplan = {
  id: number;
  "cost-allocation-method"?: string;
  "ruecklage-target"?: number | string;
  "ruecklage-balance"?: number | string;
  status?: string;
};

type Readiness = { "ready?"?: boolean; missing?: string[]; at?: string };

type Props = {
  year?: number;
  wirtschaftsplan?: Wirtschaftsplan | null;
  lines?: WirtschaftsplanLine[];
  readiness?: Readiness;
  isReadOnly?: boolean;
  isSaving?: boolean;
  onYearChange?: (year: number) => void;
  onCreate?: (data: { year: number }) => void;
  onUpdate?: (id: number, data: Record<string, unknown>) => void;
  onAddLine?: (data: { line: string; amount: string }) => void;
  onDeleteLine?: (id: number) => void;
};

const ALLOCATION_METHODS = ["miteigentumsanteile", "wohnflaeche", "personenzahl", "einheiten"];

export default function WirtschaftsplanEditor({
  year = new Date().getFullYear(),
  wirtschaftsplan,
  lines,
  readiness,
  isReadOnly = false,
  isSaving = false,
  onYearChange,
  onCreate,
  onUpdate,
  onAddLine,
  onDeleteLine,
}: Props) {
  const { t } = useTranslation("weg");
  const { t: tCommon } = useTranslation("common");
  const safeLines: WirtschaftsplanLine[] = lines ?? [];
  const [newLineName, setNewLineName] = useState("");
  const [newLineAmount, setNewLineAmount] = useState("");

  const total = safeLines.reduce((sum, l) => sum + (parseFloat(String(l.amount ?? "0")) || 0), 0);
  const fmt = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handleAddLine = () => {
    if (!newLineName.trim() || !newLineAmount) return;
    onAddLine?.({ line: newLineName.trim(), amount: newLineAmount });
    setNewLineName("");
    setNewLineAmount("");
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{t("wirtschaftsplan.title", { defaultValue: "Wirtschaftsplan" })} {year}</CardTitle>
        <Input
          type="number"
          className="w-28"
          value={year}
          onChange={(e) => onYearChange?.(parseInt(e.target.value, 10) || year)}
        />
      </CardHeader>

      <CardContent className="space-y-6">
        {readiness && (
          readiness["ready?"] ? (
            <div className="flex items-center gap-1.5 px-1 text-xs text-green-600">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t("wirtschaftsplan.ready", { defaultValue: "FIRE: bereit" })}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-1 text-xs text-amber-600">
              <XCircle className="h-3.5 w-3.5" />
              {t("wirtschaftsplan.notReady", { defaultValue: "FIRE: nicht bereit" })}
              {readiness.missing && readiness.missing.length > 0 && (
                <span className="text-muted-foreground">({readiness.missing.join(", ")})</span>
              )}
            </div>
          )
        )}

        {!wirtschaftsplan ? (
          <div className="text-center py-8">
            <p className="text-muted-foreground mb-3">
              {t("wirtschaftsplan.none", { defaultValue: "Noch kein Wirtschaftsplan für dieses Jahr." })}
            </p>
            <Button disabled={isReadOnly || isSaving} onClick={() => onCreate?.({ year })}>
              <Plus className="h-4 w-4 mr-2" />
              {t("wirtschaftsplan.create", { defaultValue: "Wirtschaftsplan anlegen" })}
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t("wirtschaftsplan.allocationMethod", { defaultValue: "Kostenverteilung" })}</Label>
                <Select
                  value={wirtschaftsplan["cost-allocation-method"] ?? "miteigentumsanteile"}
                  onValueChange={(v) => onUpdate?.(wirtschaftsplan.id, { costAllocationMethod: v })}
                  disabled={isReadOnly}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ALLOCATION_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {t(`wirtschaftsplan.allocationMethods.${m}`, { defaultValue: m })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>{t("wirtschaftsplan.status", { defaultValue: "Status" })}</Label>
                <Select
                  value={wirtschaftsplan.status ?? "entwurf"}
                  onValueChange={(v) => onUpdate?.(wirtschaftsplan.id, { status: v })}
                  disabled={isReadOnly}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="entwurf">{t("wirtschaftsplan.entwurf", { defaultValue: "Entwurf" })}</SelectItem>
                    <SelectItem value="beschlossen">{t("wirtschaftsplan.beschlossen", { defaultValue: "Beschlossen" })}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t("wirtschaftsplan.ruecklageTarget", { defaultValue: "Rücklagen-Ziel (€)" })}</Label>
                <Input
                  type="number"
                  defaultValue={wirtschaftsplan["ruecklage-target"] != null ? String(wirtschaftsplan["ruecklage-target"]) : ""}
                  disabled={isReadOnly}
                  onBlur={(e) => onUpdate?.(wirtschaftsplan.id, { ruecklageTarget: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("wirtschaftsplan.ruecklageBalance", { defaultValue: "Rücklagen-Stand (€)" })}</Label>
                <div className="h-10 flex items-center px-3 rounded-md border bg-muted/30 text-sm tabular-nums">
                  € {fmt(parseFloat(String(wirtschaftsplan["ruecklage-balance"] ?? "0")) || 0)}
                </div>
              </div>
            </div>

            {(() => {
              const target = parseFloat(String(wirtschaftsplan["ruecklage-target"] ?? "0")) || 0;
              const balance = parseFloat(String(wirtschaftsplan["ruecklage-balance"] ?? "0")) || 0;
              if (!(target > 0)) return null;
              const pct = Math.min(100, Math.max(0, (balance / target) * 100));
              return (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{t("wirtschaftsplan.ruecklageProgress", { defaultValue: "Rücklage erreicht" })}</span>
                    <span className="tabular-nums">{pct.toFixed(0)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}

            <div className="rounded-xl border p-4 space-y-3">
              <p className="text-sm font-medium">{t("wirtschaftsplan.lines", { defaultValue: "Budgetposten" })}</p>
              {safeLines.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex-1">{l.line}</span>
                  <span className="tabular-nums w-28 text-right">€ {fmt(parseFloat(String(l.amount ?? "0")) || 0)}</span>
                  {!isReadOnly && (
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={() => onDeleteLine?.(l.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
              <div className="flex justify-between text-sm font-semibold border-t pt-2">
                <span>{tCommon("total", { defaultValue: "Gesamt" })}</span>
                <span className="tabular-nums">€ {fmt(total)}</span>
              </div>

              {!isReadOnly && (
                <div className="flex gap-2 pt-2">
                  <Input
                    placeholder={t("wirtschaftsplan.lineName", { defaultValue: "Position" })}
                    value={newLineName}
                    onChange={(e) => setNewLineName(e.target.value)}
                    className="flex-1"
                  />
                  <Input
                    type="number"
                    inputMode="decimal"
                    placeholder="€"
                    value={newLineAmount}
                    onChange={(e) => setNewLineAmount(e.target.value)}
                    className="w-32"
                  />
                  <Button type="button" variant="outline" size="icon" onClick={handleAddLine} disabled={!newLineName.trim() || !newLineAmount}>
                    {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
