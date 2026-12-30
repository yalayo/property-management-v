import React from "react";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Home, Users, FileText, BarChart2, LogOut, Menu, Building, Building2, Landmark, Receipt, Tags, Download, Lock, ArrowUpRight, Shield, Calculator, UserCog, List, Network, Wallet, BookOpen, ChevronLeft, ChevronRight, Mail, History, HelpCircle, Banknote, FileSignature, Gavel, MessageSquare } from "lucide-react";
import OtherFinancesView from "../components/finances/OtherFinancesView";
import Accounting from "../components/accounting/Accounting";
import { computeAptCostSyncUpdates, costAllocation as costAllocationFor, type AptCostUpdate } from "../lib/aptCostSync";
import { formatYears } from "../lib/personDays";
import { useToast } from "../hooks/use-toast";
import { useTranslation } from "react-i18next";
import i18n from "../lib/i18n";
import { Button } from "../components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../components/ui/dialog";
import PropertyList from "../components/dashboard/PropertyList";
import PropertyDetail from "../components/dashboard/PropertyDetail";
import TenantPayments from "../components/dashboard/TenantPayments";
import FileUpload from "../components/dashboard/FileUpload";
import UserAnalytics from "../components/dashboard/UserAnalytics";
import DashboardSummary from "../components/dashboard/DashboardSummary";
import ControllingAnnouncementBanner from "../components/dashboard/ControllingAnnouncementBanner";
import HelpPanel from "../components/help/HelpPanel";
import LanguageSwitcher from "../components/common/LanguageSwitcher";
import BankStatement from "../components/bank/BankStatement";
import NebenkostenAbrechnung from "../components/billing/NebenkostenAbrechnung";
import NebenkostenZahlungen from "../components/billing/NebenkostenZahlungen";
import ContractTemplatesPage from "../components/contracts/ContractTemplatesPage";
import PendingTasksWidget from "../components/dashboard/PendingTasksWidget";
import TrialBanner from "../components/trial/TrialBanner";
import TreeNav from "../components/nav/TreeNav";
import PropertyNebenkostenPanel from "../components/billing/PropertyNebenkostenPanel";
import FeedbackDialog from "../components/feedback/FeedbackDialog";
import { readNavState, writeNavState } from "../lib/navPersistence";
import { useNavHistory } from "../lib/navHistory";

const PENDING_MIGRATION_KEY = "pm-pending-migration";
const MIN_TASKS_YEAR = new Date().getFullYear() - 20;

// Which sections this user may open: the org's features (super admin
// controlled, null until loaded — don't gate before then) and the user's own
// section list.
function canOpenSection(navId: string, { isSuperAdmin, isImpersonating, orgFeatures, userSections }: {
  isSuperAdmin?: boolean; isImpersonating?: boolean; orgFeatures?: string[] | null; userSections?: string | null;
}): boolean {
  const featureEnabled = (): boolean => {
    // A superadmin viewing their OWN dashboard sees everything (support
    // convenience), but while impersonating a specific org the nav must
    // reflect THAT org's actual resolved features/market — otherwise
    // impersonation can never be used to check what a DE/UK org really sees.
    if ((isSuperAdmin && !isImpersonating) || !Array.isArray(orgFeatures)) return true;
    if (navId === "admin") return true;
    if (navId === "team" || navId === "audit") return orgFeatures.includes("team-management");
    // Tenant-centric NK payments view is part of the same Nebenkostenabrechnung
    // capability — it reuses the same nk-settlement/nk-outstanding commands,
    // which are already gated under "section-abrechnung".
    if (navId === "nkPayments") return orgFeatures.includes("section-abrechnung");
    // Contract templates are assigned per tenant, so they ride the same
    // "section-tenants" capability rather than a brand new feature flag.
    if (navId === "contractTemplates") return orgFeatures.includes("section-tenants");
    return orgFeatures.includes(`section-${navId}`);
  };
  const allowed = userSections != null
    ? userSections.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  return featureEnabled() &&
    (!allowed || allowed.includes(navId) ||
      (navId === "nkPayments" && allowed.includes("abrechnung")) ||
      (navId === "contractTemplates" && allowed.includes("tenants")) ||
      navId === "team" || navId === "audit" || navId === "admin");
}

