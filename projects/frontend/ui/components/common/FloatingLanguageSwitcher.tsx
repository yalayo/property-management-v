import React from "react";
import { useTranslation } from "react-i18next";
import i18n from "../../lib/i18n";

const LANGUAGES = [
  { code: "en", label: "EN" },
  { code: "de", label: "DE" },
] as const;

export default function FloatingLanguageSwitcher() {
  const { i18n: i18nInstance } = useTranslation();
  const current = i18nInstance.language;

  const changeLanguage = (lang: string) => {
    i18n.changeLanguage(lang);
    localStorage.setItem("i18n-locale", lang);
  };

  return (
    <div className="fixed top-5 right-4 sm:right-6 z-50 flex items-center gap-0.5 rounded-full bg-white/95 backdrop-blur shadow-lg ring-1 ring-slate-200 px-1.5 py-1">
      {LANGUAGES.map(({ code, label }) => (
        <button
          key={code}
          onClick={() => changeLanguage(code)}
          className={
            "px-2.5 py-1 text-xs font-semibold rounded-full transition-colors " +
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
