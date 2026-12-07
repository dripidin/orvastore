"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Flame, LayoutGrid, Package, Wrench } from "lucide-react";
import { formatDzd, type NavProduct } from "@/lib/catalog/types";
import {
  resolveStorefrontLocale,
  STOREFRONT_DICTIONARY,
  type StorefrontLanguageMode,
  type StorefrontLocale,
} from "@/lib/i18n/storefront-dictionary";
import { OFFICIAL_STORE_LOGO_URL, normalizeStoreLogoUrl } from "@/lib/settings/settings-store";
import { PhoneBadge } from "./phone-badge";

const NAV_ICONS = [Package, Flame, Wrench];

export function StorefrontHeader({
  products = [],
  logoUrl: initialLogoUrl,
  brandName: initialBrandName = "ORVA Store",
  language: initialLanguage = "ar",
  languageMode: initialLanguageMode = "fixed",
}: {
  products?: NavProduct[];
  logoUrl?: string;
  brandName?: string;
  language?: StorefrontLocale;
  languageMode?: StorefrontLanguageMode;
}) {
  const [logoUrl, setLogoUrl] = useState<string>(() => normalizeStoreLogoUrl(initialLogoUrl));
  const [brandName, setBrandName] = useState(initialBrandName);
  const [activeLocale, setActiveLocale] = useState<StorefrontLocale>(initialLanguage);

  useEffect(() => {
    setActiveLocale(
      resolveStorefrontLocale(
        initialLanguage,
        initialLanguageMode,
        typeof navigator !== "undefined" ? navigator.language : undefined,
      ),
    );
  }, [initialLanguage, initialLanguageMode]);

  useEffect(() => {
    let active = true;
    fetch("/api/store-branding")
      .then((response) => response.json())
      .then(
        (data: {
          logoUrl?: string;
          brandName?: string;
          language?: StorefrontLocale;
          languageMode?: StorefrontLanguageMode;
        }) => {
          if (!active) return;
          if (data.logoUrl) setLogoUrl(normalizeStoreLogoUrl(data.logoUrl));
          if (data.brandName) setBrandName(data.brandName);
          if (data.language) {
            setActiveLocale(
              resolveStorefrontLocale(
                data.language,
                data.languageMode || initialLanguageMode,
                typeof navigator !== "undefined" ? navigator.language : undefined,
              ),
            );
          }
        },
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialLanguageMode]);

  const t = STOREFRONT_DICTIONARY[activeLocale] || STOREFRONT_DICTIONARY.ar;

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-slate-200/90 shadow-2xs">
      <div className="max-w-7xl mx-auto px-2.5 sm:px-6 h-14 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
        <Link href="/" className="flex min-w-0 items-center gap-1.5 sm:gap-3 group focus:outline-hidden">
          <div className="size-8 sm:size-12 rounded-full flex items-center justify-center overflow-hidden shrink-0 drop-shadow-sm group-hover:scale-105 transition-transform">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoUrl || OFFICIAL_STORE_LOGO_URL}
              alt={`${brandName} Logo`}
              width={48}
              height={48}
              className="size-full object-contain"
            />
          </div>
          <div className="flex min-w-0 flex-col">
            <div className="flex items-baseline gap-1 leading-none">
              <span className="font-black text-base sm:text-2xl text-slate-900 tracking-tight">{brandName}</span>
            </div>
            <span className="truncate max-w-[132px] sm:max-w-none text-[9px] sm:text-[11px] font-bold text-slate-500 mt-0.5 tracking-normal sm:tracking-wider uppercase">
              {t.headerSlogan}
            </span>
          </div>
        </Link>

        <nav
          aria-label={t.headerNavAria}
          className="hidden lg:flex items-center gap-1 bg-slate-100/80 p-1.5 rounded-full border border-slate-200 text-xs font-bold text-slate-700"
        >
          {products.slice(0, 2).map((p, i) => {
            const Icon = NAV_ICONS[i % NAV_ICONS.length];
            return (
              <Link
                key={p.id}
                href={p.route}
                className="px-3.5 py-1.5 rounded-full hover:bg-white hover:text-amber-600 hover:shadow-2xs transition flex items-center gap-1.5 max-w-56"
              >
                <Icon className="size-3.5 shrink-0 text-amber-600" />
                <span className="truncate">{p.title}</span>
                <span className="shrink-0 font-mono text-slate-500">({formatDzd(p.priceDzd)})</span>
              </Link>
            );
          })}
          <Link
            href="/shop/"
            className="px-3.5 py-1.5 rounded-full bg-slate-900 text-white hover:bg-amber-500 hover:text-slate-950 transition flex items-center gap-1.5"
          >
            <LayoutGrid className="size-3.5" />
            <span>{t.headerAllProducts}</span>
          </Link>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <Link
            href="/shop/"
            className="lg:hidden inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1.5 text-[11px] sm:text-xs font-bold text-white whitespace-nowrap"
          >
            <LayoutGrid className="size-3 sm:size-3.5 shrink-0" />
            <span>{t.headerMobileProducts}</span>
          </Link>
          <PhoneBadge phone="0798282495" compactOnMobile />
        </div>
      </div>
    </header>
  );
}