function SidebarContent({
  activeTab,
  onSelect,
  onLogout,
  isSuperAdmin = false,
  isImpersonating = false,
  userRole = null,
  userSections = null,
  orgFeatures = null,
  navMode = "list",
  onToggleNavMode,
  // tree mode data
  properties = [],
  apartments = [],
  garages = [],
  allAptCosts = [],
  allRentPayments = [],
  selectedApartmentId = null,
  selectedPropertyId = null,
  selectedNebenkostenKey = null,
  selectedGarageId = null,
  onSelectApartmentInTree,
  onSelectGarageInTree,
  onSelectPropertyStammdaten,
  onSelectPropertyNebenkosten,
}) {
  const { t } = useTranslation("nav");

  const ALL_NAV_ITEMS = [
    { id: "overview",    label: t("overview"),    icon: Home },
    { id: "properties",  label: t("properties"),  icon: Building },
    { id: "apartments",  label: t("apartments"),  icon: Building2 },
    { id: "tenants",     label: t("tenants"),     icon: Users },
    { id: "contractTemplates", label: t("contractTemplates"), icon: FileSignature },
    { id: "bank",        label: t("bank"),        icon: Landmark },
    { id: "abrechnung",  label: t("abrechnung"),  icon: Receipt },
    { id: "nkPayments",  label: t("nkPayments"),  icon: Banknote },
    { id: "expenses",    label: t("expenses"),    icon: Tags },
    { id: "documents",   label: t("documents"),   icon: FileText },
    { id: "inbox",       label: t("inbox"),       icon: Mail },
    { id: "analytics",   label: t("analytics"),   icon: BarChart2 },
    { id: "tax",         label: t("tax"),         icon: Calculator },
    { id: "mtd",         label: t("mtd"),         icon: Calculator },
    { id: "finances",    label: t("finances"),    icon: Wallet },
    { id: "accounting",  label: t("accounting"),  icon: BookOpen },
    { id: "weg",         label: t("weg"),         icon: Gavel },
    ...(userRole === "admin" ? [{ id: "team", label: t("team"), icon: UserCog }] : []),
    ...(userRole === "admin" ? [{ id: "audit", label: t("auditLog"), icon: History }] : []),
    ...(isSuperAdmin && !isImpersonating ? [{ id: "admin", label: "Admin", icon: Shield }] : []),
  ];

  const NAV_ITEMS = ALL_NAV_ITEMS.filter(item =>
    canOpenSection(item.id, { isSuperAdmin, isImpersonating, orgFeatures, userSections }));

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="flex items-center h-16 flex-shrink-0 px-4 bg-primary">
        <svg className="h-8 w-8 text-white" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
        <span className="ml-2 text-xl font-semibold text-white flex-1">PropManager</span>
        {onToggleNavMode && (
          <button
            title={navMode === "list" ? "Baumansicht" : "Listenansicht"}
            className="ml-1 p-1 rounded hover:bg-white/20 text-white/80 hover:text-white transition-colors"
            onClick={onToggleNavMode}
          >
            {navMode === "list"
              ? <Network className="h-4 w-4" />
              : <List className="h-4 w-4" />}
          </button>
        )}
      </div>

      {navMode === "tree" ? (
        <nav className="flex-1 px-2 py-4 overflow-y-auto">
          <TreeNav
            properties={properties}
            apartments={apartments}
            garages={garages}
            allAptCosts={allAptCosts}
            allRentPayments={allRentPayments}
            selectedApartmentId={selectedApartmentId}
            selectedPropertyId={selectedPropertyId}
            selectedNebenkostenKey={selectedNebenkostenKey}
            selectedGarageId={selectedGarageId}
            onSelectApartment={(aptId, year) => onSelectApartmentInTree?.(aptId, year)}
            onSelectGarage={onSelectGarageInTree}
            onSelectPropertyStammdaten={onSelectPropertyStammdaten}
            onSelectPropertyNebenkosten={onSelectPropertyNebenkosten}
            onSelectStammdaten={() => onSelect("properties")}
          />
        </nav>
      ) : (
        <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              variant={activeTab === id ? "default" : "ghost"}
              className="w-full justify-start"
              onClick={() => onSelect(id)}
            >
              <Icon className="mr-3 h-5 w-5" />
              {label}
            </Button>
          ))}
        </nav>
      )}

      <div className="flex-shrink-0 border-t border-gray-200 p-4">
        <Button variant="outline" className="w-full" onClick={onLogout}>
          <LogOut className="mr-3 h-5 w-5" />
          {t("logout")}
        </Button>
      </div>
    </div>
  );
}

