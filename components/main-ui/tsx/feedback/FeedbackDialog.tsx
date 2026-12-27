import React, { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../ui/dialog";
import { Textarea } from "../ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../ui/form";

type FeedbackFormValues = {
  message: string;
  category: string;
};

type Props = {
  open: boolean;
  section: string;
  sectionLabel?: string;
  isSaving?: boolean;
  saveError?: string | null;
  onClose: () => void;
  onSubmit: (data: { message: string; category?: string; section: string }) => void;
};

/** Reachable from every section of the app (see dashboard.tsx's top bar) —
 * the section it was opened from rides along as a plain prop, so the one
 * dialog instance works everywhere without per-section duplication. */
export default function FeedbackDialog({ open, section, sectionLabel, isSaving = false, saveError, onClose, onSubmit }: Props) {
  const { t } = useTranslation("feedback");
  const { t: tCommon } = useTranslation("common");

  const schema = z.object({
    message: z.string().min(1, t("validation.messageRequired", { defaultValue: "Please enter a message" })),
    category: z.string().optional(),
  });

  const form = useForm<FeedbackFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { message: "", category: "" },
  });

  useEffect(() => {
    if (open) form.reset({ message: "", category: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSubmit = (data: FeedbackFormValues) => {
    onSubmit({ message: data.message, category: data.category || undefined, section });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t("title", { defaultValue: "Send feedback" })}</DialogTitle>
          {sectionLabel && (
            <p className="text-sm text-muted-foreground">
              {t("fromSection", { defaultValue: "From: {{section}}", section: sectionLabel })}
            </p>
          )}
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-3">
            <FormField control={form.control} name="category" render={({ field }) => (
              <FormItem>
                <FormLabel>{t("category", { defaultValue: "Category" })}</FormLabel>
                <Select value={field.value || ""} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger><SelectValue placeholder={t("categoryPlaceholder", { defaultValue: "Optional" })} /></SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="bug">{t("categories.bug", { defaultValue: "Bug" })}</SelectItem>
                    <SelectItem value="idea">{t("categories.idea", { defaultValue: "Idea" })}</SelectItem>
                    <SelectItem value="praise">{t("categories.praise", { defaultValue: "Praise" })}</SelectItem>
                    <SelectItem value="other">{t("categories.other", { defaultValue: "Other" })}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="message" render={({ field }) => (
              <FormItem>
                <FormLabel>{t("message", { defaultValue: "Your feedback" })}</FormLabel>
                <FormControl>
                  <Textarea rows={5} placeholder={t("messagePlaceholder", { defaultValue: "What's on your mind?" })} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
            {saveError && (
              <p className="text-sm text-red-600">{t("error", { defaultValue: "Could not send feedback. Please try again." })}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>{tCommon("cancel")}</Button>
              <Button type="submit" disabled={isSaving}>
                {isSaving ? tCommon("saving") : t("send", { defaultValue: "Send" })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
