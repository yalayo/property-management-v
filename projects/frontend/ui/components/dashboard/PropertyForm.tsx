import React from "react";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../ui/form";

// Shared property create/edit form — kept in its own module (no dependency on
// PropertyList or AddPropertyDialog) so those two can both import it without
// forming a circular require, which breaks under shadow-cljs's JS bundling.

export type PropertyFormValues = {
  name: string;
  address: string;
  city: string;
  postalCode: string;
  units: string;
  acquisitionDate?: string;
  purchasePrice?: string;
  currentValue?: string;
  landValue?: string;
  buildingValue?: string;
  ownershipShare?: string;
  livingAreaM2?: string;
  rentalAreaM2?: string;
  yearBuilt?: string;
  usage?: string;
};

const UK_POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/i;

function parseNum(val?: string) { return val ? parseFloat(val) : undefined; }
function parseInt10(val?: string) { return val ? parseInt(val, 10) : undefined; }

export function buildPropertySchema(t: (key: string, opts?: any) => string, market: "DE" | "UK" = "DE") {
  return z.object({
    name: z.string().min(1, t("validation.nameRequired")),
    address: z.string().min(1, t("validation.addressRequired")),
    city: z.string().min(1, t("validation.cityRequired")),
    postalCode: market === "UK"
      ? z.string().regex(UK_POSTCODE_RE, t("validation.postalCodeInvalidUk", { defaultValue: "Enter a valid UK postcode" }))
      : z.string().min(5, t("validation.postalCodeRequired")),
    units: z.string().transform(val => parseInt(val, 10)).refine(val => !isNaN(val) && val > 0, t("validation.unitsInvalid")),
    acquisitionDate: z.string().optional(),
    purchasePrice: z.string().optional().transform(parseNum),
    currentValue: z.string().optional().transform(parseNum),
    landValue: z.string().optional().transform(parseNum),
    buildingValue: z.string().optional().transform(parseNum),
    ownershipShare: z.string().optional().transform(val => val ? parseFloat(val) / 100 : undefined),
    livingAreaM2: z.string().optional().transform(parseNum),
    rentalAreaM2: z.string().optional().transform(parseNum),
    yearBuilt: z.string().optional().transform(parseInt10),
    usage: z.string().optional(),
  });
}

export const emptyDefaults: PropertyFormValues = {
  name: "", address: "", city: "", postalCode: "", units: "1",
  acquisitionDate: "", purchasePrice: "", currentValue: "",
  landValue: "", buildingValue: "", ownershipShare: "",
  livingAreaM2: "", rentalAreaM2: "", yearBuilt: "", usage: "",
};

function SectionHeading({ label }: { label: string }) {
  return (
    <div className="pt-3 pb-1 border-t">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
    </div>
  );
}

export function PropertyForm({ form, onSubmit, isSaving, onCancel, submitLabel }: {
  form: any;
  onSubmit: (data: PropertyFormValues) => void;
  isSaving: boolean;
  onCancel: () => void;
  submitLabel: string;
}) {
  const { t } = useTranslation("properties");
  const { t: tCommon } = useTranslation("common");

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
        <FormField control={form.control} name="name" render={({ field }) => (
          <FormItem>
            <FormLabel>{t("fields.name")}</FormLabel>
            <FormControl><Input placeholder={t("placeholders.name")} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={form.control} name="address" render={({ field }) => (
          <FormItem>
            <FormLabel>{t("fields.address")}</FormLabel>
            <FormControl><Input placeholder={t("placeholders.address")} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="city" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.city")}</FormLabel>
              <FormControl><Input placeholder={t("placeholders.city")} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="postalCode" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.postalCode")}</FormLabel>
              <FormControl><Input placeholder={t("placeholders.postalCode")} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <FormField control={form.control} name="units" render={({ field }) => (
          <FormItem>
            <FormLabel>{t("fields.units")}</FormLabel>
            <FormControl><Input type="number" min="1" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <SectionHeading label={t("sections.financial")} />
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="acquisitionDate" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.acquisitionDate")}</FormLabel>
              <FormControl><Input type="date" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="purchasePrice" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.purchasePrice")}</FormLabel>
              <FormControl><Input type="number" placeholder={t("placeholders.optional")} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="landValue" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.landValue")}</FormLabel>
              <FormControl><Input type="number" placeholder={t("placeholders.optional")} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="buildingValue" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.buildingValue")}</FormLabel>
              <FormControl><Input type="number" placeholder={t("placeholders.optional")} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <FormField control={form.control} name="currentValue" render={({ field }) => (
          <FormItem>
            <FormLabel>{t("fields.currentValue")}</FormLabel>
            <FormControl><Input type="number" placeholder={t("placeholders.optional")} {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <SectionHeading label={t("sections.propertyDetails")} />
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="yearBuilt" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.yearBuilt")}</FormLabel>
              <FormControl><Input type="number" placeholder="e.g. 1998" min="1800" max="2099" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="ownershipShare" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.ownershipShare")}</FormLabel>
              <FormControl><Input type="number" placeholder="e.g. 100" min="0" max="100" step="0.01" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="livingAreaM2" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.livingAreaM2")}</FormLabel>
              <FormControl><Input type="number" placeholder="m²" min="0" step="0.1" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="rentalAreaM2" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("fields.rentalAreaM2")}</FormLabel>
              <FormControl><Input type="number" placeholder="m²" min="0" step="0.1" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <FormField control={form.control} name="usage" render={({ field }) => (
          <FormItem>
            <FormLabel>{t("fields.usage")}</FormLabel>
            <Select value={field.value || ""} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger><SelectValue placeholder={t("placeholders.usage")} /></SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value="full-rental">{t("usage.fullRental")}</SelectItem>
                <SelectItem value="partial-rental">{t("usage.partialRental")}</SelectItem>
                <SelectItem value="owner-occupied">{t("usage.ownerOccupied")}</SelectItem>
                <SelectItem value="mixed">{t("usage.mixed")}</SelectItem>
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )} />

        <div className="flex justify-end space-x-4 pt-4">
          <Button type="button" variant="outline" onClick={onCancel}>{tCommon("cancel")}</Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? tCommon("saving") : submitLabel}
          </Button>
        </div>
      </form>
    </Form>
  );
}
