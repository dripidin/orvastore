"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { Check, CheckCircle2, Gift, Home, ShieldCheck, Star, Truck } from "lucide-react";

import { SectionDivider } from "@/components/page-builder/section-divider";
import { ThemeProvider } from "@/components/page-builder/theme-provider";
import { EmbeddedCodOrderForm } from "@/components/storefront/checkout/embedded-cod-order-form";
import { OrderFormStyleProvider } from "@/components/storefront/checkout/order-form-style";
import { CustomSpecsSection } from "@/components/storefront/pack/custom-specs-section";
import {
  ProductFaqSection,
  ProductReviewsSection,
  PromoBlocksSection,
} from "@/components/storefront/pack/landing-rich-blocks";
import { MediaGalleryLightbox } from "@/components/storefront/pack/media-gallery-lightbox";
import { OfferCountdown } from "@/components/storefront/pack/offer-countdown";
import { PackCrossSell } from "@/components/storefront/pack/pack-cross-sell";
import { ReviewsSlider } from "@/components/storefront/pack/ReviewsSlider";
import { StickyMobileOrderBar } from "@/components/storefront/pack/sticky-mobile-order-bar";
import {
  type StorefrontCatalogPreviewItem,
  StorefrontCmsSection,
} from "@/components/storefront/pack/storefront-cms-section";
import { VariantOfferPicker, type VariantSelectionSnapshot } from "@/components/storefront/pack/variant-offer-picker";
import { WhatsInTheBox } from "@/components/storefront/pack/whats-in-the-box";
import { ReassuranceGrid } from "@/components/storefront/shared/reassurance-grid";
import type { StorefrontPack } from "@/data/storefront-packs";
import { trackMetaViewContent } from "@/lib/analytics/meta-pixel";
import { trackTikTokViewContent } from "@/lib/analytics/tiktok-pixel";
import {
  formatShippingBadgeAr,
  type ProductCustomField,
  type ProductOptionGroup,
  type ProductShippingPolicy,
  type ProductVariantOffer,
} from "@/lib/delivery/shipping-policy";
import {
  type BlockNode,
  computeNodeStyleCss,
  computePriceSummary,
  type DataContextValue,
  evaluateDisplayCondition,
  migrateLayoutV3,
  type PageSchema,
  readSchemaDesktopLayoutMode,
  readSchemaPromoCountdown,
  readSchemaTemplateStyle,
  resolveNodeAlignment,
  resolveNodeBadge,
  resolveNodeWithBindings,
  resolveRtlFlexJustify,
  resolveSectionDividers,
  resolveTransitionClassName,
  type SectionNode,
  type Settings,
} from "@/lib/page-builder";
import {
  createDefaultLayoutConfig,
  getSectionStyleCss,
  normalizeProductPageLayout,
  type ProductPageLayoutConfig,
  type ProductPageSectionId,
} from "@/lib/repository/layout-types";
import {
  type CodFormCustomizationConfig,
  DEFAULT_COD_FORM_CONFIG,
  type StorefrontSpreeThemeConfig,
  type StoreThemeTemplateId,
  sanitizeCodFormConfig,
} from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

const SPLIT_START_COLUMN_TYPES = new Set(["gallery", "title", "subtitle", "description"]);
const STAR_SLOTS = [1, 2, 3, 4, 5] as const;
const PACK2_REVIEWS_SECTION_ID = "sec_3529838ef8b3";
const PACK2_REVIEWS_HEADING = "آراء زبائننا";

function isPack2LegacyReviewsSection(packSlug: string, section: SectionNode, effective: Settings): boolean {
  if (packSlug !== "pack2" || section.type !== "rich_text_image") return false;
  return section.id === PACK2_REVIEWS_SECTION_ID || String(effective.heading ?? "").trim() === PACK2_REVIEWS_HEADING;
}

export interface DynamicPackLayoutProps {
  /** Catalog id sent with the order (slug uppercased, e.g. PACK1). */
  packId: string;
  /** Landing content built on the server from the admin catalog. */
  pack: StorefrontPack;
  /** Live section layout published from the dashboard designer. */
  layout?: ProductPageLayoutConfig | null;
  /** Published v4 JSON AST schema when customized in Studio. */
  pageSchema?: PageSchema | null;
  /** Published store products used by Section Library product grids and data bindings. */
  catalogProducts?: readonly StorefrontCatalogPreviewItem[];
  /** Product category id (if assigned) for dynamic collection scoping. */
  categoryId?: string | null;
  /** Product category name (if assigned). */
  categoryName?: string | null;
  /** Product recommended at the bottom of the page. */
  related?: StorefrontPack | null;
  /** Admin switch: show the "temporarily out of stock" notice. */
  showOutOfStock?: boolean;
  /** Free delivery policy for this product. */
  shippingPolicy?: ProductShippingPolicy;
  /** Product option groups (color, size, etc.). */
  optionGroups?: ProductOptionGroup[];
  /** Variant / bundle offers with custom pricing & qty. */
  variants?: ProductVariantOffer[];
  /** Technical specifications rows. */
  customFields?: ProductCustomField[];
  /** Extra gallery media URLs. */
  extraImages?: string[];
  /** Active store theme template. */
  themeTemplate?: StoreThemeTemplateId;
  /** Storefront Spree theme customization settings. */
  spreeTheme?: StorefrontSpreeThemeConfig;
  /** COD form skinning & field visibility configuration. */
  codFormConfig?: CodFormCustomizationConfig;
}

function StorefrontNodeBadge({ settings }: { settings: Settings }) {
  const badge = resolveNodeBadge(settings);
  if (!badge.enabled) return null;
  return (
    <span className="mb-2 inline-flex items-center px-2.5 py-0.5 font-bold text-[11px]" style={badge.style}>
      {badge.text}
    </span>
  );
}

function renderShippingNoticeIcon(iconName: unknown) {
  switch (iconName) {
    case "ShieldCheck":
      return <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />;
    case "Gift":
      return <Gift className="size-4 shrink-0" aria-hidden="true" />;
    case "Check":
      return <Check className="size-4 shrink-0" aria-hidden="true" />;
    default:
      return <Truck className="size-4 shrink-0" aria-hidden="true" />;
  }
}

