import React from "react";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { DialogHeader, DialogTitle } from "../ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../ui/form";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

type OwnerFormValues = {
  name: string;
  email?: string;
  phone?: string;
  startDate?: string;
  endDate?: string;
  apartmentId: string;
};

type Apartment = { id: number; code: string };

type Props = {
  apartments?: Apartment[];
  isLoading?: boolean;
  onClose?: () => void;
  onSubmit?: (data: OwnerFormValues) => void;
};

export default function AddOwner({
  apartments = [],
  isLoading = false,
  onClose,
  onSubmit,
}: Props) {
  const { t } = useTranslation("weg");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();

  const ownerSchema = z.object({
    name: z.string().min(1, t("owners.validation.nameRequired")),
    email: z.union([z.string().email(t("owners.validation.emailInvalid")), z.literal("")]).optional(),
    phone: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    apartmentId: z.string().min(1, t("owners.validation.apartmentRequired")),
  });

  const form = useForm<OwnerFormValues>({
    resolver: zodResolver(ownerSchema),
    defaultValues: { name: "", email: "", phone: "", startDate: "", endDate: "", apartmentId: "" },
  });

  const handleSubmit = (data: OwnerFormValues) => {
    onSubmit?.(data);
    toast({ title: tCommon("saved") });
    form.reset();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("owners.addOwner")}</DialogTitle>
      </DialogHeader>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 pt-2">
          <FormField control={form.control} name="name" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("owners.fields.name")}</FormLabel>
              <FormControl>
                <Input placeholder={t("owners.placeholders.name")} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />

          <FormField control={form.control} name="apartmentId" render={({ field }) => (
            <FormItem>
              <FormLabel>{t("owners.fields.apartment")}</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {apartments.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )} />

          <FormField control={form.control} name="email" render={({ field }) => (
            <FormItem>
              <FormLabel>
                {t("owners.fields.email")}{" "}
                <span className="text-muted-foreground font-normal">({tCommon("optional")})</span>
              </FormLabel>
              <FormControl>
                <Input type="email" placeholder={t("owners.placeholders.email")} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />

          <FormField control={form.control} name="phone" render={({ field }) => (
            <FormItem>
              <FormLabel>
                {t("owners.fields.phone")}{" "}
                <span className="text-muted-foreground font-normal">({tCommon("optional")})</span>
              </FormLabel>
              <FormControl>
                <Input type="tel" placeholder={t("owners.placeholders.phone")} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />

          <div className="grid grid-cols-2 gap-3">
            <FormField control={form.control} name="startDate" render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t("owners.fields.startDate")}{" "}
                  <span className="text-muted-foreground font-normal">({tCommon("optional")})</span>
                </FormLabel>
                <FormControl>
                  <Input type="date" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="endDate" render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t("owners.fields.endDate")}{" "}
                  <span className="text-muted-foreground font-normal">({tCommon("optional")})</span>
                </FormLabel>
                <FormControl>
                  <Input type="date" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {tCommon("saving")}
                </>
              ) : (
                t("owners.addOwner")
              )}
            </Button>
          </div>
        </form>
      </Form>
    </>
  );
}
