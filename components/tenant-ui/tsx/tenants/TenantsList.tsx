import React from "react";
import { Plus, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Dialog, DialogContent } from "../ui/dialog";
import TenantsGrid from "./TenantsGrid";
import { tenancyStatus, type TenancyStatus } from "../../lib/occupancy";

type Props = {
  tenants?: any[];
  apartments?: any[];
  properties?: any[];
  garages?: any[];
  tenantMieten?: any[];
  isLoading?: boolean;
  isReadOnly?: boolean;
  isAddTenantDialogOpen?: boolean;
  onOpenAddTenantDialog?: () => void;
  onCloseAddTenantDialog?: () => void;
  onManageTenant?: (id: any) => void;
  children?: React.ReactNode;
};

export default function TenantsList({
  tenants,
  apartments = [],
  properties = [],
  garages = [],
  tenantMieten = [],
  isLoading = false,
  isReadOnly = false,
  isAddTenantDialogOpen = false,
  onOpenAddTenantDialog,
  onCloseAddTenantDialog,
  onManageTenant,
  children,
}: Props) {
  const { t } = useTranslation("tenants");

  const safeTenants = tenants ?? [];
  const countOf = (status: TenancyStatus) => safeTenants.filter((tn) => tenancyStatus(tn) === status).length;
  const upcoming = countOf("upcoming");

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>{t("title", { count: safeTenants.length })}</CardTitle>
          {safeTenants.length > 0 && (
            <p className="text-sm text-muted-foreground mt-0.5">
              {t("activePast", { active: countOf("active"), past: countOf("past") })}
              {upcoming > 0 && ` · ${t("upcomingCount", { upcoming })}`}
            </p>
          )}
        </div>
        <Button size="sm" disabled={isReadOnly} onClick={onOpenAddTenantDialog}>
          <Plus className="h-4 w-4 mr-2" />
          {t("addTenant")}
        </Button>
      </CardHeader>

      <CardContent>
        <TenantsGrid
          tenants={safeTenants}
          apartments={apartments}
          properties={properties}
          garages={garages}
          tenantMieten={tenantMieten}
          isLoading={isLoading}
          onManageTenant={onManageTenant}
          empty={
            <div className="text-center py-12">
              <User className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground font-medium">{t("noTenants")}</p>
              <p className="text-sm text-muted-foreground mt-1">{t("addFirst")}</p>
              <Button className="mt-4" size="sm" disabled={isReadOnly} onClick={onOpenAddTenantDialog}>
                <Plus className="h-4 w-4 mr-2" />
                {t("addTenant")}
              </Button>
            </div>
          }
        />
      </CardContent>

      <Dialog open={isAddTenantDialogOpen} onOpenChange={(open) => { if (!open) onCloseAddTenantDialog?.(); }}>
        <DialogContent>{children}</DialogContent>
      </Dialog>
    </Card>
  );
}
