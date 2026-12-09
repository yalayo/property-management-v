import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { X, Search, HelpCircle } from "lucide-react";
import { Input } from "../ui/input";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../ui/accordion";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../ui/sheet";
import { HELP_TOPICS } from "../../lib/helpContent";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Shows the admin-only topic (Super-Admin-Bereich) when true. */
  isSuperAdmin?: boolean;
};

function HelpTopicList({ query, isSuperAdmin, lang }: { query: string; isSuperAdmin?: boolean; lang: string }) {
  const { t } = useTranslation("help");
  const topics = useMemo(() => {
    const visible = HELP_TOPICS.filter(topic => !topic.adminOnly || isSuperAdmin);
    const q = query.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter(topic => {
      const title = (lang === "de" ? topic.title.de : topic.title.en).toLowerCase();
      const body = (lang === "de" ? topic.body.de : topic.body.en).toLowerCase();
      return title.includes(q) || body.includes(q);
    });
  }, [query, isSuperAdmin, lang]);

  if (topics.length === 0) {
    return <p className="text-sm text-muted-foreground py-6 text-center">{t("noResults")}</p>;
  }

  return (
    <Accordion type="single" collapsible className="w-full">
      {topics.map(topic => (
        <AccordionItem key={topic.id} value={topic.id}>
          <AccordionTrigger className="text-sm text-left">
            {lang === "de" ? topic.title.de : topic.title.en}
          </AccordionTrigger>
          <AccordionContent className="text-muted-foreground whitespace-pre-line">
            {lang === "de" ? topic.body.de : topic.body.en}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

export default function HelpPanel({ open, onClose, isSuperAdmin }: Props) {
  const { t, i18n } = useTranslation("help");
  const [query, setQuery] = useState("");
  const lang = i18n.language === "de" ? "de" : "en";

  const content = (
    <>
      <div className="flex items-center gap-2 mb-3">
        <Search className="h-4 w-4 text-muted-foreground shrink-0" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("searchPlaceholder")}
          className="h-9"
        />
      </div>
      <div className="flex-1 overflow-y-auto pr-1">
        <HelpTopicList query={query} isSuperAdmin={isSuperAdmin} lang={lang} />
      </div>
    </>
  );

  return (
    <>
      {/* Mobile / narrow: full overlay (reuses the same pattern as the nav drawer) */}
      <div className="lg:hidden">
        <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
          <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4" />{t("title")}
              </SheetTitle>
            </SheetHeader>
            <div className="flex-1 flex flex-col min-h-0 mt-2">{content}</div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Desktop: docked side panel — the host page's own layout makes room
          for it via padding (see dashboard.tsx / home.tsx), it is NOT an
          overlay here. */}
      <aside
        className={`hidden lg:flex lg:flex-col fixed inset-y-0 right-0 z-40 w-[420px] border-l border-gray-200 bg-white shadow-xl
          transition-transform duration-300 ease-in-out
          ${open ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-4 h-14 border-b border-gray-200 shrink-0">
          <span className="font-semibold text-slate-800 flex items-center gap-2">
            <HelpCircle className="h-4 w-4" />{t("title")}
          </span>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 transition-colors" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 flex flex-col min-h-0 p-4">{content}</div>
      </aside>
    </>
  );
}
