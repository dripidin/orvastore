"use client";

import Image from "next/image";
import Link from "next/link";

import { ArrowLeft, CheckCircle2, Sparkles } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import type { StorefrontPack } from "@/data/storefront-packs";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";

export interface PackCrossSellProps {
  /** Landing data of the page being viewed (supplies heading / CTA copy). */
  currentPack: StorefrontPack;
  /** Product to recommend, taken from the live catalog. */
  targetPack: StorefrontPack | null;
  className?: string;
}

export function PackCrossSell({ currentPack, targetPack, className = "" }: PackCrossSellProps) {
  const monochrome = useOrderFormStyle() === "monochrome";
  if (!targetPack) return null;

  return (
    <section
      id="related-pack-section"
      aria-labelledby="related-pack-heading"
      className={`py-12 bg-slate-100/70 border-t border-slate-200 ${className}`}
      dir="rtl"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div
          className={`relative overflow-hidden rounded-3xl border-2 bg-white p-6 shadow-xl sm:p-10 ${
            monochrome ? "border-neutral-300" : "border-amber-500/80"
          }`}
        >
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Target Pack Image */}
            <div className="lg:col-span-5 relative aspect-4/3 rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center p-4">
              <Image
                src={targetPack.heroImage}
                alt={targetPack.nameAr}
                fill
                sizes="(max-width: 768px) 100vw, 400px"
                unoptimized={shouldUseUnoptimizedImage(targetPack.heroImage)}
                className="object-contain p-2 transition-transform duration-300 hover:scale-105 motion-reduce:transform-none"
              />
              {targetPack.badgeAr?.trim() ? (
                <span
                  className={`absolute top-3 start-3 rounded-full px-3 py-1 text-xs font-bold text-white shadow-xs ${
                    monochrome ? "bg-neutral-800" : "bg-amber-700"
                  }`}
                >
                  {targetPack.badgeAr}
                </span>
              ) : null}
            </div>

            {/* Target Pack Details & CTA */}
            <div className="min-w-0 lg:col-span-7 space-y-5 text-start">
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                  monochrome
                    ? "border-neutral-300 bg-neutral-100 text-neutral-900"
                    : "border-amber-300 bg-amber-100 text-amber-900"
                }`}
              >
                <Sparkles className={`size-3.5 ${monochrome ? "text-neutral-800" : "text-amber-700"}`} />
                <span>ننصحك أيضاً بالاطلاع على هذا العرض</span>
              </div>

              <h2 id="related-pack-heading" className="text-2xl sm:text-3xl font-black text-slate-900">
                {currentPack.crossSellHeading}
              </h2>

              <p className="text-sm text-slate-600 leading-relaxed">{currentPack.crossSellSubtitle}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-semibold text-slate-700">
                {targetPack.highlightsAr.slice(0, 4).map((highlight, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <CheckCircle2
                      className={`size-4 shrink-0 ${monochrome ? "text-neutral-700" : "text-emerald-600"}`}
                    />
                    <span className="truncate">{highlight}</span>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  {targetPack.originalPriceDzd > targetPack.priceDzd && (
                    <div className="text-xs text-slate-500 line-through">
                      {targetPack.originalPriceDzd.toLocaleString("fr-DZ")} د.ج
                    </div>
                  )}
                  <div className="text-2xl sm:text-3xl font-black text-slate-900">
                    {targetPack.priceDzd.toLocaleString("fr-DZ")} د.ج
                  </div>
                  {targetPack.originalPriceDzd > targetPack.priceDzd && targetPack.savingsDzd > 0 && (
                    <div className="text-xs font-bold text-red-700">
                      توفير {targetPack.savingsDzd.toLocaleString("fr-DZ")} د.ج
                    </div>
                  )}
                </div>

                <Link
                  href={targetPack.route}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm sm:text-base py-3.5 px-6 rounded-2xl shadow-md transition active:scale-95"
                >
                  <span>{currentPack.crossSellCtaText}</span>
                  <ArrowLeft className="size-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
