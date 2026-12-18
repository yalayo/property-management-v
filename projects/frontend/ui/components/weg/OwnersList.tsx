import React, { useState, useEffect } from "react";
import { Plus, Settings, User, Search, AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import { Dialog, DialogContent } from "../ui/dialog";
import { Skeleton } from "../ui/skeleton";
import { Input } from "../ui/input";
import { formatDate } from "../../lib/date";

type Owner = {
  id: number;
  "apartment-id"?: number;
  name?: string;
  email?: string;
  phone?: string;
  "start-date"?: string;
  "end-date"?: string;
};

type Apartment = {
  id: number;
  code: string;
  miteigentumsanteile?: number | string;
};

type Props = {
  owners?: Owner[];
  apartments?: Apartment[];
  isLoading?: boolean;
  isReadOnly?: boolean;
  isAddOwnerDialogOpen?: boolean;
  onOpenAddOwnerDialog?: () => void;
  onCloseAddOwnerDialog?: () => void;
  onManageOwner?: (id: number) => void;
  onSetMiteigentumsanteile?: (apartmentId: number, value: string) => void;
  children?: React.ReactNode;
};

export default function OwnersList({
  owners,
  apartments,
  isLoading = false,
  isReadOnly = false,
  isAddOwnerDialogOpen = false,
  onOpenAddOwnerDialog,
  onCloseAddOwnerDialog,
  onManageOwner,
  onSetMiteigentumsanteile,
  children,
}: Props) {
  const { t } = useTranslation("weg");
  const { t: tCommon } = useTranslation("common");

  const safeOwners: Owner[] = owners ?? [];
  const safeApartments: Apartment[] = apartments ?? [];
  const apartmentById = new Map(safeApartments.map((a) => [a.id, a]));

  const [filterText, setFilterText] = useState("");
  const [meaDrafts, setMeaDrafts] = useState<Record<number, string>>({});

  useEffect(() => { setFilterText(""); }, [owners]);

  const filteredOwners = filterText
    ? safeOwners.filter((o) => (o.name ?? "").toLowerCase().includes(filterText.toLowerCase()))
    : safeOwners;

  const meaSum = safeApartments.reduce((sum, a) => sum + (parseFloat(String(a.miteigentumsanteile ?? "")) || 0), 0);
  const meaSumOff = safeApartments.length > 0 && meaSum !== 1000;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>{t("owners.title", { count: safeOwners.length })}</CardTitle>
        </div>
        <Button size="sm" disabled={isReadOnly} onClick={onOpenAddOwnerDialog}>
          <Plus className="h-4 w-4 mr-2" />
          {t("owners.addOwner")}
        </Button>
      </CardHeader>

      <CardContent>
        {meaSumOff && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t("owners.meaSumWarning")} ({t("owners.mea")}: {meaSum}/1000)</span>
          </div>
        )}

        <div className="relative mb-4">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder={tCommon("search")}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="pl-8"
          />
        </div>

        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        ) : safeOwners.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredOwners.map((owner) => {
              const apartment = apartmentById.get(owner["apartment-id"] as number);
              const isPast = Boolean(owner["end-date"]);
              const meaDraft = meaDrafts[apartment?.id ?? -1];
              const meaValue = meaDraft ?? (apartment?.miteigentumsanteile != null ? String(apartment.miteigentumsanteile) : "");

              return (
                <Card key={owner.id} className="overflow-hidden">
                  <div className="p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <User className="h-5 w-5 text-primary shrink-0" />
                        <span className="font-semibold leading-tight">{owner.name}</span>
                      </div>
                      {apartment && (
                        <Badge variant={isPast ? "secondary" : "default"} className="shrink-0 ml-2">
                          {apartment.code}
                        </Badge>
                      )}
                    </div>

                    {owner.email && (
                      <p className="text-sm text-muted-foreground truncate">{owner.email}</p>
                    )}

                    {owner["start-date"] && (
                      <p className="text-xs text-muted-foreground">
                        {owner["end-date"]
                          ? `${formatDate(owner["start-date"])} – ${formatDate(owner["end-date"])}`
                          : `${tCommon("back").replace("← ", "")} ${formatDate(owner["start-date"])}`}
                      </p>
                    )}

                    {apartment && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground shrink-0" title={t("owners.meaHint")}>
                          {t("owners.mea")}
                        </span>
                        <Input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max="1000"
                          step="1"
                          className="h-7 text-xs w-24"
                          value={meaValue}
                          disabled={isReadOnly}
                          onChange={(e) => setMeaDrafts((d) => ({ ...d, [apartment.id]: e.target.value }))}
                          onBlur={(e) => onSetMiteigentumsanteile?.(apartment.id, e.target.value)}
                        />
                        <span className="text-xs text-muted-foreground">/1000</span>
                      </div>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onManageOwner?.(owner.id)}
                    >
                      <Settings className="h-3.5 w-3.5 mr-1.5" />
                      {t("owners.manage")}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-12">
            <User className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-muted-foreground font-medium">{t("owners.noOwners")}</p>
            <p className="text-sm text-muted-foreground mt-1">{t("owners.addFirst")}</p>
            <Button className="mt-4" size="sm" disabled={isReadOnly} onClick={onOpenAddOwnerDialog}>
              <Plus className="h-4 w-4 mr-2" />
              {t("owners.addOwner")}
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={isAddOwnerDialogOpen} onOpenChange={(open) => { if (!open) onCloseAddOwnerDialog?.(); }}>
        <DialogContent>{children}</DialogContent>
      </Dialog>
    </Card>
  );
}
