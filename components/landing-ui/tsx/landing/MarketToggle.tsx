import React from "react";
import { useTranslation } from "react-i18next";

type Props = {
  market: "DE" | "UK";
  onChange?: (market: "DE" | "UK") => void;
  className?: string;
};

/** DE/UK segmented switch — drives hero copy and which survey question set
 *  loads (see components/survey-ui's market sub/events). Kept visually small
 *  and unobtrusive since it's a secondary control, not the primary CTA. */
export default function MarketToggle({ market, onChange, className = "" }: Props) {
  const { t } = useTranslation("landing");

  const option = (value: "DE" | "UK", label: string) => (
    <button
      type="button"
      onClick={() => onChange?.(value)}
      aria-pressed={market === value}
      className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors ${
        market === value
          ? "bg-white text-slate-900 shadow-sm"
          : "text-white/70 hover:text-white"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <span className="text-xs font-medium text-white/60 hidden sm:inline">
        {t("hero.marketToggle.label")}
      </span>
      <div className="inline-flex items-center gap-0.5 rounded-full bg-white/10 p-0.5 ring-1 ring-white/15">
        {option("DE", t("hero.marketToggle.de"))}
        {option("UK", t("hero.marketToggle.uk"))}
      </div>
    </div>
  );
}
