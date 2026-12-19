import React from "react";
import { useState, useEffect, useRef } from "react";
import { Plus, Edit, Trash2, Search } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { useToast } from "../../hooks/use-toast";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "../ui/pagination";
import AddPropertyDialog from "./AddPropertyDialog";
import { PropertyForm, PropertyFormValues, emptyDefaults, buildPropertySchema } from "./PropertyForm";

const PAGE_SIZE = 9;

function getPageNumbers(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | "ellipsis")[] = [1];
  if (current > 3) pages.push("ellipsis");
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i);
  if (current < total - 2) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

type Props = {
  properties?: any[];
  apartments?: any[];
  tenants?: any[];
  isSaving?: boolean;
  isReadOnly?: boolean;
  saveError?: string | null;
  justSaved?: boolean;
  onAddProperty?: (data: any) => void;
  onEditProperty?: (id: number, data: any) => void;
  onDeleteProperty?: (id: number) => void;
  onViewApartments?: (property: any) => void;
  onSelectProperty?: (property: any) => void;
  onGoBack?: () => void;
  navContext?: { propertyId?: string; nonce?: number } | null;
  /** The org's market ("DE"/"UK"), gates which postal-code format is validated. */
  market?: "DE" | "UK";
};

export default function PropertyList({ properties = [], apartments = [], tenants = [], isSaving = false, isReadOnly = false, saveError, justSaved, onAddProperty, onEditProperty, onDeleteProperty, onViewApartments, onSelectProperty, onGoBack, navContext, market = "DE" }: Props) {
  const { t } = useTranslation("properties");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<any | null>(null);
  const [deletingProperty, setDeletingProperty] = useState<any | null>(null);
  const [page, setPage] = useState(1);
  const [filterText, setFilterText] = useState("");

  const prevSaveError = useRef<string | null | undefined>(saveError);
  const prevJustSaved = useRef<boolean | undefined>(justSaved);

  useEffect(() => {
    if (saveError && saveError !== prevSaveError.current) {
      const desc = saveError === "duplicate-name"
        ? t("validation.nameTaken")
        : saveError === "trial-expired"
        ? tCommon("trialExpired", { defaultValue: "Your trial has expired." })
        : tCommon("saveFailed", { defaultValue: "Failed to save. Please try again." });
      toast({ title: tCommon("error", { defaultValue: "Error" }), description: desc, variant: "destructive" });
    }
    prevSaveError.current = saveError;
  }, [saveError]);

  useEffect(() => {
    if (justSaved && justSaved !== prevJustSaved.current) {
      toast({ title: tCommon("saved") });
    }
    prevJustSaved.current = justSaved;
  }, [justSaved]);

  useEffect(() => { setPage(1); }, [properties, filterText]);

  // Auto-open edit dialog when navigated from the task widget
  useEffect(() => {
    if (!navContext?.nonce || !navContext.propertyId) return;
    const prop = properties.find((p: any) => String(p.id) === navContext.propertyId);
    if (prop) handleOpenEdit(prop);
  }, [navContext?.nonce]);

  const filteredProperties = filterText
    ? properties.filter((p: any) => {
        const q = filterText.toLowerCase();
        return p.name?.toLowerCase().includes(q) ||
               p.address?.toLowerCase().includes(q) ||
               p.city?.toLowerCase().includes(q);
      })
    : properties;

  const totalPages = Math.max(1, Math.ceil(filteredProperties.length / PAGE_SIZE));
  const pagedProperties = filteredProperties.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const propertyFormSchema = buildPropertySchema(t, market);

  const editForm = useForm<PropertyFormValues>({ resolver: zodResolver(propertyFormSchema), defaultValues: emptyDefaults });

  const handleOpenEdit = (property: any) => {
    setEditingProperty(property);
    const ownershipRaw = property["ownership-share"] ?? property.ownershipShare;
    editForm.reset({
      name: property.name || "",
      address: property.address || "",
      city: property.city || "",
      postalCode: property["postal-code"] || property.postal_code || property.postalCode || "",
      units: String(property.units || 1),
      acquisitionDate: property["acquisition-date"] || property.acquisitionDate || "",
      purchasePrice: property["purchase-price"] != null ? String(property["purchase-price"]) : "",
      currentValue: property["current-value"] != null ? String(property["current-value"]) : "",
      landValue: property["land-value"] != null ? String(property["land-value"]) : "",
      buildingValue: property["building-value"] != null ? String(property["building-value"]) : "",
      ownershipShare: ownershipRaw != null ? String(parseFloat(String(ownershipRaw)) * 100) : "",
      livingAreaM2: property["living-area-m2"] != null ? String(property["living-area-m2"]) : "",
      rentalAreaM2: property["rental-area-m2"] != null ? String(property["rental-area-m2"]) : "",
      yearBuilt: property["year-built"] != null ? String(property["year-built"]) : "",
      usage: property.usage || "",
    });
  };

  const handleEdit = (data: PropertyFormValues) => {
    const nameTaken = properties.some(
      p => p.id !== editingProperty?.id && p.name?.toLowerCase() === (data.name as string).toLowerCase()
    );
    if (nameTaken) {
      editForm.setError("name", { message: t("validation.nameTaken") });
      return;
    }
    if (onEditProperty && editingProperty) {
      const orig = editingProperty;
      const origPostal = orig["postal-code"] ?? orig.postal_code ?? orig.postalCode ?? "";
      const origOwnership = orig["ownership-share"] ?? orig.ownershipShare ?? null;
      const eqOpt = (a: any, b: any) => (a ?? null) === (b ?? null);

      const changes: Record<string, any> = {};
      if (String(data.name)       !== String(orig.name    ?? ""))  changes.name       = data.name;
      if (String(data.address)    !== String(orig.address  ?? ""))  changes.address    = data.address;
      if (String(data.city)       !== String(orig.city     ?? ""))  changes.city       = data.city;
      if (String(data.postalCode) !== String(origPostal))           changes.postalCode = data.postalCode;
      if ((data.units as number)  !== (orig.units ?? 1))            changes.units      = data.units;

      const origAcq = orig["acquisition-date"] ?? orig.acquisitionDate ?? null;
      if ((data.acquisitionDate || null) !== origAcq)               changes.acquisitionDate = data.acquisitionDate;
      if (!eqOpt(data.purchasePrice,  orig["purchase-price"]))      changes.purchasePrice   = data.purchasePrice;
      if (!eqOpt(data.currentValue,   orig["current-value"]))       changes.currentValue    = data.currentValue;
      if (!eqOpt(data.landValue,      orig["land-value"]))          changes.landValue       = data.landValue;
      if (!eqOpt(data.buildingValue,  orig["building-value"]))      changes.buildingValue   = data.buildingValue;
      if (!eqOpt(data.ownershipShare, origOwnership))               changes.ownershipShare  = data.ownershipShare;
      if (!eqOpt(data.livingAreaM2,   orig["living-area-m2"]))      changes.livingAreaM2    = data.livingAreaM2;
      if (!eqOpt(data.rentalAreaM2,   orig["rental-area-m2"]))      changes.rentalAreaM2    = data.rentalAreaM2;
      if (!eqOpt(data.yearBuilt,      orig["year-built"]))          changes.yearBuilt       = data.yearBuilt;
      if ((data.usage || null) !== (orig.usage ?? null))            changes.usage           = data.usage;

      if (Object.keys(changes).length > 0) {
        onEditProperty(editingProperty.id, changes);
      }
    }
    setEditingProperty(null);
    editForm.reset();
  };

  const handleDelete = () => {
    if (onDeleteProperty && deletingProperty) {
      onDeleteProperty(deletingProperty.id);
      toast({ title: tCommon("deleted") });
    }
    setDeletingProperty(null);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-3">
          {onGoBack && (
            <Button variant="ghost" size="sm" onClick={onGoBack}>{tCommon("back")}</Button>
          )}
          <CardTitle>{t("title", { count: properties.length })}</CardTitle>
        </div>
        <Button size="sm" disabled={isReadOnly} onClick={() => setIsAddOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />{t("addProperty")}
        </Button>
        <AddPropertyDialog
          open={isAddOpen}
          onOpenChange={setIsAddOpen}
          properties={properties}
          isSaving={isSaving}
          market={market}
          onAddProperty={onAddProperty}
        />
      </CardHeader>

      <CardContent>
        <div className="relative mb-4">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder={tCommon("search")}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="pl-8"
          />
        </div>
        {properties.length > 0 ? (
          <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pagedProperties.map((property: any) => (
              <Card key={property.id} className="overflow-hidden">
                <div className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <button
                        className="font-semibold text-lg hover:underline text-left"
                        onClick={() => onSelectProperty?.(property)}
                      >
                        {property.name}
                      </button>
                      <p className="text-sm text-gray-500 mt-1">{property.address}</p>
                      <p className="text-sm text-gray-500">{property.city}, {property["postal-code"] || property.postal_code || property.postalCode}</p>
                    </div>
                    <div className="flex space-x-2">
                      <Button variant="ghost" size="icon" disabled={isReadOnly} onClick={() => handleOpenEdit(property)}>
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={isReadOnly} onClick={() => setDeletingProperty(property)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-4 flex justify-between text-sm">
                    <span>{t("units", { count: property.units })}</span>
                    {(property["current-value"] || property.current_value || property.currentValue) && (
                      <span className="font-medium">€{(property["current-value"] || property.current_value || property.currentValue).toLocaleString()}</span>
                    )}
                  </div>
                  {(() => {
                    const propApts = apartments.filter((a: any) => a["property-id"] === property.id);
                    if (propApts.length === 0) return null;
                    // "Belegt" is derived from an active tenancy covering today, not from the
                    // separately-stored apartment flag, which can go stale.
                    const today = new Date();
                    const isOccupiedToday = (aptId: any) => tenants.some((tn: any) => {
                      const raw = tn["apartment-id"];
                      const tid = raw != null && typeof raw === "object" ? (raw.id ?? raw["db/id"]) : raw;
                      if (String(tid) !== String(aptId)) return false;
                      return (!tn["start-date"] || new Date(tn["start-date"]) <= today)
                        && (!tn["end-date"]   || new Date(tn["end-date"])   >= today);
                    });
                    const occupied = propApts.filter((a: any) => isOccupiedToday(a.id ?? a["db/id"])).length;
                    const pct = Math.round((occupied / propApts.length) * 100);
                    return (
                      <div className="mt-2">
                        <div className="flex justify-between text-xs text-muted-foreground mb-1">
                          <span>{t("occupancy")}: {occupied}/{propApts.length}</span>
                          <span>{pct}%</span>
                        </div>
                        <div className="w-full bg-gray-100 rounded-full h-1.5">
                          <div
                            className={`h-1.5 rounded-full ${pct === 100 ? "bg-green-500" : pct > 50 ? "bg-blue-500" : "bg-amber-400"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}
                  {property["year-built"] && (
                    <p className="mt-2 text-xs text-muted-foreground">{t("builtIn", { year: property["year-built"] })}</p>
                  )}

                </div>
              </Card>
            ))}
          </div>
          {totalPages > 1 && (
            <Pagination className="mt-4">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious href="#" onClick={(e) => { e.preventDefault(); if (page > 1) setPage(page - 1); }} aria-disabled={page === 1} className={page === 1 ? "pointer-events-none opacity-50" : ""} />
                </PaginationItem>
                {getPageNumbers(page, totalPages).map((p, i) =>
                  p === "ellipsis" ? (
                    <PaginationItem key={`el-${i}`}><PaginationEllipsis /></PaginationItem>
                  ) : (
                    <PaginationItem key={p}>
                      <PaginationLink href="#" isActive={p === page} onClick={(e) => { e.preventDefault(); setPage(p as number); }}>{p}</PaginationLink>
                    </PaginationItem>
                  )
                )}
                <PaginationItem>
                  <PaginationNext href="#" onClick={(e) => { e.preventDefault(); if (page < totalPages) setPage(page + 1); }} aria-disabled={page === totalPages} className={page === totalPages ? "pointer-events-none opacity-50" : ""} />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
          </>
        ) : (
          <div className="text-center p-8">
            <p className="text-gray-500">{t("noProperties")}</p>
            <Button className="mt-4" disabled={isReadOnly} onClick={() => setIsAddOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />{t("addFirst")}
            </Button>
          </div>
        )}
      </CardContent>

      {/* Edit dialog */}
      <Dialog open={!!editingProperty} onOpenChange={(open) => { if (!open) setEditingProperty(null); }}>
        <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("editProperty")}</DialogTitle></DialogHeader>
          <PropertyForm form={editForm} onSubmit={handleEdit} isSaving={isSaving} onCancel={() => setEditingProperty(null)} submitLabel={t("saveChanges")} />
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog open={!!deletingProperty} onOpenChange={(open) => { if (!open) setDeletingProperty(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("deleteProperty")}</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 py-4">
            {t("deleteConfirm", { name: deletingProperty?.name })}
          </p>
          <div className="flex justify-end space-x-4">
            <Button variant="outline" onClick={() => setDeletingProperty(null)}>{tCommon("cancel")}</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isSaving}>
              {isSaving ? tCommon("deleting") : t("deleteProperty")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
