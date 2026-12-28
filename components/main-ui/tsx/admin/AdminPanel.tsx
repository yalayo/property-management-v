import React, { useEffect, useRef, useState } from "react";
import { Shield, RefreshCw, ChevronDown, Plus, Pencil, Trash2, Check, X, UserCheck, Download, Upload, Loader2, Pause, Play, History, Clock, AlertTriangle, Flag, Settings2, Save, KeyRound, Mail, Inbox as InboxIcon, Paperclip, Send, Smile, MessageSquare } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import { Skeleton } from "../ui/skeleton";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

const PLAN_TIERS = [
  { id: "done_for_you",  label: "Done For You" },
  { id: "done_with_you", label: "Done With You" },
  { id: "done_by_you",   label: "Done By You" },
  { id: "crowdfunding",  label: "Crowdfunding" },
];

// Hausverwaltung type — see FIRE.md's WEG section. Setting an org to
// "weg-verwaltung" also grants it the "section-weg" feature-override
// server-side (app.controller.core/handle-admin-set-management-type!).
const MANAGEMENT_TYPES = [
  { id: "mietverwaltung", label: "Mietverwaltung" },
  { id: "weg-verwaltung", label: "WEG-Verwaltung" },
];

type TrialHistoryEntry = { type: string; ts: number };

type TrialInfo = {
  status: "active" | "paused" | "expired";
  "days-remaining": number;
  "started-at": number;
  paused: boolean;
  history?: TrialHistoryEntry[];
};

type AdminUser = {
  id: string | number;
  email: string;
  name?: string;
  plan?: string;
  trial?: TrialInfo;
  /** A sales-demo / internal-QA org — e.g. its HMRC integration always stays
   *  on HMRC's sandbox even once this app is deployed to production. */
  demo?: boolean;
  /** "mietverwaltung" (default) | "weg-verwaltung" — see MANAGEMENT_TYPES. */
  "management-type"?: string;
};

// Flat shape (clj->js drops keyword namespaces — see Feature above).
type SurveyQuestion = {
  id: string | number;
  text: string;
  order: number;
  /** "DE" | "UK" restricts which market's visitors see it; absent/"" = all markets. */
  market?: string;
};

// Flat shape supplied by views.cljs (clj->js drops keyword namespaces, so the
// backend's namespaced entity keys are projected to plain keys before crossing
// the boundary).
type Feature = {
  id: string | number;
  key: string;
  name: string;
  description?: string;
  category?: string;
  "default-on"?: boolean;
  enabled?: boolean;
};

// Per-organization resolution of a feature (returned for the overrides dialog).
type OrgFeature = {
  key: string;
  name: string;
  description?: string;
  category?: string;
  "default-on"?: boolean;
  enabled?: boolean;         // global master switch
  override?: boolean | null; // per-org override: null/undefined = use default
  effective?: boolean;       // resolved on/off for this org
};

// Flat shape from app.controller.core/normalize-lead.
type Lead = {
  id: string | number;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  notes?: string;
  "unique-id"?: string;
  status?: "new" | "contacted" | "linked" | string;
  "created-at"?: number;
  "last-emailed-at"?: number;
  "account-id"?: string | number;
};

type SatisfactionVote = {
  id: string | number;
  satisfied: boolean;
  market?: string;
  language?: string;
  feedback?: string;
  "created-at"?: number;
};

type SatisfactionSummary = {
  total: number;
  satisfied: number;
  "satisfaction-rate"?: number;
  "with-feedback": number;
  "by-market": Record<string, { total: number; satisfied: number }>;
};

type AppFeedbackEntry = {
  id: string | number;
  "org-id"?: string | number;
  "org-name"?: string;
  "account-id"?: string | number;
  "account-email"?: string;
  section?: string;
  category?: string;
  message: string;
  "created-at"?: number;
};

type LeadEmailSummary = {
  id: string;
  from: string;
  subject: string;
  receivedAt: number;
  hasAttachments?: boolean;
};

type LeadAttachment = {
  filename?: string;
  "content-type"?: string;
  size?: number;
  "r2-key"?: string;
};

type LeadEmailDetail = LeadEmailSummary & {
  to?: string;
  text?: string;
  html?: string;
  attachments?: LeadAttachment[];
};

type Props = {
  users?: AdminUser[];
  isLoading?: boolean;
  onLoad?: () => void;
  onSetPlan?: (email: string, tier: string) => void;
  onSetOrgDemo?: (email: string, demo: boolean) => void;
  onSetManagementType?: (email: string, managementType: string) => void;
  onSetPassword?: (email: string, password: string) => void;
  passwordStatus?: { email?: string; state?: "saving" | "success" | "error"; error?: string } | null;
  onClearPasswordStatus?: () => void;
  onImpersonate?: (email: string) => void;
  questions?: SurveyQuestion[];
  questionsLoading?: boolean;
  onLoadQuestions?: () => void;
  onAddQuestion?: (text: string, order: number) => void;
  onUpdateQuestion?: (id: string | number, text: string) => void;
  onDeleteQuestion?: (id: string | number) => void;
  onExportData?: (email: string) => void;
  onImportEdn?: (rawEdn: string) => void;
  isExporting?: boolean;
  isImporting?: boolean;
  onPauseUserTrial?: (email: string) => void;
  onResumeUserTrial?: (email: string) => void;
  onExtendUserTrial?: (email: string, days: number) => void;
  // Feature flags
  features?: Feature[];
  featuresLoading?: boolean;
  onLoadFeatures?: () => void;
  onCreateFeature?: (data: { key: string; name: string; description: string; category: string; "default-on": boolean }) => void;
  onUpdateFeature?: (id: string | number, data: Record<string, any>) => void;
  onDeleteFeature?: (id: string | number) => void;
  orgFeatures?: OrgFeature[];
  orgFeaturesLoading?: boolean;
  onLoadOrgFeatures?: (email: string) => void;
  onSetOrgFeature?: (email: string, featureKey: string, enabled: boolean | null) => void;
  // Per-user feature overrides (e.g. fire-architecture) — a feature in
  // userScopedFeatureKeys has no per-org override concept, only this.
  userScopedFeatureKeys?: string[];
  userFeatureAccess?: { email: string; "user-id": string | number; features: OrgFeature[] } | null;
  userFeatureAccessLoading?: boolean;
  userFeatureAccessError?: string | null;
  onLoadUserFeatureAccess?: (email: string) => void;
  onSetUserFeature?: (email: string, featureKey: string, enabled: boolean | null) => void;
  onClearUserFeatureAccess?: () => void;
  // Leads CRM
  leads?: Lead[];
  leadsLoading?: boolean;
  onLoadLeads?: () => void;
  onCreateLead?: (data: { name: string; email?: string; phone?: string; company?: string; notes?: string }) => void;
  onUpdateLead?: (id: string | number, data: Partial<Lead>) => void;
  onDeleteLead?: (id: string | number) => void;
  leadEmailSending?: string | number | null;
  onSendLeadEmail?: (id: string | number, subject: string, message: string) => void;
  leadInboxEmails?: LeadEmailSummary[];
  leadInboxLoading?: boolean;
  leadInboxDetailLoading?: boolean;
  leadInboxSelected?: LeadEmailDetail | null;
  leadInboxSelectedId?: string | null;
  onLoadLeadInbox?: (leadId: string | number) => void;
  onSelectLeadInboxEmail?: (emailId: string) => void;
  onDownloadLeadAttachment?: (key: string, filename: string) => Promise<void>;
  onClearLeadInbox?: () => void;
  // Satisfaction votes + written feedback
  satisfactionVotes?: SatisfactionVote[];
  satisfactionSummary?: SatisfactionSummary;
  satisfactionLoading?: boolean;
  onLoadSatisfactionVotes?: () => void;
  // In-app feedback (logged-in users, tagged by org/account/section)
  appFeedback?: AppFeedbackEntry[];
  appFeedbackLoading?: boolean;
  onLoadAppFeedback?: () => void;
};

