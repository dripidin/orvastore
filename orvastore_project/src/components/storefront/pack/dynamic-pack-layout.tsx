"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { CheckCircle2, Home, ShieldCheck, Star, Truck } from "lucide-react";

import { EmbeddedCodOrderForm } from "@/components/storefront/checkout/embedded-cod-order-form";
import { CustomSpecsSection } from "@/components/storefront/pack/custom-specs-section";
import {
  ProductFaqSection,
  ProductReviewsSection,
  PromoBlocksSection,
} from "@/components/storefront/pack/landing-rich-blocks";
import { MediaGalleryLightbox } from "@/components/storefront/pack/media-gallery-lightbox";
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
  createDefaultLayoutConfig,
  type ProductPageLayoutConfig,
  type ProductPageSectionId,
} from "@/lib/repository/layout-types";
import type {
  CodFormCustomizationConfig,
  StorefrontSpreeThemeConfig,
  StoreThemeTemplateId,
} from "@/lib/settings/storefront-theme";

export interface DynamicPackLayoutProps {
  /** Catalog id sent with the order (slug uppercased, e.g. PACK1). */
  packId: string;
  /** Landing content built on the server from the admin catalog. */
  pack: StorefrontPack;
  /** Live section layout published from the dashboard designer. */
  layout?: ProductPageLayoutConfig | null;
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
        return true; // Essential checkout form can never be disabled
      default:
        return true;
    }
  };

  // Section Component Renderers
  const renderBreadcrumbs = () => (
    <nav aria-label="مسار التنقل" className="mb-6 flex items-center gap-2 text-xs text-slate-500">
      <Link href="/" className="hover:text-amber-600 flex items-center gap-1 transition">
        <Home className="size-3.5" />
        <span>الرئيسية</span>
      </Link>
      <span>/</span>
      <Link href="/shop/" className="hover:text-amber-600 transition">
        كل المنتجات
      </Link>
      <span>/</span>
      <span className="text-slate-900 font-bold">{pack.nameAr}</span>
    </nav>
  );

  const renderGallery = () => (
    <MediaGalleryLightbox
      heroImage={pack.heroImage}
      allProductsImage={pack.allProductsImage}
      extraImages={extraImages}
      packName={pack.nameAr}
      enableLightbox={spreeTheme?.enableGalleryLightbox ?? true}
      aspectRatio={isSpreeVisual ? "square" : "4/3"}
      studioBackground={layoutConfig.galleryStudioBackground ?? "default"}
    />
  );

  const showTitleBadge = layoutConfig.showTitleBadge !== false;
  const showTitleRating = layoutConfig.showTitleRating !== false;
  const showTitleSubtitle = layoutConfig.showTitleSubtitle !== false;
  const showTitlePriceBox = layoutConfig.showTitlePriceBox !== false;
  const showTitleTrustStrip = layoutConfig.showTitleTrustStrip !== false;
  const showTitleQuickCta = layoutConfig.showTitleQuickCta !== false;

  const renderTitleCard = () => (
    <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-5 text-right">
      {(showTitleBadge || (showTitleRating && pack.reviewsCount > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showTitleBadge && (
            <span className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-800 border border-amber-200/80 rounded-full px-3 py-1 text-xs font-bold shadow-2xs">
              {pack.badgeAr}
            </span>
          )}
          {showTitleRating && pack.reviewsCount > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <div className="flex text-amber-500">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="size-4 fill-amber-500 text-amber-500" />
                ))}
              </div>
              <span className="font-bold text-slate-900 font-mono">{pack.rating} / 5</span>
              <span>({pack.reviewsCount} تقييم زبون حقيقي)</span>
            </div>
          )}
        </div>
      )}

      <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-slate-900 leading-tight">{pack.nameAr}</h1>

      {showTitleSubtitle && <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{pack.subtitleAr}</p>}

      {/* Sleek Pricing Section */}
      {showTitlePriceBox && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-2xl sm:text-3xl font-black text-amber-600 font-mono">
              {new Intl.NumberFormat("fr-DZ").format(activePriceDzd)} د.ج
            </span>
            {hasDiscount && activeOrigPriceDzd && (
              <>
                <span className="text-sm line-through text-slate-400 font-mono">
                  {new Intl.NumberFormat("fr-DZ").format(activeOrigPriceDzd)} د.ج
                </span>
                <span className="text-[10px] bg-red-50 text-red-700 border border-red-200 px-2 py-0.5 rounded font-bold">
                  توفير {new Intl.NumberFormat("fr-DZ").format(activeSavingsDzd)} د.ج
                </span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {shippingBadgeAr && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 font-bold text-xs text-emerald-800">
                <Truck className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{shippingBadgeAr}</span>
              </div>
            )}
            {showOutOfStock ? (
              <div className="text-xs text-white font-bold bg-slate-900 px-3 py-1 rounded-lg">نفدت الكمية مؤقتاً</div>
            ) : (
              <div className="text-xs text-amber-800 font-medium bg-amber-100 border border-amber-300 px-3 py-1 rounded-lg">
                الدفع عند الاستلام
              </div>
            )}
          </div>
        </div>
      )}

      {/* Interactive Variants, Bundle Offers & Options */}
      <VariantOfferPicker
        basePriceDzd={pack.priceDzd}
        originalPriceDzd={pack.originalPriceDzd > 0 ? pack.originalPriceDzd : null}
        shippingPolicy={shippingPolicy}
        optionGroups={optionGroups}
        variants={variants}
        onChange={handleVariantChange}
      />

      {/* Highlights Bullet List (controlled by showDescription) */}
      {layoutConfig.showDescription && pack.highlightsAr.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h2 className="font-bold text-sm text-slate-900">أهم ما يميز هذه الباقة:</h2>
          <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
            {pack.highlightsAr.map((highlight, index) => (
              <li key={index} className="flex items-start gap-2.5">
                <CheckCircle2 className="size-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* High-Contrast Reassurance Mini Grid */}
      {showTitleTrustStrip && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-slate-200 text-xs">
          <div className="flex min-w-0 items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <ShieldCheck className="size-4 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <div className="font-bold text-slate-900">المعاينة قبل الدفع</div>
              <div className="text-slate-500 text-[10px]">افحص محتوى الطرد يداً بيد</div>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <Truck className="size-4 text-amber-600 shrink-0" />
            <div className="min-w-0">
              <div className="font-bold text-slate-900">توصيل سريع لجميع الولايات</div>
              <div className="text-slate-500 text-[10px]">خلال 24 إلى 48 ساعة</div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile CTA Button */}
      {showTitleQuickCta && (
        <div className="pt-2 lg:hidden">
          <a
            href="#order-form-container"
            className="w-full min-w-0 inline-flex flex-wrap items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-sm sm:text-base rounded-xl px-4 py-3.5 shadow-md transition active:scale-[0.99] text-center"
          >
            <span>اطلب الآن — الدفع عند الاستلام</span>
            <span className="rounded-lg bg-slate-950/15 px-2 py-0.5 font-mono text-xs font-black whitespace-nowrap">
              {new Intl.NumberFormat("fr-DZ").format(activePriceDzd)} د.ج
            </span>
          </a>
        </div>
      )}
    </div>
  );

  const renderSubtitleBanner = () => (
    <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 text-slate-700 text-sm leading-relaxed text-right">
      <span className="inline-block bg-amber-500 text-slate-950 text-xs px-2.5 py-0.5 rounded-full font-bold ml-2">
        {pack.badgeAr}
      </span>
      {pack.subtitleAr}
    </div>
  );

  const renderDescriptionCard = () => (
    <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-4 text-right">
      <h2 className="text-lg sm:text-xl font-bold text-slate-900">تفاصيل ومواصفات الباقة الكاملة</h2>
      <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line">{pack.descriptionAr}</p>
      <div className="space-y-2 pt-2">
        <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
          {pack.highlightsAr.map((highlight, index) => (
            <li key={index} className="flex items-start gap-2.5">
              <CheckCircle2 className="size-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{highlight}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  const renderOrderForm = () => (
    <EmbeddedCodOrderForm
      lockedPackId={packId}
      defaultPrice={activePriceDzd}
      defaultProductName={pack.nameAr}
      originalPrice={activeOrigPriceDzd ?? undefined}
      savings={activeSavingsDzd}
      codFormConfig={codFormConfig}
      shippingPolicy={shippingPolicy}
      quantity={selection.quantity}
      selectedVariantId={selection.selectedVariantId}
      selectedVariantLabel={selection.selectedVariantLabel}
      variantFreeShippingOverride={selection.variantFreeShippingOverride}
      showCommuneOfficeNotice={layoutConfig.showCommuneOfficeNotice !== false}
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

  // Render a specific section by its layout ID
  const renderSectionById = (sectionId: ProductPageSectionId) => {
    if (!isSectionVisible(sectionId)) return null;

    switch (sectionId) {
      case "gallery":
        return <React.Fragment key="gallery">{renderGallery()}</React.Fragment>;
      case "title":
        return <React.Fragment key="title">{renderTitleCard()}</React.Fragment>;
      case "subtitle":
        return <React.Fragment key="subtitle">{renderSubtitleBanner()}</React.Fragment>;
      case "orderForm":
        return <React.Fragment key="orderForm">{renderOrderForm()}</React.Fragment>;
      case "description":
        return <React.Fragment key="description">{renderDescriptionCard()}</React.Fragment>;
      case "features":
        return <React.Fragment key="features">{renderFeatures()}</React.Fragment>;
      case "specs":
        return <React.Fragment key="specs">{renderSpecs()}</React.Fragment>;
      case "promoBanner":
        return <React.Fragment key="promoBanner">{renderPromoBanner()}</React.Fragment>;
      case "benefits":
        return <React.Fragment key="benefits">{renderBenefits()}</React.Fragment>;
      case "reviews":
        return <React.Fragment key="reviews">{renderReviews()}</React.Fragment>;
      case "faq":
        return <React.Fragment key="faq">{renderFaq()}</React.Fragment>;
      case "relatedProducts":
        return <React.Fragment key="relatedProducts">{renderRelatedProducts()}</React.Fragment>;
      default:
        return null;
    }
  };

  const isSplitMode = layoutConfig.desktopLayoutMode === "split";
  const sectionOrder = layoutConfig.desktopSectionOrder || [];

  return (
    <div
      className="space-y-12 sm:space-y-16 pb-24 bg-slate-50/60 text-slate-900 min-h-screen overflow-x-clip"
      dir="rtl"
    >
      {isSplitMode ? (
        /* ── Desktop Split View ── */
        <section aria-label={pack.nameAr} className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
          {renderBreadcrumbs()}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
            {/* Visual Stage & Details Column */}
            <div className="min-w-0 lg:col-span-7 space-y-6">
              {isSectionVisible("gallery") && renderGallery()}
              {isSectionVisible("title") && renderTitleCard()}
            </div>

            {/* Sticky Order Form Column */}
            <div className="min-w-0 lg:col-span-5 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pe-1">
              {renderOrderForm()}
            </div>
          </div>
        </section>
      ) : (
        /* ── Desktop / Mobile Stacked View ── */
        <section aria-label={pack.nameAr} className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-8">
          {renderBreadcrumbs()}
          {sectionOrder.map((secId) => {
            if (!isSectionVisible(secId)) return null;
            return (
              <div key={secId} className="w-full">
                {renderSectionById(secId)}
              </div>
            );
          })}
        </section>
      )}

      {/* Sequential sections below the hero split (in split mode) */}
      {isSplitMode && (
        <div className="space-y-12 sm:space-y-16">
          {/* Render remaining sections ordered by desktopSectionOrder */}
          {sectionOrder
            .filter(
              (secId) =>
                secId !== "gallery" &&
                secId !== "title" &&
                secId !== "subtitle" &&
                secId !== "orderForm" &&
                secId !== "description",
            )
            .map((secId) => {
              if (!isSectionVisible(secId)) return null;
              return (
                <div key={secId} className="w-full">
                  {renderSectionById(secId)}
                </div>
              );
            })}

          {/* Fallback FAQ only if not already positioned inside desktopSectionOrder */}
          {!sectionOrder.includes("faq") && isSectionVisible("faq") && <div>{renderFaq()}</div>}
        </div>
      )}

      {/* In stacked mode, render FAQ if not part of section order */}
      {!isSplitMode && !sectionOrder.includes("faq") && isSectionVisible("faq") && <div>{renderFaq()}</div>}

      {/* Sticky Floating Bottom Action Bar for Mobile */}
      {spreeTheme?.showStickyMobileBar !== false && (
        <StickyMobileOrderBar
          priceDzd={activePriceDzd}
          originalPriceDzd={activeOrigPriceDzd ?? 0}
          packName={pack.nameAr}
        />
      )}
    </div>
  );
}
