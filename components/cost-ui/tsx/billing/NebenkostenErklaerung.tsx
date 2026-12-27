import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, FileDown, MessageCircleQuestion } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../ui/accordion";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { cn } from "../../lib/utils";
import { buildNkExplanation } from "../../lib/nebenkostenExplain";
import type { ExplainedLine, ExplanationInput, NkExplanation } from "../../lib/nebenkostenExplain";
import {
  comparisonLabel, eur, glossary, howTexts, originTexts, periodText, prepaymentRows, resultRows,
  shareAndAmount, stepTexts, subtitle, summaryTexts, withLineNames,
} from "../../lib/nebenkostenExplainText";
import type { LabelledValue, Lang, Texts } from "../../lib/nebenkostenExplainText";
import { generateExplanationPdf } from "./explanationPdf";
import { downloadPdf } from "./pdfGenerator";

function textsIn(i18n: any, lang: Lang): Texts {
  const t = i18n.getFixedT(lang, "abrechnung");
  return {
    t: (key, opts) => t(`explain.${key}`, opts),
    has: key => i18n.exists(`abrechnung:explain.${key}`, { lng: lang }),
    locale: lang === "de" ? "de-DE" : "en-GB",
  };
}

function useTexts(): Texts {
  const { i18n } = useTranslation("abrechnung");
  return textsIn(i18n, i18n.language === "de" ? "de" : "en");
}

// ── Landlord side: button, last opening, checks ─────────────────────────────

type Props = Omit<ExplanationInput, "allAptCosts"> & {
  allAptCosts?: any[];
  expenseTypes?: any[];
  views?: any[];
  onOpened?: (data: { apartmentId: string; tenantId: string; year: number }) => void;
};

