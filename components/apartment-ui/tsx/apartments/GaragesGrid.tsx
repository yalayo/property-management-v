import React, { useState } from "react";
import { AlertCircle, Building2, DoorClosed, Ruler, User, UserPlus, Warehouse } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import CardGrid from "../common/CardGrid";
import { AmountBox, CardLine, EntityCard, OccupancyBadge, formatArea } from "../common/EntityCard";
import AssignGarageTenant from "./AssignGarageTenant";
import { formatDate } from "../../lib/date";
import { entityId, findByRef, parseAmount, tenancyStatus, tenantName } from "../../lib/occupancy";

type Shared = {
  tenants?: any[];
  apartments?: any[];
  /** Leave out where the property is already clear, e.g. inside a property. */
  properties?: any[];
  isReadOnly?: boolean;
  onSelectGarage?: (id: any) => void;
};

type Props = Shared & {
  garages: any[];
  isSaving?: boolean;
  onAssignTenant?: (garageId: any, tenantId: string) => void;
  empty: React.ReactNode;
  action?: React.ReactNode;
};

function GarageCard({ garage, tenants, apartments, properties, isReadOnly, onSelectGarage, onAssign }: Shared & { garage: any; onAssign?: () => void }) {
  const { t } = useTranslation("garages");
  const { t: tApts } = useTranslation("apartments");
  const tenant = findByRef(tenants, garage["tenant-id"]);
  const occupied = !!garage.occupied;
  const property = findByRef(properties, garage["property-id"]);
  const apartment = tenant && findByRef(apartments, tenant["apartment-id"]);
  const area = parseAmount(garage.flaeche);
  const rent = parseAmount(garage["monthly-rent"]);

  return (
    <EntityCard
      icon={<Warehouse className={`h-5 w-5 ${occupied ? "text-amber-500" : "text-green-500"}`} />}
      title={garage.code ?? "—"}
      onOpen={() => onSelectGarage?.(entityId(garage))}
      badge={<OccupancyBadge occupied={occupied} />}
    >
      {(property || area != null) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {property && <CardLine icon={Building2}>{property.name}</CardLine>}
          {area != null && <CardLine icon={Ruler}>{formatArea(area)}</CardLine>}
        </div>
      )}

      {tenant ? (
        <div className="space-y-1">
          <CardLine icon={User} className="text-foreground text-sm font-semibold">{tenantName(tenant) || "—"}</CardLine>
          {apartment && <CardLine icon={DoorClosed}>{apartment.code}</CardLine>}
          {tenancyStatus(tenant) === "past" && (
            <CardLine icon={AlertCircle} className="text-amber-600">
              {t("leaseEnded", { date: formatDate(tenant["end-date"]) })}
            </CardLine>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground italic">
          {occupied ? t("occupiedWithoutTenant") : tApts("vacantMessage")}
        </p>
      )}

      {rent != null && rent > 0 && <AmountBox total={[t("rentPerMonth"), rent]} />}

      {!occupied && onAssign && (
        <Button size="sm" className="w-full mt-auto" disabled={isReadOnly} onClick={onAssign}>
          <UserPlus className="h-3.5 w-3.5 mr-1.5" />
          {tApts("assign")}
        </Button>
      )}
    </EntityCard>
  );
}

export default function GaragesGrid({ garages, isSaving, onAssignTenant, empty, action, ...shared }: Props) {
  const { t } = useTranslation("garages");
  const [assignTo, setAssignTo] = useState<any | null>(null);
  return (
    <>
      <CardGrid
        items={garages}
        empty={empty}
        action={action}
        searchPlaceholder={t("searchPlaceholder")}
        searchIn={(g) => [
          g.code,
          tenantName(findByRef(shared.tenants, g["tenant-id"])),
          findByRef(shared.properties, g["property-id"])?.name,
        ]}
        renderCard={(g) => (
          <GarageCard key={entityId(g)} garage={g} {...shared} onAssign={onAssignTenant && (() => setAssignTo(g))} />
        )}
      />
      <AssignGarageTenant
        open={assignTo != null}
        garageCode={assignTo?.code}
        tenants={shared.tenants}
        isSaving={isSaving}
        onClose={() => setAssignTo(null)}
        onAssign={(tenantId) => onAssignTenant?.(entityId(assignTo), tenantId)}
      />
    </>
  );
}
