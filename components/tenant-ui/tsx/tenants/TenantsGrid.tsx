import React from "react";
import { Building2, DoorClosed, DoorOpen, Mail, Phone, Settings, User, Warehouse } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import CardGrid from "../common/CardGrid";
import { AmountBox, CardLine, EntityCard, LeasePeriod } from "../common/EntityCard";
import { entityId, findByRef, refId, rentOf, tenancyStatus, tenantName, type TenancyStatus } from "../../lib/occupancy";

type Shared = {
  apartments?: any[];
  garages?: any[];
  tenantMieten?: any[];
  /** Leave out where the property is already clear, e.g. inside a property. */
  properties?: any[];
  onManageTenant?: (id: any) => void;
};

type Props = Shared & {
  tenants: any[];
  isLoading?: boolean;
  empty: React.ReactNode;
  action?: React.ReactNode;
};

const BADGE_VARIANT: Record<TenancyStatus, "default" | "outline" | "secondary"> = {
  active: "default",
  upcoming: "outline",
  past: "secondary",
};

const apartmentOf = (tenant: any, apartments?: any[]) => findByRef(apartments, tenant["apartment-id"]);
const propertyOf = (tenant: any, { apartments, properties }: Shared) =>
  findByRef(properties, apartmentOf(tenant, apartments)?.["property-id"]);

function TenantCard({ tenant, ...shared }: Shared & { tenant: any }) {
  const { t } = useTranslation("tenants");
  const { t: tApts } = useTranslation("apartments");
  const id = entityId(tenant);
  const status = tenancyStatus(tenant);
  const apartment = apartmentOf(tenant, shared.apartments);
  const property = propertyOf(tenant, shared);
  const garages = (shared.garages ?? []).filter((g) => refId(g["tenant-id"]) === String(id));
  const rent = rentOf(tenant, shared.tenantMieten);

  return (
    <EntityCard
      icon={<User className="h-5 w-5 text-primary" />}
      title={tenantName(tenant) || "—"}
      onOpen={() => shared.onManageTenant?.(id)}
      badge={<Badge variant={BADGE_VARIANT[status]}>{t(status)}</Badge>}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <CardLine icon={apartment ? DoorClosed : DoorOpen}>{apartment?.code ?? t("fields.noApartment")}</CardLine>
          {property && <CardLine icon={Building2}>{property.name}</CardLine>}
          {garages.length > 0 && <CardLine icon={Warehouse}>{garages.map((g) => g.code).join(", ")}</CardLine>}
        </div>
        {tenant.email && <CardLine icon={Mail}>{tenant.email}</CardLine>}
        {tenant.phone && <CardLine icon={Phone}>{tenant.phone}</CardLine>}
      </div>

      <LeasePeriod tenant={tenant} />

      {rent.total > 0 && (
        <AmountBox
          rows={[[t("rent.kaltmiete"), rent.kalt], [t("rent.nebenkostenWarm"), rent.nk]]}
          total={[tApts("totalPerMonth"), rent.total]}
        />
      )}

      <Button variant="outline" size="sm" className="mt-auto" onClick={() => shared.onManageTenant?.(id)}>
        <Settings className="h-3.5 w-3.5 mr-1.5" />
        {t("manage")}
      </Button>
    </EntityCard>
  );
}

export default function TenantsGrid({ tenants, isLoading, empty, action, ...shared }: Props) {
  const { t } = useTranslation("tenants");
  return (
    <CardGrid
      items={tenants}
      isLoading={isLoading}
      empty={empty}
      action={action}
      searchPlaceholder={t("searchPlaceholder")}
      searchIn={(tn) => [tenantName(tn), tn.email, apartmentOf(tn, shared.apartments)?.code, propertyOf(tn, shared)?.name]}
      renderCard={(tn) => <TenantCard key={entityId(tn)} tenant={tn} {...shared} />}
    />
  );
}