export function DynamicPackLayout({
  packId,
  pack,
  layout,
  pageSchema = null,
  catalogProducts = [],
  categoryId = null,
  categoryName = null,
  related = null,
  showOutOfStock = false,
  shippingPolicy,
  optionGroups = [],
  variants = [],
  customFields = [],
  extraImages = [],
  themeTemplate = "orva_classic",
  spreeTheme,
  codFormConfig,
}: DynamicPackLayoutProps) {
  const layoutConfig = useMemo<ProductPageLayoutConfig>(
    () => (layout ? normalizeProductPageLayout(layout, pack.slug) : createDefaultLayoutConfig(pack.slug)),
    [layout, pack.slug],
  );
  const activeSchema = useMemo<PageSchema>(
    () => pageSchema ?? migrateLayoutV3(layoutConfig, { status: "published" }),
    [pageSchema, layoutConfig],
  );

  const effectiveTemplateStyle = readSchemaTemplateStyle(activeSchema, layoutConfig.templateStyle ?? "cod_landing");
  const effectiveDesktopLayoutMode = readSchemaDesktopLayoutMode(
    activeSchema,
    layoutConfig.desktopLayoutMode ?? "split",
  );
  const effectiveCountdownTextAr = readSchemaPromoCountdown(activeSchema, layoutConfig.promoCountdownTextAr ?? "");

  const initialVariant = useMemo(
    () => variants.find((v) => v.isAvailable && (v.stock === null || v.stock === undefined || v.stock > 0)) ?? null,
    [variants],
  );
  const [selection, setSelection] = useState<VariantSelectionSnapshot>(() => ({
    selectedVariant: initialVariant,
    quantity: initialVariant?.quantity ?? 1,
    effectivePriceDzd: initialVariant?.priceDzd ?? pack.priceDzd,
    effectiveOriginalPriceDzd:
      initialVariant?.originalPriceDzd ?? (pack.originalPriceDzd > 0 ? pack.originalPriceDzd : null),
    variantFreeShippingOverride: Boolean(initialVariant?.freeShippingOverride),
    selectedVariantId: initialVariant?.id,
    selectedVariantLabel: initialVariant?.label,
  }));

  const handleVariantChange = useCallback((next: VariantSelectionSnapshot) => {
    setSelection(next);
  }, []);

  const activePriceDzd = selection.effectivePriceDzd;
  const activeOrigPriceDzd =
    selection.effectiveOriginalPriceDzd ?? (pack.originalPriceDzd > 0 ? pack.originalPriceDzd : null);
  const hasDiscount = activeOrigPriceDzd !== null && activeOrigPriceDzd > activePriceDzd;
  const activeSavingsDzd = hasDiscount && activeOrigPriceDzd ? activeOrigPriceDzd - activePriceDzd : pack.savingsDzd;
  const shippingBadgeAr = formatShippingBadgeAr(shippingPolicy);
  const isSpreeVisual =
    effectiveTemplateStyle === "storefront_classic" ||
    (themeTemplate === "storefront_spree" && effectiveTemplateStyle !== "cod_landing");
  const formCfg = sanitizeCodFormConfig(layoutConfig.codFormConfig, codFormConfig ?? DEFAULT_COD_FORM_CONFIG);
  const monochrome = formCfg.formStyle === "monochrome";
  const showPriceNow = formCfg.showPriceNow !== false;
  const showPriceBefore = formCfg.showPriceBefore !== false;
  const showHeadline = formCfg.showHeadline !== false;
  const showOrderForm = formCfg.showOrderForm !== false;
  const offerTimerEndsAt = formCfg.offerTimerEndsAt ?? null;
  const showOfferTimer = formCfg.showOfferTimer !== false && Boolean(offerTimerEndsAt);
  const formatPrice = (value: number) => `${new Intl.NumberFormat("fr-DZ").format(value)} د.ج`;

  const themeOverrides = pageSchema?.themeOverrides;
  const hasCustomBackground = Boolean(themeOverrides?.colors?.background);
  const hasCustomText = Boolean(themeOverrides?.colors?.text);
  const hasCustomSurface = Boolean(themeOverrides?.colors?.surface);
  const hasCustomPrimary = Boolean(themeOverrides?.colors?.primary);
  const hasCustomBorder = Boolean(themeOverrides?.colors?.border);
  const hasCustomRadiusLg = themeOverrides?.radii?.lg !== undefined;
  const hasCustomRadiusMd = themeOverrides?.radii?.md !== undefined;
  const hasCustomButtonRadius = themeOverrides?.buttons?.radius !== undefined;
  const hasCustomContainerWidth = themeOverrides?.containerMaxWidth !== undefined;
  const hasCustomSectionSpacing = themeOverrides?.spacing?.sectionY !== undefined;

  useEffect(() => {
    trackTikTokViewContent({
      contentId: packId,
      contentName: pack.nameAr,
      priceDzd: pack.priceDzd,
    });
    trackMetaViewContent({
      contentId: packId,
      contentName: pack.nameAr,
      priceDzd: pack.priceDzd,
    });
  }, [packId, pack.nameAr, pack.priceDzd]);

  const liveDataCtx = useMemo<DataContextValue>(
    () => ({
      product: {
        id: packId,
        title: pack.nameAr,
        subtitle: pack.subtitleAr,
        description: pack.descriptionAr,
        sellingPrice: activePriceDzd,
        originalPrice: activeOrigPriceDzd,
        showOutOfStock,
        shippingPolicy,
        variants,
      },
      collection: {
        id: categoryId ?? "all",
        name: categoryName ?? "تشكيلة المتجر",
        products: catalogProducts.map((p) => ({
          id: p.id,
          title: p.title,
          sellingPrice: p.priceDzd,
          originalPrice: p.originalPriceDzd,
        })),
      },
      post: null,
      settings: { storeName: "ORVA STORE" },
      useMockFallback: false,
    }),
    [
      packId,
      pack.nameAr,
      pack.subtitleAr,
      pack.descriptionAr,
      activePriceDzd,
      activeOrigPriceDzd,
      showOutOfStock,
      shippingPolicy,
      variants,
      categoryId,
      categoryName,
      catalogProducts,
    ],
  );

  const mobileOrderIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    const mobOrder = activeSchema.mobileSectionOrder ?? [];
    mobOrder.forEach((secId, index) => {
      if (!map.has(secId)) {
        map.set(secId, index + 1);
      }
    });
    return map;
  }, [activeSchema.mobileSectionOrder]);

  const renderAstMicroBlock = (block: BlockNode) => {
    const effectiveBlock = resolveNodeWithBindings(block, "desktop", liveDataCtx);
    const cond = evaluateDisplayCondition(effectiveBlock, "desktop", liveDataCtx);
    const rule = effectiveBlock["visibility.condition"];
    if (!cond.visible && rule !== "desktop_only" && rule !== "mobile_only") {
      return null;
    }
    let deviceClass = "";
    if (rule === "desktop_only") deviceClass = "hidden lg:block";
    else if (rule === "mobile_only") deviceClass = "lg:hidden";

    const blkCss = computeNodeStyleCss(effectiveBlock);
    const transitionCls = resolveTransitionClassName(effectiveBlock);
    const align = resolveNodeAlignment(effectiveBlock);
    const flexJustify = resolveRtlFlexJustify(align);

    let body: React.ReactNode = null;
    if (block.type === "free_shipping_notice") {
      body = (
        <div className="flex items-start gap-2.5" style={flexJustify ? { justifyContent: flexJustify } : undefined}>
          <span className="mt-0.5">{renderShippingNoticeIcon(effectiveBlock.icon)}</span>
          <div className="space-y-0.5">
            <div className="font-bold text-sm">{String(effectiveBlock.text ?? "توصيل مجاني لجميع الولايات")}</div>
            {typeof effectiveBlock.subtext === "string" && effectiveBlock.subtext.trim().length > 0 && (
              <div className="text-xs opacity-80">{effectiveBlock.subtext}</div>
            )}
          </div>
        </div>
      );
    } else if (block.type === "price_display") {
      const summary = computePriceSummary(effectiveBlock, liveDataCtx);
      body = (
        <div
          className="flex flex-wrap items-baseline gap-2.5"
          style={flexJustify ? { justifyContent: flexJustify } : undefined}
        >
          <span
            className="font-black font-mono leading-none tabular-nums"
            style={{
              fontSize: typeof effectiveBlock.fontSize === "number" ? `${effectiveBlock.fontSize}px` : "24px",
              color: summary.priceNowColor,
            }}
          >
            {summary.sellingPrice} {summary.currencySymbol}
          </span>
          {summary.showPriceBefore && summary.originalPrice !== null && (
            <span className="font-mono text-sm line-through" style={{ color: summary.priceBeforeColor }}>
              {summary.priceBeforeLabel} {summary.originalPrice} {summary.currencySymbol}
            </span>
          )}
          {summary.showSavingsBadge && summary.hasDiscount && (
            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-xs text-rose-700">
              وفر {summary.savingsPercent}%
            </span>
          )}
        </div>
      );
    } else if (block.type === "text") {
      body = (
        <div
          style={{
            fontSize: typeof effectiveBlock.fontSize === "number" ? `${effectiveBlock.fontSize}px` : undefined,
          }}
          className="leading-relaxed"
        >
          {String(effectiveBlock.content ?? "")}
        </div>
      );
    }

    if (!body) return null;

    return (
      <div key={block.id} style={blkCss} className={cn("p-3", deviceClass, transitionCls)}>
        <StorefrontNodeBadge settings={effectiveBlock} />
        {body}
      </div>
    );
  };

  const renderBreadcrumbs = () => (
    <nav
      aria-label="مسار التنقل"
      className={`flex items-center gap-2 text-xs text-slate-500 ${monochrome ? "" : "mb-6"}`}
    >
      <Link
        href="/"
        className={`flex items-center gap-1 transition ${monochrome ? "hover:text-neutral-900" : "hover:text-amber-700"}`}
      >
        <Home className="size-3.5" />
        <span>الرئيسية</span>
      </Link>
      <span>/</span>
      <Link href="/shop/" className={`transition ${monochrome ? "hover:text-neutral-900" : "hover:text-amber-700"}`}>
        كل المنتجات
      </Link>
      <span>/</span>
      <span
        className="font-bold text-slate-900"
        style={hasCustomText ? { color: "var(--theme-color-text)" } : undefined}
      >
        {pack.nameAr}
      </span>
    </nav>
  );

  const renderGallerySection = (effective: Settings) => {
    const dotsEnabled = pageSchema
      ? effective["gallery.dotsEnabled"] !== false
      : effective["gallery.dotsEnabled"] === true;
    const rawDotStyle = effective["gallery.dotStyle"];
    const dotStyle = rawDotStyle === "pills" || rawDotStyle === "bars" ? rawDotStyle : "dots";
    const dotPosition = effective["gallery.dotPosition"] === "below_stage" ? "below_stage" : "overlay_bottom";
    const dotActiveColor =
      typeof effective["gallery.dotActiveColor"] === "string" && effective["gallery.dotActiveColor"].trim()
        ? effective["gallery.dotActiveColor"].trim()
        : "#b45309";
    const dotInactiveColor =
      typeof effective["gallery.dotInactiveColor"] === "string" && effective["gallery.dotInactiveColor"].trim()
        ? effective["gallery.dotInactiveColor"].trim()
        : "#cbd5e1";
    const showThumbnails = effective["gallery.showThumbnails"] !== false;
    const studioBg =
      effective.studioBackground === "pure_white" || effective.studioBackground === "default"
        ? effective.studioBackground
        : (layoutConfig.galleryStudioBackground ?? "default");

    return (
      <MediaGalleryLightbox
        heroImage={pack.heroImage}
        allProductsImage={pack.allProductsImage}
        extraImages={extraImages}
        packName={pack.nameAr}
        enableLightbox={spreeTheme?.enableGalleryLightbox ?? true}
        aspectRatio="portrait"
        studioBackground={studioBg}
        dotsEnabled={dotsEnabled}
        dotStyle={dotStyle}
        dotPosition={dotPosition}
        dotActiveColor={dotActiveColor}
        dotInactiveColor={dotInactiveColor}
        showThumbnails={showThumbnails}
      />
    );
  };

  const renderTitleCardSection = (effective: Settings, hasCustomCardShell: boolean) => {
    const showTitleBadge =
      effective.showBadge !== undefined ? effective.showBadge !== false : layoutConfig.showTitleBadge !== false;
    const showTitleRating =
      effective.showRating !== undefined ? effective.showRating !== false : layoutConfig.showTitleRating !== false;
    const showTitleSubtitle =
      effective.showSubtitle !== undefined
        ? effective.showSubtitle !== false
        : layoutConfig.showTitleSubtitle !== false;
    const showTitlePriceBox =
      effective.showPriceBox !== undefined
        ? effective.showPriceBox !== false
        : layoutConfig.showTitlePriceBox !== false;
    const showTitleTrustStrip =
      effective.showTrustStrip !== undefined
        ? effective.showTrustStrip !== false
        : layoutConfig.showTitleTrustStrip !== false;
    const showTitleQuickCta =
      effective.showQuickCta !== undefined
        ? effective.showQuickCta !== false
        : layoutConfig.showTitleQuickCta !== false;
    const hasPackBadge = Boolean(pack.badgeAr.trim());
    const align = resolveNodeAlignment(effective);
    const flexJustify = resolveRtlFlexJustify(align);

    return (
      <div
        className={cn(
          "space-y-5",
          !align && "text-start",
          hasCustomCardShell ? "p-2 sm:p-4" : "rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8",
        )}
        style={
          hasCustomCardShell
            ? undefined
            : {
                ...(hasCustomSurface ? { backgroundColor: "var(--theme-color-surface)" } : {}),
                ...(hasCustomBorder ? { borderColor: "var(--theme-color-border)" } : {}),
                ...(hasCustomRadiusLg ? { borderRadius: "var(--theme-radius-lg)" } : {}),
              }
        }
      >
        {((showTitleBadge && hasPackBadge) || (showTitleRating && pack.reviewsCount > 0)) && (
          <div
            className="flex flex-wrap items-center justify-between gap-2"
            style={flexJustify ? { justifyContent: flexJustify } : undefined}
          >
            {showTitleBadge && hasPackBadge ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-50 px-3 py-1 font-bold text-amber-800 text-xs shadow-2xs">
                {pack.badgeAr}
              </span>
            ) : null}
            {showTitleRating && pack.reviewsCount > 0 ? (
              <div className="flex items-center gap-1.5 text-slate-500 text-xs">
                <div className="flex text-amber-500">
                  {STAR_SLOTS.map((slot) => (
                    <Star key={slot} className="size-4 fill-amber-500 text-amber-500" />
                  ))}
                </div>
                <span className="font-bold font-mono text-slate-900">{pack.rating} / 5</span>
                <span>({pack.reviewsCount} تقييم زبون حقيقي)</span>
              </div>
            ) : null}
          </div>
        )}

        {showHeadline ? (
          <h1
            className="font-black text-2xl leading-tight sm:text-3xl lg:text-4xl"
            style={{ fontFamily: "var(--theme-font-heading, inherit)" }}
          >
            {pack.nameAr}
          </h1>
        ) : (
          <h1 className="sr-only">{pack.nameAr}</h1>
        )}

        {showTitleSubtitle ? (
          <p className="text-sm leading-relaxed opacity-80 sm:text-base">{pack.subtitleAr}</p>
        ) : null}

        {showTitlePriceBox ? (
          <div
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5"
            style={{
              ...(hasCustomBackground ? { backgroundColor: "var(--theme-color-background)" } : {}),
              ...(hasCustomBorder ? { borderColor: "var(--theme-color-border)" } : {}),
              ...(hasCustomRadiusMd ? { borderRadius: "var(--theme-radius-md)" } : {}),
              ...(flexJustify ? { justifyContent: flexJustify } : {}),
            }}
          >
            <div className="flex flex-wrap items-baseline gap-3">
              {showPriceNow ? (
                <span
                  className="font-black font-mono text-2xl text-amber-700 sm:text-3xl"
                  style={hasCustomPrimary ? { color: "var(--theme-color-primary)" } : undefined}
                >
                  {formatPrice(activePriceDzd)}
                </span>
              ) : null}
              {showPriceBefore && hasDiscount && activeOrigPriceDzd ? (
                <>
                  <span className="font-mono text-slate-500 text-sm line-through">
                    {formatPrice(activeOrigPriceDzd)}
                  </span>
                  <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 font-bold text-[10px] text-red-700">
                    توفير {formatPrice(activeSavingsDzd)}
                  </span>
                </>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {shippingBadgeAr ? (
                <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 font-bold text-emerald-800 text-xs">
                  <Truck className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{shippingBadgeAr}</span>
                </div>
              ) : null}
              {showOutOfStock ? (
                <div className="rounded-lg bg-slate-900 px-3 py-1 font-bold text-white text-xs">نفدت الكمية مؤقتاً</div>
              ) : null}
            </div>
          </div>
        ) : null}

        {showOfferTimer && offerTimerEndsAt ? <OfferCountdown endsAt={offerTimerEndsAt} /> : null}

        <VariantOfferPicker
          basePriceDzd={pack.priceDzd}
          originalPriceDzd={pack.originalPriceDzd > 0 ? pack.originalPriceDzd : null}
          shippingPolicy={shippingPolicy}
          optionGroups={optionGroups}
          variants={variants}
          onChange={handleVariantChange}
        />

        {layoutConfig.showDescription && pack.highlightsAr.length > 0 ? (
          <div className="space-y-2.5 pt-2">
            <h2 className="font-bold text-sm">أهم ما يميز هذه الباقة:</h2>
            <ul className="space-y-2 text-xs opacity-85 sm:text-sm">
              {pack.highlightsAr.map((highlight) => (
                <li
                  key={highlight}
                  className="flex items-start gap-2.5"
                  style={flexJustify ? { justifyContent: flexJustify } : undefined}
                >
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <span>{highlight}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {showTitleTrustStrip ? (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-2">
            <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <div className="font-bold text-slate-900">المعاينة قبل الدفع</div>
                <div className="text-[11px] text-slate-500">افحص محتوى الطرد يداً بيد</div>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <Truck className="size-4 shrink-0 text-amber-700" />
              <div className="min-w-0">
                <div className="font-bold text-slate-900">69 ولاية — Stop-Desk في كل الولايات</div>
                <div className="text-[11px] text-slate-500">شمال وهضاب 24–48 ساعة • جنوب 48–72 ساعة</div>
              </div>
            </div>
          </div>
        ) : null}

        {showTitleQuickCta ? (
          <div className="pt-2 lg:hidden">
            <a
              href="#order-form-container"
              className={cn(
                "inline-flex w-full min-w-0 flex-wrap items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-center font-black text-sm shadow-md transition active:scale-[0.99] sm:text-base",
                !hasCustomPrimary &&
                  "bg-amber-500 text-slate-950 hover:bg-amber-400",
              )}
              style={{
                ...(hasCustomPrimary
                  ? {
                      backgroundColor: "var(--theme-color-primary)",
                      color: "var(--theme-color-primary-foreground, #ffffff)",
                    }
                  : {}),
                ...(hasCustomButtonRadius ? { borderRadius: "var(--theme-button-radius)" } : {}),
              }}
            >
              <span>اطلب الآن — الدفع عند الاستلام</span>
              {showPriceNow ? (
                <span className="whitespace-nowrap rounded-lg bg-slate-950/15 px-2 py-0.5 font-mono text-xs font-black">
                  {formatPrice(activePriceDzd)}
                </span>
              ) : null}
            </a>
          </div>
        ) : null}
      </div>
    );
  };

  const renderSubtitleSection = (effective: Settings, hasCustomCardShell: boolean) => {
    const subtitleText =
      typeof effective.text === "string" && effective.text.trim().length > 0 ? effective.text.trim() : pack.subtitleAr;
    if (!subtitleText && !pack.badgeAr) return null;
    const align = resolveNodeAlignment(effective);

    return (
      <div
        className={cn(
          "text-sm leading-relaxed",
          !align && "text-start",
          hasCustomCardShell ? "p-2" : "rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 text-slate-700",
        )}
        style={
          hasCustomCardShell ? undefined : hasCustomRadiusMd ? { borderRadius: "var(--theme-radius-md)" } : undefined
        }
      >
        {pack.badgeAr ? (
          <span className="me-2 inline-block rounded-full bg-amber-500 px-2.5 py-0.5 font-bold text-slate-950 text-xs">
            {pack.badgeAr}
          </span>
        ) : null}
        {subtitleText}
      </div>
    );
  };

  const renderDescriptionSection = (effective: Settings, hasCustomCardShell: boolean) => {
    const headingText =
      typeof effective.heading === "string" && effective.heading.trim().length > 0
        ? effective.heading.trim()
        : "تفاصيل ومواصفات الباقة الكاملة";
    const bodyText =
      typeof effective.body === "string" && effective.body.trim().length > 0
        ? effective.body.trim()
        : pack.descriptionAr;
    const align = resolveNodeAlignment(effective);
    const flexJustify = resolveRtlFlexJustify(align);

    return (
      <div
        className={cn(
          "space-y-4",
          !align && "text-start",
          hasCustomCardShell ? "p-2 sm:p-4" : "rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8",
        )}
        style={
          hasCustomCardShell
            ? undefined
            : {
                ...(hasCustomSurface ? { backgroundColor: "var(--theme-color-surface)" } : {}),
                ...(hasCustomBorder ? { borderColor: "var(--theme-color-border)" } : {}),
                ...(hasCustomRadiusLg ? { borderRadius: "var(--theme-radius-lg)" } : {}),
              }
        }
      >
        <h2 className="font-bold text-lg sm:text-xl" style={{ fontFamily: "var(--theme-font-heading, inherit)" }}>
          {headingText}
        </h2>
        <p className="whitespace-pre-line text-sm leading-relaxed opacity-85 sm:text-base">{bodyText}</p>
        {pack.highlightsAr.length > 0 && (
          <div className="space-y-2 pt-2">
            <ul className="space-y-2 text-xs opacity-90 sm:text-sm">
              {pack.highlightsAr.map((highlight) => (
                <li
                  key={highlight}
                  className="flex items-start gap-2.5"
                  style={flexJustify ? { justifyContent: flexJustify } : undefined}
                >
                  <CheckCircle2
                    className={`mt-0.5 size-4 shrink-0 ${monochrome ? "text-neutral-700" : "text-emerald-600"}`}
                  />
                  <span>{highlight}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  const renderOrderFormSection = (effective?: Settings) => {
    const effectiveFormCfg = sanitizeCodFormConfig(
      {
        ...formCfg,
        ...(typeof effective?.headerTitleAr === "string" && effective.headerTitleAr.trim()
          ? { headerTitleAr: effective.headerTitleAr.trim() }
          : {}),
        ...(typeof effective?.submitButtonTextAr === "string" && effective.submitButtonTextAr.trim()
          ? { submitButtonTextAr: effective.submitButtonTextAr.trim() }
          : {}),
      },
      formCfg,
    );
    const showNotice =
      effective?.showCommuneOfficeNotice !== undefined
        ? effective.showCommuneOfficeNotice !== false
        : layoutConfig.showCommuneOfficeNotice !== false;

    if (!showOrderForm) {
      return (
        <div
          role="status"
          className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-slate-600 text-sm"
        >
          الطلب من هذه الصفحة متوقف حالياً.
        </div>
      );
    }

    return (
      <EmbeddedCodOrderForm
        lockedPackId={packId}
        defaultPrice={activePriceDzd}
        defaultProductName={pack.nameAr}
        originalPrice={activeOrigPriceDzd ?? undefined}
        savings={activeSavingsDzd}
        codFormConfig={effectiveFormCfg}
        shippingPolicy={shippingPolicy}
        quantity={selection.quantity}
        selectedVariantId={selection.selectedVariantId}
        selectedVariantLabel={selection.selectedVariantLabel}
        variantFreeShippingOverride={selection.variantFreeShippingOverride}
        showCommuneOfficeNotice={showNotice}
        suppressPriceSummary={monochrome ? showPriceNow : false}
        hideSubmitPrice={monochrome ? showPriceNow || effectiveFormCfg.showSummaryBox : false}
      />
    );
  };

  const renderAstSection = (astSec: SectionNode, extraClassName?: string) => {
    if (!astSec.visible) return null;
    if (astSec.type === "orderForm" && !showOrderForm && monochrome) return null;

    const effective = resolveNodeWithBindings(astSec, "desktop", liveDataCtx);
    if (isPack2LegacyReviewsSection(pack.slug, astSec, effective)) {
      return null;
    }
    const rule = effective["visibility.condition"];
    const cond = evaluateDisplayCondition(effective, "desktop", liveDataCtx);
    if (!cond.visible && rule !== "desktop_only" && rule !== "mobile_only") {
      return null;
    }

    let deviceClass = "";
    if (rule === "desktop_only") deviceClass = "hidden lg:block";
    else if (rule === "mobile_only") deviceClass = "lg:hidden";

    const legacyStyle = getSectionStyleCss(layoutConfig.sectionStyles?.[astSec.type as ProductPageSectionId]);
    const astStyle = computeNodeStyleCss(effective);
    const mergedStyle: React.CSSProperties = { ...legacyStyle, ...astStyle };

    const hasCustomCardBg = Boolean(mergedStyle.backgroundColor);
    const hasCustomCardBorder = Boolean(mergedStyle.borderWidth) || Boolean(mergedStyle.borderColor);
    const hasCustomCardShell = hasCustomCardBg || hasCustomCardBorder;

    const dividers = resolveSectionDividers(effective);
    const transitionCls = resolveTransitionClassName(effective);
    const badgeNode = <StorefrontNodeBadge settings={effective} />;
    const customBlocks = astSec.blocks.filter(
      (b) => b.type === "free_shipping_notice" || b.type === "price_display" || b.type === "text",
    );

    let coreContent: React.ReactNode = null;
    switch (astSec.type) {
      case "gallery":
        coreContent = renderGallerySection(effective);
        break;
      case "title":
        coreContent = monochrome ? null : renderTitleCardSection(effective, hasCustomCardShell);
        break;
      case "subtitle":
        coreContent = monochrome ? null : renderSubtitleSection(effective, hasCustomCardShell);
        break;
      case "orderForm":
        coreContent = monochrome ? null : renderOrderFormSection(effective);
        break;
      case "description":
        coreContent = renderDescriptionSection(effective, hasCustomCardShell);
        break;
      case "features":
        coreContent = pack.boxItems.length > 0 ? <WhatsInTheBox items={pack.boxItems} packName={pack.nameAr} /> : null;
        break;
      case "specs":
        coreContent = <CustomSpecsSection fields={customFields} productName={pack.nameAr} />;
        break;
      case "promoBanner": {
        const hasLandingBlocks = astSec.blocks.some((b) => b.type.startsWith("landing_"));
        const isPrimaryPromoSection = astSec.id === "sec_promoBanner";
        const headingText = typeof effective.heading === "string" ? effective.heading.trim() : "";
        const countdownOverride =
          typeof effective.countdownTextAr === "string" && effective.countdownTextAr.trim()
            ? effective.countdownTextAr.trim()
            : layoutConfig.promoCountdownTextAr;

        if (!isPrimaryPromoSection && !hasLandingBlocks) {
          coreContent = headingText ? (
            <h2
              className="mx-auto max-w-7xl px-4 font-bold text-lg sm:px-6"
              style={{ fontFamily: "var(--theme-font-heading, inherit)" }}
            >
              {headingText}
            </h2>
          ) : null;
        } else {
          const astBlockStyles: Record<string, React.CSSProperties> = {};
          for (const b of astSec.blocks) {
            if (!b.type.startsWith("landing_")) continue;
            const css = computeNodeStyleCss(resolveNodeWithBindings(b, "desktop", liveDataCtx));
            if (Object.keys(css).length > 0) {
              astBlockStyles[b.id] = css;
            }
          }
          coreContent = (
            <PromoBlocksSection
              blocks={layoutConfig.landingBlocks}
              countdownTextAr={countdownOverride}
              isSpreeVisual={isSpreeVisual}
              blockStyles={astBlockStyles}
              liquidContext={{
                productTitle: pack.nameAr,
                productPriceDzd: activePriceDzd,
                savingsDzd: activeSavingsDzd,
                shippingBadgeAr: shippingBadgeAr ?? undefined,
                hasFreeShipping: Boolean(shippingPolicy && shippingPolicy.mode !== "standard"),
              }}
            />
          );
        }
        break;
      }
      case "benefits":
        coreContent = <ReassuranceGrid />;
        break;
      case "reviews":
        coreContent = <ProductReviewsSection reviews={layoutConfig.reviews} />;
        break;
      case "faq": {
        const itemStyles: Record<string, React.CSSProperties> = {};
        const astFaqItems = astSec.blocks
          .filter((b) => b.type === "faq_item")
          .map((b) => {
            const resolved = resolveNodeWithBindings(b, "desktop", liveDataCtx);
            const css = computeNodeStyleCss(resolved);
            if (Object.keys(css).length > 0) {
              itemStyles[b.id] = css;
            }
            return {
              id: b.id,
              question: String(resolved.question ?? ""),
              answer: String(resolved.answer ?? ""),
            };
          })
          .filter((f) => f.question.trim().length > 0 || f.answer.trim().length > 0);
        const headingAr = typeof effective.heading === "string" ? effective.heading : undefined;
        coreContent = (
          <ProductFaqSection
            customFaqs={astFaqItems.length > 0 ? astFaqItems : layoutConfig.faqItems}
            headingAr={headingAr}
            align={resolveNodeAlignment(effective)}
            itemStyles={itemStyles}
          />
        );
        break;
      }
      case "relatedProducts":
        coreContent = <PackCrossSell currentPack={pack} targetPack={related} />;
        break;
      default:
        coreContent = <StorefrontCmsSection section={astSec} effective={effective} catalogProducts={catalogProducts} />;
        break;
    }

    if (!coreContent && customBlocks.length === 0 && !badgeNode) {
      return null;
    }

    const mobOrder = mobileOrderIndexMap.get(astSec.id);
    const finalStyle: React.CSSProperties & { "--mob-order"?: number } = {
      ...mergedStyle,
      ...(mobOrder !== undefined ? { "--mob-order": mobOrder } : {}),
    };

    const showTopBadge = resolveNodeBadge(effective).enabled;
    const isFullBleedCms =
      astSec.type === "header_nav" ||
      astSec.type === "hero_banner" ||
      astSec.type === "product_grid" ||
      astSec.type === "feature_columns" ||
      astSec.type === "rich_text_image" ||
      astSec.type === "testimonials" ||
      astSec.type === "footer";

    return (
      <div
        key={astSec.id}
        data-section-id={astSec.id}
        data-section-type={astSec.type}
        style={finalStyle}
        className={cn(
          "w-full",
          mobOrder !== undefined && "max-lg:[order:var(--mob-order)]",
          deviceClass,
          transitionCls,
          extraClassName,
        )}
      >
        <SectionDivider spec={dividers.top} position="top" />
        {showTopBadge && <div className={cn(isFullBleedCms && "mx-auto max-w-7xl px-4 sm:px-6")}>{badgeNode}</div>}
        {coreContent}
        {customBlocks.length > 0 && (
          <div className={cn("mt-3 space-y-2.5", isFullBleedCms && "mx-auto max-w-7xl px-4 sm:px-6")}>
            {customBlocks.map(renderAstMicroBlock)}
          </div>
        )}
        <SectionDivider spec={dividers.bottom} position="bottom" />
      </div>
    );
  };

  const renderCodAnnouncementBar = () => {
    if (effectiveTemplateStyle !== "cod_landing" || monochrome) return null;
    const globalNoticeBarVisible =
      themeTemplate === "storefront_spree" ? (spreeTheme?.showNoticeBar ?? true) : true;
    const countdownText = effectiveCountdownTextAr.trim();
    if (globalNoticeBarVisible && !countdownText) return null;
    return (
      <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
        <div
          className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-200/90 bg-amber-50/90 px-4 py-2 text-center font-bold text-slate-900 text-xs shadow-2xs"
          style={{
            ...(hasCustomPrimary
              ? {
                  backgroundColor: "color-mix(in srgb, var(--theme-color-primary) 10%, transparent)",
                  borderColor: "color-mix(in srgb, var(--theme-color-primary) 28%, transparent)",
                }
              : {}),
            ...(hasCustomRadiusMd ? { borderRadius: "var(--theme-radius-md)" } : {}),
          }}
        >
          <Truck
            className="size-4 shrink-0 text-amber-700"
            style={hasCustomPrimary ? { color: "var(--theme-color-primary)" } : undefined}
            aria-hidden="true"
          />
          {!globalNoticeBarVisible && (
            <span>69 ولاية — مكتب استلام (Stop-Desk) في كل الولايات | شمال وهضاب 24–48 ساعة • جنوب 48–72 ساعة</span>
          )}
          {countdownText && (
            <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] text-amber-900">
              {countdownText}
            </span>
          )}
        </div>
      </div>
    );
  };

  const hasVisibleReviewsSection = activeSchema.sections.some(
    (s) => s.visible && (s.type === "reviews" || s.type === "testimonials"),
  );
  const shouldInjectReviews = !hasVisibleReviewsSection;
  const legacyPack2ReviewsNode =
    pack.slug === "pack2"
      ? activeSchema.sections.find(
          (s) =>
            s.type === "rich_text_image" &&
            (s.id === PACK2_REVIEWS_SECTION_ID || String(s.settings.heading ?? "").trim() === PACK2_REVIEWS_HEADING),
        )
      : undefined;
  const gallerySecNode = activeSchema.sections.find((s) => s.type === "gallery");
  const injectedReviewsMobOrder =
    (legacyPack2ReviewsNode ? mobileOrderIndexMap.get(legacyPack2ReviewsNode.id) : undefined) ??
    (gallerySecNode && mobileOrderIndexMap.has(gallerySecNode.id)
      ? (mobileOrderIndexMap.get(gallerySecNode.id) ?? 2) + 1
      : 3);
  const injectedReviewsSectionId = pack.slug === "pack2" ? "pack2_reviews_slider" : `${pack.slug}_reviews_slider`;

  const showComparePrice = showPriceBefore && hasDiscount && activeOrigPriceDzd !== null;
  const isSplitMode = effectiveDesktopLayoutMode === "split";
  const containerMaxWidthStyle = hasCustomContainerWidth
    ? { maxWidth: "min(var(--theme-container-max-width, 1280px), 100%)" }
    : undefined;
  const sectionGapStyle = hasCustomSectionSpacing ? { rowGap: "var(--theme-spacing-section-y)" } : undefined;

  if (!monochrome) {
    const visibleAstSections = activeSchema.sections.filter((s) => s.visible);
    const splitStartSections = visibleAstSections.filter((s) => SPLIT_START_COLUMN_TYPES.has(s.type));
    const splitOrderForm = visibleAstSections.find((s) => s.type === "orderForm");
    const splitBelowSections = visibleAstSections.filter(
      (s) => !SPLIT_START_COLUMN_TYPES.has(s.type) && s.id !== splitOrderForm?.id,
    );

    return (
      <ThemeProvider themeOverrides={pageSchema?.themeOverrides}>
        <OrderFormStyleProvider style="default">
          <div
            className={cn(
              "min-h-screen overflow-x-clip pb-24",
              !hasCustomBackground && "bg-slate-50/60",
              !hasCustomText && "text-slate-900",
            )}
            dir="rtl"
            data-form-style="default"
            data-template-style={effectiveTemplateStyle}
            data-layout-mode={effectiveDesktopLayoutMode}
            style={{
              ...(hasCustomBackground ? { backgroundColor: "var(--theme-color-background)" } : {}),
              ...(hasCustomText ? { color: "var(--theme-color-text)" } : {}),
              fontFamily: "var(--theme-font-body, inherit)",
            }}
          >
            {renderCodAnnouncementBar()}

            {isSplitMode ? (
              <div className="flex flex-col gap-6 pb-4 lg:block lg:space-y-12" style={sectionGapStyle}>
                <section
                  aria-label={pack.nameAr}
                  className="contents lg:mx-auto lg:block lg:max-w-7xl lg:px-6 lg:pt-8"
                  style={containerMaxWidthStyle}
                >
                  <div className="px-4 pt-6 sm:px-6 lg:px-0 lg:pt-0">{renderBreadcrumbs()}</div>
                  <div className="contents lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
                    <div className="contents lg:col-span-7 lg:block lg:min-w-0 lg:space-y-6">
                      {splitStartSections.map((sec) => renderAstSection(sec, "px-4 sm:px-6 lg:px-0"))}
                    </div>
                    {splitOrderForm && (
                      <div className="contents lg:sticky lg:top-24 lg:col-span-5 lg:block lg:min-w-0 lg:pe-1">
                        {renderAstSection(splitOrderForm, "px-4 sm:px-6 lg:px-0")}
                      </div>
                    )}
                  </div>
                </section>

                {(splitBelowSections.length > 0 || shouldInjectReviews) && (
                  <div className="contents lg:block lg:space-y-12" style={sectionGapStyle}>
                    {splitBelowSections.map((sec) => renderAstSection(sec))}
                    {shouldInjectReviews && (
                      <div
                        data-section-id={injectedReviewsSectionId}
                        style={{ "--mob-order": injectedReviewsMobOrder } as React.CSSProperties}
                        className="w-full max-lg:[order:var(--mob-order)]"
                      >
                        <ReviewsSlider />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <section
                aria-label={pack.nameAr}
                className="mx-auto flex max-w-7xl flex-col gap-8 px-4 pt-6 sm:px-6 sm:pt-8 lg:gap-12"
                style={{ ...containerMaxWidthStyle, ...sectionGapStyle }}
              >
                {renderBreadcrumbs()}
                {visibleAstSections.map((sec) => renderAstSection(sec))}
                {shouldInjectReviews && (
                  <div
                    data-section-id={injectedReviewsSectionId}
                    style={{ "--mob-order": injectedReviewsMobOrder } as React.CSSProperties}
                    className="w-full max-lg:[order:var(--mob-order)]"
                  >
                    <ReviewsSlider />
                  </div>
                )}
              </section>
            )}

            {spreeTheme?.showStickyMobileBar !== false ? (
              <StickyMobileOrderBar
                enabled={showOrderForm}
                priceDzd={activePriceDzd}
                originalPriceDzd={activeOrigPriceDzd ?? 0}
                packName={pack.nameAr}
              />
            ) : null}
          </div>
        </OrderFormStyleProvider>
      </ThemeProvider>
    );
  }

  const monoGallerySec = activeSchema.sections.find((s) => s.type === "gallery");
  const monoOrderFormSec = activeSchema.sections.find((s) => s.type === "orderForm");
  const monoGalleryEffective = monoGallerySec ? resolveNodeWithBindings(monoGallerySec, "desktop", liveDataCtx) : {};
  const monoOrderFormEffective = monoOrderFormSec
    ? resolveNodeWithBindings(monoOrderFormSec, "desktop", liveDataCtx)
    : undefined;
  const monoLowerSections = activeSchema.sections.filter(
    (s) => s.visible && s.type !== "gallery" && s.type !== "title" && s.type !== "subtitle" && s.type !== "orderForm",
  );

  return (
    <ThemeProvider themeOverrides={pageSchema?.themeOverrides}>
      <OrderFormStyleProvider style="monochrome">
        <div
          data-form-style="monochrome"
          data-template-style={effectiveTemplateStyle}
          className={cn(
            "flex min-h-screen flex-col gap-12 overflow-x-clip pb-16 sm:gap-16",
            !hasCustomBackground && "bg-slate-50/60",
            !hasCustomText && "text-slate-900",
          )}
          dir="rtl"
          style={{
            ...(hasCustomBackground ? { backgroundColor: "var(--theme-color-background)" } : {}),
            ...(hasCustomText ? { color: "var(--theme-color-text)" } : {}),
            fontFamily: "var(--theme-font-body, inherit)",
          }}
        >
          <section
            aria-label={pack.nameAr}
            className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 pt-6 sm:px-6 sm:pt-8"
          >
            {renderBreadcrumbs()}
            <div style={monoGallerySec ? computeNodeStyleCss(monoGalleryEffective) : undefined}>
              {renderGallerySection(monoGalleryEffective)}
            </div>
            {showPriceNow || showComparePrice ? (
              <div className="flex flex-wrap items-baseline justify-center gap-3">
                {showPriceNow ? (
                  <span className="font-black font-mono text-3xl sm:text-4xl">{formatPrice(activePriceDzd)}</span>
                ) : null}
                {showComparePrice && activeOrigPriceDzd ? (
                  <span className="font-mono text-slate-500 text-base line-through">
                    {formatPrice(activeOrigPriceDzd)}
                  </span>
                ) : null}
              </div>
            ) : null}
            {showHeadline ? (
              <h1
                className="text-center font-black text-xl leading-tight sm:text-2xl"
                style={{ fontFamily: "var(--theme-font-heading, inherit)" }}
              >
                {pack.nameAr}
              </h1>
            ) : (
              <h1 className="sr-only">{pack.nameAr}</h1>
            )}
            {showOfferTimer && offerTimerEndsAt ? <OfferCountdown endsAt={offerTimerEndsAt} /> : null}
            <VariantOfferPicker
              basePriceDzd={pack.priceDzd}
              originalPriceDzd={pack.originalPriceDzd > 0 ? pack.originalPriceDzd : null}
              shippingPolicy={shippingPolicy}
              optionGroups={optionGroups}
              variants={variants}
              onChange={handleVariantChange}
            />
            <div style={monoOrderFormEffective ? computeNodeStyleCss(monoOrderFormEffective) : undefined}>
              {renderOrderFormSection(monoOrderFormEffective)}
            </div>
          </section>

          <div className="flex flex-col gap-12 sm:gap-16">
            {monoLowerSections.map((sec) => renderAstSection(sec))}
            {shouldInjectReviews && <ReviewsSlider />}
          </div>
        </div>
      </OrderFormStyleProvider>
    </ThemeProvider>
  );
}
