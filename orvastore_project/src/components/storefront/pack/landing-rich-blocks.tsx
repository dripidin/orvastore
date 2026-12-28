"use client";

import type { CSSProperties } from "react";

import Image from "next/image";

import {
  CheckCircle2,
  ChevronDown,
  Clock,
  HelpCircle,
  ShieldCheck,
  Sparkles,
  Star,
  Verified,
  XCircle,
  Zap,
} from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import { PackFaq } from "@/components/storefront/pack/pack-faq";
import { ReviewsSlider } from "@/components/storefront/pack/ReviewsSlider";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import type { LandingRichBlock, ProductFaqItem, ProductReviewItem } from "@/lib/repository/layout-types";
import { type LiquidLiteContext, renderLiquidLite } from "@/lib/templates/liquid-lite";

function paint(mono: boolean, classic: string, gray: string) {
  return mono ? gray : classic;
}

function renderComparisonBlock(block: LandingRichBlock, ctx: LiquidLiteContext, mono: boolean) {
  const beforePts =
    block.beforePoints && block.beforePoints.length > 0 ? block.beforePoints : ["جودة غير مستقرة", "بدون معاينة مسبقة"];
  const afterPts =
    block.afterPoints && block.afterPoints.length > 0 ? block.afterPoints : ["جودة مجرّبة ومضمونة", "معاينة قبل الدفع"];
  return (
    <article
      key={block.id}
      className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7"
    >
      <div className="mb-4 space-y-1.5 text-center">
        {block.badgeAr && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 font-bold text-[11px] ${paint(
              mono,
              "bg-amber-100 text-amber-900",
              "bg-neutral-100 text-neutral-900",
            )}`}
          >
            <Sparkles className="size-3" aria-hidden="true" />
            {renderLiquidLite(block.badgeAr, ctx)}
          </span>
        )}
        <h3 className="font-black text-lg text-slate-950 sm:text-2xl">{renderLiquidLite(block.titleAr, ctx)}</h3>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div
          className={`space-y-2.5 rounded-2xl border p-4 ${paint(mono, "border-rose-200/80 bg-rose-50/40", "border-neutral-200 bg-neutral-50")}`}
        >
          <div className={`font-black text-sm ${paint(mono, "text-rose-800", "text-neutral-800")}`}>
            {renderLiquidLite(block.beforeLabelAr ?? "قبل / البدائل التقليدية", ctx)}
          </div>
          <ul className="space-y-2 text-xs text-slate-700 sm:text-sm">
            {beforePts.map((pt, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <XCircle
                  className={`mt-0.5 size-4 shrink-0 ${paint(mono, "text-rose-500", "text-neutral-500")}`}
                  aria-hidden="true"
                />
                <span>{renderLiquidLite(pt, ctx)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div
          className={`space-y-2.5 rounded-2xl border p-4 ${paint(mono, "border-emerald-200 bg-emerald-50/50", "border-neutral-200 bg-neutral-50")}`}
        >
          <div className={`font-black text-sm ${paint(mono, "text-emerald-900", "text-neutral-900")}`}>
            {renderLiquidLite(block.afterLabelAr ?? "بعد / اختيار {{ product.title }}", ctx)}
          </div>
          <ul className="space-y-2 text-xs text-slate-800 sm:text-sm">
            {afterPts.map((pt, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <CheckCircle2
                  className={`mt-0.5 size-4 shrink-0 ${paint(mono, "text-emerald-600", "text-neutral-700")}`}
                  aria-hidden="true"
                />
                <span className="font-medium">{renderLiquidLite(pt, ctx)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
}

function renderChecklistBlock(block: LandingRichBlock, ctx: LiquidLiteContext, isTrust: boolean, mono: boolean) {
  const items = block.items ?? [];
  return (
    <article
      key={block.id}
      className={
        isTrust
          ? paint(
              mono,
              "overflow-hidden rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-white p-5 shadow-xs sm:p-7",
              "overflow-hidden rounded-3xl border border-neutral-200 bg-gradient-to-br from-neutral-50 via-white to-white p-5 shadow-xs sm:p-7",
            )
          : "overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7"
      }
    >
      <div className="space-y-3">
        {block.badgeAr && (
          <span
            className={
              isTrust
                ? paint(
                    mono,
                    "inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-0.5 font-bold text-[11px] text-emerald-900",
                    "inline-flex items-center gap-1 rounded-full bg-neutral-100 px-3 py-0.5 font-bold text-[11px] text-neutral-900",
                  )
                : "inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-0.5 font-bold text-[11px] text-slate-800"
            }
          >
            {isTrust ? (
              <ShieldCheck className="size-3" aria-hidden="true" />
            ) : (
              <Zap className={`size-3 ${paint(mono, "text-amber-700", "text-neutral-700")}`} aria-hidden="true" />
            )}
            {renderLiquidLite(block.badgeAr, ctx)}
          </span>
        )}
        <h3 className="font-black text-lg text-slate-950 sm:text-2xl">{renderLiquidLite(block.titleAr, ctx)}</h3>
        {block.bodyAr && (
          <p className="whitespace-pre-line text-xs text-slate-600 leading-relaxed sm:text-sm">
            {renderLiquidLite(block.bodyAr, ctx)}
          </p>
        )}
        {items.length > 0 && (
          <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3">
            {items.map((item, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2.5 rounded-2xl border border-slate-200/80 bg-white/90 p-3.5 text-xs text-slate-800 shadow-2xs sm:text-sm"
              >
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full font-mono font-black text-xs ${paint(
                    mono,
                    "bg-amber-500/15 text-amber-800",
                    "bg-neutral-200 text-neutral-800",
                  )}`}
                >
                  {idx + 1}
                </span>
                <span className="leading-relaxed">{renderLiquidLite(item, ctx)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

export function PromoBlocksSection({
  blocks,
  countdownTextAr,
  liquidContext = {},
  isSpreeVisual = false,
  blockStyles,
}: {
  blocks?: LandingRichBlock[];
  countdownTextAr?: string;
  liquidContext?: LiquidLiteContext;
  isSpreeVisual?: boolean;
  blockStyles?: Record<string, CSSProperties>;
}) {
  const mono = useOrderFormStyle() === "monochrome";
  const hasBlocks = Array.isArray(blocks) && blocks.length > 0;
  const renderedCountdown = renderLiquidLite(countdownTextAr, liquidContext);
  const hasCountdown = renderedCountdown.length > 0;
  if (!hasBlocks && !hasCountdown) return null;

  return (
    <section aria-label="العروض والمميزات الترويجية" className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6" dir="rtl">
      {hasCountdown && (
        <div
          className={
            isSpreeVisual
              ? paint(
                  mono,
                  "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-gradient-to-l from-sky-50 via-white to-white px-5 py-3.5 text-slate-900 shadow-2xs",
                  "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-gradient-to-l from-neutral-50 via-white to-white px-5 py-3.5 text-slate-900 shadow-2xs",
                )
              : paint(
                  mono,
                  "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-gradient-to-l from-amber-50 via-amber-100/70 to-white px-5 py-3.5 text-slate-900 shadow-2xs",
                  "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-300 bg-gradient-to-l from-neutral-50 via-neutral-100 to-white px-5 py-3.5 text-slate-900 shadow-2xs",
                )
          }
        >
          <div className="flex items-center gap-2.5 text-xs font-extrabold sm:text-sm">
            <Clock
              className={
                isSpreeVisual
                  ? paint(mono, "size-4 shrink-0 text-sky-700", "size-4 shrink-0 text-neutral-700")
                  : paint(mono, "size-4 shrink-0 text-amber-700", "size-4 shrink-0 text-neutral-800")
              }
              aria-hidden="true"
            />
            <span>{renderedCountdown}</span>
          </div>
          <a
            href="#order-form-container"
            className={
              isSpreeVisual
                ? "inline-flex items-center gap-1 rounded-xl bg-neutral-900 px-3.5 py-1.5 font-black text-xs text-white transition hover:bg-neutral-800"
                : paint(
                    mono,
                    "inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3.5 py-1.5 font-black text-xs text-slate-950 transition hover:bg-amber-600",
                    "inline-flex items-center gap-1 rounded-xl bg-neutral-900 px-3.5 py-1.5 font-black text-xs text-white transition hover:bg-neutral-800",
                  )
            }
          >
            استفد من العرض الآن
          </a>
        </div>
      )}

      {hasBlocks && (
        <div className="grid grid-cols-1 gap-4">
          {blocks.map((block) => {
            let blockNode: React.ReactNode = null;
            if (block.type === "before_after" || block.type === "comparison_table") {
              blockNode = renderComparisonBlock(block, liquidContext, mono);
            } else if (block.type === "how_it_works" || block.type === "trust_guarantee") {
              blockNode = renderChecklistBlock(block, liquidContext, block.type === "trust_guarantee", mono);
            } else if (block.type === "text") {
              blockNode = (
                <article key={block.id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
                  <div className="space-y-2">
                    {block.titleAr && (
                      <h3 className="font-black text-lg text-slate-950 sm:text-2xl">
                        {renderLiquidLite(block.titleAr, liquidContext)}
                      </h3>
                    )}
                    {block.bodyAr && (
                      <p className="whitespace-pre-line text-xs leading-relaxed text-slate-700 sm:text-sm">
                        {renderLiquidLite(block.bodyAr, liquidContext)}
                      </p>
                    )}
                  </div>
                </article>
              );
            } else {
              const isHeroOrScarcity = block.type === "hero_offer" || block.type === "stock_scarcity";
              const articleClass = isHeroOrScarcity
                ? paint(
                    mono,
                    "overflow-hidden rounded-3xl border border-amber-200 bg-gradient-to-br from-amber-50/70 via-white to-white p-5 shadow-xs sm:p-7",
                    "overflow-hidden rounded-3xl border border-neutral-200 bg-gradient-to-br from-neutral-50 via-white to-white p-5 shadow-xs sm:p-7",
                  )
                : "overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7";
              blockNode = (
                <article key={block.id} className={articleClass}>
                  <div className="grid grid-cols-1 items-center gap-5 md:grid-cols-12">
                    <div className={block.imageUrl ? "space-y-2.5 md:col-span-7" : "space-y-2.5 md:col-span-12"}>
                      {block.badgeAr && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 font-bold text-[11px] ${paint(
                            mono,
                            "bg-amber-100 text-amber-900",
                            "bg-neutral-100 text-neutral-900",
                          )}`}
                        >
                          <Sparkles className="size-3" aria-hidden="true" />
                          {renderLiquidLite(block.badgeAr, liquidContext)}
                        </span>
                      )}
                      <h3 className="font-black text-lg text-slate-950 sm:text-2xl">
                        {renderLiquidLite(block.titleAr, liquidContext)}
                      </h3>
                      {block.bodyAr && (
                        <p className="whitespace-pre-line text-xs text-slate-600 leading-relaxed sm:text-sm">
                          {renderLiquidLite(block.bodyAr, liquidContext)}
                        </p>
                      )}
                      {block.ctaLabelAr && (
                        <div className="pt-1">
                          <a
                            href="#order-form-container"
                            className={paint(
                              mono,
                              "inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 font-black text-xs text-slate-950 transition hover:bg-amber-600",
                              "inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 font-black text-xs text-white transition hover:bg-neutral-800",
                            )}
                          >
                            {renderLiquidLite(block.ctaLabelAr, liquidContext)}
                          </a>
                        </div>
                      )}
                    </div>

                    {block.imageUrl && (
                      <div className="md:col-span-5">
                        <div
                          className={
                            block.type === "studio_showcase"
                              ? "aspect-4/3 w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
                              : "aspect-4/3 w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-50"
                          }
                        >
                          <Image
                            src={block.imageUrl}
                            alt={renderLiquidLite(block.titleAr, liquidContext)}
                            width={640}
                            height={480}
                            sizes="(max-width: 768px) 100vw, 640px"
                            unoptimized={shouldUseUnoptimizedImage(block.imageUrl)}
                            className={
                              block.type === "studio_showcase"
                                ? "h-full w-full object-contain"
                                : "h-full w-full object-cover"
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            }

            const customStyle = blockStyles?.[block.id];
            if (customStyle && Object.keys(customStyle).length > 0) {
              return (
                <div key={block.id} style={customStyle}>
                  {blockNode}
                </div>
              );
            }
            return blockNode;
          })}
        </div>
      )}
    </section>
  );
}

export function ProductReviewsSection({ reviews }: { reviews?: ProductReviewItem[] }) {
  const mono = useOrderFormStyle() === "monochrome";
  if (!reviews || reviews.length === 0) return <ReviewsSlider />;

  return (
    <section aria-labelledby="product-reviews-heading" className="mx-auto max-w-7xl px-4 sm:px-6" dir="rtl">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="product-reviews-heading" className="font-black text-lg text-slate-950 sm:text-2xl">
              تجارب وآراء زبائننا الحقيقية
            </h2>
            <p className="text-xs text-slate-500">انطباعات العملاء بعد استلام الطرد ومعاينة المنتج</p>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 font-bold text-xs ${paint(
              mono,
              "border-amber-200 bg-amber-50 text-amber-900",
              "border-neutral-200 bg-neutral-100 text-neutral-900",
            )}`}
          >
            <Star
              className={`size-3.5 ${paint(mono, "fill-amber-500 text-amber-500", "fill-neutral-700 text-neutral-700")}`}
              aria-hidden="true"
            />
            تقييم موثوق
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {reviews.map((review) => {
            const starCount = Math.max(1, Math.min(5, Math.round(review.rating)));
            return (
              <div
                key={review.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      role="img"
                      className={`flex items-center gap-0.5 ${paint(mono, "text-amber-500", "text-neutral-700")}`}
                      aria-label={`تقييم ${starCount} من 5`}
                    >
                      {Array.from({ length: starCount }).map((_, idx) => (
                        <Star
                          key={idx}
                          className={`size-3.5 ${paint(mono, "fill-amber-500", "fill-neutral-700")}`}
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                    {review.verified !== false && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold text-[10px] ${paint(
                          mono,
                          "bg-emerald-100 text-emerald-800",
                          "bg-neutral-100 text-neutral-800",
                        )}`}
                      >
                        <Verified className="size-3" aria-hidden="true" />
                        شراء موثق
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed sm:text-sm">{review.comment}</p>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200/70 pt-2 text-[11px]">
                  <span className="font-extrabold text-slate-900">{review.author}</span>
                  {review.wilaya && <span className="text-slate-500">{review.wilaya}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function ProductFaqSection({
  customFaqs,
  headingAr,
  align,
  itemStyles,
}: {
  customFaqs?: ProductFaqItem[];
  headingAr?: string;
  align?: "right" | "center" | "left" | null;
  itemStyles?: Record<string, CSSProperties>;
}) {
  const mono = useOrderFormStyle() === "monochrome";
  if (!customFaqs || customFaqs.length === 0) {
    return <PackFaq headingAr={headingAr} align={align} />;
  }

  return (
    <section aria-labelledby="custom-product-faq-heading" className="mx-auto max-w-4xl px-4 sm:px-6" dir="rtl">
      <div className="space-y-5 rounded-3xl border-2 border-slate-200 bg-white p-6 shadow-xs sm:p-9">
        <div className={align ? "space-y-1.5" : "space-y-1.5 text-center"}>
          <h2 id="custom-product-faq-heading" className="font-black text-xl text-slate-900 sm:text-2xl">
            {headingAr?.trim() || "كل ما يهمك قبل تأكيد الطلب"}
          </h2>
        </div>

        <div className={align ? "divide-y divide-slate-100" : "divide-y divide-slate-100 text-start"}>
          {customFaqs.map((faq, idx) => (
            <details key={faq.id || idx} className="group pt-4 pb-2" open={idx === 0} style={itemStyles?.[faq.id]}>
              <summary
                className={`flex cursor-pointer list-none items-center justify-between gap-2 font-bold text-slate-900 text-sm sm:text-base ${paint(
                  mono,
                  "hover:text-amber-700",
                  "hover:text-neutral-900",
                )}`}
              >
                <span>{faq.question}</span>
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full bg-slate-100 ${paint(
                    mono,
                    "group-open:bg-amber-100",
                    "group-open:bg-neutral-200",
                  )}`}
                >
                  <ChevronDown
                    className={`size-4 text-slate-600 transition-transform group-open:rotate-180 ${paint(
                      mono,
                      "group-open:text-amber-700",
                      "group-open:text-neutral-900",
                    )}`}
                    aria-hidden="true"
                  />
                </span>
              </summary>
              <p className="mt-2.5 ps-1 text-xs text-slate-600 leading-relaxed sm:text-sm">{faq.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