export default function NebenkostenErklaerung({ views = [], onOpened, allAptCosts, expenseTypes = [], ...input }: Props) {
  const { t, locale } = useTexts();
  const [open, setOpen] = useState(false);
  const { tenant, apartment, year } = input;
  const { model, checks } = buildNkExplanation({
    ...input,
    allAptCosts: allAptCosts && allAptCosts.length > 0 ? allAptCosts : input.aptCosts,
  });

  const last = views
    .filter((v: any) => String(v["tenant-id"]) === String(tenant.id)
      && String(v["apartment-id"]) === String(apartment.id) && Number(v.year) === year)
    .sort((a: any, b: any) => Number(b["viewed-at"]) - Number(a["viewed-at"]))[0];

  const handleOpen = () => {
    setOpen(true);
    onOpened?.({ apartmentId: String(apartment.id), tenantId: String(tenant.id), year });
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" variant="outline" className="h-7 gap-1.5" disabled={model.lines.length === 0} onClick={handleOpen}>
          <MessageCircleQuestion className="h-3.5 w-3.5" />
          {t("button")}
        </Button>
        {last && (
          <span className="text-xs text-muted-foreground">
            {t(last["account-name"] ? "lastViewedBy" : "lastViewed", {
              date: new Date(Number(last["viewed-at"])).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
              name: last["account-name"],
            })}
          </span>
        )}
      </div>
      {/* Hidden while the dialog is open: the tenant may be looking at the screen. */}
      {!open && checks.length > 0 && (
        <details className="text-xs text-amber-700">
          <summary className="cursor-pointer">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            {t("checks.title", { count: checks.length })}
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-6">
            {checks.map((c, i) => (
              <li key={i}>
                {t(`checks.${c.type}`, {
                  line: c.line,
                  codes: "codes" in c ? c.codes.join(", ") : "",
                  amount: "amount" in c ? eur(c.amount) : "",
                  schluessel: "schluessel" in c ? c.schluessel : "",
                })}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
          <ExplanationView model={model} expenseTypes={expenseTypes} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Tenant side: renders the anonymised model and nothing else ──────────────

function ExplanationView({ model, expenseTypes }: { model: NkExplanation; expenseTypes: any[] }) {
  const { i18n } = useTranslation("abrechnung");
  const texts = useTexts();
  const { t } = texts;
  const [pdfState, setPdfState] = useState<"idle" | "saving" | "failed">("idle");
  const summary = summaryTexts(model, texts);

  // The statement is German, so its explanation is too unless the tenant asks for English.
  const savePdf = async (lang: Lang) => {
    setPdfState("saving");
    try {
      const pdfTexts = textsIn(i18n, lang);
      const bytes = await generateExplanationPdf(withLineNames(model, expenseTypes, lang), pdfTexts);
      const name  = [pdfTexts.t("pdf.fileName"), model.apartmentCode, model.tenantName, model.year].join("_");
      downloadPdf(bytes, `${name.replace(/[\s\\/:*?"<>|]+/g, "_")}.pdf`);
      setPdfState("idle");
    } catch (e) {
      console.error("Explanation PDF:", e);
      setPdfState("failed");
    }
  };

  return (
    <div className="min-w-0 space-y-8 text-base leading-relaxed">
      <DialogHeader>
        <DialogTitle className="pr-6 text-2xl leading-tight">{t("title", { year: model.year })}</DialogTitle>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <DialogDescription className="text-base">{subtitle(model)}</DialogDescription>
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="outline" className="gap-1.5" disabled={pdfState === "saving"} onClick={() => savePdf("de")}>
              <FileDown className="h-4 w-4" />
              {t(pdfState === "saving" ? "pdf.saving" : "pdf.save")}
            </Button>
            <Button size="sm" variant="ghost" disabled={pdfState === "saving"} onClick={() => savePdf("en")}>
              {t("pdf.saveEnglish")}
            </Button>
          </div>
        </div>
        {pdfState === "failed" && <p role="alert" className="text-sm text-destructive">{t("pdf.failed")}</p>}
      </DialogHeader>

      <section className="space-y-2 rounded-lg bg-muted p-5">
        {model.provisional && <p className="font-medium text-amber-700">{t("provisional")}</p>}
        {summary.before.map(s => <p key={s}>{s}</p>)}
        <p className="text-xl font-semibold">{summary.headline}</p>
        {summary.after.map(s => <p key={s}>{s}</p>)}
      </section>

      <section className="space-y-2">
        <h3 className="text-lg font-semibold">{t("how.title")}</h3>
        <ol className="list-decimal space-y-1 pl-6">
          {howTexts(texts).map(s => <li key={s}>{s}</li>)}
        </ol>
        <p>{periodText(model, texts)}</p>
        {t("how.numbers") && <p className="text-sm text-muted-foreground">{t("how.numbers")}</p>}
      </section>

      <section>
        <h3 className="text-lg font-semibold">{t("lines.title")}</h3>
        <p className="text-muted-foreground">{t("lines.hint")}</p>
        <Accordion type="multiple" className="mt-2">
          {model.lines.map(line => (
            <AccordionItem key={line.key} value={line.key}>
              <AccordionTrigger className="gap-3 text-left text-base">
                <span className="min-w-0 flex-1">
                  {line.name}
                  <span className="block text-sm font-normal text-muted-foreground">
                    {t(`short.${line.basis}`, { schluessel: line.schluessel })}
                  </span>
                </span>
                <span className="tabular-nums">{line.basis === "missing" ? "—" : eur(line.share)}</span>
              </AccordionTrigger>
              <AccordionContent className="text-base">
                <LineDetails line={line} model={model} />
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        <Row label={t("lines.sum")} value={eur(model.totalShare)} strong />
      </section>

      <section>
        <h3 className="text-lg font-semibold">{t("paid.title")}</h3>
        <p className="text-muted-foreground">{t("paid.hint")}</p>
        <div className="mt-2 sm:columns-2 sm:gap-10">
          {prepaymentRows(model, texts).map(r => <Row key={r.label} {...r} />)}
        </div>
        <Row label={t("paid.sum")} value={eur(model.prepaymentTotal)} strong />
      </section>

      <section>
        <h3 className="text-lg font-semibold">{t("result.title")}</h3>
        {resultRows(model, texts).map(r => <Row key={r.label} {...r} />)}
      </section>

      <section>
        <h3 className="text-lg font-semibold">{t("glossary.title")}</h3>
        <dl className="mt-2 space-y-2">
          {glossary(texts).map(({ term, text }) => (
            <div key={term}>
              <dt className="font-medium">{term}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">{t("rounding")}</p>
      </section>
    </div>
  );
}

function Row({ label, value, strong }: LabelledValue) {
  return (
    <div className={cn("flex break-inside-avoid justify-between gap-4 border-b py-1.5", strong && "border-b-0 font-semibold")}>
      <span>{label}</span>
      <span className="whitespace-nowrap tabular-nums">{value}</span>
    </div>
  );
}

function LineDetails({ line, model }: { line: ExplainedLine; model: NkExplanation }) {
  const texts = useTexts();
  const { t } = texts;
  const steps = stepTexts(line, model, texts);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        {originTexts(line, model.year, texts).map(s => <p key={s}>{s}</p>)}
      </div>
      <p>{t(`why.${line.basis}`, { schluessel: line.schluessel })}</p>
      {steps.length > 0 && (
        <div className="rounded-lg bg-muted p-4">
          <p className="font-medium">{t("steps.title")}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-6">
            {steps.map(s => <li key={s}>{s}</li>)}
          </ol>
          <p className="mt-2 font-semibold">{t("steps.result", { share: eur(line.share) })}</p>
        </div>
      )}
      {line.comparison && line.total != null && (
        <Comparison line={line} comparison={line.comparison} total={line.total} />
      )}
    </div>
  );
}

function Comparison({ line, comparison, total }: {
  line: ExplainedLine; comparison: NonNullable<ExplainedLine["comparison"]>; total: number;
}) {
  const texts = useTexts();
  const { t } = texts;
  const { rows, combined, unassigned } = comparison;

  return (
    <div className="space-y-2">
      <p className="font-medium">{t("compare.title")}</p>
      {combined && <p className="text-sm text-muted-foreground">{t("compare.privacy")}</p>}
      <ul className="space-y-2.5">
        {rows.map((r, i) => {
          const { name, detail } = comparisonLabel(r, line.basis, texts);
          return (
            <li key={i}>
              <div className={cn("flex justify-between gap-4", r.kind === "own" && "font-semibold")}>
                <span className="min-w-0 break-words">
                  {name}
                  <span className="font-normal text-muted-foreground">{detail}</span>
                </span>
                <span className="whitespace-nowrap tabular-nums">{shareAndAmount(r.percent, r.amount)}</span>
              </div>
              <div className="mt-1 h-2.5 rounded bg-muted" aria-hidden="true">
                <div
                  className={cn("h-full rounded-r", r.kind === "own" ? "bg-blue-600" : "bg-zinc-400")}
                  style={{ width: `${Math.min(100, Math.max(0, r.percent))}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {unassigned > 1 && (
        <div>
          <Row label={t("compare.unassigned")} value={shareAndAmount(unassigned / total * 100, unassigned)} />
          <p className="text-sm text-muted-foreground">{t("compare.unassignedHint")}</p>
        </div>
      )}
      {unassigned < -1 && <p className="text-sm text-amber-700">{t("compare.tooMuch", { amount: eur(-unassigned) })}</p>}
      <Row label={t("compare.total")} value={eur(total)} strong />
      {line.prorated && <p className="text-sm text-muted-foreground">{t("compare.fullYear")}</p>}
    </div>
  );
}
