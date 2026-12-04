import React from "react";
import { useTranslation } from "react-i18next";
import i18n from "../../lib/i18n";

const LANGUAGES = [
  { code: "en", label: "EN" },
  { code: "de", label: "DE" },
] as const;

// A plain pill — the caller (e.g. the fixed top-right cluster in home.tsx)
// owns the floating/positioning so it can sit flush alongside other controls.
export default function FloatingLanguageSwitcher() {
  const { i18n: i18nInstance } = useTranslation();
  const current = i18nInstance.language;

  const changeLanguage = (lang: string) => {
    i18n.changeLanguage(lang);
    localStorage.setItem("i18n-locale", lang);
  };

  return (
    <div className="flex items-center gap-1 rounded-full bg-white/95 backdrop-blur shadow-lg ring-1 ring-slate-200 px-2 py-1.5">
      {LANGUAGES.map(({ code, label }) => (
        <button
          key={code}
          onClick={() => changeLanguage(code)}
          className={
            "px-3 py-1.5 text-xs font-semibold rounded-full transition-colors " +
            (current === code
              ? "bg-primary text-white"
              : "text-slate-500 hover:text-slate-800")
          }
        >
          {label}
        </button>
      ))}
    </div>
  );
}
