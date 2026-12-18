import React, { useState } from "react";
import { Plus, Trash2, Loader2, CheckCircle2, Circle, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

type Owner = {
  id: number;
  name?: string;
};

type HausgeldPayment = {
  id: number;
  "owner-id"?: number;
  year?: number;
  month?: number;
  value?: number | string;
  "ruecklage-portion"?: number | string;
  paid?: boolean;
  date?: string;
};

type Props = {
  owners?: Owner[];
  payments?: HausgeldPayment[];
  selectedOwnerId?: number;
  isReadOnly?: boolean;
  isSaving?: boolean;
  onSelectOwner?: (ownerId: number) => void;
  onAddPayment?: (data: { year: number; month: number; value: string; "ruecklage-portion"?: string }) => void;
  onTogglePaid?: (id: number, paid: boolean) => void;
  onDeletePayment?: (id: number) => void;
};

export default function HausgeldPayments({
  owners,
  payments,
  selectedOwnerId,
  isReadOnly = false,
  isSaving = false,
  onSelectOwner,
  onAddPayment,
  onTogglePaid,
  onDeletePayment,
}: Props) {
  const { t } = useTranslation("weg");
  const safeOwners: Owner[] = owners ?? [];
  const safePayments: HausgeldPayment[] = payments ?? [];

  const now = new Date();
  const [newMonth, setNewMonth] = useState(String(now.getMonth() + 1));
  const [newYear, setNewYear] = useState(String(now.getFullYear()));
  const [newValue, setNewValue] = useState("");
  const [newRuecklage, setNewRuecklage] = useState("");

  const fmt = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const total = safePayments.reduce((sum, p) => sum + (parseFloat(String(p.value ?? "0")) || 0), 0);

  const handleAdd = () => {
    if (!selectedOwnerId || !newValue) return;
    onAddPayment?.({
      year: parseInt(newYear, 10),
      month: parseInt(newMonth, 10),
      value: newValue,
      "ruecklage-portion": newRuecklage || undefined,
    });
    setNewValue("");
    setNewRuecklage("");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wallet className="h-4 w-4" />
          {t("hausgeld.title", { defaultValue: "Hausgeld-Zahlungen" })}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Select
          value={selectedOwnerId != null ? String(selectedOwnerId) : ""}
          onValueChange={(v) => onSelectOwner?.(Number(v))}
        >
          <SelectTrigger className="w-64">
            <SelectValue placeholder={t("hausgeld.selectOwner", { defaultValue: "Eigentümer wählen" })} />
          </SelectTrigger>
          <SelectContent>
            {safeOwners.map((o) => (
              <SelectItem key={o.id} value={String(o.id)}>{o.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {selectedOwnerId != null && (
          <>
            {safePayments.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t("hausgeld.none", { defaultValue: "Noch keine Zahlungen erfasst." })}
              </p>
            )}
            {safePayments.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => onTogglePaid?.(p.id, !p.paid)}
                  className="flex items-center gap-1.5 shrink-0"
                >
                  {p.paid ? (
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                  ) : (
                    <Circle className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
                <span className="w-16">{p.month}/{p.year}</span>
                <span className="flex-1 tabular-nums">€ {fmt(parseFloat(String(p.value ?? "0")) || 0)}</span>
                {p["ruecklage-portion"] != null && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t("hausgeld.ruecklage", { defaultValue: "Rücklage" })}: € {fmt(parseFloat(String(p["ruecklage-portion"])) || 0)}
                  </span>
                )}
                {!isReadOnly && (
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={() => onDeletePayment?.(p.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}
            {safePayments.length > 0 && (
              <div className="flex justify-between text-sm font-semibold border-t pt-2">
                <span>{t("hausgeld.total", { defaultValue: "Gesamt" })}</span>
                <span className="tabular-nums">€ {fmt(total)}</span>
              </div>
            )}

            {!isReadOnly && (
              <div className="flex flex-wrap gap-2 pt-2">
                <Input type="number" min="1" max="12" className="w-20" value={newMonth} onChange={(e) => setNewMonth(e.target.value)} placeholder={t("hausgeld.month", { defaultValue: "Monat" })} />
                <Input type="number" className="w-24" value={newYear} onChange={(e) => setNewYear(e.target.value)} placeholder={t("hausgeld.year", { defaultValue: "Jahr" })} />
                <Input type="number" inputMode="decimal" className="w-28" value={newValue} onChange={(e) => setNewValue(e.target.value)} placeholder="€" />
                <Input type="number" inputMode="decimal" className="w-36" value={newRuecklage} onChange={(e) => setNewRuecklage(e.target.value)} placeholder={t("hausgeld.ruecklage", { defaultValue: "Rücklage" })} />
                <Button type="button" variant="outline" size="icon" onClick={handleAdd} disabled={!newValue}>
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
