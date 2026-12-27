import React, { useEffect, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { entityId, findByRef, tenantName } from "../../lib/occupancy";
import { cn } from "../../lib/utils";

type Props = {
  open: boolean;
  garageCode?: string;
  tenants?: any[];
  isSaving?: boolean;
  onClose: () => void;
  onAssign: (tenantId: string) => void;
};

export default function AssignGarageTenant({ open, garageCode, tenants = [], isSaving = false, onClose, onAssign }: Props) {
  const { t } = useTranslation("garages");
  const { t: tApts } = useTranslation("apartments");
  const { t: tCommon } = useTranslation("common");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");

  useEffect(() => {
    if (!open) { setSelectedId(""); setPickerOpen(false); }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("assignTitle", { code: garageCode })}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 mt-2">
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
                <span className={cn(!selectedId && "text-muted-foreground")}>
                  {selectedId ? tenantName(findByRef(tenants, selectedId)) : t("selectTenant")}
                </span>
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
              <Command>
                <CommandInput placeholder={tApts("onboarding.searchTenants")} />
                <CommandList>
                  <CommandEmpty>{tApts("onboarding.noTenantsFound")}</CommandEmpty>
                  <CommandGroup>
                    {tenants.map((tn) => {
                      const id = String(entityId(tn));
                      return (
                        <CommandItem key={id} value={`${tenantName(tn)} ${id}`} onSelect={() => { setSelectedId(id); setPickerOpen(false); }}>
                          <Check className={cn("mr-2 h-4 w-4", selectedId === id ? "opacity-100" : "opacity-0")} />
                          {tenantName(tn)}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={onClose}>{tCommon("cancel")}</Button>
            <Button onClick={() => { onAssign(selectedId); onClose(); }} disabled={!selectedId || isSaving}>{tApts("assign")}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
