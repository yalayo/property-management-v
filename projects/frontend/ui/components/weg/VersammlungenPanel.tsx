import React, { useState } from "react";
import { Plus, Trash2, CheckCircle2, XCircle, Loader2, Calendar } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

type Versammlung = {
  id: number;
  date?: string;
  location?: string;
  status?: string;
  "protocol-notes"?: string;
};

type Beschluss = {
  id: number;
  "versammlung-id"?: number;
  title?: string;
  description?: string;
  "voting-method"?: string;
  "votes-for"?: number | string;
  "votes-against"?: number | string;
  "votes-abstain"?: number | string;
  status?: string;
};

type Props = {
  versammlungen?: Versammlung[];
  beschluesse?: Beschluss[];
  isReadOnly?: boolean;
  isSaving?: boolean;
  onCreateVersammlung?: (data: { date: string; location?: string }) => void;
  onUpdateVersammlung?: (id: number, data: Record<string, unknown>) => void;
  onDeleteVersammlung?: (id: number) => void;
  onCreateBeschluss?: (data: { title: string; "versammlung-id"?: number; "voting-method"?: string }) => void;
  onUpdateBeschluss?: (id: number, data: Record<string, unknown>) => void;
  onDeleteBeschluss?: (id: number) => void;
};

function BeschlussResultBadge({ status, t }: { status?: string; t: (k: string, o?: Record<string, unknown>) => string }) {
  if (status === "angenommen") {
    return (
      <span className="flex items-center gap-1 text-xs text-green-600">
        <CheckCircle2 className="h-3.5 w-3.5" />
        {t("beschluss.angenommen", { defaultValue: "Angenommen" })}
      </span>
    );
  }
  if (status === "abgelehnt") {
    return (
      <span className="flex items-center gap-1 text-xs text-red-600">
        <XCircle className="h-3.5 w-3.5" />
        {t("beschluss.abgelehnt", { defaultValue: "Abgelehnt" })}
      </span>
    );
  }
  return (
    <span className="text-xs text-muted-foreground">
      {t("beschluss.offen", { defaultValue: "Offen" })}
    </span>
  );
}

