"use client";

import Image from "next/image";
import Link from "next/link";

import { CheckCircle2, Phone, ShieldCheck, ShoppingBag, Star, Truck } from "lucide-react";

import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import { resolveNodeAlignment, resolveRtlFlexJustify, type SectionNode, type Settings } from "@/lib/page-builder";
import { cn } from "@/lib/utils";

export interface StorefrontCatalogPreviewItem {
  id: string;
  title: string;
  slug: string;
  route: string;
  heroImage: string;
  priceDzd: number;
  originalPriceDzd: number | null;
  categoryId?: string | null;
}

const TESTIMONIAL_SAMPLES = [
  {
    id: "rev_dz_1",
    author: "أمين ب.",
    wilaya: "الجزائر العاصمة",
    text: "جودة ممتازة وتوصيل سريع في الموعد، والموزع سمح لي بمعاينة الطرد قبل الدفع.",
  },
  {
    id: "rev_dz_2",
    author: "سفيان م.",
    wilaya: "وهران",
    text: "نفس المواصفات المذكورة تماماً، خدمة زبائن محترمة وسهولة في الطلب.",
  },
  {
    id: "rev_dz_3",
    author: "ياسين ك.",
    wilaya: "سطيف",
    text: "تعامل راقٍ وتغليف محكم، وصلت الطلبية في أقل من 48 ساعة.",
  },
] as const;

const FEATURE_COLUMN_SAMPLES = [
  { id: "fc_1", title: "جودة أصلية مضمونة", desc: "فحص دقيق لكل منتج قبل الشحن لضمان أفضل أداء.", icon: "shield" },
  { id: "fc_2", title: "المعاينة قبل الدفع", desc: "افتح الطرد وتأكد من طلبك يداً بيد مع الموزع.", icon: "check" },
  { id: "fc_3", title: "توصيل سريع 69 ولاية", desc: "شحن موثوق نحو المنزل أو مكتب التوصيل.", icon: "truck" },
] as const;

function renderLinkOrAnchor(
  href: string,
  className: string,
  style: React.CSSProperties | undefined,
  children: React.ReactNode,
) {
  const cleanHref = href.trim() || "#";
  if (cleanHref.startsWith("#")) {
    return (
      <a href={cleanHref} className={className} style={style}>
        {children}
      </a>
    );
  }
  return (
    <Link href={cleanHref} className={className} style={style}>
      {children}
    </Link>
  );
}

/**
 * Storefront runtime renderer for Shopify/Gutenberg Section Library sections added via Designer v2.
 */