export default function Dashboard(props) {
  const { t } = useTranslation("nav");
  const { t: td } = useTranslation("dashboard");
  const { t: tCosts } = useTranslation("costs");
  const { toast } = useToast();
  // Captured once, at mount — the snapshot we restore from, independent of
  // whatever the write effect below does afterwards.
  const [initialNav] = useState<Record<string, any>>(() => readNavState());
  const [navRestored, setNavRestored] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(() => initialNav.activeTab || props.activeTab || "overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState<any | null>(null);
  const [pendingMigration, setPendingMigration] = useState<any | null>(null);
  const [navContext, setNavContext] = useState<{ propertyId?: string; aptId?: string; nonce: number } | null>(null);
  const [autoOpenApartment, setAutoOpenApartment] = useState<{ propertyId: string; nonce: number } | null>(null);
  const [autoOpenTenant, setAutoOpenTenant] = useState<{ aptId: string; nonce: number } | null>(null);
  // Both are one-shot: PropertyDetail reads them at mount to jump to a tab
  // and pop a dialog open. Clear them right after that commit so a later,
  // unrelated visit to any property doesn't replay the same auto-open.
  useEffect(() => {
    if (autoOpenApartment) setAutoOpenApartment(null);
  }, [autoOpenApartment]);
  useEffect(() => {
    if (autoOpenTenant) setAutoOpenTenant(null);
  }, [autoOpenTenant]);
  const [returnToProperty, setReturnToProperty] = useState<any | null>(null);
  const [navMode, setNavMode] = useState<"list" | "tree">(() =>
    (localStorage.getItem("pm-nav-mode") as "list" | "tree") ?? "list"
  );
  const [propertyNebenkostenView, setPropertyNebenkostenView] = useState<{ property: any; year: number } | null>(null);
  const [tasksYear, setTasksYear] = useState(() => new Date().getFullYear() - 1);
  const [overviewMonth, setOverviewMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  // Set while the user is somewhere they opened from the overview, so that
  // going back leads there: to a section's list, or straight to one property.
  const [fromOverview, setFromOverview] = useState<"list" | "property" | null>(() => initialNav.fromOverview ?? null);
  const overviewScroll = useRef(0);
  const apartmentTabs = useRef<Record<string, string>>({});

  // Same bypass semantics as SidebarContent's featureEnabled: superadmin's
  // own dashboard sees everything (but NOT while impersonating — otherwise
  // impersonation could never show what the impersonated org actually
  // sees), null orgFeatures = visible-until-loaded.
  const controllingEnabled = (props.isSuperAdmin && !props.isImpersonating) || !Array.isArray(props.orgFeatures)
    || props.orgFeatures.includes("section-controlling");

  const handleToggleNavMode = () => {
    const next = navMode === "list" ? "tree" : "list";
    setNavMode(next);
    localStorage.setItem("pm-nav-mode", next);
  };

  const handleSelectApartmentInTree = (aptId: string, year: number) => {
    setSidebarOpen(false);
    setFromOverview(null);
    setActiveTab("apartments");
    props.onNavigateToApartment?.(aptId, "tenants");
    props.onSetApartmentYear?.(year);
  };

  const handleSelectPropertyStammdaten = (propertyId: string) => {
    const prop = (props.properties ?? []).find((p: any) => String(p.id) === propertyId);
    if (!prop) return;
    setSidebarOpen(false);
    setFromOverview(null);
    props.onClearSelectedApartment?.();
    setPropertyNebenkostenView(null);
    setSelectedProperty(prop);
    setActiveTab("properties");
    props.onChangeTab?.("properties");
  };

  const handleSelectGarageInTree = (garageId: string) => {
    const garage = (props.garages ?? []).find((g: any) => String(g.id) === garageId);
    const prop = garage
      ? (props.properties ?? []).find((p: any) => String(p.id) === String(garage["property-id"]))
      : null;
    setSidebarOpen(false);
    setFromOverview(null);
    setPropertyNebenkostenView(null);
    if (prop) {
      setReturnToProperty(prop);
      setSelectedProperty(prop);
    }
    setActiveTab("properties");
    props.onChangeTab?.("properties");
    props.onSelectGarageInline?.(garageId);
  };

  const handleSelectPropertyNebenkosten = (propertyId: string, year: number) => {
    const prop = (props.properties ?? []).find((p: any) => String(p.id) === propertyId);
    if (!prop) return;
    setSidebarOpen(false);
    setFromOverview(null);
    props.onClearSelectedApartment?.();
    setSelectedProperty(null);
    setPropertyNebenkostenView({ property: prop, year });
    setActiveTab("properties");
    props.onChangeTab?.("properties");
  };

  // When a tenant/garage detail is dismissed (ID goes null) while we have a return target, snap back.
  useEffect(() => {
    if (!returnToProperty) return;
    const tenantGone  = props.selectedTenantId  == null;
    const garageGone  = props.selectedGarageId  == null;
    const aptGone     = props.selectedApartmentId == null;
    if (tenantGone && garageGone && aptGone) {
      setSelectedProperty(returnToProperty);
      setActiveTab("properties");
      props.onChangeTab?.("properties");
      setReturnToProperty(null);
    }
  }, [props.selectedTenantId, props.selectedGarageId, props.selectedApartmentId]);

  useEffect(() => {
    if (props.onLoadData) props.onLoadData();
  }, [props.userKey]);

  // Language follows the org's market (UK -> English, DE -> German) on
  // login — the LanguageSwitcher in the top bar can still override it
  // afterwards; this only re-fires when the market itself changes.
  useEffect(() => {
    const lang = props.userMarket === "UK" ? "en" : "de";
    if (i18n.language !== lang) i18n.changeLanguage(lang);
  }, [props.userMarket]);

  useEffect(() => {
    const raw = localStorage.getItem(PENDING_MIGRATION_KEY);
    if (raw) {
      try {
        setPendingMigration(JSON.parse(raw));
      } catch {
        localStorage.removeItem(PENDING_MIGRATION_KEY);
      }
    }
  }, []);

  // Restore the tab/property/apartment/garage/tenant the user had open, once
  // the data needed to resolve it (the property list, for a "properties"
  // drill-down) has loaded. Runs once; a flag guards against re-running once
  // `props.properties` populates on a later render.
  useEffect(() => {
    if (navRestored) return;
    if (initialNav.activeTab === "properties" && initialNav.selectedPropertyId && !(props.properties?.length)) {
      return; // wait for the property list before resolving the id
    }
    setNavRestored(true);

    if (initialNav.activeTab && initialNav.activeTab !== activeTab) {
      setActiveTab(initialNav.activeTab);
    }
    if (initialNav.activeTab) {
      props.onChangeTab?.(initialNav.activeTab);
    }

    if (initialNav.activeTab === "properties" && initialNav.selectedPropertyId) {
      const prop = (props.properties ?? []).find((p: any) => String(p.id) === initialNav.selectedPropertyId);
      if (prop) {
        setSelectedProperty(prop);
        if (initialNav.selectedApartmentId) {
          props.onSelectApartmentInline?.(initialNav.selectedApartmentId, initialNav.apartmentTab ?? "tenants");
        } else if (initialNav.selectedGarageId) {
          props.onSelectGarageInline?.(initialNav.selectedGarageId);
        }
      }
    } else if (initialNav.activeTab === "apartments" && initialNav.selectedApartmentId) {
      props.onSelectApartmentInline?.(initialNav.selectedApartmentId, initialNav.apartmentTab ?? "tenants");
    } else if (initialNav.activeTab === "tenants" && initialNav.selectedTenantId) {
      props.onNavigateToTenant?.(initialNav.selectedTenantId);
    }
  }, [props.properties]);

  // Keep the persisted nav state in sync with what's actually on screen. The
  // apartment's own inner tab (`apartmentTab`) is written by ApartmentView
  // itself as the user clicks around it — here we only clear it when the
  // selected apartment changes, so a stale tab from a *different* apartment
  // never gets applied to the next one.
  useEffect(() => {
    const { selectedApartmentId: prevAptId = null, apartmentTab } = readNavState();
    if (prevAptId && apartmentTab) apartmentTabs.current[prevAptId] = apartmentTab;
    const nextAptId = props.selectedApartmentId != null ? String(props.selectedApartmentId) : null;
    writeNavState({
      activeTab,
      fromOverview,
      selectedPropertyId:  selectedProperty ? String(selectedProperty.id) : null,
      selectedApartmentId: nextAptId,
      selectedGarageId:    props.selectedGarageId != null ? String(props.selectedGarageId) : null,
      selectedTenantId:    props.selectedTenantId != null ? String(props.selectedTenantId) : null,
      ...(nextAptId !== prevAptId ? { apartmentTab: null } : {}),
    });
  }, [activeTab, fromOverview, selectedProperty, props.selectedApartmentId, props.selectedGarageId, props.selectedTenantId]);

  const idOf = (id: any): string | null => (id != null ? String(id) : null);
  const inSection = (...sections: string[]) => sections.includes(activeTab);
  const place = {
    tab:             activeTab,
    fromOverview,
    propertyId:      inSection("properties") ? idOf(selectedProperty?.id) : null,
    nebenkosten:     inSection("properties") && propertyNebenkostenView
      ? { propertyId: String(propertyNebenkostenView.property.id), year: propertyNebenkostenView.year }
      : null,
    apartmentId:     inSection("properties", "apartments") ? idOf(props.selectedApartmentId) : null,
    garageId:        inSection("properties", "apartments") ? idOf(props.selectedGarageId) : null,
    tenantId:        inSection("tenants") ? idOf(props.selectedTenantId) : null,
  };

  // Ids that no longer exist (deleted, or another user's) just lead to the list.
  const showPlace = (p: typeof place) => {
    const existing = (list: any[] | undefined, id: string | null | undefined) =>
      id ? (list ?? []).find((x: any) => String(x.id) === id) ?? null : null;
    const nkProperty = existing(props.properties, p.nebenkosten?.propertyId);
    const apartment  = existing(props.apartments, p.apartmentId);
    setSidebarOpen(false);
    setReturnToProperty(null);
    setFromOverview(p.fromOverview);
    setActiveTab(p.tab);
    props.onChangeTab?.(p.tab);
    setSelectedProperty(existing(props.properties, p.propertyId));
    setPropertyNebenkostenView(nkProperty ? { property: nkProperty, year: p.nebenkosten!.year } : null);
    props.onShowOnly?.({
      apartmentId:  apartment?.id ?? null,
      apartmentTab: apartment ? apartmentTabs.current[String(apartment.id)] ?? "tenants" : null,
      garageId:     existing(props.garages, p.garageId)?.id ?? null,
      tenantId:     existing(props.tenants, p.tenantId)?.id ?? null,
    });
  };
  useNavHistory(place, navRestored, showPlace);

  // The overview comes back scrolled to where it was left; whatever is opened
  // from it starts at the top.
  useLayoutEffect(() => {
    if (activeTab === "overview") {
      const scroll = () => window.scrollTo(0, overviewScroll.current);
      scroll();
      // Going back, the browser applies a scroll position of its own first.
      const frame = requestAnimationFrame(scroll);
      return () => cancelAnimationFrame(frame);
    }
    if (fromOverview) window.scrollTo(0, 0);
  }, [activeTab]);

  // ── Auto-sync stored cost allocations with their source attributes ────────
  // Wohnfläche, Personenzahl (incl. dated changes), and tenant periods drive
  // Verteiler/Anteil of saved apartment-cost entries. Whenever those inputs
  // change, stale entries are recomputed and persisted. Each dispatched update
  // is remembered by its target values so it fires only once; once the reload
  // returns matching data the diff is empty and the loop settles. Only what is
  // still open is remembered, so changing a value back and forth works.
  const aptCostSyncDispatched = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (props.isReadOnly || !props.onUpdateAptCosts) return;
    // Without the dated changes the person-days would be wrong.
    if (!(props.allAptCosts?.length > 0) || !props.personsChangesLoaded) return;
    const updates = computeAptCostSyncUpdates({
      properties:     props.properties ?? [],
      apartments:     props.apartments ?? [],
      tenants:        props.tenants ?? [],
      personsChanges: props.personsChanges ?? [],
      allAptCosts:    props.allAptCosts ?? [],
      allCosts:       props.allCosts ?? [],
      expenseTypes:   props.expenseTypes ?? [],
    });
    const open = updates.filter(u => !aptCostSyncDispatched.current.has(u.key));
    aptCostSyncDispatched.current = new Set(updates.map(u => u.key));
    if (open.length === 0) return;
    updateShares(open);
    const edited = open.filter(u => u.edited);
    if (edited.length > 0) {
      toast({
        title: tCosts("sharesRecalculated.title"),
        description: tCosts("sharesRecalculated.detail", { count: edited.length, years: formatYears(edited.map(u => u.year)) }),
        duration: 5000,
      });
    }
  }, [props.properties, props.apartments, props.tenants, props.personsChanges, props.personsChangesLoaded,
      props.allAptCosts, props.allCosts, props.expenseTypes, props.isReadOnly]);

  // A property cost is saved together with what its amount and key mean for the
  // apartments' stored shares, so the two can never disagree.
  const costAllocation = React.useMemo(() => costAllocationFor({
    properties:     props.properties ?? [],
    apartments:     props.apartments ?? [],
    tenants:        props.tenants ?? [],
    personsChanges: props.personsChanges ?? [],
    allAptCosts:    props.allAptCosts ?? [],
    allCosts:       props.allCosts ?? [],
    expenseTypes:   props.expenseTypes ?? [],
  }), [props.properties, props.apartments, props.tenants, props.personsChanges,
       props.allAptCosts, props.allCosts, props.expenseTypes]);

  const updateShares = (updates: AptCostUpdate[]) =>
    props.onUpdateAptCosts?.(updates.map(({ id, value, verteiler, anteil }) => ({ id, value, verteiler, anteil })));

  const addCost = (data: any) => props.onAddCost?.({ ...data, ...costAllocation.commandFields(data) });
  const recordExpense = (data: any) => props.onRecordExpense?.({
    ...data, ...costAllocation.commandFields({ ...data, line: data.expenseLine }),
  });
  const reassignBooking = (data: any) => props.onReassignBooking?.(data.to !== "expense" ? data : {
    ...data, ...costAllocation.commandFields(data, data.id),
  });
  const updateCost = (data: any) => {
    const cost = (props.allCosts ?? []).find((c: any) => c.id === data.id);
    props.onUpdateCost?.(cost ? {
      ...data,
      ...costAllocation.commandFields({
        propertyId: cost["property-id"], line: cost.line, year: Number(cost.year), value: data.value, schluessel: data.schluessel,
      }, String(cost.id)),
    } : data);
  };

  const NAV_LABELS: Record<string, string> = {
    overview:   t("overview"),
    properties: t("properties"),
    apartments: t("apartments"),
    tenants:    t("tenants"),
    bank:       t("bank"),
    abrechnung: t("abrechnung"),
    expenses:   t("expenses"),
    documents:  t("documents"),
    analytics:  t("analytics"),
    tax:        t("tax"),
    mtd:        t("mtd"),
    finances:   t("finances"),
    accounting: t("accounting"),
    team:       t("team"),
    admin:      "Admin",
  };

  const handleSelect = (id: string, context?: { propertyId?: string; aptId?: string; aptTab?: string; tenantId?: any; openPropertyDetail?: boolean; openAddApartment?: boolean; openAddTenant?: boolean }) => {
    setActiveTab(id);
    setNavContext(context ? { ...context, nonce: Date.now() } : null);
    props.onChangeTab?.(id);
    setSidebarOpen(false);
    if (id !== "properties") {
      setSelectedProperty(null);
      setPropertyNebenkostenView(null);
      props.onClearSelectedApartment?.();
    } else {
      // Always clear the nebenkosten standalone view when navigating to the properties tab
      setPropertyNebenkostenView(null);
      // Clear selected property when no sub-context (e.g. global Stammdaten click or tab click)
      // Only preserve it when the caller explicitly provides a returnTo context
      if (!context || context.propertyId != null) {
        setSelectedProperty(null);
      }
    }
    if (id === "apartments" && context?.aptId) {
      props.onNavigateToApartment?.(context.aptId, context.aptTab ?? "rent");
    }
    if (id === "tenants" && context?.tenantId != null) {
      props.onNavigateToTenant?.(context.tenantId);
    }
  };

  const handleSidebarSelect = (id: string) => {
    setFromOverview(null);
    setReturnToProperty(null);
    overviewScroll.current = 0;
    props.onShowOnly?.({});
    handleSelect(id);
  };

  const canOpen = (id: string) => canOpenSection(id, props);

  const openSectionFromOverview = (id: string, context?: Parameters<typeof handleSelect>[1]) => {
    overviewScroll.current = window.scrollY;
    props.onShowOnly?.({});
    handleSelect(id, context);
    setFromOverview("list");
  };

  const openPropertyFromOverview = (propertyId: string, detailTab?: string) => {
    overviewScroll.current = window.scrollY;
    props.onShowOnly?.({});
    if (detailTab) writeNavState({ propertyDetailTab: detailTab });
    handleSelectPropertyStammdaten(propertyId);
    setFromOverview("property");
  };

  const backToOverview = () => {
    handleSelect("overview");
    setFromOverview(null);
  };

  // Details have their own way back; the lists get one to the overview.
  const isDetailOpen =
    (activeTab === "properties" && (!!selectedProperty || !!propertyNebenkostenView)) ||
    (activeTab === "apartments" && (props.selectedApartmentId != null || props.selectedGarageId != null)) ||
    (activeTab === "tenants" && props.selectedTenantId != null);

  const handleViewApartments = (property: any) => {
    setActiveTab("apartments");
    props.onViewApartments?.(property);
  };

  const activeLabel = NAV_LABELS[activeTab] ?? "Dashboard";

  const handleMigrationConfirm = () => {
    if (pendingMigration && props.onImportDemoData) {
      props.onImportDemoData(pendingMigration);
    }
    localStorage.removeItem(PENDING_MIGRATION_KEY);
    setPendingMigration(null);
  };

  const handleMigrationSkip = () => {
    localStorage.removeItem(PENDING_MIGRATION_KEY);
    setPendingMigration(null);
  };

  const migrationCount = pendingMigration?.properties?.length ?? 0;
  const migrationPlural = migrationCount === 1 ? "y" : "ies";

  return (
    <div className="min-h-screen bg-gray-50 flex">
      <Dialog open={!!pendingMigration} onOpenChange={(open) => { if (!open) handleMigrationSkip(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Download className="h-5 w-5 text-primary" />
              {td("migrate.bannerTitle")}
            </DialogTitle>
            <DialogDescription>
              {td("migrate.bannerDesc", {
                count: migrationCount,
                plural: migrationPlural,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={handleMigrationSkip}>
              {td("migrate.skip")}
            </Button>
            <Button onClick={handleMigrationConfirm}>
              {td("migrate.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Desktop sidebar — fixed, full height. Collapses to the slide-in Sheet
          below lg so narrower windows get more room for content. */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-gray-200">
        <SidebarContent
          activeTab={activeTab}
          onSelect={handleSidebarSelect}
          onLogout={() => props.onLogout()}
          isSuperAdmin={props.isSuperAdmin}
          isImpersonating={props.isImpersonating}
          userRole={props.userRole}
          userSections={props.userSections}
          orgFeatures={props.orgFeatures}
          navMode={navMode}
          onToggleNavMode={handleToggleNavMode}
          properties={props.properties ?? []}
          apartments={props.apartments ?? []}
          allAptCosts={props.allAptCosts ?? []}
          allRentPayments={props.allRentPayments ?? []}
          selectedApartmentId={props.selectedApartmentId}
          selectedPropertyId={selectedProperty ? String(selectedProperty.id) : null}
          selectedNebenkostenKey={propertyNebenkostenView ? `${propertyNebenkostenView.property.id}-${propertyNebenkostenView.year}` : null}
          selectedGarageId={props.selectedGarageId ? String(props.selectedGarageId) : null}
          garages={props.garages ?? []}
          onSelectApartmentInTree={handleSelectApartmentInTree}
          onSelectGarageInTree={handleSelectGarageInTree}
          onSelectPropertyStammdaten={handleSelectPropertyStammdaten}
          onSelectPropertyNebenkosten={handleSelectPropertyNebenkosten}
        />
      </aside>

      {/* Mobile sidebar via Sheet */}
      <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <SheetContent side="left" className="p-0 w-64 [&>button]:text-white [&>button]:top-[22px] [&>button]:right-12">
          <SheetHeader className="sr-only">
            <SheetTitle>{t("navigation")}</SheetTitle>
          </SheetHeader>
          <SidebarContent
            activeTab={activeTab}
            onSelect={handleSidebarSelect}
            onLogout={() => props.onLogout()}
            isSuperAdmin={props.isSuperAdmin}
            isImpersonating={props.isImpersonating}
            userRole={props.userRole}
            userSections={props.userSections}
            orgFeatures={props.orgFeatures}
            navMode={navMode}
            onToggleNavMode={handleToggleNavMode}
            properties={props.properties ?? []}
            apartments={props.apartments ?? []}
            allAptCosts={props.allAptCosts ?? []}
            allRentPayments={props.allRentPayments ?? []}
            selectedApartmentId={props.selectedApartmentId}
            selectedPropertyId={selectedProperty ? String(selectedProperty.id) : null}
            selectedNebenkostenKey={propertyNebenkostenView ? `${propertyNebenkostenView.property.id}-${propertyNebenkostenView.year}` : null}
            selectedGarageId={props.selectedGarageId ? String(props.selectedGarageId) : null}
            garages={props.garages ?? []}
            onSelectApartmentInTree={handleSelectApartmentInTree}
            onSelectGarageInTree={handleSelectGarageInTree}
            onSelectPropertyStammdaten={handleSelectPropertyStammdaten}
            onSelectPropertyNebenkosten={handleSelectPropertyNebenkosten}
          />
        </SheetContent>
      </Sheet>

      {/* Main column */}
      <div className={`lg:pl-64 flex flex-col flex-1 min-w-0 transition-all duration-300 ease-in-out ${helpOpen ? "lg:pr-[420px]" : ""}`}>
        {props.isImpersonating && (
          <div className="flex items-center justify-between bg-amber-950 px-4 py-2 text-sm font-semibold text-amber-100 shrink-0">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 shrink-0" />
              <span>Viewing as <strong className="text-white">{props.impersonatedEmail}</strong></span>
            </div>
            <button
              className="rounded bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950 hover:bg-white transition-colors"
              onClick={props.onExitImpersonation}
            >
              Exit Impersonation
            </button>
          </div>
        )}
        {/* Top bar — hamburger on mobile, section title + language switcher */}
        <header className="bg-white border-b border-gray-200 h-14 flex items-center px-4 gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
            <span className="sr-only">{t("openMenu")}</span>
          </Button>
          <span className="font-semibold text-slate-700 flex-1">{activeLabel}</span>
          <Button variant="ghost" size="icon" onClick={() => props.onOpenFeedback?.()} aria-label="Feedback">
            <MessageSquare className="h-5 w-5 text-slate-600" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => setHelpOpen(true)} aria-label="Help">
            <HelpCircle className="h-5 w-5 text-slate-600" />
          </Button>
          <LanguageSwitcher />
        </header>

        <main className="flex-1 p-4 sm:p-6">
          {props.isReadOnly && !props.trialInfo && (
            <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <Lock className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-800 flex-1">{t("readOnly.banner")}</p>
              {props.onUpgrade && (
                <button
                  onClick={props.onUpgrade}
                  className="flex items-center gap-1 text-sm font-semibold text-amber-700 hover:text-amber-900 whitespace-nowrap"
                >
                  {t("readOnly.upgrade")}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          {props.trialInfo && (
            <TrialBanner
              trialInfo={props.trialInfo}
              onPause={props.onPauseTrial}
              onResume={props.onResumeTrial}
            />
          )}
          {fromOverview && activeTab !== "overview" && !isDetailOpen && (
            <Button variant="ghost" size="sm" className="mb-2 -ml-3" onClick={backToOverview}>
              <ChevronLeft className="h-4 w-4 mr-1" />
              {t("overview")}
            </Button>
          )}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {controllingEnabled && <ControllingAnnouncementBanner />}
              {/* Year navigator for Aufgaben — defaults to the previous year
                  (what's needed to generate letters), but any year can be
                  browsed independently. */}
              <div className="mx-auto flex w-fit items-center gap-6 rounded-full bg-muted px-4 py-1.5">
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground transition-colors"
                  onClick={() => setTasksYear(y => y - 1)}
                  disabled={tasksYear <= MIN_TASKS_YEAR}
                  aria-label={td("tasksYear.previous")}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="w-12 text-center text-sm font-semibold tabular-nums">{tasksYear}</span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground transition-colors"
                  onClick={() => setTasksYear(y => y + 1)}
                  disabled={tasksYear >= new Date().getFullYear()}
                  aria-label={td("tasksYear.next")}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <PendingTasksWidget
                year={tasksYear}
                properties={props.properties}
                apartments={props.apartments}
                tenants={props.tenants}
                allCosts={props.allCosts}
                allAptCosts={props.allAptCosts}
                personsChanges={props.personsChanges}
                allRentPayments={props.allRentPayments}
                garages={props.garages}
                garagePayments={props.garagePayments}
                taxConfigs={props.taxConfigs}
                loans={props.taxLoans}
                expenseTypes={props.expenseTypes}
                allMandatoryExpenseConfigs={props.allMandatoryExpenseConfigs}
                trialPaused={props.trialInfo?.status === "paused"}
                isReadOnly={props.isReadOnly}
                isSaving={props.isSaving}
                market={props.userMarket}
                onNavigate={(tab, ctx) => {
                  if (ctx?.openPropertyDetail && ctx.propertyId) {
                    openPropertyFromOverview(ctx.propertyId);
                    if (ctx.openAddApartment) {
                      setAutoOpenApartment({ propertyId: ctx.propertyId, nonce: Date.now() });
                    }
                    if (ctx.openAddTenant && ctx.aptId) {
                      setAutoOpenTenant({ aptId: ctx.aptId, nonce: Date.now() });
                    }
                    return;
                  }
                  openSectionFromOverview(tab, ctx);
                }}
                onAddProperty={props.onAddProperty}
                onEditProperty={props.onEditProperty}
                onAddRentPayment={props.onAddRentPayment}
                onAddRentPayments={props.onAddRentPayments}
                onUpdateRentPayment={props.onUpdateRentPayment}
                onDeleteRentPayment={props.onDeleteRentPayment}
                onAddGaragePayments={props.onAddGaragePayments}
                onUpdateApartment={props.onUpdateApartment}
                onAddCost={addCost}
                onUpdateCost={updateCost}
                onAddAptCost={props.onAddAptCost}
                onUpdateAptCost={props.onUpdateAptCost}
                onUpdateTenant={props.onUpdateTenant}
              />
              <DashboardSummary
                properties={props.properties}
                propertiesLoading={props.propertiesLoading}
                apartments={props.apartments}
                apartmentsLoading={props.apartmentsLoading}
                tenants={props.tenants}
                tenantsLoading={props.tenantsLoading}
                allRentPayments={props.allRentPayments}
                paymentsLoading={props.paymentsLoading}
                controllingEnabled={controllingEnabled}
                controllingOverview={props.orgControllingOverview}
                onShowControllingMonth={props.onShowOrgMonth}
                month={overviewMonth}
                onChangeMonth={setOverviewMonth}
                canOpen={canOpen}
                onOpenSection={openSectionFromOverview}
                onOpenProperty={openPropertyFromOverview}
              />
            </div>
          )}

          {activeTab === "properties" && propertyNebenkostenView && !selectedProperty && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <Button variant="ghost" size="sm" onClick={() => setPropertyNebenkostenView(null)}>
                  {"← Zurück"}
                </Button>
                <h2 className="text-xl font-bold">
                  {propertyNebenkostenView.property.name} — Nebenkosten {propertyNebenkostenView.year}
                </h2>
              </div>
              <PropertyNebenkostenPanel
                key={`${propertyNebenkostenView.property.id}-${propertyNebenkostenView.year}`}
                property={propertyNebenkostenView.property}
                expenseTypes={props.expenseTypes}
                costs={props.costs}
                costsLoading={props.costsLoading}
                costsSaving={props.costsSaving}
                costAllocation={costAllocation}
                onUpdateShares={updateShares}
                isReadOnly={props.isReadOnly}
                initialYear={propertyNebenkostenView.year}
                lockYear
                onLoadCosts={props.onLoadCosts}
                onAddCost={addCost}
                onUpdateCost={updateCost}
                onDeleteCost={props.onDeleteCost}
                mandatoryKeys={props.mandatoryExpenseKeys}
                mandatorySaving={props.mandatorySaving}
                onLoadMandatoryKeys={props.onLoadMandatoryExpenseKeys}
                onSetMandatoryKeys={props.onSetMandatoryExpenseKeys}
              />
            </div>
          )}

          {activeTab === "properties" && !propertyNebenkostenView && (
            selectedProperty && (props.selectedApartmentId != null || props.selectedGarageId != null) ? (
              props.apartmentsView
            ) : selectedProperty ? (
              <PropertyDetail
                property={selectedProperty}
                market={props.userMarket}
                apartments={props.apartments}
                tenants={props.tenants}
                expenseTypes={props.expenseTypes}
                costs={props.costs}
                costsLoading={props.costsLoading}
                costsSaving={props.costsSaving}
                costAllocation={costAllocation}
                onUpdateShares={updateShares}
                personsChanges={props.personsChanges}
                isReadOnly={props.isReadOnly}
                onLoadCosts={props.onLoadCosts}
                onAddCost={addCost}
                onUpdateCost={updateCost}
                onDeleteCost={props.onDeleteCost}
                mandatoryExpenseKeys={props.mandatoryExpenseKeys}
                mandatorySaving={props.mandatorySaving}
                onLoadMandatoryExpenseKeys={props.onLoadMandatoryExpenseKeys}
                onSetMandatoryExpenseKeys={props.onSetMandatoryExpenseKeys}
                onBack={() => {
                  if (fromOverview === "property") return backToOverview();
                  setSelectedProperty(null);
                  props.onClearSelectedApartment?.();
                }}
                onViewApartment={(aptId) => { setReturnToProperty(selectedProperty); props.onSelectApartmentInline?.(aptId, "tenants"); }}
                onViewTenant={(tenantId) => { setReturnToProperty(selectedProperty); handleSelect("tenants", { tenantId }); }}
                onAddApartment={(_pid, data) => props.onAddApartment?.(selectedProperty.id, data)}
                autoOpenAddApartment={autoOpenApartment?.propertyId === String(selectedProperty.id) ? autoOpenApartment.nonce : undefined}
                autoOpenAddTenant={autoOpenTenant}
                onAddTenant={(data) => props.onAddTenant?.(data)}
                aptsSaving={props.aptsSaving}
                tenantsSaving={props.tenantsSaving}
                garages={props.garages ?? []}
                garagesSaving={props.aptsSaving}
                onAddGarage={props.onAddGarage}
                onViewGarage={(garageId) => { setReturnToProperty(selectedProperty); props.onSelectGarageInline?.(garageId); }}
                onAssignGarageTenant={props.onAssignGarageTenant}
                tenantMieten={props.tenantMieten}
                onboardingsByApartment={props.onboardingsByApartment}
                onAssignTenant={props.onAssignApartmentTenant}
                isAssignDialogOpen={props.isAssignDialogOpen}
                onCloseAssignDialog={props.onCloseAssignDialog}
                assignDialogContent={props.assignDialogContent}
                controllingEnabled={controllingEnabled}
                initialControllingMonth={fromOverview === "property" ? overviewMonth : undefined}
                recurringExpenses={props.propertyRecurringExpenses}
                cashflowEntries={props.propertyCashflowEntries}
                monthlyOverview={props.propertyMonthlyOverview}
                controllingSaving={props.controllingSaving}
                onCreateRecurringExpense={props.onCreateRecurringExpense}
                onDeleteRecurringExpense={props.onDeleteRecurringExpense}
                onCreateCashflowEntry={props.onCreateCashflowEntry}
                onDeleteCashflowEntry={props.onDeleteCashflowEntry}
                onShowMonth={props.onShowMonth}
                allAptCosts={props.allAptCosts}
                allRentPayments={props.allRentPayments}
                nebenkostenSettlements={props.nebenkostenSettlements}
                nkOutstandings={props.nkOutstandings}
                propertySaving={props.isSaving}
                onEditProperty={props.onEditProperty}
                onAddNebenkostenSettlement={props.onAddNebenkostenSettlement}
                onDeleteNebenkostenSettlement={props.onDeleteNebenkostenSettlement}
                onMarkNkOutstanding={props.onMarkNkOutstanding}
                onUnmarkNkOutstanding={props.onUnmarkNkOutstanding}
                nkExplanationViews={props.nkExplanationViews}
                onExplanationOpened={props.onExplanationOpened}
              />
            ) : (
              <PropertyList
                properties={props.properties}
                apartments={props.apartments}
                tenants={props.tenants}
                market={props.userMarket}
                isSaving={props.isSaving}
                isReadOnly={props.isReadOnly}
                saveError={props.propSaveError}
                justSaved={props.propJustSaved}
                onAddProperty={props.onAddProperty}
                onEditProperty={props.onEditProperty}
                onDeleteProperty={props.onDeleteProperty}
                onViewApartments={handleViewApartments}
                onSelectProperty={(property) => { props.onClearSelectedApartment?.(); setSelectedProperty(property); }}
                navContext={navContext}
              />
            )
          )}

          {activeTab === "apartments" && props.apartmentsView}

          {activeTab === "tenants" && props.tenantsView}
          {activeTab === "bank" && (
            <BankStatement
              apartments={props.apartments}
              tenants={props.tenants}
              properties={props.properties}
              expenseTypes={props.expenseTypes}
              allRentPayments={props.allRentPayments}
              allCosts={props.allCosts}
              allAptCosts={props.allAptCosts}
              tenantMieten={props.tenantMieten}
              bankAccounts={props.bankAccounts}
              bankStatements={props.bankStatements}
              bankTransactions={props.bankTransactions}
              isSaving={props.rentSaving}
              isReadOnly={props.isReadOnly}
              onAssignPayment={props.onAssignPayment}
              onRecordExpense={recordExpense}
              onReassignBooking={props.onReassignBooking && reassignBooking}
              onUnassignBooking={props.onUnassignBooking}
              onRegisterStatement={props.onRegisterStatement}
              onCorrectStatement={props.onCorrectStatement}
              onDeleteStatement={props.onDeleteStatement}
              onIgnoreTransaction={props.onIgnoreTransaction}
              onSaveBankAccount={props.onSaveBankAccount}
              onUpdateBankAccount={props.onUpdateBankAccount}
              onDeleteBankAccount={props.onDeleteBankAccount}
              onFintsConnect={props.onFintsConnect}
              onFintsSubmitTan={props.onFintsSubmitTan}
              onFintsSelectAccount={props.onFintsSelectAccount}
            />
          )}
          {activeTab === "abrechnung" && (
            <NebenkostenAbrechnung
              properties={props.properties}
              apartments={props.apartments}
              tenants={props.tenants}
              costs={props.allCosts}
              aptCosts={props.aptCosts}
              rentPayments={props.rentPayments}
              expenseTypes={props.expenseTypes}
              nebenkostenSettlements={props.nebenkostenSettlements}
              costsLoading={props.costsLoading}
              aptCostsLoading={props.aptCostsLoading}
              rentLoading={props.rentLoading}
              propertySaving={props.isSaving}
              computeReadiness={props.computeReadiness}
              onLoadCosts={props.onLoadCosts}
              onLoadAptCosts={props.onLoadAptCosts}
              onLoadRentPayments={props.onLoadRentPayments}
              onEditProperty={props.onEditProperty}
              onAddNebenkostenSettlement={props.onAddNebenkostenSettlement}
              onDeleteNebenkostenSettlement={props.onDeleteNebenkostenSettlement}
              nkOutstandings={props.nkOutstandings}
              onMarkNkOutstanding={props.onMarkNkOutstanding}
              onUnmarkNkOutstanding={props.onUnmarkNkOutstanding}
              allAptCosts={props.allAptCosts}
              personsChanges={props.personsChanges}
              nkExplanationViews={props.nkExplanationViews}
              onExplanationOpened={props.onExplanationOpened}
              navContext={navContext}
            />
          )}
          {activeTab === "nkPayments" && (
            <NebenkostenZahlungen
              tenants={props.tenants}
              apartments={props.apartments}
              properties={props.properties}
              costs={props.allCosts}
              aptCosts={props.allAptCosts}
              rentPayments={props.allRentPayments}
              expenseTypes={props.expenseTypes}
              nebenkostenSettlements={props.nebenkostenSettlements}
              nkOutstandings={props.nkOutstandings}
              onAddNebenkostenSettlement={props.onAddNebenkostenSettlement}
              onDeleteNebenkostenSettlement={props.onDeleteNebenkostenSettlement}
              onUnmarkNkOutstanding={props.onUnmarkNkOutstanding}
            />
          )}
          {activeTab === "contractTemplates" && (
            <ContractTemplatesPage
              templates={props.contractTemplates}
              templatesSaving={props.contractTemplatesSaving}
              paragraphs={props.contractTemplateParagraphs}
              paragraphsSaving={props.contractTemplateParagraphsSaving}
              onAddTemplate={props.onAddContractTemplate}
              onUpdateTemplate={props.onUpdateContractTemplate}
              onDeleteTemplate={props.onDeleteContractTemplate}
              onAddParagraph={props.onAddContractTemplateParagraph}
              onUpdateParagraph={props.onUpdateContractTemplateParagraph}
              onDeleteParagraph={props.onDeleteContractTemplateParagraph}
            />
          )}
          {activeTab === "expenses" && props.expensesView}
          {activeTab === "documents" && <FileUpload />}
          {activeTab === "inbox" && props.inboxView}
          {activeTab === "analytics" && (
            <UserAnalytics
              properties={props.properties}
              apartments={props.apartments}
              tenants={props.tenants}
              allCosts={props.allCosts}
              allAptCosts={props.allAptCosts}
              allRentPayments={props.allRentPayments}
              controllingEnabled={controllingEnabled}
              controllingOverview={props.orgControllingOverview}
              onShowOrgMonth={props.onShowOrgMonth}
            />
          )}
          {activeTab === "tax" && props.taxView}
          {activeTab === "mtd" && props.mtdView}
          {activeTab === "weg" && props.wegView}
          {activeTab === "finances" && (
            <OtherFinancesView
              properties={props.properties}
              taxIncomes={props.taxIncomes}
              taxExpenses={props.taxExpenses}
              isReadOnly={props.isReadOnly}
              isSaving={props.isSaving}
              onAddTaxIncome={props.onAddTaxIncome}
              onDeleteTaxIncome={props.onDeleteTaxIncome}
              onAddTaxExpense={props.onAddTaxExpense}
              onDeleteTaxExpense={props.onDeleteTaxExpense}
            />
          )}
          {activeTab === "accounting" && (
            <Accounting
              properties={props.properties}
              apartments={props.apartments}
              garages={props.garages}
              garagePayments={props.garagePayments}
              allCosts={props.allCosts}
              allRentPayments={props.allRentPayments}
              taxConfigs={props.taxConfigs}
              taxLoans={props.taxLoans}
              taxMaintenances={props.taxMaintenances}
              nebenkostenSettlements={props.nebenkostenSettlements}
              taxIncomes={props.taxIncomes}
              taxExpenses={props.taxExpenses}
              journalEntries={props.journalEntries}
              accountingOnboarding={props.accountingOnboarding}
              openingBalances={props.openingBalances}
              accountingOnboardingLoaded={props.accountingOnboardingLoaded}
              isReadOnly={props.isReadOnly}
              isSaving={props.journalSaving}
              onAddJournalEntry={props.onAddJournalEntry}
              onStornoJournalEntry={props.onStornoJournalEntry}
              onCompleteAccountingOnboarding={props.onCompleteAccountingOnboarding}
            />
          )}
          {activeTab === "team" && props.userRole === "admin" && props.teamView}
          {activeTab === "audit" && props.userRole === "admin" && props.auditLogView}
          {activeTab === "admin" && props.isSuperAdmin && props.adminPanel}
        </main>
      </div>
      <HelpPanel open={helpOpen} onClose={() => setHelpOpen(false)} isSuperAdmin={props.isSuperAdmin} section={activeTab} />
      <FeedbackDialog
        open={!!props.feedbackDialogOpen}
        section={activeTab}
        sectionLabel={activeLabel}
        isSaving={props.feedbackSaving}
        saveError={props.feedbackSaveError}
        onClose={() => props.onCloseFeedback?.()}
        onSubmit={(data) => props.onSubmitFeedback?.(data)}
      />
    </div>
  );
}
