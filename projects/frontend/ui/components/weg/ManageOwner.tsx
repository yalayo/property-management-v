import React, { useState } from "react";
import { ArrowLeft, Trash2, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";

type Owner = {
  id: number;
  "apartment-id"?: number;
  name?: string;
  email?: string;
  phone?: string;
  "start-date"?: string;
  "end-date"?: string;
};

type Props = {
  owner?: Owner | null;
  isSaving?: boolean;
  isReadOnly?: boolean;
  onBack?: () => void;
  onDelete?: (id: number) => void;
  onUpdate?: (id: number, data: Record<string, string>) => void;
};

export default function ManageOwner({
  owner,
  isSaving = false,
  isReadOnly = false,
  onBack,
  onDelete,
  onUpdate,
}: Props) {
  const { t } = useTranslation("weg");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState(owner?.name ?? "");
  const [email, setEmail] = useState(owner?.email ?? "");
  const [phone, setPhone] = useState(owner?.phone ?? "");
  const [startDate, setStartDate] = useState(owner?.["start-date"] ?? "");
  const [endDate, setEndDate] = useState(owner?.["end-date"] ?? "");

  if (!owner) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          {t("owners.notFound")}
        </CardContent>
      </Card>
    );
  }

  const isFormValid = Boolean(name.trim());

  const handleSave = () => {
    const origName      = owner.name ?? "";
    const origEmail     = owner.email ?? "";
    const origPhone     = owner.phone ?? "";
    const origStartDate = owner["start-date"] ?? "";
    const origEndDate   = owner["end-date"] ?? "";

    const changed: Record<string, string> = {};
    if (name      !== origName)      changed.name      = name;
    if (email     !== origEmail)     changed.email     = email;
    if (phone     !== origPhone)     changed.phone     = phone;
    if (startDate !== origStartDate) changed.startDate = startDate;
    if (endDate   !== origEndDate)   changed.endDate   = endDate;

    if (Object.keys(changed).length === 0) return;
    onUpdate?.(owner.id, changed);
    toast({ title: tCommon("saved") });
  };

  const handleDelete = () => {
    onDelete?.(owner.id);
    setConfirmDelete(false);
    toast({ title: tCommon("deleted") });
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4 mr-1" />
            {tCommon("back").replace("← ", "")}
          </Button>
          <CardTitle>{name || t("owners.notFound")}</CardTitle>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="rounded-xl border p-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">{t("owners.fields.name")}</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">{t("owners.fields.email")} <span className="text-muted-foreground text-xs">({tCommon("optional")})</span></Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">{t("owners.fields.phone")} <span className="text-muted-foreground text-xs">({tCommon("optional")})</span></Label>
              <Input id="phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="start">{t("owners.fields.startDate")} <span className="text-muted-foreground text-xs">({tCommon("optional")})</span></Label>
                <Input id="start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="end">{t("owners.fields.endDate")} <span className="text-muted-foreground text-xs">({tCommon("optional")})</span></Label>
                <Input id="end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={isSaving || isReadOnly || !isFormValid}>
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {tCommon("saving")}
                </>
              ) : (
                t("owners.saveChanges")
              )}
            </Button>
          </div>

          <div className="rounded-xl border border-destructive/30 p-4">
            <p className="text-sm font-medium text-destructive mb-3">{tCommon("dangerZone")}</p>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              disabled={isSaving || isReadOnly}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {t("owners.deleteOwner")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("owners.deleteConfirm", { name })}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">{t("owners.deleteWarning")}</p>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={isSaving}>
              {tCommon("cancel")}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {tCommon("deleting")}
                </>
              ) : (
                tCommon("delete")
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
