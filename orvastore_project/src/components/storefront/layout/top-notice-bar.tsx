"use client";

import * as React from "react";

import { Banknote, ShieldCheck, Truck } from "lucide-react";

import {
  resolveStorefrontLocale,
  STOREFRONT_DICTIONARY,
  type StorefrontLanguageMode,
  type StorefrontLocale,
} from "@/lib/i18n/storefront-dictionary";

export function TopNoticeBar({
  language = "ar",
  languageMode = "fixed",
  customTextAr,
  visible = true,
}: {
  language?: StorefrontLocale;
  languageMode?: StorefrontLanguageMode;
  customTextAr?: string;
  visible?: boolean;
}) {
  const [activeLocale, setActiveLocale] = React.useState<StorefrontLocale>(language);

  React.useEffect(() => {
    setActiveLocale(
      resolveStorefrontLocale(
        language,
        languageMode,
        typeof navigator !== "undefined" ? navigator.language : undefined,
      ),
    );
  }, [language, languageMode]);

  if (!visible) return null;

  const t = STOREFRONT_DICTIONARY[activeLocale] || STOREFRONT_DICTIONARY.ar;
  const primaryText = customTextAr?.trim() ? customTextAr.trim() : t.topNoticeMain;

  return (
    <div className="bg-slate-950 text-slate-100 border-b border-slate-800 text-xs sm:text-sm py-2 px-4 select-none">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 mx-auto sm:mx-0 font-medium">
          <Truck className="size-4 text-amber-400 shrink-0 animate-pulse" />
          <span>{primaryText}</span>
          <span className="hidden md:inline-block text-slate-400">•</span>
          <span className="hidden md:inline-block text-amber-400 font-semibold">{t.topNoticeAllWilayas}</span>
        </div>

        <div className="hidden lg:flex items-center gap-4 text-slate-300 text-xs">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-emerald-400" />
            <span>{t.topNoticeInspectFirst}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Banknote className="size-3.5 text-amber-400" />
            <span>{t.topNoticeZeroAdvance}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
