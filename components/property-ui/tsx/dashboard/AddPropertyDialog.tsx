import React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { useToast } from "../../hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { PropertyForm, emptyDefaults, buildPropertySchema, PropertyFormValues } from "./PropertyForm";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  properties?: any[];
  isSaving?: boolean;
  market?: "DE" | "UK";
  onAddProperty?: (data: any) => void;
};

/** Shared Add-Property dialog — usable from anywhere (property list, onboarding
 *  task card, …) without navigating the caller to a different tab. */
export default function AddPropertyDialog({ open, onOpenChange, properties = [], isSaving = false, market = "DE", onAddProperty }: Props) {
  const { t } = useTranslation("properties");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();

  const schema = buildPropertySchema(t, market);
  const form = useForm<PropertyFormValues>({ resolver: zodResolver(schema), defaultValues: emptyDefaults });

  const handleSubmit = (data: PropertyFormValues) => {
    const nameTaken = properties.some((p: any) => p.name?.toLowerCase() === (data.name as string).toLowerCase());
    if (nameTaken) {
      form.setError("name", { message: t("validation.nameTaken") });
      return;
    }
    if (onAddProperty) {
      onAddProperty(data);
    } else {
      toast({ title: tCommon("comingSoon"), description: "Property management is being connected." });
    }
    onOpenChange(false);
    form.reset();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) form.reset(); }}>
      <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t("addNew")}</DialogTitle></DialogHeader>
        <PropertyForm form={form} onSubmit={handleSubmit} isSaving={isSaving} onCancel={() => onOpenChange(false)} submitLabel={t("saveProperty")} />
      </DialogContent>
    </Dialog>
  );
}
