import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, FileText, Plus, Trash2, Pencil, Check, X, ChevronUp, ChevronDown, Eye } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader } from "../ui/card";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { CONTRACT_TOKENS, substitutePlaceholders } from "../../lib/contractTokens";
import { generateContractPdf } from "./contractPdfGenerator";
import { downloadPdf } from "../billing/pdfGenerator";

type Props = {
  templates?: any[];
  templatesSaving?: boolean;
  paragraphs?: any[];
  paragraphsSaving?: boolean;
  onAddTemplate?: (data: { name: string }) => void;
  onUpdateTemplate?: (data: { id: string; name: string }) => void;
  onDeleteTemplate?: (id: string) => void;
  onAddParagraph?: (data: { templateId: string; order: number; heading: string; body: string }) => void;
  onUpdateParagraph?: (data: { id: string; order?: number; heading?: string; body?: string }) => void;
  onDeleteParagraph?: (id: string) => void;
};

// Preview-only substitution: show each token's human-readable label so a
// template author can sanity-check layout/wording without real tenant data.
const PREVIEW_TOKENS: Record<string, string> = Object.fromEntries(
  CONTRACT_TOKENS.map(t => [t.key, `«${t.label}»`])
);

export default function ContractTemplatesPage({
  templates = [],
  templatesSaving = false,
  paragraphs = [],
  paragraphsSaving = false,
  onAddTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onAddParagraph,
  onUpdateParagraph,
  onDeleteParagraph,
}: Props) {
  const { t } = useTranslation("contracts");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const selectedTemplate = selectedId ? templates.find((tpl: any) => String(tpl.id) === String(selectedId)) : null;

  const paragraphsForSelected = useMemo(() => {
    if (!selectedId) return [];
    return paragraphs
      .filter((p: any) => String(p["template-id"]) === String(selectedId))
      .sort((a: any, b: any) => Number(a.order ?? 0) - Number(b.order ?? 0));
  }, [paragraphs, selectedId]);

  const paragraphCountFor = (templateId: string) =>
    paragraphs.filter((p: any) => String(p["template-id"]) === String(templateId)).length;

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) return;
    onAddTemplate?.({ name });
    setNewName("");
  };

  const startRename = (tpl: any) => { setRenamingId(tpl.id); setRenameValue(tpl.name ?? ""); };
  const commitRename = () => {
    const name = renameValue.trim();
    if (renamingId && name) onUpdateTemplate?.({ id: renamingId, name });
    setRenamingId(null);
  };

  const addParagraph = () => {
    if (!selectedId) return;
    const maxOrder = paragraphsForSelected.reduce((m, p: any) => Math.max(m, Number(p.order ?? 0)), 0);
    onAddParagraph?.({ templateId: selectedId, order: maxOrder + 1, heading: "", body: "" });
  };

  const moveParagraph = (index: number, direction: -1 | 1) => {
    const other = paragraphsForSelected[index + direction];
    const current = paragraphsForSelected[index];
    if (!other || !current) return;
    const currentOrder = Number(current.order ?? 0);
    const otherOrder = Number(other.order ?? 0);
    onUpdateParagraph?.({ id: current.id, order: otherOrder });
    onUpdateParagraph?.({ id: other.id, order: currentOrder });
  };

  const insertToken = (paragraphId: string, body: string, key: string) => {
    const el = textareaRefs.current[paragraphId];
    const token = `{{${key}}}`;
    if (!el) {
      onUpdateParagraph?.({ id: paragraphId, body: `${body ?? ""}${token}` });
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = `${body.slice(0, start)}${token}${body.slice(end)}`;
    onUpdateParagraph?.({ id: paragraphId, body: next });
  };

  const handlePreview = async () => {
    if (!selectedTemplate) return;
    const bytes = await generateContractPdf({
      title: "Mietvertrag",
      footerLabel: `Vorschau — ${selectedTemplate.name}`,
      paragraphs: paragraphsForSelected.map((p: any) => ({
        heading: p.heading ? substitutePlaceholders(p.heading, PREVIEW_TOKENS) : null,
        body: substitutePlaceholders(p.body ?? "", PREVIEW_TOKENS),
      })),
    });
    downloadPdf(bytes, `${selectedTemplate.name || "Vorlage"}-Vorschau.pdf`);
  };

  // ── Detail / editor view ───────────────────────────────────────────────────
  if (selectedTemplate) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => setSelectedId(null)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h2 className="text-lg font-semibold flex-1 truncate">{selectedTemplate.name}</h2>
          <Button variant="outline" size="sm" onClick={handlePreview} disabled={paragraphsForSelected.length === 0}>
            <Eye className="h-4 w-4 mr-1.5" />
            {t("preview")}
          </Button>
        </div>

        <div className="space-y-3">
          {paragraphsForSelected.map((p: any, idx: number) => (
            <Card key={p.id}>
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <button type="button" className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                      disabled={idx === 0} onClick={() => moveParagraph(idx, -1)}>
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                      disabled={idx === paragraphsForSelected.length - 1} onClick={() => moveParagraph(idx, 1)}>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <Input
                    value={p.heading ?? ""}
                    placeholder={t("headingPlaceholder")}
                    className="flex-1 font-medium"
                    disabled={paragraphsSaving}
                    onChange={e => onUpdateParagraph?.({ id: p.id, heading: e.target.value })}
                  />
                  <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive"
                    disabled={paragraphsSaving} onClick={() => onDeleteParagraph?.(p.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <Textarea
                  ref={(el) => { textareaRefs.current[p.id] = el; }}
                  value={p.body ?? ""}
                  rows={5}
                  placeholder={t("bodyPlaceholder")}
                  disabled={paragraphsSaving}
                  onChange={e => onUpdateParagraph?.({ id: p.id, body: e.target.value })}
                />
                <div className="flex flex-wrap gap-1">
                  {CONTRACT_TOKENS.map(tok => (
                    <button
                      key={tok.key}
                      type="button"
                      title={tok.label}
                      className="text-[10px] rounded bg-muted hover:bg-muted/70 px-1.5 py-0.5 text-muted-foreground font-mono"
                      onClick={() => insertToken(p.id, p.body ?? "", tok.key)}
                    >
                      {`{{${tok.key}}}`}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}

          <Button variant="outline" onClick={addParagraph} disabled={paragraphsSaving}>
            <Plus className="h-4 w-4 mr-1.5" />
            {t("addParagraph")}
          </Button>

          {paragraphsForSelected.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("noParagraphs")}</p>
          )}
        </div>
      </div>
    );
  }

  // ── List view ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      <Card>
        <CardContent className="p-4 flex items-center gap-2">
          <Input
            value={newName}
            placeholder={t("newNamePlaceholder")}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") handleCreate(); }}
          />
          <Button onClick={handleCreate} disabled={templatesSaving || !newName.trim()}>
            <Plus className="h-4 w-4 mr-1.5" />
            {t("create")}
          </Button>
        </CardContent>
      </Card>

      {templates.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground">{t("noTemplates")}</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {templates.map((tpl: any) => (
            <Card key={tpl.id}>
              <CardContent className="p-3 flex items-center gap-3">
                <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                {renamingId === tpl.id ? (
                  <>
                    <Input value={renameValue} onChange={e => setRenameValue(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenamingId(null); }}
                      className="flex-1" autoFocus />
                    <Button variant="ghost" size="icon" onClick={commitRename}><Check className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" onClick={() => setRenamingId(null)}><X className="h-4 w-4" /></Button>
                  </>
                ) : (
                  <>
                    <button type="button" className="flex-1 text-left truncate hover:underline"
                      onClick={() => setSelectedId(String(tpl.id))}>
                      {tpl.name}
                    </button>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {t("paragraphCount", { count: paragraphCountFor(tpl.id) })}
                    </span>
                    <Button variant="ghost" size="icon" onClick={() => startRename(tpl)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {confirmDeleteId === tpl.id ? (
                      <>
                        <Button variant="destructive" size="sm" onClick={() => { onDeleteTemplate?.(tpl.id); setConfirmDeleteId(null); }}>
                          {t("confirmDelete")}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                          {t("cancel")}
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive"
                        onClick={() => setConfirmDeleteId(tpl.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
