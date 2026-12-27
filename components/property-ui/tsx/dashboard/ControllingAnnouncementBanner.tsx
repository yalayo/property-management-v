import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sparkles, X } from "lucide-react";

const DISMISSED_KEY = "pm-controlling-announcement-dismissed";

export default function ControllingAnnouncementBanner() {
  const { t } = useTranslation("controlling");
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY) === "true";
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, "true");
    } catch {
      // ignore
    }
  };

  return (
    <div className="mb-6 flex items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3">
      <Sparkles className="h-4 w-4 text-indigo-600 flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-indigo-900">{t("announcement.title")}</p>
        <p className="text-sm text-indigo-800 mt-0.5">{t("announcement.body")}</p>
      </div>
      <button
        onClick={dismiss}
        className="text-indigo-400 hover:text-indigo-700 transition-colors flex-shrink-0"
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
