import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, MessageCircleQuestion } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../ui/accordion";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { cn } from "../../lib/utils";
import { buildNkExplanation } from "../../lib/nebenkostenExplain";
import type { ComparisonRow, ExplainedLine, ExplanationInput, NkExplanation } from "../../lib/nebenkostenExplain";

const fmt = (v: number, digits = 2) =>
  v.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const eur     = (v: number) => `€\u00a0${fmt(v)}`;
const units   = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 2 });
const percent = (v: number) => `${units(v)} %`;

function useExplain() {
  const { t, i18n } = useTranslation("abrechnung");
  return { t: (key: string, opts?: any): string => t(`explain.${key}`, opts) as unknown as string, i18n };
}

// ── Landlord side: button, last opening, checks ─────────────────────────────

type Props = Omit<ExplanationInput, "allAptCosts"> & {
  allAptCosts?: any[];
  views?: any[];
  onOpened?: (data: { apartmentId: string; tenantId: string; year: number }) => void;
};

export default function NebenkostenErklaerung({ views = [], onOpened, allAptCosts, ...input }: Props) {
  const { t, i18n } = useExplain();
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
            {t("lastViewed", {
              date: new Date(Number(last["viewed-at"])).toLocaleString(i18n.language === "de" ? "de-DE" : "en-GB", { dateStyle: "medium", timeStyle: "short" }),
              email: last["account-email"] ?? "—",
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
          <ExplanationView model={model} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Tenant side: renders the anonymised model and nothing else ──────────────

function ExplanationView({ model }: { model: NkExplanation }) {
  const { t, i18n } = useExplain();
  const { year, days, yearDays, result, settled } = model;
  const priorTotal = model.prior.reduce((s, p) => s + p.amount, 0);
  const outcome = result > 0.005 ? "owe" : result < -0.005 ? "credit" : "even";
  const monthName = (m: number) =>
    new Date(year, m - 1).toLocaleString(i18n.language === "de" ? "de-DE" : "en-GB", { month: "long" });

  return (
    <div className="min-w-0 space-y-8 text-base leading-relaxed">
      <DialogHeader>
        <DialogTitle className="pr-6 text-2xl leading-tight">{t("title", { year })}</DialogTitle>
        <DialogDescription className="text-base">
          {[model.tenantName, model.apartmentCode, model.propertyName].filter(Boolean).join(" · ")}
        </DialogDescription>
      </DialogHeader>

      <section className="space-y-2 rounded-lg bg-muted p-5">
        {model.provisional && <p className="font-medium text-amber-700">{t("provisional")}</p>}
        <p>{t("summary.share", { share: eur(model.totalShare), paid: eur(model.prepaymentTotal) })}</p>
        {priorTotal > 0.005 && <p>{t("summary.prior", { amount: eur(priorTotal) })}</p>}
        <p className="text-xl font-semibold">{t(`summary.${outcome}`, { amount: eur(Math.abs(result)) })}</p>
        {settled > 0.005 && outcome === "owe" && (
          <p>{t("summary.settled", { amount: eur(settled), open: eur(Math.max(0, result - settled)) })}</p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-lg font-semibold">{t("how.title")}</h3>
        <ol className="list-decimal space-y-1 pl-6">
          <li>{t("how.costs")}</li>
          <li>{t("how.split")}</li>
          <li>{t("how.prepaid")}</li>
        </ol>
        <p>{days >= yearDays ? t("how.fullYear", { year }) : t("how.partYear", { days, yearDays, year })}</p>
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
          {model.prepayments.map(p => (
            <Row key={p.month} label={monthName(p.month)} value={p.recorded ? eur(p.amount) : t("paid.notRecorded")} />
          ))}
        </div>
        <Row label={t("paid.sum")} value={eur(model.prepaymentTotal)} strong />
      </section>

      <section>
        <h3 className="text-lg font-semibold">{t("result.title")}</h3>
        <Row label={t("lines.sum")} value={eur(model.totalShare)} />
        <Row label={t("paid.sum")} value={`− ${eur(model.prepaymentTotal)}`} />
        {model.prior.map(p => (
          <Row key={p.year} label={t("result.prior", { year: p.year })} value={`+ ${eur(p.amount)}`} />
        ))}
        <Row label={t(`result.${outcome}`)} value={eur(Math.abs(result))} strong />
      </section>

      <section>
        <h3 className="text-lg font-semibold">{t("glossary.title")}</h3>
        <dl className="mt-2 space-y-2">
          {["gesamtkosten", "schluessel", "verteiler", "anteil", "vorauszahlung", "nachzahlung"].map(k => (
            <div key={k}>
              <dt className="font-medium">{t(`glossary.${k}.term`)}</dt>
              <dd className="text-muted-foreground">{t(`glossary.${k}.text`)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">{t("rounding")}</p>
      </section>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex break-inside-avoid justify-between gap-4 border-b py-1.5", strong && "border-b-0 font-semibold")}>
      <span>{label}</span>
      <span className="whitespace-nowrap tabular-nums">{value}</span>
    </div>
  );
}

function LineDetails({ line, model }: { line: ExplainedLine; model: NkExplanation }) {
  const { t, i18n } = useExplain();
  const { basis, total } = line;
  const { days, yearDays, year } = model;

  const steps: string[] = [];
  if (line.percent != null && total != null) {
    const splitKey = basis === "persons" && !line.personDays ? "headcount" : basis;
    steps.push(t(`steps.${splitKey}`, {
      building: units(line.buildingUnits ?? 0), own: units(line.ownUnits ?? 0),
      percent: percent(line.percent), schluessel: line.schluessel, yearDays,
    }));
    steps.push(t(basis === "special" ? "steps.amount" : "steps.amountKeyed", {
      percent: percent(line.percent), total: eur(total), amount: eur(line.fullYearAmount ?? 0),
      building: units(line.buildingUnits ?? 0), own: units(line.ownUnits ?? 0),
    }));
    if (line.personDays && !line.prorated && days < yearDays) steps.push(t("steps.daysIncluded"));
  } else if (basis === "fixed") {
    steps.push(t("steps.fixed", { amount: eur(line.fullYearAmount ?? 0) }));
  } else if (basis === "consumption") {
    steps.push(t("steps.measured", { share: eur(line.share) }));
  }
  if (line.prorated) {
    steps.push(t("steps.days", { days, yearDays, amount: eur(line.fullYearAmount ?? 0), share: eur(line.share) }));
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        {i18n.exists(`abrechnung:explain.what.${line.key}`) && <p>{t(`what.${line.key}`)}</p>}
        {total != null && <p>{t("origin.total", { total: eur(total) })}</p>}
        {line.receipt && <p>{t("origin.receipt", { receipt: line.receipt })}</p>}
        {line.costYear != null && line.costYear !== year && (
          <p>{t("origin.carriedOver", { year, costYear: line.costYear })}</p>
        )}
      </div>
      <p>{t(`why.${basis}`, { schluessel: line.schluessel })}</p>
      {steps.length > 0 && (
        <div className="rounded-lg bg-muted p-4">
          <p className="font-medium">{t("steps.title")}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-6">
            {steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
          <p className="mt-2 font-semibold">{t("steps.result", { share: eur(line.share) })}</p>
        </div>
      )}
      {line.comparison && total != null && (
        <Comparison comparison={line.comparison} total={total} prorated={line.prorated} showUnits={basis === "area"} />
      )}
    </div>
  );
}

function Comparison({ comparison, total, prorated, showUnits }: {
  comparison: NonNullable<ExplainedLine["comparison"]>; total: number; prorated: boolean; showUnits: boolean;
}) {
  const { t } = useExplain();
  const { rows, combined, unassigned } = comparison;
  const label = (r: ComparisonRow) =>
    r.kind === "own" ? t("compare.own")
      : r.kind === "others" ? t("compare.others")
      : r.label ?? t("compare.apartment", { position: r.position });

  return (
    <div className="space-y-2">
      <p className="font-medium">{t("compare.title")}</p>
      {combined && <p className="text-sm text-muted-foreground">{t("compare.privacy")}</p>}
      <ul className="space-y-2.5">
        {rows.map((r, i) => (
          <li key={i}>
            <div className={cn("flex justify-between gap-4", r.kind === "own" && "font-semibold")}>
              <span className="min-w-0 break-words">
                {label(r)}
                {showUnits && r.units != null && <span className="font-normal text-muted-foreground"> · {units(r.units)} m²</span>}
              </span>
              <span className="whitespace-nowrap tabular-nums">{percent(r.percent)} · {eur(r.amount)}</span>
            </div>
            <div className="mt-1 h-2.5 rounded bg-muted" aria-hidden="true">
              <div
                className={cn("h-full rounded-r", r.kind === "own" ? "bg-blue-600" : "bg-zinc-400")}
                style={{ width: `${Math.min(100, Math.max(0, r.percent))}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      {unassigned > 1 && (
        <div>
          <Row label={t("compare.unassigned")} value={`${percent(unassigned / total * 100)} · ${eur(unassigned)}`} />
          <p className="text-sm text-muted-foreground">{t("compare.unassignedHint")}</p>
        </div>
      )}
      {unassigned < -1 && <p className="text-sm text-amber-700">{t("compare.tooMuch", { amount: eur(-unassigned) })}</p>}
      <Row label={t("compare.total")} value={eur(total)} strong />
      {prorated && <p className="text-sm text-muted-foreground">{t("compare.fullYear")}</p>}
    </div>
  );
}
