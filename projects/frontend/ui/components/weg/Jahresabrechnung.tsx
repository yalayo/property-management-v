import React, { useMemo, useState } from "react";
import { FileText, Plus, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Badge } from "../ui/badge";

type Owner = {
  id: number;
  name?: string;
  "apartment-id"?: number;
};

type Apartment = {
  id: number;
  code: string;
  miteigentumsanteile?: number | string;
};

type HausgeldPayment = {
  "owner-id"?: number;
  year?: number;
  value?: number | string;
};

type Jahresabrechnung = {
  id: number;
  year?: number;
  "actual-total-costs"?: number | string;
  status?: string;
};

type Props = {
  year?: number;
  owners?: Owner[];
  apartments?: Apartment[];
  hausgeldPayments?: HausgeldPayment[];
  jahresabrechnung?: Jahresabrechnung | null;
  isReadOnly?: boolean;
  isSaving?: boolean;
  onYearChange?: (year: number) => void;
  onCreate?: (data: { year: number }) => void;
  onUpdate?: (id: number, data: Record<string, unknown>) => void;
};

export default function Jahresabrechnung({
  year = new Date().getFullYear(),
  owners,
  apartments,
  hausgeldPayments,
  jahresabrechnung,
  isReadOnly = false,
  isSaving = false,
  onYearChange,
  onCreate,
  onUpdate,
}: Props) {
  const { t } = useTranslation("weg");
  const safeOwners: Owner[] = owners ?? [];
  const safeApartments: Apartment[] = apartments ?? [];
  const safePayments: HausgeldPayment[] = hausgeldPayments ?? [];
  const apartmentById = new Map(safeApartments.map((a) => [a.id, a]));

  const [draftCosts, setDraftCosts] = useState("");

  const fmt = (n: number) =>
    n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const actualTotalCosts = parseFloat(String(jahresabrechnung?.["actual-total-costs"] ?? "0")) || 0;

  // Per-owner Nachzahlung/Guthaben — same shape as the rental
  // NebenkostenAbrechnung's perTenantInfo, swapped to owner/MEA: prorate the
  // settlement's actual-total-costs by each owner's Miteigentumsanteile
  // share, then net it against what that owner actually paid in Hausgeld
  // this year (§28 WEG — Jahresabrechnung reconciles actuals against the
  // Wirtschaftsplan's budgeted Hausgeld).
  const perOwnerInfo = useMemo(() => {
    return safeOwners.map((owner) => {
      const apartment = apartmentById.get(owner["apartment-id"] as number);
      const meaShare = (parseFloat(String(apartment?.miteigentumsanteile ?? "0")) || 0) / 1000;
      const proratedShare = actualTotalCosts * meaShare;
      const totalPaid = safePayments
        .filter((p) => p["owner-id"] === owner.id && Number(p.year) === year)
        .reduce((sum, p) => sum + (parseFloat(String(p.value ?? "0")) || 0), 0);
      const net = proratedShare - totalPaid;
      return { owner, apartment, meaShare, proratedShare, totalPaid, net };
    });
  }, [safeOwners, safeApartments, safePayments, actualTotalCosts, year]);

  const handleSaveCosts = () => {
    if (!jahresabrechnung || !draftCosts) return;
    onUpdate?.(jahresabrechnung.id, { actualTotalCosts: draftCosts });
    setDraftCosts("");
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-4 w-4" />
          {t("jahresabrechnung.title", { defaultValue: "Jahresabrechnung" })} {year}
        </CardTitle>
        <Input
          type="number"
          className="w-28"
          value={year}
          onChange={(e) => onYearChange?.(parseInt(e.target.value, 10) || year)}
        />
      </CardHeader>

      <CardContent className="space-y-6">
        {!jahresabrechnung ? (
          <div className="text-center py-8">
            <p className="text-muted-foreground mb-3">
              {t("jahresabrechnung.none", { defaultValue: "Noch keine Jahresabrechnung für dieses Jahr." })}
            </p>
            <Button disabled={isReadOnly || isSaving} onClick={() => onCreate?.({ year })}>
              <Plus className="h-4 w-4 mr-2" />
              {t("jahresabrechnung.create", { defaultValue: "Jahresabrechnung anlegen" })}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1 space-y-2">
                <Label>{t("jahresabrechnung.actualCosts", { defaultValue: "Tatsächliche Gesamtkosten (€)" })}</Label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    inputMode="decimal"
                    disabled={isReadOnly}
                    placeholder={fmt(actualTotalCosts)}
                    value={draftCosts}
                    onChange={(e) => setDraftCosts(e.target.value)}
                  />
                  {!isReadOnly && (
                    <Button variant="outline" onClick={handleSaveCosts} disabled={!draftCosts}>
                      {t("jahresabrechnung.save", { defaultValue: "Speichern" })}
                    </Button>
                  )}
                </div>
              </div>
              <Badge variant={jahresabrechnung.status === "versendet" ? "default" : "secondary"}>
                {jahresabrechnung.status === "versendet"
                  ? t("jahresabrechnung.versendet", { defaultValue: "Versendet" })
                  : t("jahresabrechnung.entwurf", { defaultValue: "Entwurf" })}
              </Badge>
              {!isReadOnly && jahresabrechnung.status !== "versendet" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onUpdate?.(jahresabrechnung.id, { status: "versendet" })}
                >
                  <Send className="h-3.5 w-3.5 mr-1.5" />
                  {t("jahresabrechnung.send", { defaultValue: "Versenden" })}
                </Button>
              )}
            </div>

            <div className="rounded-xl border overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="text-left p-2 font-medium">{t("jahresabrechnung.owner", { defaultValue: "Eigentümer" })}</th>
                    <th className="text-right p-2 font-medium">{t("jahresabrechnung.mea", { defaultValue: "MEA" })}</th>
                    <th className="text-right p-2 font-medium">{t("jahresabrechnung.share", { defaultValue: "Anteil" })}</th>
                    <th className="text-right p-2 font-medium">{t("jahresabrechnung.paid", { defaultValue: "Gezahlt" })}</th>
                    <th className="text-right p-2 font-medium">{t("jahresabrechnung.net", { defaultValue: "Saldo" })}</th>
                  </tr>
                </thead>
                <tbody>
                  {perOwnerInfo.map(({ owner, apartment, meaShare, proratedShare, totalPaid, net }) => (
                    <tr key={owner.id} className="border-t">
                      <td className="p-2">{owner.name}</td>
                      <td className="p-2 text-right tabular-nums">{apartment?.miteigentumsanteile ?? "—"}</td>
                      <td className="p-2 text-right tabular-nums">€ {fmt(proratedShare)}</td>
                      <td className="p-2 text-right tabular-nums">€ {fmt(totalPaid)}</td>
                      <td className={`p-2 text-right tabular-nums font-medium ${net > 0 ? "text-red-600" : net < 0 ? "text-green-600" : ""}`}>
                        {net > 0
                          ? t("jahresabrechnung.nachzahlung", { defaultValue: "Nachzahlung" })
                          : net < 0
                            ? t("jahresabrechnung.guthaben", { defaultValue: "Guthaben" })
                            : ""}
                        {" "}€ {fmt(Math.abs(net))}
                      </td>
                    </tr>
                  ))}
                  {perOwnerInfo.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-4 text-center text-muted-foreground">
                        {t("jahresabrechnung.noOwners", { defaultValue: "Keine Eigentümer zugeordnet." })}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
