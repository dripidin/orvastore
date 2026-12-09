import Link from "next/link";

import { ArrowLeft, CheckCircle2, PackageCheck, ShieldCheck, Sparkles, Truck } from "lucide-react";

import type { StoreAccentPreset, StorefrontSpreeThemeConfig } from "@/lib/settings/storefront-theme";

export interface StoreAccentClasses {
  primaryBtn: string;
  secondaryBtn: string;
  badgeSoft: string;
  borderAccent: string;
  ringAccent: string;
  softSurface: string;
  textAccent: string;
  submitGradient: string;
}

const ACCENT_PALETTE_MAP: Record<StoreAccentPreset, StoreAccentClasses> = {
  amber: {
    primaryBtn: "bg-amber-500 text-slate-950 hover:bg-amber-600 focus-visible:outline-amber-600",
    secondaryBtn: "border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
    badgeSoft: "border-amber-200 bg-amber-50 text-amber-900",
    borderAccent: "border-amber-500",
    ringAccent: "ring-amber-500/20",
    softSurface: "bg-amber-50/75",
    textAccent: "text-amber-700",
    submitGradient:
      "bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 hover:from-amber-600 hover:to-amber-800 text-slate-950 shadow-amber-600/30",
  },
  obsidian: {
    primaryBtn: "bg-slate-950 text-white hover:bg-slate-800 focus-visible:outline-slate-900",
    secondaryBtn: "border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
    badgeSoft: "border-slate-300 bg-slate-100 text-slate-900",
    borderAccent: "border-slate-900",
    ringAccent: "ring-slate-900/15",
    softSurface: "bg-slate-100/80",
    textAccent: "text-slate-900",
    submitGradient: "bg-slate-950 hover:bg-slate-800 text-white shadow-slate-900/25",
  },
  emerald: {
    primaryBtn: "bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:outline-emerald-700",
    secondaryBtn: "border-emerald-200 bg-white text-emerald-950 hover:bg-emerald-50/60",
    badgeSoft: "border-emerald-200 bg-emerald-50 text-emerald-900",
    borderAccent: "border-emerald-600",
    ringAccent: "ring-emerald-600/20",
    softSurface: "bg-emerald-50/75",
    textAccent: "text-emerald-700",
    submitGradient:
      "bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white shadow-emerald-600/25",
  },
  royal: {
    primaryBtn: "bg-blue-600 text-white hover:bg-blue-700 focus-visible:outline-blue-700",
    secondaryBtn: "border-blue-200 bg-white text-slate-900 hover:bg-blue-50/60",
    badgeSoft: "border-blue-200 bg-blue-50 text-blue-900",
    borderAccent: "border-blue-600",
    ringAccent: "ring-blue-600/20",
    softSurface: "bg-blue-50/75",
    textAccent: "text-blue-700",
    submitGradient:
      "bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white shadow-blue-600/25",
  },
};

export function resolveAccentPalette(accent: StoreAccentPreset = "amber"): StoreAccentClasses {
  return ACCENT_PALETTE_MAP[accent] ?? ACCENT_PALETTE_MAP.amber;
}

interface SpreeHeroSectionProps {
  spreeTheme: StorefrontSpreeThemeConfig;
  brandName: string;
  bestSellerRoute?: string;
  totalProducts: number;
}

/**
 * Editorial storefront hero adapted cleanly for ORVA's Storefront Spree template:
 * clean typography hierarchy, value trust strip, configurable copy & accent controls.
 */
export function SpreeHeroSection({
  spreeTheme,
  brandName,
  bestSellerRoute = "/shop/",
  totalProducts,
}: SpreeHeroSectionProps) {
  const accent = resolveAccentPalette(spreeTheme.accentPreset);

  return (
    <section aria-labelledby="spree-hero-heading" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-10" dir="rtl">
      <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10 lg:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              "radial-gradient(circle at 12% 18%, rgba(15, 23, 42, 0.04) 0, transparent 42%), radial-gradient(circle at 88% 82%, rgba(245, 158, 11, 0.08) 0, transparent 44%)",
          }}
        />

        <div className="relative grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-bold ${accent.badgeSoft}`}
            >
              <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{spreeTheme.heroBadgeAr}</span>
            </div>

            <h1
              id="spree-hero-heading"
              className="font-black text-3xl text-slate-950 leading-[1.2] tracking-tight sm:text-5xl"
            >
              {spreeTheme.heroHeadingAr}
            </h1>

            <p className="max-w-2xl text-sm text-slate-600 leading-relaxed sm:text-base">
              {spreeTheme.heroSubheadingAr}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/shop/"
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3.5 font-extrabold text-sm shadow-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 sm:text-base ${accent.primaryBtn}`}
              >
                <span>{spreeTheme.heroPrimaryCtaAr}</span>
                <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
              </Link>

              <Link
                href={bestSellerRoute}
                className={`inline-flex items-center justify-center gap-2 rounded-xl border px-5 py-3.5 font-bold text-sm transition sm:text-base ${accent.secondaryBtn}`}
              >
                <span>{spreeTheme.heroSecondaryCtaAr}</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <div className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white border border-slate-200 text-emerald-600">
                  <ShieldCheck className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-sm text-slate-900">المعاينة والفحص قبل الدفع</div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    تأكد من جودة المنتج ومطابقته يداً بيد قبل تسليم المبلغ في {brandName}.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white border border-slate-200 text-amber-600">
                  <Truck className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-sm text-slate-900">تغطية كاملة لـ 69 ولاية</div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    شحن مباشر لباب المنزل أو مكتب الاستلام مع عروض توصيل مجاني لمنتجات مختارة.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 sm:col-span-2 lg:col-span-1">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white border border-slate-200 text-slate-900">
                  <PackageCheck className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-sm text-slate-900">كتالوج جاهز للشحن الفوري</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      {totalProducts} منتج
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">طلب سريع خلال ثوانٍ بدون بطاقة بنكية أو دفع مسبق.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
