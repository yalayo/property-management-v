import React from "react";
import { Building2, CalendarClock, Clock, DoorClosed, DoorOpen, History, Ruler, User, UserPlus, Warehouse } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import CardGrid from "../common/CardGrid";
import { AmountBox, CardLine, EntityCard, LeasePeriod, OccupancyBadge, formatArea } from "../common/EntityCard";
import { formatDate } from "../../lib/date";
import { entityId, findByRef, occupancyOf, parseAmount, refId, rentOf, tenantName } from "../../lib/occupancy";

type Shared = {
  tenants?: any[];
  garages?: any[];
  tenantMieten?: any[];
  /** Leave out where the property is already clear, e.g. inside a property. */
  properties?: any[];
  onboardingsByApartment?: Record<string, { status: string; email: string }>;
  isReadOnly?: boolean;
  onSelectApartment?: (id: any) => void;
  onAssignTenant?: (id: any) => void;
};

type Props = Shared & {
  apartments: any[];
  isLoading?: boolean;
  empty: React.ReactNode;
  action?: React.ReactNode;
};

const codeOf = (apartment: any): string => apartment.code ?? apartment["apartment/code"] ?? "—";

function ApartmentCard({ apartment, tenants = [], garages = [], tenantMieten, properties, onboardingsByApartment, isReadOnly, onSelectApartment, onAssignTenant }: Shared & { apartment: any }) {
  const { t } = useTranslation("apartments");
  const { t: tTenants } = useTranslation("tenants");
  const id = entityId(apartment);
  const { current, next, previous } = occupancyOf(apartment, tenants);
  const property = findByRef(properties, apartment["property-id"] ?? apartment.property_id);
  const area = parseAmount(apartment.wohnflaeche);
  const onboarding = onboardingsByApartment?.[id];
  const rent = current ? rentOf(current, tenantMieten) : null;
  const ownGarages = current ? garages.filter((g) => refId(g["tenant-id"]) === String(entityId(current))) : [];

  return (
    <EntityCard
      icon={current ? <DoorClosed className="h-5 w-5 text-amber-500" /> : <DoorOpen className="h-5 w-5 text-green-500" />}
      title={codeOf(apartment)}
      onOpen={() => onSelectApartment?.(id)}
      badge={<OccupancyBadge occupied={!!current} />}
    >
      {(property || area != null) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {property && <CardLine icon={Building2}>{property.name}</CardLine>}
          {area != null && <CardLine icon={Ruler}>{formatArea(area)}</CardLine>}
        </div>
      )}

      {current ? (
        <>
          <div className="space-y-1">
            <CardLine icon={User} className="text-foreground text-sm font-semibold">{tenantName(current) || "—"}</CardLine>
            <LeasePeriod tenant={current} />
          </div>
          {ownGarages.length > 0 && (
            <CardLine icon={Warehouse}>{ownGarages.map((g) => g.code).join(", ")}</CardLine>
          )}
          {rent!.total > 0 && (
            <AmountBox
              rows={[[tTenants("rent.kaltmiete"), rent!.kalt], [tTenants("rent.nebenkostenWarm"), rent!.nk]]}
              total={[t("totalPerMonth"), rent!.total]}
            />
          )}
        </>
      ) : (
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground italic">{t("vacantMessage")}</p>
          {previous && (
            <CardLine icon={History}>
              {t("previousTenant", { name: tenantName(previous), date: formatDate(previous["end-date"]) })}
            </CardLine>
          )}
        </div>
      )}

      {next && (
        <CardLine icon={CalendarClock} className="text-foreground">
          {t("nextTenant", { name: tenantName(next), date: formatDate(next["start-date"]) })}
        </CardLine>
      )}
      {onboarding && (
        <CardLine icon={Clock} className="text-amber-600">
          {t(`onboarding.status.${onboarding.status}`, { defaultValue: onboarding.status })} · {onboarding.email}
        </CardLine>
      )}
      {!current && onAssignTenant && (
        <Button size="sm" className="w-full mt-auto" disabled={isReadOnly} onClick={() => onAssignTenant(id)}>
          <UserPlus className="h-3.5 w-3.5 mr-1.5" />
          {t("assign")}
        </Button>
      )}
    </EntityCard>
  );
}

export default function ApartmentsGrid({ apartments, isLoading, empty, action, ...shared }: Props) {
  const { t } = useTranslation("apartments");
  return (
    <CardGrid
      items={apartments}
      isLoading={isLoading}
      empty={empty}
      action={action}
      searchPlaceholder={t("searchPlaceholder")}
      searchIn={(apt) => [
        codeOf(apt),
        tenantName(occupancyOf(apt, shared.tenants ?? []).current),
        findByRef(shared.properties, apt["property-id"] ?? apt.property_id)?.name,
      ]}
      renderCard={(apt) => <ApartmentCard key={entityId(apt)} apartment={apt} {...shared} />}
    />
  );
}