export function StorefrontCmsSection({
  section,
  effective,
  catalogProducts,
}: {
  section: SectionNode;
  effective: Settings;
  catalogProducts: readonly StorefrontCatalogPreviewItem[];
}) {
  const formatPrice = (value: number) => `${new Intl.NumberFormat("fr-DZ").format(value)} د.ج`;
  const align = resolveNodeAlignment(effective);
  const flexJustify = resolveRtlFlexJustify(align);

  switch (section.type) {
    case "header_nav": {
      const brandName = String(effective.brandName ?? "ORVA STORE");
      const supportPhone = String(effective.supportPhone ?? "0798282495");
      const ctaLabel = String(effective.ctaLabel ?? "تسوّق الآن");
      const ctaLink = String(effective.ctaLink ?? "/shop");
      const sticky = effective.sticky === true;

      return (
        <header
          className={cn(
            "mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 sm:px-6",
            sticky && "sticky top-2 z-30 backdrop-blur-md",
          )}
          style={{
            backgroundColor: "var(--theme-color-surface, #ffffff)",
            borderColor: "var(--theme-color-border, #e2e8f0)",
            borderRadius: "var(--theme-radius-lg, 16px)",
          }}
        >
          <span
            className="font-black text-base tracking-wide sm:text-lg"
            style={{ color: "var(--theme-color-primary, #d97706)", fontFamily: "var(--theme-font-heading, inherit)" }}
          >
            {brandName}
          </span>
          <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
            {supportPhone.trim() && (
              <span className="inline-flex items-center gap-1.5 font-medium opacity-80">
                <Phone className="size-3.5" style={{ color: "var(--theme-color-primary, #d97706)" }} />
                <span dir="ltr">{supportPhone}</span>
              </span>
            )}
            {ctaLabel.trim() &&
              renderLinkOrAnchor(
                ctaLink,
                "inline-flex items-center justify-center px-3.5 py-1.5 font-bold text-xs transition hover:opacity-90",
                {
                  backgroundColor: "var(--theme-color-primary, #d97706)",
                  color: "var(--theme-color-primary-foreground, #ffffff)",
                  borderRadius: "var(--theme-button-radius, 12px)",
                },
                ctaLabel,
              )}
          </div>
        </header>
      );
    }

    case "hero_banner": {
      const heading = String(effective.heading ?? "أفضل تجربة تسوّق في الجزائر");
      const subheading = String(effective.subheading ?? "");
      const imageUrl = typeof effective.imageUrl === "string" ? effective.imageUrl.trim() : "";
      const ctaLabel = typeof effective.ctaLabel === "string" ? effective.ctaLabel.trim() : "";
      const ctaLink =
        typeof effective.ctaLink === "string" && effective.ctaLink.trim() ? effective.ctaLink : "#order-form-container";

      return (
        <div
          className="mx-auto max-w-7xl overflow-hidden rounded-3xl border px-6 py-8 sm:px-10 sm:py-12"
          style={{
            backgroundColor: "var(--theme-color-surface, #fffbeb)",
            borderColor: "var(--theme-color-border, #e2e8f0)",
            borderRadius: "var(--theme-radius-lg, 20px)",
            textAlign: align ?? "center",
          }}
        >
          <div className="mx-auto max-w-3xl space-y-4">
            <h2
              className="font-black text-2xl leading-tight sm:text-3xl lg:text-4xl"
              style={{ fontFamily: "var(--theme-font-heading, inherit)" }}
            >
              {heading}
            </h2>
            {subheading && <p className="text-sm leading-relaxed opacity-85 sm:text-base">{subheading}</p>}
            {imageUrl && (
              <div className="relative mx-auto mt-4 aspect-video max-w-xl overflow-hidden rounded-2xl border">
                <Image
                  src={imageUrl}
                  alt={heading}
                  fill
                  sizes="(max-width: 768px) 100vw, 640px"
                  unoptimized={shouldUseUnoptimizedImage(imageUrl)}
                  className="object-cover"
                />
              </div>
            )}
            {ctaLabel && (
              <div className="pt-2">
                {renderLinkOrAnchor(
                  ctaLink,
                  "inline-flex items-center justify-center px-6 py-3 font-black text-sm shadow-sm transition hover:opacity-90",
                  {
                    backgroundColor: "var(--theme-color-primary, #d97706)",
                    color: "var(--theme-color-primary-foreground, #ffffff)",
                    borderRadius: "var(--theme-button-radius, 12px)",
                  },
                  ctaLabel,
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    case "product_grid": {
      const heading = String(effective.heading ?? "منتجات قد تعجبك");
      const collectionId = typeof effective.collectionId === "string" ? effective.collectionId.trim() : "";
      const limit = typeof effective.limit === "number" && effective.limit > 0 ? Math.min(12, effective.limit) : 4;
      const cols = typeof effective.columns === "number" ? Math.min(4, Math.max(1, effective.columns)) : 3;
      const showPrice = effective.showPrice !== false;
      const filtered = collectionId ? catalogProducts.filter((p) => p.categoryId === collectionId) : catalogProducts;
      const items = filtered.slice(0, limit);

      return (
        <section className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6" dir="rtl">
          <h2 className="font-black text-xl sm:text-2xl" style={{ fontFamily: "var(--theme-font-heading, inherit)" }}>
            {heading}
          </h2>
          {items.length > 0 && (
            <div
              className={
                items.length > 1
                  ? "flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:none] md:grid md:gap-5 md:overflow-visible md:pb-0 [&::-webkit-scrollbar]:hidden"
                  : "grid gap-4 sm:gap-5"
              }
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            >
              {items.map((item) => (
                <Link
                  key={item.id}
                  href={item.route}
                  className={cn(
                    "group flex flex-col overflow-hidden border p-3.5 transition hover:shadow-md",
                    items.length > 1 && "w-[84%] shrink-0 snap-start md:w-auto",
                  )}
                  style={{
                    backgroundColor: "var(--theme-color-surface, #ffffff)",
                    borderColor: "var(--theme-color-border, #e2e8f0)",
                    borderRadius: "var(--theme-radius-md, 20px)",
                  }}
                >
                  <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-xl bg-slate-50">
                    {item.heroImage ? (
                      <Image
                        src={item.heroImage}
                        alt={item.title}
                        fill
                        sizes="(max-width: 768px) 50vw, 280px"
                        unoptimized={shouldUseUnoptimizedImage(item.heroImage)}
                        className="object-contain p-2 transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-slate-300">
                        <ShoppingBag className="size-8" />
                      </div>
                    )}
                  </div>
                  <div className="line-clamp-2 font-bold text-sm">{item.title}</div>
                  {showPrice && (
                    <div
                      className="mt-auto pt-2 font-black font-mono text-base"
                      style={{ color: "var(--theme-color-primary, #d97706)" }}
                    >
                      {formatPrice(item.priceDzd)}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          )}
        </section>
      );
    }

    case "feature_columns": {
      const heading = String(effective.heading ?? "لماذا يختارنا الزبائن؟");
      const cols = typeof effective.columns === "number" ? Math.min(4, Math.max(1, effective.columns)) : 3;

      return (
        <section className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6" dir="rtl">
          <h2
            className={cn("font-black text-xl sm:text-2xl", !align && "text-center")}
            style={{ fontFamily: "var(--theme-font-heading, inherit)" }}
          >
            {heading}
          </h2>
          <div
            className="grid grid-cols-1 gap-4 md:grid-cols-3"
            style={{ gridTemplateColumns: cols !== 3 ? `repeat(${cols}, minmax(0, 1fr))` : undefined }}
          >
            {FEATURE_COLUMN_SAMPLES.slice(0, cols).map((col) => (
              <div
                key={col.id}
                className="space-y-2 border p-5"
                style={{
                  backgroundColor: "var(--theme-color-surface, #ffffff)",
                  borderColor: "var(--theme-color-border, #e2e8f0)",
                  borderRadius: "var(--theme-radius-md, 14px)",
                }}
              >
                <div
                  className="flex items-center gap-2 font-bold text-sm"
                  style={flexJustify ? { justifyContent: flexJustify } : undefined}
                >
                  {col.icon === "shield" && <ShieldCheck className="size-4 text-emerald-600" />}
                  {col.icon === "check" && <CheckCircle2 className="size-4 text-emerald-600" />}
                  {col.icon === "truck" && (
                    <Truck className="size-4" style={{ color: "var(--theme-color-primary, #d97706)" }} />
                  )}
                  <span>{col.title}</span>
                </div>
                <p className="text-xs leading-relaxed opacity-80">{col.desc}</p>
              </div>
            ))}
          </div>
        </section>
      );
    }

    case "rich_text_image": {
      const heading = String(effective.heading ?? "جودة عالية وتصميم عملي");
      const body = String(effective.body ?? "");
      const imageUrl = typeof effective.imageUrl === "string" ? effective.imageUrl.trim() : "";
      const imageStart = effective.imagePosition === "start";
      const ctaLabel = typeof effective.ctaLabel === "string" ? effective.ctaLabel.trim() : "";
      const ctaLink =
        typeof effective.ctaLink === "string" && effective.ctaLink.trim() ? effective.ctaLink : "#order-form-container";

      const textCol = (
        <div className={cn("space-y-3", !align && "text-right")}>
          {heading.trim() && (
            <h2 className="font-black text-xl sm:text-2xl" style={{ fontFamily: "var(--theme-font-heading, inherit)" }}>
              {heading}
            </h2>
          )}
          {body.trim() && <p className="whitespace-pre-line text-sm leading-relaxed opacity-85 sm:text-base">{body}</p>}
          {ctaLabel && (
            <div className="pt-1">
              {renderLinkOrAnchor(
                ctaLink,
                "inline-flex items-center justify-center px-5 py-2.5 font-bold text-xs shadow-xs transition hover:opacity-90",
                {
                  backgroundColor: "var(--theme-color-primary, #d97706)",
                  color: "var(--theme-color-primary-foreground, #ffffff)",
                  borderRadius: "var(--theme-button-radius, 12px)",
                },
                ctaLabel,
              )}
            </div>
          )}
        </div>
      );

      const imgCol = imageUrl ? (
        <div className="relative aspect-4/3 w-full overflow-hidden rounded-2xl border bg-slate-50">
          <Image
            src={imageUrl}
            alt={heading}
            fill
            sizes="(max-width: 768px) 100vw, 520px"
            unoptimized={shouldUseUnoptimizedImage(imageUrl)}
            className="object-cover"
          />
        </div>
      ) : null;

      return (
        <section
          className="mx-auto max-w-7xl rounded-3xl border p-6 sm:p-8"
          style={{
            backgroundColor: "var(--theme-color-surface, #ffffff)",
            borderColor: "var(--theme-color-border, #e2e8f0)",
            borderRadius: "var(--theme-radius-lg, 20px)",
          }}
        >
          {imgCol ? (
            <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-2">
              {imageStart ? (
                <>
                  {imgCol}
                  {textCol}
                </>
              ) : (
                <>
                  {textCol}
                  {imgCol}
                </>
              )}
            </div>
          ) : (
            textCol
          )}
        </section>
      );
    }

    case "testimonials": {
      const heading = String(effective.heading ?? "تجارب عملائنا عبر الولايات");
      const cols = typeof effective.columns === "number" ? Math.min(3, Math.max(1, effective.columns)) : 2;

      return (
        <section className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6" dir="rtl">
          <h2
            className={cn("font-black text-xl sm:text-2xl", !align && "text-center")}
            style={{ fontFamily: "var(--theme-font-heading, inherit)" }}
          >
            {heading}
          </h2>
          <div
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
            style={{ gridTemplateColumns: cols === 3 ? "repeat(3, minmax(0, 1fr))" : undefined }}
          >
            {TESTIMONIAL_SAMPLES.slice(0, Math.max(2, cols)).map((rev) => (
              <article
                key={rev.id}
                className="space-y-2 border p-5"
                style={{
                  backgroundColor: "var(--theme-color-surface, #ffffff)",
                  borderColor: "var(--theme-color-border, #e2e8f0)",
                  borderRadius: "var(--theme-radius-md, 14px)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm">
                    {rev.author} — {rev.wilaya}
                  </span>
                  <div className="flex items-center gap-0.5 text-amber-500">
                    <Star className="size-3.5 fill-amber-500" />
                    <Star className="size-3.5 fill-amber-500" />
                    <Star className="size-3.5 fill-amber-500" />
                    <Star className="size-3.5 fill-amber-500" />
                    <Star className="size-3.5 fill-amber-500" />
                  </div>
                </div>
                <p className="text-xs leading-relaxed opacity-85 sm:text-sm">{rev.text}</p>
              </article>
            ))}
          </div>
        </section>
      );
    }

    case "footer": {
      const copyrightText = String(effective.copyrightText ?? "جميع الحقوق محفوظة © 2026 ORVA Store DZ");
      const supportPhone = String(effective.supportPhone ?? "0798282495");
      const showTrustLinks = effective.showTrustLinks !== false;

      return (
        <footer
          className={cn(
            "mx-auto max-w-7xl space-y-3 border-t px-4 pt-6 text-xs opacity-80 sm:px-6",
            !align && "text-center",
          )}
          style={{ borderColor: "var(--theme-color-border, #e2e8f0)" }}
        >
          {showTrustLinks && (
            <div
              className="flex flex-wrap items-center justify-center gap-4 text-xs"
              style={flexJustify ? { justifyContent: flexJustify } : undefined}
            >
              <Link href="/about" className="hover:underline">
                من نحن
              </Link>
              <Link href="/privacy" className="hover:underline">
                سياسة الخصوصية
              </Link>
              <Link href="/terms" className="hover:underline">
                الشروط والأحكام
              </Link>
              <Link href="/contact" className="hover:underline">
                اتصل بنا ({supportPhone})
              </Link>
            </div>
          )}
          <p>{copyrightText}</p>
        </footer>
      );
    }

    default: {
      const heading = typeof effective.heading === "string" ? effective.heading.trim() : "";
      const body = typeof effective.body === "string" ? effective.body.trim() : "";
      const hasCustomBlocks = section.blocks.length > 0;
      if (!heading && !body && !hasCustomBlocks) return null;
      return (
        <section className="mx-auto max-w-7xl space-y-2 px-4 sm:px-6">
          {heading && !(hasCustomBlocks && heading === section.label) && (
            <h2 className="font-bold text-lg sm:text-xl" style={{ fontFamily: "var(--theme-font-heading, inherit)" }}>
              {heading}
            </h2>
          )}
          {body && <p className="whitespace-pre-line text-sm leading-relaxed opacity-85">{body}</p>}
        </section>
      );
    }
  }
}
