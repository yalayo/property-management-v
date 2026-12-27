import React from "react";
import { Plus, DoorOpen, ArrowLeft, Warehouse } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import { Dialog, DialogContent } from "../ui/dialog";
import ApartmentsGrid from "./ApartmentsGrid";
import GaragesGrid from "./GaragesGrid";
import { occupancyOf } from "../../lib/occupancy";

type OnboardingRecord = {
  status: string;
  email: string;
};

type Props = {
  apartments?: any[];
  tenants?: any[];
  properties?: any[];
  tenantMieten?: any[];
  onboardingsByApartment?: Record<string, OnboardingRecord>;
  isLoading?: boolean;
  isReadOnly?: boolean;
  isAddApartmentDialogOpen?: boolean;
  onChangeAddApartmentDialogOpen?: () => void;
  onCloseAddApartmentDialog?: () => void;
  onSelectApartment?: (id: any) => void;
  onAssignTenant?: (id: any) => void;
  onCloseAssignDialog?: () => void;
  isAssignDialogOpen?: boolean;
  onGoBack?: () => void;
  children?: React.ReactNode;
  assignDialogContent?: React.ReactNode;
  garages?: any[];
  garagesSaving?: boolean;
  onSelectGarage?: (id: any) => void;
  onAssignGarageTenant?: (garageId: any, tenantId: string) => void;
  isAddGarageDialogOpen?: boolean;
  onChangeAddGarageDialogOpen?: () => void;
  onCloseAddGarageDialog?: () => void;
  addGarageDialogContent?: React.ReactNode;
};

export default function ApartmentsList({
  apartments,
  tenants = [],
  properties = [],
  tenantMieten = [],
  onboardingsByApartment = {},
  isLoading = false,
  isReadOnly = false,
  isAddApartmentDialogOpen = false,
  onChangeAddApartmentDialogOpen,
  onCloseAddApartmentDialog,
  onSelectApartment,
  onAssignTenant,
  onCloseAssignDialog,
  isAssignDialogOpen = false,
  onGoBack,
  children,
  assignDialogContent,
  garages = [],
  garagesSaving = false,
  onSelectGarage,
  onAssignGarageTenant,
  isAddGarageDialogOpen = false,
  onChangeAddGarageDialogOpen,
  onCloseAddGarageDialog,
  addGarageDialogContent,
}: Props) {
  const { t } = useTranslation("apartments");
  const { t: tGarages } = useTranslation("garages");
  const { t: tCommon } = useTranslation("common");

  const safeApartments = apartments ?? [];
  const occupied = safeApartments.filter((a) => occupancyOf(a, tenants).current != null).length;
  const empty = safeApartments.length - occupied;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-3">
          {onGoBack && (
            <Button variant="ghost" size="sm" onClick={onGoBack}>
              <ArrowLeft className="h-4 w-4 mr-1" />
              {tCommon("back").replace("← ", "")}
            </Button>
          )}
          <div>
            <CardTitle>{t("title", { count: safeApartments.length })}</CardTitle>
            {safeApartments.length > 0 && (
              <p className="text-sm text-muted-foreground mt-0.5">
                {t("occupiedCount", { occupied, empty })}
              </p>
            )}
          </div>
        </div>
        <Button size="sm" disabled={isReadOnly} onClick={onChangeAddApartmentDialogOpen}>
          <Plus className="h-4 w-4 mr-2" />
          {t("addApartment")}
        </Button>
      </CardHeader>

      <CardContent>
        <ApartmentsGrid
          apartments={safeApartments}
          tenants={tenants}
          garages={garages}
          properties={properties}
          tenantMieten={tenantMieten}
          onboardingsByApartment={onboardingsByApartment}
          isLoading={isLoading}
          isReadOnly={isReadOnly}
          onSelectApartment={onSelectApartment}
          onAssignTenant={onAssignTenant}
          empty={
            <div className="text-center py-12">
              <DoorOpen className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground font-medium">{t("noApartments")}</p>
              <p className="text-sm text-muted-foreground mt-1">{t("addFirst")}</p>
              <Button className="mt-4" size="sm" disabled={isReadOnly} onClick={onChangeAddApartmentDialogOpen}>
                <Plus className="h-4 w-4 mr-2" />
                {t("addApartment")}
              </Button>
            </div>
          }
        />
      </CardContent>

      {/* Garages section */}
      <div className="px-6 pb-6 border-t">
        <div className="flex items-center justify-between mt-6 mb-4">
          <div className="flex items-center gap-2">
            <Warehouse className="h-4 w-4 text-muted-foreground" />
            <h3 className="font-semibold">{tGarages("title")}</h3>
            <Badge variant="outline" className="text-xs">{garages.length}</Badge>
          </div>
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={onChangeAddGarageDialogOpen}>
            <Plus className="h-4 w-4 mr-2" />
            {tGarages("add")}
          </Button>
        </div>

        <GaragesGrid
          garages={garages}
          tenants={tenants}
          apartments={safeApartments}
          properties={properties}
          isReadOnly={isReadOnly}
          isSaving={garagesSaving}
          onSelectGarage={onSelectGarage}
          onAssignTenant={onAssignGarageTenant}
          empty={
            <div className="flex flex-col items-center justify-center py-8 border rounded-xl border-dashed text-center">
              <Warehouse className="h-8 w-8 text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">{tGarages("none")}</p>
              <Button className="mt-3" size="sm" variant="outline" disabled={isReadOnly} onClick={onChangeAddGarageDialogOpen}>
                <Plus className="h-4 w-4 mr-2" />
                {tGarages("add")}
              </Button>
            </div>
          }
        />
      </div>

      {/* Add apartment dialog */}
      <Dialog open={isAddApartmentDialogOpen} onOpenChange={(open) => !open && onCloseAddApartmentDialog?.()}>
        <DialogContent className="sm:max-w-md">{children}</DialogContent>
      </Dialog>

      {/* Add garage dialog */}
      <Dialog open={isAddGarageDialogOpen} onOpenChange={(open) => !open && onCloseAddGarageDialog?.()}>
        <DialogContent className="sm:max-w-md">{addGarageDialogContent}</DialogContent>
      </Dialog>

      {/* Assign tenant dialog */}
      <Dialog open={isAssignDialogOpen} onOpenChange={(open) => !open && onCloseAssignDialog?.()}>
        <DialogContent>{assignDialogContent}</DialogContent>
      </Dialog>
    </Card>
  );
}
