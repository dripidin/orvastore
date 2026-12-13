"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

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
import { StickyMobileOrderBar } from "@/components/storefront/pack/sticky-mobile-order-bar";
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
  type PageSchema,
  resolveSectionDividers,
  resolveTransitionClassName,
} from "@/lib/page-builder";
import {
  createDefaultLayoutConfig,
  getSectionStyleCss,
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

export interface DynamicPackLayoutProps {
  /** Catalog id sent with the order (slug uppercased, e.g. PACK1). */
  packId: string;
  /** Landing content built on the server from the admin catalog. */
  pack: StorefrontPack;
  /** Live section layout published from the dashboard designer. */
  layout?: ProductPageLayoutConfig | null;
  /** Published v4 JSON AST schema when customized in Studio. */
  pageSchema?: PageSchema | null;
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

export function DynamicPackLayout({
  packId,
  pack,
  layout,
  pageSchema = null,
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
  const [layoutConfig] = useState<ProductPageLayoutConfig>(() => layout ?? createDefaultLayoutConfig(pack.slug));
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
    layoutConfig.templateStyle === "storefront_classic" ||
    (themeTemplate === "storefront_spree" && layoutConfig.templateStyle !== "cod_landing");
  const formCfg = sanitizeCodFormConfig(layoutConfig.codFormConfig, codFormConfig ?? DEFAULT_COD_FORM_CONFIG);
  const monochrome = formCfg.formStyle === "monochrome";
  const showPriceNow = formCfg.showPriceNow !== false;
  const showPriceBefore = formCfg.showPriceBefore !== false;
  const showHeadline = formCfg.showHeadline !== false;
  const showOrderForm = formCfg.showOrderForm !== false;
  const offerTimerEndsAt = formCfg.offerTimerEndsAt ?? null;
  const showOfferTimer = formCfg.showOfferTimer !== false && Boolean(offerTimerEndsAt);
  const formatPrice = (value: number) => `${new Intl.NumberFormat("fr-DZ").format(value)} د.ج`;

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

  const sectionStyle = (sectionId: ProductPageSectionId) => {
    const legacyCss = getSectionStyleCss(layoutConfig.sectionStyles?.[sectionId]);
    const astSec = pageSchema?.sections.find((s) => s.type === sectionId || s.id === `sec_${sectionId}`);
    if (!astSec) return legacyCss;
    return { ...legacyCss, ...computeNodeStyleCss(astSec.settings) };
  };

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
      collection: null,
      post: null,
      settings: {},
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
    ],
  );

  const renderAstMicroBlock = (block: BlockNode) => {
    const cond = evaluateDisplayCondition(block.settings, "desktop", liveDataCtx);
    const rule = block.settings["visibility.condition"];
    if (!cond.visible && rule !== "desktop_only" && rule !== "mobile_only") {
      return null;
    }
    let deviceClass = "";
    if (rule === "desktop_only") deviceClass = "hidden lg:block";
    else if (rule === "mobile_only") deviceClass = "lg:hidden";

    const blkCss = computeNodeStyleCss(block.settings);
    const transitionCls = resolveTransitionClassName(block.settings);

    if (block.type === "free_shipping_notice") {
      const iconName = block.settings.icon;
      let iconNode = <Truck className="size-4 shrink-0" aria-hidden="true" />;
      if (iconName === "ShieldCheck") iconNode = <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />;
      else if (iconName === "Gift") iconNode = <Gift className="size-4 shrink-0" aria-hidden="true" />;
      else if (iconName === "Check") iconNode = <Check className="size-4 shrink-0" aria-hidden="true" />;

      return (
        <div key={block.id} style={blkCss} className={cn("p-3", deviceClass, transitionCls)}>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5">{iconNode}</span>
            <div className="space-y-0.5">
              <div className="font-bold text-sm">{String(block.settings.text ?? "توصيل مجاني لجميع الولايات")}</div>
              {typeof block.settings.subtext === "string" && block.settings.subtext.trim().length > 0 && (
                <div className="text-xs opacity-80">{block.settings.subtext}</div>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (block.type === "price_display") {
      const summary = computePriceSummary(block.settings, liveDataCtx);
      return (
        <div key={block.id} style={blkCss} className={cn("p-3", deviceClass, transitionCls)}>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <span
              className="font-black font-mono leading-none tabular-nums"
              style={{
                fontSize: typeof block.settings.fontSize === "number" ? `${block.settings.fontSize}px` : "24px",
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
        </div>
      );
    }

    if (block.type === "text") {
      return (
        <div
          key={block.id}
          style={{
            ...blkCss,
            fontSize: typeof block.settings.fontSize === "number" ? `${block.settings.fontSize}px` : undefined,
          }}
          className={cn("p-3 leading-relaxed", deviceClass, transitionCls)}
        >
          {String(block.settings.content ?? "")}
        </div>
      );
    }

    return null;
  };

  const wrapSectionContent = (sectionId: ProductPageSectionId, content: React.ReactNode) => {
    if (!content) return null;
    const astSec = pageSchema?.sections.find((s) => s.type === sectionId || s.id === `sec_${sectionId}`);
    if (!astSec) return content;

    const rule = astSec.settings["visibility.condition"];
    const cond = evaluateDisplayCondition(astSec.settings, "desktop", liveDataCtx);
    if (!cond.visible && rule !== "desktop_only" && rule !== "mobile_only") {
      return null;
    }

    let deviceClass = "";
    if (rule === "desktop_only") deviceClass = "hidden lg:block";
    else if (rule === "mobile_only") deviceClass = "lg:hidden";

    const dividers = resolveSectionDividers(astSec.settings);
    const transitionCls = resolveTransitionClassName(astSec.settings);
    const customBlocks = astSec.blocks.filter(
      (b) => b.type === "free_shipping_notice" || b.type === "price_display" || b.type === "text",
    );

    return (
      <div className={cn(deviceClass, transitionCls)}>
        <SectionDivider spec={dividers.top} position="top" />
        {content}
        {customBlocks.length > 0 && <div className="mt-3 space-y-2.5">{customBlocks.map(renderAstMicroBlock)}</div>}
        <SectionDivider spec={dividers.bottom} position="bottom" />
      </div>
    );
  };

  // Section visibility predicate
  const isSectionVisible = (sectionId: ProductPageSectionId): boolean => {
    switch (sectionId) {
      case "relatedProducts":
        return layoutConfig.showRelatedProducts;
      case "description":
        return layoutConfig.showDescription;
      case "features":
        return layoutConfig.showFeatures;
      case "benefits":
        return layoutConfig.showBenefits;
      case "specs":
        return layoutConfig.showSpecs !== false;
      case "promoBanner":
        return layoutConfig.showPromoBanner !== false;
      case "reviews":
        return layoutConfig.showReviews !== false;
      case "faq":
        return layoutConfig.showFaq !== false;
      case "orderForm":
        return showOrderForm;
      default:
        return true;
    }
  };

  // Section Component Renderers
  const renderBreadcrumbs = () => (
    <nav
      aria-label="مسار التنقل"
      className={`flex items-center gap-2 text-xs text-slate-500 ${monochrome ? "" : "mb-6"}`}
    >
      <Link
        href="/"
        className={`flex items-center gap-1 transition ${monochrome ? "hover:text-neutral-900" : "hover:text-amber-600"}`}
      >
        <Home className="size-3.5" />
        <span>الرئيسية</span>
      </Link>
      <span>/</span>
      <Link href="/shop/" className={`transition ${monochrome ? "hover:text-neutral-900" : "hover:text-amber-600"}`}>
        كل المنتجات
      </Link>
      <span>/</span>
      <span className="text-slate-900 font-bold">{pack.nameAr}</span>
    </nav>
  );

  const renderGallery = () => {
    const galleryAst = pageSchema?.sections.find((s) => s.type === "gallery" || s.id === "sec_gallery");
    const gs = galleryAst?.settings ?? {};
    const dotsEnabled = gs["gallery.dotsEnabled"] === true;
    const rawDotStyle = gs["gallery.dotStyle"];
    const dotStyle = rawDotStyle === "pills" || rawDotStyle === "bars" ? rawDotStyle : "dots";
    const dotPosition = gs["gallery.dotPosition"] === "below_stage" ? "below_stage" : "overlay_bottom";
    const dotActiveColor =
      typeof gs["gallery.dotActiveColor"] === "string" && gs["gallery.dotActiveColor"].trim()
        ? gs["gallery.dotActiveColor"].trim()
        : "#d97706";
    const dotInactiveColor =
      typeof gs["gallery.dotInactiveColor"] === "string" && gs["gallery.dotInactiveColor"].trim()
        ? gs["gallery.dotInactiveColor"].trim()
        : "#cbd5e1";
    const showThumbnails = gs["gallery.showThumbnails"] !== false;

    return (
      <MediaGalleryLightbox
        heroImage={pack.heroImage}
        allProductsImage={pack.allProductsImage}
        extraImages={extraImages}
        packName={pack.nameAr}
        enableLightbox={spreeTheme?.enableGalleryLightbox ?? true}
        aspectRatio={isSpreeVisual ? "square" : "4/3"}
        studioBackground={layoutConfig.galleryStudioBackground ?? "default"}
        dotsEnabled={dotsEnabled}
        dotStyle={dotStyle}
        dotPosition={dotPosition}
        dotActiveColor={dotActiveColor}
        dotInactiveColor={dotInactiveColor}
        showThumbnails={showThumbnails}
      />
    );
  };

  const renderDescriptionCard = () => (
    <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-4 text-right">
      <h2 className="text-lg sm:text-xl font-bold text-slate-900">تفاصيل ومواصفات الباقة الكاملة</h2>
      <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line">{pack.descriptionAr}</p>
      <div className="space-y-2 pt-2">
        <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
          {pack.highlightsAr.map((highlight, index) => (
            <li key={index} className="flex items-start gap-2.5">
              <CheckCircle2
                className={`mt-0.5 size-4 shrink-0 ${monochrome ? "text-neutral-700" : "text-emerald-600"}`}
              />
              <span>{highlight}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  const renderOrderForm = () =>
    !showOrderForm ? (
      <div
        role="status"
        className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-600"
      >
        الطلب من هذه الصفحة متوقف حالياً.
      </div>
    ) : (
      <EmbeddedCodOrderForm
        lockedPackId={packId}
        defaultPrice={activePriceDzd}
        defaultProductName={pack.nameAr}
        originalPrice={activeOrigPriceDzd ?? undefined}
        savings={activeSavingsDzd}
        codFormConfig={formCfg}
        shippingPolicy={shippingPolicy}
        quantity={selection.quantity}
        selectedVariantId={selection.selectedVariantId}
        selectedVariantLabel={selection.selectedVariantLabel}
        variantFreeShippingOverride={selection.variantFreeShippingOverride}
        showCommuneOfficeNotice={layoutConfig.showCommuneOfficeNotice !== false}
        suppressPriceSummary={monochrome ? showPriceNow : false}
        hideSubmitPrice={monochrome ? showPriceNow || formCfg.showSummaryBox : false}
      />
    );

  const renderFeatures = () =>
    pack.boxItems.length > 0 ? <WhatsInTheBox items={pack.boxItems} packName={pack.nameAr} /> : null;

  const renderSpecs = () => <CustomSpecsSection fields={customFields} productName={pack.nameAr} />;

  const renderPromoBanner = () => (
    <PromoBlocksSection
      blocks={layoutConfig.landingBlocks}
      countdownTextAr={layoutConfig.promoCountdownTextAr}
      isSpreeVisual={isSpreeVisual}
      liquidContext={{
        productTitle: pack.nameAr,
        productPriceDzd: activePriceDzd,
        savingsDzd: activeSavingsDzd,
        shippingBadgeAr: shippingBadgeAr ?? undefined,
        hasFreeShipping: Boolean(shippingPolicy && shippingPolicy.mode !== "standard"),
      }}
    />
  );

  const renderBenefits = () => <ReassuranceGrid />;

  const renderReviews = () => <ProductReviewsSection reviews={layoutConfig.reviews} />;

  const renderRelatedProducts = () => <PackCrossSell currentPack={pack} targetPack={related} />;

  const renderFaq = () => <ProductFaqSection customFaqs={layoutConfig.faqItems} />;

  const showTitleBadge = layoutConfig.showTitleBadge !== false;
  const hasPackBadge = Boolean(pack.badgeAr.trim());
  const showTitleRating = layoutConfig.showTitleRating !== false;
  const showTitleSubtitle = layoutConfig.showTitleSubtitle !== false;
  const showTitlePriceBox = layoutConfig.showTitlePriceBox !== false;
  const showTitleTrustStrip = layoutConfig.showTitleTrustStrip !== false;
  const showTitleQuickCta = layoutConfig.showTitleQuickCta !== false;

  const renderTitleCard = () => (
    <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 text-right shadow-sm sm:p-8">
      {((showTitleBadge && hasPackBadge) || (showTitleRating && pack.reviewsCount > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showTitleBadge && hasPackBadge ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 shadow-2xs">
              {pack.badgeAr}
            </span>
          ) : null}
          {showTitleRating && pack.reviewsCount > 0 ? (
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <div className="flex text-amber-500">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="size-4 fill-amber-500 text-amber-500" />
                ))}
              </div>
              <span className="font-mono font-bold text-slate-900">{pack.rating} / 5</span>
              <span>({pack.reviewsCount} تقييم زبون حقيقي)</span>
            </div>
          ) : null}
        </div>
      )}

      {showHeadline ? (
        <h1 className="text-2xl font-black leading-tight text-slate-900 sm:text-3xl lg:text-4xl">{pack.nameAr}</h1>
      ) : (
        <h1 className="sr-only">{pack.nameAr}</h1>
      )}

      {showTitleSubtitle ? (
        <p className="text-sm leading-relaxed text-slate-600 sm:text-base">{pack.subtitleAr}</p>
      ) : null}

      {showTitlePriceBox ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline gap-3">
            {showPriceNow ? (
              <span className="font-mono text-2xl font-black text-amber-600 sm:text-3xl">
                {formatPrice(activePriceDzd)}
              </span>
            ) : null}
            {showPriceBefore && hasDiscount && activeOrigPriceDzd ? (
              <>
                <span className="font-mono text-sm text-slate-400 line-through">{formatPrice(activeOrigPriceDzd)}</span>
                <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                  توفير {formatPrice(activeSavingsDzd)}
                </span>
              </>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {shippingBadgeAr ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <Truck className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{shippingBadgeAr}</span>
              </div>
            ) : null}
            {showOutOfStock ? (
              <div className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-bold text-white">نفدت الكمية مؤقتاً</div>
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
          <h2 className="text-sm font-bold text-slate-900">أهم ما يميز هذه الباقة:</h2>
          <ul className="space-y-2 text-xs text-slate-700 sm:text-sm">
            {pack.highlightsAr.map((highlight, index) => (
              <li key={index} className="flex items-start gap-2.5">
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
              <div className="text-[10px] text-slate-500">افحص محتوى الطرد يداً بيد</div>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <Truck className="size-4 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <div className="font-bold text-slate-900">توصيل سريع لجميع الولايات</div>
              <div className="text-[10px] text-slate-500">خلال 24 إلى 48 ساعة</div>
            </div>
          </div>
        </div>
      ) : null}

      {showTitleQuickCta ? (
        <div className="pt-2 lg:hidden">
          <a
            href="#order-form-container"
            className="inline-flex w-full min-w-0 flex-wrap items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-4 py-3.5 text-center text-sm font-black text-slate-950 shadow-md transition hover:from-amber-600 hover:to-amber-700 active:scale-[0.99] sm:text-base"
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

  const renderSubtitleBanner = () => (
    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 text-right text-sm leading-relaxed text-slate-700">
      {pack.badgeAr ? (
        <span className="ml-2 inline-block rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-slate-950">
          {pack.badgeAr}
        </span>
      ) : null}
      {pack.subtitleAr}
    </div>
  );

  // Render a specific section by its layout ID
  const renderSectionById = (sectionId: ProductPageSectionId) => {
    if (!isSectionVisible(sectionId)) return null;

    switch (sectionId) {
      case "gallery":
        return <React.Fragment key="gallery">{wrapSectionContent("gallery", renderGallery())}</React.Fragment>;
      case "title":
        return monochrome ? null : (
          <React.Fragment key="title">{wrapSectionContent("title", renderTitleCard())}</React.Fragment>
        );
      case "subtitle":
        return monochrome ? null : (
          <React.Fragment key="subtitle">{wrapSectionContent("subtitle", renderSubtitleBanner())}</React.Fragment>
        );
      case "orderForm":
        return monochrome ? null : (
          <React.Fragment key="orderForm">{wrapSectionContent("orderForm", renderOrderForm())}</React.Fragment>
        );
      case "description":
        return (
          <React.Fragment key="description">
            {wrapSectionContent("description", renderDescriptionCard())}
          </React.Fragment>
        );
      case "features":
        return <React.Fragment key="features">{wrapSectionContent("features", renderFeatures())}</React.Fragment>;
      case "specs":
        return <React.Fragment key="specs">{wrapSectionContent("specs", renderSpecs())}</React.Fragment>;
      case "promoBanner":
        return (
          <React.Fragment key="promoBanner">{wrapSectionContent("promoBanner", renderPromoBanner())}</React.Fragment>
        );
      case "benefits":
        return <React.Fragment key="benefits">{wrapSectionContent("benefits", renderBenefits())}</React.Fragment>;
      case "reviews":
        return <React.Fragment key="reviews">{wrapSectionContent("reviews", renderReviews())}</React.Fragment>;
      case "faq":
        return <React.Fragment key="faq">{wrapSectionContent("faq", renderFaq())}</React.Fragment>;
      case "relatedProducts":
        return (
          <React.Fragment key="relatedProducts">
            {wrapSectionContent("relatedProducts", renderRelatedProducts())}
          </React.Fragment>
        );
      default:
        return null;
    }
  };

  const sectionOrder = layoutConfig.desktopSectionOrder || [];
  const lowerSectionIds = sectionOrder.filter(
    (sectionId) =>
      sectionId !== "gallery" && sectionId !== "title" && sectionId !== "subtitle" && sectionId !== "orderForm",
  );
  const showComparePrice = showPriceBefore && hasDiscount && activeOrigPriceDzd !== null;
  const isSplitMode = layoutConfig.desktopLayoutMode === "split";

  if (!monochrome) {
    return (
      <ThemeProvider themeOverrides={pageSchema?.themeOverrides}>
        <OrderFormStyleProvider style="default">
          <div
            className="min-h-screen space-y-12 overflow-x-clip bg-slate-50/60 pb-24 text-slate-900 sm:space-y-16"
            dir="rtl"
            data-form-style="default"
            style={{
              fontFamily: "var(--theme-font-body, inherit)",
            }}
          >
            {isSplitMode ? (
              <section aria-label={pack.nameAr} className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8">
                {renderBreadcrumbs()}
                <div className="grid grid-cols-1 items-start gap-6 sm:gap-8 lg:grid-cols-12">
                  <div className="min-w-0 space-y-6 lg:col-span-7">
                    {isSectionVisible("gallery") ? (
                      <div style={sectionStyle("gallery")}>{wrapSectionContent("gallery", renderGallery())}</div>
                    ) : null}
                    {isSectionVisible("title") ? (
                      <div style={sectionStyle("title")}>{wrapSectionContent("title", renderTitleCard())}</div>
                    ) : null}
                  </div>
                  <div className="min-w-0 lg:sticky lg:top-24 lg:col-span-5 lg:pe-1">
                    <div style={sectionStyle("orderForm")}>{wrapSectionContent("orderForm", renderOrderForm())}</div>
                  </div>
                </div>
              </section>
            ) : (
              <section aria-label={pack.nameAr} className="mx-auto max-w-7xl space-y-8 px-4 pt-6 sm:px-6 sm:pt-8">
                {renderBreadcrumbs()}
                {sectionOrder.map((sectionId) => {
                  if (!isSectionVisible(sectionId)) return null;
                  return (
                    <div key={sectionId} className="w-full" style={sectionStyle(sectionId)}>
                      {renderSectionById(sectionId)}
                    </div>
                  );
                })}
              </section>
            )}

            {isSplitMode ? (
              <div className="space-y-12 sm:space-y-16">
                {sectionOrder
                  .filter(
                    (sectionId) =>
                      sectionId !== "gallery" &&
                      sectionId !== "title" &&
                      sectionId !== "subtitle" &&
                      sectionId !== "orderForm" &&
                      sectionId !== "description",
                  )
                  .map((sectionId) => {
                    if (!isSectionVisible(sectionId)) return null;
                    return (
                      <div key={sectionId} className="w-full" style={sectionStyle(sectionId)}>
                        {renderSectionById(sectionId)}
                      </div>
                    );
                  })}
                {!sectionOrder.includes("faq") && isSectionVisible("faq") ? <div>{renderFaq()}</div> : null}
              </div>
            ) : null}

            {!isSplitMode && !sectionOrder.includes("faq") && isSectionVisible("faq") ? <div>{renderFaq()}</div> : null}

            {spreeTheme?.showStickyMobileBar !== false ? (
              <StickyMobileOrderBar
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

  return (
    <ThemeProvider themeOverrides={pageSchema?.themeOverrides}>
      <OrderFormStyleProvider style="monochrome">
        <div
          data-form-style="monochrome"
          className="flex min-h-screen flex-col gap-12 overflow-x-clip bg-slate-50/60 pb-16 text-slate-900 sm:gap-16"
          dir="rtl"
          style={{
            fontFamily: "var(--theme-font-body, inherit)",
          }}
        >
          <section
            aria-label={pack.nameAr}
            className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 pt-6 sm:px-6 sm:pt-8"
          >
            {renderBreadcrumbs()}
            <div style={sectionStyle("gallery")}>{renderGallery()}</div>
            {showPriceNow || showComparePrice ? (
              <div className="flex flex-wrap items-baseline justify-center gap-3">
                {showPriceNow ? (
                  <span className="font-mono text-3xl font-black text-slate-900 sm:text-4xl">
                    {formatPrice(activePriceDzd)}
                  </span>
                ) : null}
                {showComparePrice && activeOrigPriceDzd ? (
                  <span className="font-mono text-base text-slate-400 line-through">
                    {formatPrice(activeOrigPriceDzd)}
                  </span>
                ) : null}
              </div>
            ) : null}
            {showHeadline ? (
              <h1 className="text-center text-xl font-black leading-tight text-slate-900 sm:text-2xl">{pack.nameAr}</h1>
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
            {showOrderForm ? (
              <div style={sectionStyle("orderForm")}>{renderOrderForm()}</div>
            ) : (
              <div
                role="status"
                className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-600"
              >
                الطلب من هذه الصفحة متوقف حالياً.
              </div>
            )}
          </section>

          <div className="flex flex-col gap-12 sm:gap-16">
            {lowerSectionIds.map((sectionId) => {
              if (!isSectionVisible(sectionId)) return null;
              return (
                <div key={sectionId} className="w-full" style={sectionStyle(sectionId)}>
                  {renderSectionById(sectionId)}
                </div>
              );
            })}
            {!sectionOrder.includes("faq") && isSectionVisible("faq") ? <div>{renderFaq()}</div> : null}
          </div>
        </div>
      </OrderFormStyleProvider>
    </ThemeProvider>
  );
}