function planLabel(tier?: string): string {
  return PLAN_TIERS.find((t) => t.id === tier)?.label ?? "—";
}

function managementTypeLabel(managementType?: string): string {
  return MANAGEMENT_TYPES.find((t) => t.id === managementType)?.label ?? "Mietverwaltung";
}

function TrialStatusBadge({ trial }: { trial?: TrialInfo }) {
  if (!trial) return <Badge variant="secondary" className="text-xs font-mono">no trial</Badge>;
  const days = Math.ceil(trial["days-remaining"] ?? 0);
  if (trial.status === "expired") {
    return <Badge variant="destructive" className="text-xs font-mono flex items-center gap-1"><AlertTriangle className="h-3 w-3" />Expired</Badge>;
  }
  if (trial.status === "paused") {
    return <Badge variant="outline" className="text-xs font-mono text-slate-600 flex items-center gap-1"><Pause className="h-3 w-3" />{days}d left (paused)</Badge>;
  }
  return <Badge variant="outline" className="text-xs font-mono text-blue-700 border-blue-300 flex items-center gap-1"><Clock className="h-3 w-3" />{days}d left</Badge>;
}

function TrialHistoryDialog({ email, trial, open, onClose }: { email: string; trial?: TrialInfo; open: boolean; onClose: () => void }) {
  const history = trial?.history ?? [];
  const startedAt = trial?.["started-at"];
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Trial History — {email}</DialogTitle>
        </DialogHeader>
        <div className="space-y-1 text-xs">
          {startedAt && (
            <div className="text-muted-foreground">
              Started: {new Date(startedAt).toLocaleString()}
            </div>
          )}
          {history.length === 0 ? (
            <p className="text-muted-foreground">No events yet.</p>
          ) : (
            <div className="space-y-1 mt-2">
              {history.map((e, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className={`font-semibold w-14 ${e.type === "pause" ? "text-slate-600" : e.type === "resume" ? "text-blue-600" : "text-green-600"}`}>
                    {e.type}
                  </span>
                  <span className="text-muted-foreground">{new Date(e.ts).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
          {trial && (
            <div className="mt-3 pt-2 border-t text-muted-foreground">
              Status: <span className="font-semibold text-foreground">{trial.status}</span>
              {" · "}{Math.ceil(trial["days-remaining"] ?? 0)} day(s) remaining
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const FEATURE_CATEGORIES = [
  { id: "section", label: "Section" },
  { id: "module",  label: "Module" },
];

function FeatureManagementCard({
  features,
  loading,
  onLoad,
  onCreate,
  onUpdate,
  onDelete,
  userScopedFeatureKeys = [],
  onManageUserAccess,
}: {
  features: Feature[];
  loading: boolean;
  onLoad?: () => void;
  onCreate?: Props["onCreateFeature"];
  onUpdate?: Props["onUpdateFeature"];
  onDelete?: Props["onDeleteFeature"];
  userScopedFeatureKeys?: string[];
  onManageUserAccess?: (featureKey: string, featureName: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ key: "", name: "", description: "", category: "module", defaultOn: true });
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", category: "module", defaultOn: true });

  useEffect(() => { onLoad?.(); }, []);

  const resetAdd = () => { setForm({ key: "", name: "", description: "", category: "module", defaultOn: true }); setAdding(false); };
  const submitAdd = () => {
    const key = form.key.trim();
    if (!key || !form.name.trim()) return;
    onCreate?.({ key, name: form.name.trim(), description: form.description.trim(), category: form.category, "default-on": form.defaultOn });
    resetAdd();
  };

  const startEdit = (f: Feature) => {
    setEditingId(f.id);
    setEditForm({
      name: f.name ?? "",
      description: f.description ?? "",
      category: f.category ?? "module",
      defaultOn: f["default-on"] !== false,
    });
  };
  const saveEdit = () => {
    if (editingId == null) return;
    onUpdate?.(editingId, { name: editForm.name.trim(), description: editForm.description.trim(), category: editForm.category, "default-on": editForm.defaultOn });
    setEditingId(null);
  };

  const sorted = [...features].sort((a, b) =>
    (a.category ?? "").localeCompare(b.category ?? "") ||
    (a.name ?? "").localeCompare(b.name ?? "")
  );

  return (
    <Card className="border-amber-200 bg-amber-50/40">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <Flag className="h-5 w-5 text-amber-600" />
          <CardTitle className="text-amber-800">Feature Management</CardTitle>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="border-amber-300 text-amber-700 hover:bg-amber-100"
          onClick={() => onLoad?.()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          The global feature catalog. Toggling a feature off here disables it for every organization (master switch).
          Default determines whether an organization gets the feature unless a per-user override is set.
        </p>

        {loading && sorted.length === 0 ? (
          <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
        ) : sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">No features yet.</p>
        ) : (
          <div className="space-y-2">
            {sorted.map((f) => {
              const enabled = f.enabled !== false;
              const defaultOn = f["default-on"] !== false;
              const isEditing = editingId === f.id;
              return (
                <div key={f.id} className="rounded-lg border border-amber-100 bg-white px-3 py-2">
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <Input className="h-8 text-sm" placeholder="Name" value={editForm.name} onChange={(e) => setEditForm((s) => ({ ...s, name: e.target.value }))} />
                        <Select value={editForm.category} onValueChange={(v) => setEditForm((s) => ({ ...s, category: v }))}>
                          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                          <SelectContent>{FEATURE_CATEGORIES.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <Input className="h-8 text-sm" placeholder="Description" value={editForm.description} onChange={(e) => setEditForm((s) => ({ ...s, description: e.target.value }))} />
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <Checkbox checked={editForm.defaultOn} onCheckedChange={(c) => setEditForm((s) => ({ ...s, defaultOn: !!c }))} />
                          On by default for new orgs
                        </label>
                        <div className="flex gap-1">
                          <Button size="sm" className="h-7 bg-amber-600 hover:bg-amber-700 text-white" onClick={saveEdit}><Save className="h-3.5 w-3.5 mr-1" />Save</Button>
                          <Button size="sm" variant="ghost" className="h-7" onClick={() => setEditingId(null)}><X className="h-3.5 w-3.5" /></Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-medium truncate">{f.name || f.key}</p>
                          <code className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{f.key}</code>
                          <Badge variant="secondary" className="text-[10px]">{f.category ?? "module"}</Badge>
                          <Badge variant="outline" className={`text-[10px] ${defaultOn ? "text-green-700 border-green-300" : "text-slate-500"}`}>
                            default {defaultOn ? "on" : "off"}
                          </Badge>
                        </div>
                        {f.description && <p className="text-xs text-muted-foreground truncate mt-0.5">{f.description}</p>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {userScopedFeatureKeys.includes(f.key) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs border-amber-300 text-amber-700 hover:bg-amber-100"
                            onClick={() => onManageUserAccess?.(f.key, f.name || f.key)}
                          >
                            <UserCheck className="h-3.5 w-3.5 mr-1" />
                            Users
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className={`h-7 text-xs ${enabled ? "border-green-300 text-green-700 hover:bg-green-50" : "border-slate-300 text-slate-500 hover:bg-slate-50"}`}
                          onClick={() => onUpdate?.(f.id, { enabled: !enabled })}
                        >
                          {enabled ? "Enabled" : "Disabled"}
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(f)}><Pencil className="h-3.5 w-3.5 text-amber-600" /></Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onDelete?.(f.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Add feature */}
        {adding ? (
          <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <Input className="h-8 text-sm" placeholder="key (e.g. section-reports)" value={form.key} onChange={(e) => setForm((s) => ({ ...s, key: e.target.value }))} />
              <Input className="h-8 text-sm" placeholder="Name" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
            </div>
            <Input className="h-8 text-sm" placeholder="Description" value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} />
            <div className="flex items-center justify-between gap-2">
              <Select value={form.category} onValueChange={(v) => setForm((s) => ({ ...s, category: v }))}>
                <SelectTrigger className="h-8 text-sm w-32"><SelectValue /></SelectTrigger>
                <SelectContent>{FEATURE_CATEGORIES.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
              <label className="flex items-center gap-2 text-sm cursor-pointer flex-1">
                <Checkbox checked={form.defaultOn} onCheckedChange={(c) => setForm((s) => ({ ...s, defaultOn: !!c }))} />
                Default on
              </label>
              <div className="flex gap-1">
                <Button size="sm" className="h-8 bg-amber-600 hover:bg-amber-700 text-white" onClick={submitAdd} disabled={!form.key.trim() || !form.name.trim()}>Create</Button>
                <Button size="sm" variant="ghost" className="h-8" onClick={resetAdd}>Cancel</Button>
              </div>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="border-amber-300 text-amber-700 hover:bg-amber-100" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5 mr-1" />Add feature
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

const LEAD_STATUS_LABEL: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  linked: "Account linked",
};

function LeadStatusBadge({ status }: { status?: string }) {
  const label = (status && LEAD_STATUS_LABEL[status]) || status || "new";
  const cls =
    status === "linked" ? "bg-green-100 text-green-700 border-green-300" :
    status === "contacted" ? "bg-blue-100 text-blue-700 border-blue-300" :
    "bg-slate-100 text-slate-600 border-slate-300";
  return <Badge variant="outline" className={`text-[10px] ${cls}`}>{label}</Badge>;
}

function LeadsManagementCard({
  leads,
  loading,
  onLoad,
  onCreate,
  onUpdate,
  onDelete,
  emailSending,
  onSendEmail,
  onOpenInbox,
}: {
  leads: Lead[];
  loading: boolean;
  onLoad?: () => void;
  onCreate?: Props["onCreateLead"];
  onUpdate?: Props["onUpdateLead"];
  onDelete?: Props["onDeleteLead"];
  emailSending?: string | number | null;
  onSendEmail?: Props["onSendLeadEmail"];
  onOpenInbox: (id: string | number) => void;
}) {
  const emptyForm = { name: "", email: "", phone: "", company: "", notes: "" };
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [emailLead, setEmailLead] = useState<Lead | null>(null);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");

  useEffect(() => { onLoad?.(); }, []);

  const resetAdd = () => { setForm(emptyForm); setAdding(false); };
  const submitAdd = () => {
    const name = form.name.trim();
    if (!name) return;
    onCreate?.({
      name,
      email: form.email.trim() || undefined,
      phone: form.phone.trim() || undefined,
      company: form.company.trim() || undefined,
      notes: form.notes.trim() || undefined,
    });
    resetAdd();
  };

  const startEdit = (l: Lead) => {
    setEditingId(l.id);
    setEditForm({
      name: l.name ?? "",
      email: l.email ?? "",
      phone: l.phone ?? "",
      company: l.company ?? "",
      notes: l.notes ?? "",
    });
  };
  const saveEdit = () => {
    if (editingId == null) return;
    onUpdate?.(editingId, {
      name: editForm.name.trim(),
      email: editForm.email.trim(),
      phone: editForm.phone.trim(),
      company: editForm.company.trim(),
      notes: editForm.notes.trim(),
    });
    setEditingId(null);
  };

  const openEmailDialog = (l: Lead) => {
    setEmailLead(l);
    setEmailSubject("");
    setEmailMessage("");
  };
  const submitEmail = () => {
    if (!emailLead || !emailSubject.trim() || !emailMessage.trim()) return;
    onSendEmail?.(emailLead.id, emailSubject.trim(), emailMessage.trim());
    setEmailLead(null);
  };

  const sorted = [...leads].sort((a, b) => (b["created-at"] ?? 0) - (a["created-at"] ?? 0));

  return (
    <>
      <Card className="border-amber-200 bg-amber-50/40">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-amber-600" />
            <CardTitle className="text-amber-800">Leads</CardTitle>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="border-amber-300 text-amber-700 hover:bg-amber-100"
            onClick={() => onLoad?.()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </CardHeader>

        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Add a prospective customer, then email them from here — replies go to a unique address
            (<code className="text-[10px] bg-muted px-1 rounded">&lt;id&gt;@busqandote.com</code>) that routes
            straight back into that lead's inbox below, attachments included.
          </p>

          {loading && sorted.length === 0 ? (
            <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>
          ) : sorted.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No leads yet.</p>
          ) : (
            <div className="space-y-2">
              {sorted.map((l) => {
                const isEditing = editingId === l.id;
                return (
                  <div key={l.id} className="rounded-lg border border-amber-100 bg-white px-3 py-2">
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <Input className="h-8 text-sm" placeholder="Name" value={editForm.name} onChange={(e) => setEditForm((s) => ({ ...s, name: e.target.value }))} />
                          <Input className="h-8 text-sm" placeholder="Email" value={editForm.email} onChange={(e) => setEditForm((s) => ({ ...s, email: e.target.value }))} />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Input className="h-8 text-sm" placeholder="Phone" value={editForm.phone} onChange={(e) => setEditForm((s) => ({ ...s, phone: e.target.value }))} />
                          <Input className="h-8 text-sm" placeholder="Company" value={editForm.company} onChange={(e) => setEditForm((s) => ({ ...s, company: e.target.value }))} />
                        </div>
                        <Input className="h-8 text-sm" placeholder="Notes" value={editForm.notes} onChange={(e) => setEditForm((s) => ({ ...s, notes: e.target.value }))} />
                        <div className="flex justify-end gap-1">
                          <Button size="sm" className="h-7 bg-amber-600 hover:bg-amber-700 text-white" onClick={saveEdit}><Save className="h-3.5 w-3.5 mr-1" />Save</Button>
                          <Button size="sm" variant="ghost" className="h-7" onClick={() => setEditingId(null)}><X className="h-3.5 w-3.5" /></Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-medium truncate">{l.name}</p>
                            <LeadStatusBadge status={l.status} />
                            {l["unique-id"] && (
                              <code className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                                {l["unique-id"]}@busqandote.com
                              </code>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {[l.email, l.phone, l.company].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs border-amber-300 text-amber-700 hover:bg-amber-100"
                            onClick={() => openEmailDialog(l)}
                            disabled={!l.email || emailSending === l.id}
                          >
                            {emailSending === l.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1" />}
                            Email
                          </Button>
                          <Button variant="outline" size="sm" className="h-7 text-xs border-amber-300 text-amber-700 hover:bg-amber-100" onClick={() => onOpenInbox(l.id)}>
                            <InboxIcon className="h-3.5 w-3.5 mr-1" />Inbox
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(l)}><Pencil className="h-3.5 w-3.5 text-amber-600" /></Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onDelete?.(l.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Add lead */}
          {adding ? (
            <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Input className="h-8 text-sm" placeholder="Name" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} autoFocus />
                <Input className="h-8 text-sm" placeholder="Email" value={form.email} onChange={(e) => setForm((s) => ({ ...s, email: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input className="h-8 text-sm" placeholder="Phone" value={form.phone} onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))} />
                <Input className="h-8 text-sm" placeholder="Company" value={form.company} onChange={(e) => setForm((s) => ({ ...s, company: e.target.value }))} />
              </div>
              <Input className="h-8 text-sm" placeholder="Notes" value={form.notes} onChange={(e) => setForm((s) => ({ ...s, notes: e.target.value }))} />
              <div className="flex justify-end gap-1">
                <Button size="sm" className="h-8 bg-amber-600 hover:bg-amber-700 text-white" onClick={submitAdd} disabled={!form.name.trim()}>Create</Button>
                <Button size="sm" variant="ghost" className="h-8" onClick={resetAdd}>Cancel</Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="border-amber-300 text-amber-700 hover:bg-amber-100" onClick={() => setAdding(true)}>
              <Plus className="h-3.5 w-3.5 mr-1" />Add lead
            </Button>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!emailLead} onOpenChange={(v) => { if (!v) setEmailLead(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold flex items-center gap-2">
              <Send className="h-4 w-4 text-amber-600" />
              Email {emailLead?.name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Sent to {emailLead?.email}. Replies will come back to{" "}
              <code className="text-[10px] bg-muted px-1 rounded">{emailLead?.["unique-id"]}@busqandote.com</code>{" "}
              — tell them to reply only to that address.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <Input placeholder="Subject" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} className="h-9 text-sm" />
            <textarea
              placeholder="Message…"
              value={emailMessage}
              onChange={(e) => setEmailMessage(e.target.value)}
              className="w-full min-h-[140px] rounded-md border border-input bg-transparent px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEmailLead(null)}>Cancel</Button>
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={submitEmail}
              disabled={!emailSubject.trim() || !emailMessage.trim()}
            >
              <Send className="h-3.5 w-3.5 mr-1" />Send
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SatisfactionFeedbackCard({
  votes,
  summary,
  loading,
  onLoad,
}: {
  votes: SatisfactionVote[];
  summary?: SatisfactionSummary;
  loading: boolean;
  onLoad?: () => void;
}) {
  useEffect(() => { onLoad?.(); }, []);

  const rate = summary?.["satisfaction-rate"];
  const byMarket = summary?.["by-market"] ?? {};
  const withFeedback = votes.filter((v) => v.feedback);

  return (
    <Card className="border-emerald-200 bg-emerald-50/40">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <Smile className="h-5 w-5 text-emerald-600" />
          <CardTitle className="text-emerald-800">Visitor Satisfaction</CardTitle>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="border-emerald-300 text-emerald-700 hover:bg-emerald-100"
          onClick={() => onLoad?.()}
          disabled={loading}
        >
          <RefreshCw className={"h-3.5 w-3.5 mr-1.5" + (loading ? " animate-spin" : "")} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {!summary || summary.total === 0 ? (
          <p className="text-sm text-muted-foreground">No votes yet.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2">
                <div className="text-xs text-muted-foreground">Overall satisfaction</div>
                <div className="text-xl font-semibold text-emerald-700">
                  {rate != null ? `${Math.round(rate * 100)}%` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2">
                <div className="text-xs text-muted-foreground">Total votes</div>
                <div className="text-xl font-semibold">{summary.total}</div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2">
                <div className="text-xs text-muted-foreground">With written feedback</div>
                <div className="text-xl font-semibold">{summary["with-feedback"]}</div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2">
                <div className="text-xs text-muted-foreground">By market</div>
                <div className="text-xs font-medium space-y-0.5 mt-1">
                  {Object.entries(byMarket).map(([market, stats]) => (
                    <div key={market}>
                      {market}: {stats.total > 0 ? Math.round((stats.satisfied / stats.total) * 100) : 0}% ({stats.total})
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700 mb-2">
                Written feedback ({withFeedback.length})
              </div>
              {withFeedback.length === 0 ? (
                <p className="text-sm text-muted-foreground">No written feedback yet.</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {withFeedback.map((v) => (
                    <div key={v.id} className="rounded-lg border border-emerald-200 bg-white px-3 py-2">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant={v.satisfied ? "outline" : "destructive"} className="text-xs">
                          {v.satisfied ? "Satisfied" : "Not satisfied"}
                        </Badge>
                        {v.market && <Badge variant="secondary" className="text-xs">{v.market}</Badge>}
                        {v.language && <Badge variant="secondary" className="text-xs">{v.language}</Badge>}
                        {v["created-at"] && (
                          <span className="text-xs text-muted-foreground">
                            {new Date(v["created-at"]).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-wrap">{v.feedback}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function AppFeedbackInboxCard({
  feedback,
  loading,
  onLoad,
}: {
  feedback: AppFeedbackEntry[];
  loading: boolean;
  onLoad?: () => void;
}) {
  useEffect(() => { onLoad?.(); }, []);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-slate-600" />
          <CardTitle>In-App Feedback</CardTitle>
        </div>
        <Button variant="outline" size="sm" onClick={() => onLoad?.()} disabled={loading}>
          <RefreshCw className={"h-3.5 w-3.5 mr-1.5" + (loading ? " animate-spin" : "")} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {feedback.length === 0 ? (
          <p className="text-sm text-muted-foreground">No feedback submitted yet.</p>
        ) : (
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {feedback.map((f) => (
              <div key={f.id} className="rounded-lg border bg-card px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  {f.section && <Badge variant="outline" className="text-xs">{f.section}</Badge>}
                  {f.category && <Badge variant="secondary" className="text-xs">{f.category}</Badge>}
                  <span className="text-xs font-medium">{f["org-name"] ?? f["org-id"]}</span>
                  <span className="text-xs text-muted-foreground">· {f["account-email"]}</span>
                  {f["created-at"] && (
                    <span className="text-xs text-muted-foreground ml-auto">
                      {new Date(f["created-at"]).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{f.message}</p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LeadInboxDialog({
  open,
  onClose,
  emails,
  loading,
  detailLoading,
  selected,
  selectedId,
  onSelect,
  onDownload,
}: {
  open: boolean;
  onClose: () => void;
  emails: LeadEmailSummary[];
  loading: boolean;
  detailLoading: boolean;
  selected?: LeadEmailDetail | null;
  selectedId?: string | null;
  onSelect: (id: string) => void;
  onDownload?: (key: string, filename: string) => Promise<void>;
}) {
  const sorted = [...emails].sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0));
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const download = (a: LeadAttachment) => {
    const key = a["r2-key"];
    if (!key) return;
    setFailedKey(null);
    onDownload?.(key, a.filename || "attachment").catch(() => setFailedKey(key));
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <InboxIcon className="h-4 w-4 text-amber-600" />
            Lead inbox
          </DialogTitle>
          <DialogDescription className="text-xs">Replies received at this lead's unique address.</DialogDescription>
        </DialogHeader>

        {loading && sorted.length === 0 ? (
          <div className="space-y-2 py-2">{[1, 2].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>
        ) : sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">No emails yet.</p>
        ) : (
          <div className="grid grid-cols-5 gap-3">
            <div className="col-span-2 space-y-1 border-r pr-2 max-h-96 overflow-y-auto">
              {sorted.map((e) => (
                <button
                  key={e.id}
                  onClick={() => onSelect(e.id)}
                  className={`w-full text-left rounded-md px-2 py-1.5 text-xs ${selectedId === e.id ? "bg-amber-100" : "hover:bg-amber-50"}`}
                >
                  <div className="flex items-center gap-1">
                    <p className="font-medium truncate flex-1">{e.subject || "(no subject)"}</p>
                    {e.hasAttachments && <Paperclip className="h-3 w-3 text-muted-foreground shrink-0" />}
                  </div>
                  <p className="text-muted-foreground truncate">{e.from}</p>
                  <p className="text-muted-foreground">{e.receivedAt ? new Date(e.receivedAt).toLocaleString() : ""}</p>
                </button>
              ))}
            </div>
            <div className="col-span-3 max-h-96 overflow-y-auto">
              {detailLoading ? (
                <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-6 rounded" />)}</div>
              ) : !selected ? (
                <p className="text-sm text-muted-foreground text-center py-6">Select an email.</p>
              ) : (
                <div className="space-y-3">
                  <div>
                    <p className="text-sm font-medium">{selected.subject || "(no subject)"}</p>
                    <p className="text-xs text-muted-foreground">From {selected.from}</p>
                  </div>
                  {selected.html ? (
                    <iframe
                      title={selected.subject || "(no subject)"}
                      sandbox=""
                      srcDoc={selected.html}
                      className="w-full border rounded-md"
                      style={{ minHeight: "300px" }}
                    />
                  ) : (
                    <p className="text-sm whitespace-pre-wrap">{selected.text}</p>
                  )}
                  {selected.attachments && selected.attachments.length > 0 && (
                    <div className="space-y-1 border-t pt-2">
                      <p className="text-xs font-medium text-muted-foreground">Attachments</p>
                      {selected.attachments.map((a, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => download(a)}
                          className="flex items-center gap-1.5 text-xs text-amber-700 hover:underline"
                        >
                          <Paperclip className="h-3 w-3" />
                          {a.filename || "attachment"}
                          {a.size != null && <span className="text-muted-foreground">({Math.round(a.size / 1024)} KB)</span>}
                          {failedKey === a["r2-key"] && <span className="text-destructive">Download failed</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FeatureOverridesDialog({
  email,
  features,
  loading,
  open,
  onClose,
  onLoad,
  onSet,
}: {
  email: string;
  features: OrgFeature[];
  loading: boolean;
  open: boolean;
  onClose: () => void;
  onLoad?: (email: string) => void;
  onSet?: (email: string, key: string, enabled: boolean | null) => void;
}) {
  useEffect(() => { if (open && email) onLoad?.(email); }, [open, email]);

  const stateOf = (f: OrgFeature): "default" | "on" | "off" =>
    f.override === true ? "on" : f.override === false ? "off" : "default";

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-amber-600" />
            Features — {email}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Override which features this organization can use. <span className="font-medium">Default</span> follows the
            feature's global default; <span className="font-medium">On</span>/<span className="font-medium">Off</span> force it for this org.
          </DialogDescription>
        </DialogHeader>

        {loading && features.length === 0 ? (
          <div className="space-y-2 py-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>
        ) : features.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">No features.</p>
        ) : (
          <div className="space-y-1.5 py-1">
            {features.map((f) => {
              const st = stateOf(f);
              const masterOff = f.enabled === false;
              return (
                <div key={f.key} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium truncate">{f.name}</p>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${f.effective ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                        {f.effective ? "on" : "off"}
                      </span>
                      {masterOff && <span className="text-[10px] text-destructive">globally off</span>}
                    </div>
                    <code className="text-[10px] text-muted-foreground">{f.key}</code>
                  </div>
                  <div className="flex rounded-md border overflow-hidden shrink-0">
                    {(["default", "on", "off"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={masterOff && opt !== "default"}
                        onClick={() => onSet?.(email, f.key, opt === "default" ? null : opt === "on")}
                        className={`px-2 py-1 text-xs capitalize transition-colors ${
                          st === opt ? "bg-amber-600 text-white" : "bg-white text-muted-foreground hover:bg-amber-50"
                        } ${masterOff && opt !== "default" ? "opacity-40 cursor-not-allowed" : ""}`}
                      >
                        {opt === "default" ? `default (${f["default-on"] !== false ? "on" : "off"})` : opt}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function UserFeatureAccessDialog({
  featureKey,
  featureName,
  open,
  onClose,
  data,
  loading,
  error,
  onLookup,
  onSet,
}: {
  featureKey: string | null;
  featureName: string;
  open: boolean;
  onClose: () => void;
  data?: { email: string; "user-id": string | number; features: OrgFeature[] } | null;
  loading?: boolean;
  error?: string | null;
  onLookup: (email: string) => void;
  onSet: (email: string, key: string, enabled: boolean | null) => void;
}) {
  const [email, setEmail] = useState("");

  useEffect(() => { if (open) setEmail(""); }, [open, featureKey]);

  const submitLookup = () => {
    const trimmed = email.trim();
    if (trimmed) onLookup(trimmed);
  };

  const found = data && featureKey ? data.features.find((f) => f.key === featureKey) : undefined;
  const stateOf = (f: OrgFeature): "default" | "on" | "off" =>
    f.override === true ? "on" : f.override === false ? "off" : "default";

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-amber-600" />
            {featureName} — per-user access
          </DialogTitle>
          <DialogDescription className="text-xs">
            This feature is granted per individual user, not per organization. Look up a user by
            email, then grant, revoke, or clear their override.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2 py-1">
          <Input
            className="h-8 text-sm"
            placeholder="user@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") submitLookup(); }}
            autoFocus
          />
          <Button size="sm" className="h-8 bg-amber-600 hover:bg-amber-700 text-white" onClick={submitLookup} disabled={!email.trim()}>
            Look up
          </Button>
        </div>

        {loading && <p className="text-sm text-muted-foreground text-center py-4">Loading…</p>}

        {!loading && error === "not-found" && (
          <p className="text-sm text-destructive text-center py-4">No user with that email.</p>
        )}

        {!loading && found && (
          <div className="rounded-lg border px-3 py-2 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${found.effective ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                {found.effective ? "on for this user" : "off for this user"}
              </span>
              {found.enabled === false && <span className="text-[10px] text-destructive">globally off</span>}
            </div>
            <div className="flex rounded-md border overflow-hidden">
              {(["default", "on", "off"] as const).map((opt) => {
                const st = stateOf(found);
                const masterOff = found.enabled === false;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={masterOff && opt !== "default"}
                    onClick={() => onSet(data!.email, featureKey!, opt === "default" ? null : opt === "on")}
                    className={`flex-1 px-2 py-1 text-xs capitalize transition-colors ${
                      st === opt ? "bg-amber-600 text-white" : "bg-white text-muted-foreground hover:bg-amber-50"
                    } ${masterOff && opt !== "default" ? "opacity-40 cursor-not-allowed" : ""}`}
                  >
                    {opt === "default" ? `default (${found["default-on"] !== false ? "on" : "off"})` : opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({
  email,
  status,
  open,
  onClose,
  onSave,
}: {
  email: string;
  status?: { email?: string; state?: "saving" | "success" | "error"; error?: string } | null;
  open: boolean;
  onClose: () => void;
  onSave: (email: string, password: string) => void;
}) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  useEffect(() => { if (open) { setPw(""); setConfirm(""); } }, [open]);

  const active = status && status.email === email ? status : undefined;
  const saving = active?.state === "saving";
  const success = active?.state === "success";
  const serverError = active?.state === "error" ? active.error : undefined;

  const tooShort = pw.length > 0 && pw.length < 8;
  const mismatch = confirm.length > 0 && pw !== confirm;
  const valid = pw.length >= 8 && pw === confirm;

  const serverErrorText =
    serverError === "password-too-short" ? "Minimum 8 characters."
    : serverError === "not-found" ? "User not found."
    : serverError ? "Could not update password." : null;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-amber-600" />
            Reset password
          </DialogTitle>
          <DialogDescription className="text-xs">{email}</DialogDescription>
        </DialogHeader>

        {success ? (
          <div className="py-4 text-sm text-green-700 flex items-center gap-2">
            <Check className="h-4 w-4" />
            Password updated. Share it with the user over a secure channel.
          </div>
        ) : (
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">New password</label>
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="••••••••" autoFocus />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Confirm password</label>
              <Input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="••••••••"
                onKeyDown={(e) => { if (e.key === "Enter" && valid && !saving) onSave(email, pw); }}
              />
            </div>
            {tooShort && <p className="text-xs text-destructive">Minimum 8 characters.</p>}
            {mismatch && <p className="text-xs text-destructive">Passwords do not match.</p>}
            {serverErrorText && <p className="text-xs text-destructive">{serverErrorText}</p>}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>{success ? "Close" : "Cancel"}</Button>
          {!success && (
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              disabled={!valid || saving}
              onClick={() => onSave(email, pw)}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
              Set password
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminPanel({
  users = [],
  isLoading = false,
  onLoad,
  onSetPlan,
  onSetOrgDemo,
  onSetManagementType,
  onSetPassword,
  passwordStatus,
  onClearPasswordStatus,
  onImpersonate,
  questions = [],
  questionsLoading = false,
  onLoadQuestions,
  onAddQuestion,
  onUpdateQuestion,
  onDeleteQuestion,
  onExportData,
  onImportEdn,
  isExporting = false,
  isImporting = false,
  onPauseUserTrial,
  onResumeUserTrial,
  onExtendUserTrial,
  features = [],
  featuresLoading = false,
  onLoadFeatures,
  onCreateFeature,
  onUpdateFeature,
  onDeleteFeature,
  orgFeatures = [],
  orgFeaturesLoading = false,
  onLoadOrgFeatures,
  onSetOrgFeature,
  userScopedFeatureKeys = [],
  userFeatureAccess,
  userFeatureAccessLoading = false,
  userFeatureAccessError,
  onLoadUserFeatureAccess,
  onSetUserFeature,
  onClearUserFeatureAccess,
  leads = [],
  leadsLoading = false,
  onLoadLeads,
  onCreateLead,
  onUpdateLead,
  onDeleteLead,
  leadEmailSending,
  onSendLeadEmail,
  leadInboxEmails = [],
  leadInboxLoading = false,
  leadInboxDetailLoading = false,
  leadInboxSelected,
  leadInboxSelectedId,
  onLoadLeadInbox,
  onSelectLeadInboxEmail,
  onDownloadLeadAttachment,
  onClearLeadInbox,
  satisfactionVotes = [],
  satisfactionSummary,
  satisfactionLoading = false,
  onLoadSatisfactionVotes,
  appFeedback = [],
  appFeedbackLoading = false,
  onLoadAppFeedback,
}: Props) {
  const [setting, setSetting] = useState<string | null>(null);
  const [featuresEmail, setFeaturesEmail] = useState<string | null>(null);
  const [userAccessFeature, setUserAccessFeature] = useState<{ key: string; name: string } | null>(null);
  const [passwordEmail, setPasswordEmail] = useState<string | null>(null);
  const [extendEmail, setExtendEmail] = useState<string | null>(null);
  const [extendDays, setExtendDays] = useState("7");
  const [newQuestionText, setNewQuestionText] = useState("");
  const [newQuestionMarket, setNewQuestionMarket] = useState("");
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [editingMarket, setEditingMarket] = useState("");
  const [historyEmail, setHistoryEmail] = useState<string | null>(null);
  const [exportEmail, setExportEmail] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inboxLeadId, setInboxLeadId] = useState<string | number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onLoad?.();
    onLoadQuestions?.();
  }, []);

  const handleSetPlan = (email: string, tier: string) => {
    setSetting(email);
    onSetPlan?.(email, tier);
    setTimeout(() => setSetting(null), 1500);
  };

  const handleToggleDemo = (email: string, current?: boolean) => {
    onSetOrgDemo?.(email, !current);
  };

  const handleSetManagementType = (email: string, managementType: string) => {
    onSetManagementType?.(email, managementType);
  };

  const handleAddQuestion = () => {
    const text = newQuestionText.trim();
    if (!text) return;
    onAddQuestion?.(text, questions.length, newQuestionMarket);
    setNewQuestionText("");
    setNewQuestionMarket("");
  };

  const handleStartEdit = (q: SurveyQuestion) => {
    setEditingId(q.id);
    setEditingText(q.text);
    setEditingMarket(q.market ?? "");
  };

  const handleSaveEdit = () => {
    if (editingId != null) {
      onUpdateQuestion?.(editingId, editingText.trim(), editingMarket);
      setEditingId(null);
      setEditingText("");
      setEditingMarket("");
    }
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditingText("");
    setEditingMarket("");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
  };

  const handleImport = () => {
    if (!selectedFile) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = ev.target?.result as string;
      onImportEdn?.(content);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    reader.readAsText(selectedFile);
  };

  const sortedQuestions = [...questions].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0)
  );

  // Module gates driven by the global feature catalog's master switch.
  // Unknown/not-yet-loaded features count as enabled.
  const moduleEnabled = (key: string): boolean => {
    const f = features.find((x) => x.key === key);
    return f ? f.enabled !== false : true;
  };

  const historyUser = users.find((u) => u.email === historyEmail);

  return (
    <div className="space-y-6">
      {historyEmail && (
        <TrialHistoryDialog
          email={historyEmail}
          trial={historyUser?.trial}
          open={!!historyEmail}
          onClose={() => setHistoryEmail(null)}
        />
      )}
      {/* Users section */}
      <Card className="border-amber-200 bg-amber-50/40">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-amber-600" />
            <CardTitle className="text-amber-800">Super Admin</CardTitle>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="border-amber-300 text-amber-700 hover:bg-amber-100"
            onClick={() => onLoad?.()}
            disabled={isLoading}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </CardHeader>

        <CardContent>
          {isLoading && users.length === 0 ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}
            </div>
          ) : users.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No users found.</p>
          ) : (
            <div className="space-y-2">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="rounded-lg border border-amber-100 bg-white px-3 py-2.5"
                >
                  {/* Identity + status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{u.email}</p>
                      {u.name && (
                        <p className="text-xs text-muted-foreground truncate">{u.name}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant={u.plan ? "default" : "secondary"}
                        className="text-xs font-mono"
                      >
                        {u.plan ? planLabel(u.plan) : "no plan"}
                      </Badge>
                      {!u.plan && <TrialStatusBadge trial={u.trial} />}
                      {u.demo && (
                        <Badge variant="outline" className="text-xs border-purple-300 text-purple-700">
                          demo
                        </Badge>
                      )}
                      {u["management-type"] === "weg-verwaltung" && (
                        <Badge variant="outline" className="text-xs border-teal-300 text-teal-700">
                          WEG
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap mt-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={setting === u.email}
                        >
                          Set plan
                          <ChevronDown className="ml-1 h-3 w-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {PLAN_TIERS.map((tier) => (
                          <DropdownMenuItem
                            key={tier.id}
                            onClick={() => handleSetPlan(u.email, tier.id)}
                            className={u.plan === tier.id ? "font-semibold" : ""}
                          >
                            {tier.label}
                            {u.plan === tier.id && " ✓"}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <Button
                      variant="outline"
                      size="sm"
                      className={
                        "h-7 text-xs " +
                        (u.demo
                          ? "border-purple-300 text-purple-700 hover:bg-purple-50"
                          : "border-slate-300 text-slate-600 hover:bg-slate-100")
                      }
                      onClick={() => handleToggleDemo(u.email, u.demo)}
                      title="A demo org's HMRC integration always stays on HMRC's sandbox, even in production"
                    >
                      {u.demo ? "Unmark demo" : "Mark as demo"}
                    </Button>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          title="Switching to WEG-Verwaltung also grants this org the section-weg feature"
                        >
                          {managementTypeLabel(u["management-type"])}
                          <ChevronDown className="ml-1 h-3 w-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {MANAGEMENT_TYPES.map((type) => (
                          <DropdownMenuItem
                            key={type.id}
                            onClick={() => handleSetManagementType(u.email, type.id)}
                            className={u["management-type"] === type.id ? "font-semibold" : ""}
                          >
                            {type.label}
                            {(u["management-type"] ?? "mietverwaltung") === type.id && " ✓"}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    {!u.plan && u.trial?.status === "active" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs border-slate-300 text-slate-600 hover:bg-slate-100"
                        onClick={() => onPauseUserTrial?.(u.email)}
                      >
                        <Pause className="h-3 w-3 mr-1" />
                        Pause
                      </Button>
                    )}
                    {!u.plan && u.trial?.status === "paused" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs border-blue-300 text-blue-600 hover:bg-blue-50"
                        onClick={() => onResumeUserTrial?.(u.email)}
                      >
                        <Play className="h-3 w-3 mr-1" />
                        Resume
                      </Button>
                    )}
                    {!u.plan && u.trial && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => setHistoryEmail(u.email)}
                      >
                        <History className="h-3.5 w-3.5 mr-1" />
                        History
                      </Button>
                    )}

                    {!u.plan && u.trial && extendEmail !== u.email && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-green-700 hover:bg-green-50"
                        onClick={() => { setExtendEmail(u.email); setExtendDays("7"); }}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Extend
                      </Button>
                    )}
                    {!u.plan && u.trial && extendEmail === u.email && (
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          min={1}
                          max={365}
                          className="h-7 w-16 text-xs px-2"
                          value={extendDays}
                          onChange={(e) => setExtendDays(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const d = parseInt(extendDays, 10);
                              if (d > 0) { onExtendUserTrial?.(u.email, d); setExtendEmail(null); }
                            }
                            if (e.key === "Escape") setExtendEmail(null);
                          }}
                          autoFocus
                        />
                        <span className="text-xs text-muted-foreground">d</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => {
                            const d = parseInt(extendDays, 10);
                            if (d > 0) { onExtendUserTrial?.(u.email, d); setExtendEmail(null); }
                          }}
                        >
                          <Check className="h-3.5 w-3.5 text-green-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setExtendEmail(null)}
                        >
                          <X className="h-3.5 w-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs border-amber-200 text-amber-700 hover:bg-amber-50"
                      onClick={() => setFeaturesEmail(u.email)}
                    >
                      <Flag className="h-3.5 w-3.5 mr-1" />
                      Features
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs border-slate-300 text-slate-600 hover:bg-slate-100"
                      onClick={() => { onClearPasswordStatus?.(); setPasswordEmail(u.email); }}
                    >
                      <KeyRound className="h-3.5 w-3.5 mr-1" />
                      Password
                    </Button>

                    {moduleEnabled("impersonation") && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                        onClick={() => onImpersonate?.(u.email)}
                      >
                        <UserCheck className="h-3.5 w-3.5 mr-1" />
                        View as
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Survey questions section */}
      {moduleEnabled("survey") && (
      <Card className="border-amber-200 bg-amber-50/40">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-amber-600" />
            <CardTitle className="text-amber-800">Survey Questions</CardTitle>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="border-amber-300 text-amber-700 hover:bg-amber-100"
            onClick={() => onLoadQuestions?.()}
            disabled={questionsLoading}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${questionsLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </CardHeader>

        <CardContent className="space-y-3">
          {questionsLoading && sortedQuestions.length === 0 ? (
            <div className="space-y-2">
              {[1, 2].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}
            </div>
          ) : sortedQuestions.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No questions yet.</p>
          ) : (
            <div className="space-y-2">
              {sortedQuestions.map((q, idx) => (
                <div
                  key={q.id}
                  className="flex items-center gap-2 rounded-lg border border-amber-100 bg-white px-3 py-2"
                >
                  <span className="text-xs text-muted-foreground w-5 shrink-0">{idx + 1}.</span>

                  {editingId === q.id ? (
                    <>
                      <Input
                        className="h-7 text-sm flex-1"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveEdit();
                          if (e.key === "Escape") handleCancelEdit();
                        }}
                        autoFocus
                      />
                      <Select value={editingMarket || "all"} onValueChange={(v) => setEditingMarket(v === "all" ? "" : v)}>
                        <SelectTrigger className="h-7 text-xs w-28 shrink-0"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All markets</SelectItem>
                          <SelectItem value="DE">DE only</SelectItem>
                          <SelectItem value="UK">UK only</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={handleSaveEdit}>
                        <Check className="h-3.5 w-3.5 text-green-600" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={handleCancelEdit}>
                        <X className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm flex-1 min-w-0 truncate">{q.text}</p>
                      <span className="text-[10px] font-medium uppercase tracking-wide text-amber-700 bg-amber-100 rounded px-1.5 py-0.5 shrink-0">
                        {q.market || "all"}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => handleStartEdit(q)}
                      >
                        <Pencil className="h-3.5 w-3.5 text-amber-600" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => onDeleteQuestion?.(q.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Add new question */}
          <div className="flex gap-2 pt-1">
            <Input
              className="h-8 text-sm"
              placeholder="New question text…"
              value={newQuestionText}
              onChange={(e) => setNewQuestionText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleAddQuestion(); }}
            />
            <Select value={newQuestionMarket || "all"} onValueChange={(v) => setNewQuestionMarket(v === "all" ? "" : v)}>
              <SelectTrigger className="h-8 text-xs w-28 shrink-0"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All markets</SelectItem>
                <SelectItem value="DE">DE only</SelectItem>
                <SelectItem value="UK">UK only</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              className="h-8 shrink-0 bg-amber-600 hover:bg-amber-700 text-white"
              onClick={handleAddQuestion}
              disabled={!newQuestionText.trim()}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add
            </Button>
          </div>
        </CardContent>
      </Card>
      )}

      {/* Data Export / Import section */}
      {moduleEnabled("data-export-import") && (
      <Card className="border-amber-200 bg-amber-50/40">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-amber-600" />
            <CardTitle className="text-amber-800">Data Export / Import</CardTitle>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Export */}
          <div className="space-y-2">
            <p className="text-sm font-medium text-amber-900">Export user data (EDN)</p>
            <div className="flex gap-2">
              <Input
                placeholder="user@example.com"
                value={exportEmail}
                onChange={(e) => setExportEmail(e.target.value)}
                className="flex-1 h-8 text-sm"
              />
              <Button
                size="sm"
                className="h-8 shrink-0 bg-amber-600 hover:bg-amber-700 text-white"
                onClick={() => onExportData?.(exportEmail.trim())}
                disabled={!exportEmail.trim() || isExporting}
              >
                {isExporting
                  ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  : <Download className="h-3.5 w-3.5 mr-1" />}
                Export
              </Button>
            </div>
          </div>

          {/* Import */}
          <div className="space-y-2">
            <p className="text-sm font-medium text-amber-900">Import data from EDN file</p>
            <div className="flex gap-2 items-center">
              <input
                ref={fileInputRef}
                type="file"
                accept=".edn,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs border-amber-300 text-amber-700 hover:bg-amber-100"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting}
              >
                {selectedFile ? selectedFile.name : "Choose .edn file"}
              </Button>
              {selectedFile && (
                <Button
                  size="sm"
                  className="h-8 shrink-0 bg-amber-600 hover:bg-amber-700 text-white"
                  onClick={handleImport}
                  disabled={isImporting}
                >
                  {isImporting
                    ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                    : <Upload className="h-3.5 w-3.5 mr-1" />}
                  Import
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Restores raw DB rows. Existing rows with same IDs will be replaced.
            </p>
          </div>
        </CardContent>
      </Card>
      )}

      {/* Leads CRM section */}
      <LeadsManagementCard
        leads={leads}
        loading={leadsLoading}
        onLoad={onLoadLeads}
        onCreate={onCreateLead}
        onUpdate={onUpdateLead}
        onDelete={onDeleteLead}
        emailSending={leadEmailSending}
        onSendEmail={onSendLeadEmail}
        onOpenInbox={(id) => { setInboxLeadId(id); onLoadLeadInbox?.(id); }}
      />

      {/* Satisfaction votes + written feedback section */}
      <SatisfactionFeedbackCard
        votes={satisfactionVotes}
        summary={satisfactionSummary}
        loading={satisfactionLoading}
        onLoad={onLoadSatisfactionVotes}
      />

      {/* In-app feedback (logged-in users, from any section) */}
      <AppFeedbackInboxCard
        feedback={appFeedback}
        loading={appFeedbackLoading}
        onLoad={onLoadAppFeedback}
      />

      {inboxLeadId != null && (
        <LeadInboxDialog
          open={inboxLeadId != null}
          onClose={() => { setInboxLeadId(null); onClearLeadInbox?.(); }}
          emails={leadInboxEmails}
          loading={leadInboxLoading}
          detailLoading={leadInboxDetailLoading}
          selected={leadInboxSelected}
          selectedId={leadInboxSelectedId}
          onSelect={(emailId) => onSelectLeadInboxEmail?.(emailId)}
          onDownload={onDownloadLeadAttachment}
        />
      )}

      {/* Feature flags section */}
      <FeatureManagementCard
        features={features}
        loading={featuresLoading}
        onLoad={onLoadFeatures}
        onCreate={onCreateFeature}
        onUpdate={onUpdateFeature}
        onDelete={onDeleteFeature}
        userScopedFeatureKeys={userScopedFeatureKeys}
        onManageUserAccess={(key, name) => { onClearUserFeatureAccess?.(); setUserAccessFeature({ key, name }); }}
      />

      {featuresEmail && (
        <FeatureOverridesDialog
          email={featuresEmail}
          features={orgFeatures}
          loading={orgFeaturesLoading}
          open={!!featuresEmail}
          onClose={() => setFeaturesEmail(null)}
          onLoad={onLoadOrgFeatures}
          onSet={onSetOrgFeature}
        />
      )}

      {userAccessFeature && (
        <UserFeatureAccessDialog
          featureKey={userAccessFeature.key}
          featureName={userAccessFeature.name}
          open={!!userAccessFeature}
          onClose={() => { setUserAccessFeature(null); onClearUserFeatureAccess?.(); }}
          data={userFeatureAccess}
          loading={userFeatureAccessLoading}
          error={userFeatureAccessError}
          onLookup={(email) => onLoadUserFeatureAccess?.(email)}
          onSet={(email, key, enabled) => onSetUserFeature?.(email, key, enabled)}
        />
      )}

      {passwordEmail && (
        <PasswordDialog
          email={passwordEmail}
          status={passwordStatus}
          open={!!passwordEmail}
          onClose={() => { setPasswordEmail(null); onClearPasswordStatus?.(); }}
          onSave={(email, pw) => onSetPassword?.(email, pw)}
        />
      )}
    </div>
  );
}