export default function VersammlungenPanel({
  versammlungen,
  beschluesse,
  isReadOnly = false,
  isSaving = false,
  onCreateVersammlung,
  onUpdateVersammlung,
  onDeleteVersammlung,
  onCreateBeschluss,
  onUpdateBeschluss,
  onDeleteBeschluss,
}: Props) {
  const { t } = useTranslation("weg");
  const safeVersammlungen: Versammlung[] = versammlungen ?? [];
  const safeBeschluesse: Beschluss[] = beschluesse ?? [];

  const [newDate, setNewDate] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newBeschlussTitle, setNewBeschlussTitle] = useState("");
  const [newBeschlussVersammlungId, setNewBeschlussVersammlungId] = useState<string>("none");
  const [voteDrafts, setVoteDrafts] = useState<Record<number, { for?: string; against?: string; abstain?: string }>>({});

  const handleAddVersammlung = () => {
    if (!newDate) return;
    onCreateVersammlung?.({ date: newDate, location: newLocation.trim() || undefined });
    setNewDate("");
    setNewLocation("");
  };

  const handleAddBeschluss = () => {
    if (!newBeschlussTitle.trim()) return;
    onCreateBeschluss?.({
      title: newBeschlussTitle.trim(),
      "versammlung-id": newBeschlussVersammlungId !== "none" ? Number(newBeschlussVersammlungId) : undefined,
    });
    setNewBeschlussTitle("");
    setNewBeschlussVersammlungId("none");
  };

  const commitVote = (beschluss: Beschluss, field: "votes-for" | "votes-against" | "votes-abstain", value: string) => {
    onUpdateBeschluss?.(beschluss.id, { [field]: value });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-4 w-4" />
            {t("versammlung.title", { defaultValue: "Eigentümerversammlungen" })}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {safeVersammlungen.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("versammlung.none", { defaultValue: "Noch keine Versammlung angelegt." })}
            </p>
          )}
          {safeVersammlungen.map((v) => (
            <div key={v.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <div className="flex-1">
                <span className="font-medium">{v.date}</span>
                {v.location && <span className="text-muted-foreground"> · {v.location}</span>}
              </div>
              <Select
                value={v.status ?? "geplant"}
                onValueChange={(val) => onUpdateVersammlung?.(v.id, { status: val })}
                disabled={isReadOnly}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="geplant">{t("versammlung.geplant", { defaultValue: "Geplant" })}</SelectItem>
                  <SelectItem value="durchgeführt">{t("versammlung.durchgefuehrt", { defaultValue: "Durchgeführt" })}</SelectItem>
                </SelectContent>
              </Select>
              {!isReadOnly && (
                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={() => onDeleteVersammlung?.(v.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}

          {!isReadOnly && (
            <div className="flex gap-2 pt-2">
              <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className="w-44" />
              <Input
                placeholder={t("versammlung.location", { defaultValue: "Ort" })}
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                className="flex-1"
              />
              <Button type="button" variant="outline" size="icon" onClick={handleAddVersammlung} disabled={!newDate}>
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("beschluss.title", { defaultValue: "Beschlüsse" })}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {safeBeschluesse.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("beschluss.none", { defaultValue: "Noch kein Beschluss angelegt." })}
            </p>
          )}
          {safeBeschluesse.map((b) => {
            const draft = voteDrafts[b.id] ?? {};
            return (
              <div key={b.id} className="rounded-xl border p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{b.title}</p>
                    {b.description && <p className="text-sm text-muted-foreground">{b.description}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <BeschlussResultBadge status={b.status} t={t} />
                    {!isReadOnly && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={() => onDeleteBeschluss?.(b.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("beschluss.votesFor", { defaultValue: "Dafür" })}</Label>
                    <Input
                      type="number"
                      disabled={isReadOnly}
                      defaultValue={String(b["votes-for"] ?? 0)}
                      onChange={(e) => setVoteDrafts((d) => ({ ...d, [b.id]: { ...d[b.id], for: e.target.value } }))}
                      onBlur={(e) => commitVote(b, "votes-for", draft.for ?? e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("beschluss.votesAgainst", { defaultValue: "Dagegen" })}</Label>
                    <Input
                      type="number"
                      disabled={isReadOnly}
                      defaultValue={String(b["votes-against"] ?? 0)}
                      onChange={(e) => setVoteDrafts((d) => ({ ...d, [b.id]: { ...d[b.id], against: e.target.value } }))}
                      onBlur={(e) => commitVote(b, "votes-against", draft.against ?? e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("beschluss.votesAbstain", { defaultValue: "Enthaltung" })}</Label>
                    <Input
                      type="number"
                      disabled={isReadOnly}
                      defaultValue={String(b["votes-abstain"] ?? 0)}
                      onChange={(e) => setVoteDrafts((d) => ({ ...d, [b.id]: { ...d[b.id], abstain: e.target.value } }))}
                      onBlur={(e) => commitVote(b, "votes-abstain", draft.abstain ?? e.target.value)}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {!isReadOnly && (
            <div className="flex gap-2 pt-2">
              <Input
                placeholder={t("beschluss.newTitle", { defaultValue: "Titel des Beschlusses" })}
                value={newBeschlussTitle}
                onChange={(e) => setNewBeschlussTitle(e.target.value)}
                className="flex-1"
              />
              <Select value={newBeschlussVersammlungId} onValueChange={setNewBeschlussVersammlungId}>
                <SelectTrigger className="w-56">
                  <SelectValue placeholder={t("beschluss.umlauf", { defaultValue: "Umlaufbeschluss (keine Versammlung)" })} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("beschluss.umlauf", { defaultValue: "Umlaufbeschluss (keine Versammlung)" })}</SelectItem>
                  {safeVersammlungen.map((v) => (
                    <SelectItem key={v.id} value={String(v.id)}>{v.date}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" size="icon" onClick={handleAddBeschluss} disabled={!newBeschlussTitle.trim()}>
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
