/**
 * ORVA Store — Storefront Theme Templates & COD Form Customization Contracts
 *
 * Allows switching between "orva_classic" and "storefront_spree" (adapted cleanly from
 * the Spree storefront visual language to ORVA Base UI + Arabic RTL + Thmanyah), and
 * customizing the EmbeddedCodOrderForm look & options without altering checkout architecture.
 */

export type StoreThemeTemplateId = "orva_classic" | "storefront_spree";

export type StoreAccentPreset = "amber" | "obsidian" | "emerald" | "royal";

export interface StorefrontSpreeThemeConfig {
  accentPreset: StoreAccentPreset;
  heroBadgeAr: string;
  heroHeadingAr: string;
  heroSubheadingAr: string;
  heroPrimaryCtaAr: string;
  heroSecondaryCtaAr: string;
  showNoticeBar: boolean;
  noticeBarTextAr: string;
  showHeaderSearch: boolean;
  showFeaturedSection: boolean;
  gridColumnsDesktop: 3 | 4;
  cardAspectRatio: "square" | "portrait";
  showSaleBadge: boolean;
  showFreeShippingBadge: boolean;
  enableGalleryLightbox: boolean;
  enableShopFilters: boolean;
  showWhatsappButton: boolean;
  showStickyMobileBar: boolean;
}

export interface CodFormCustomizationConfig {
  cardStyle: "card" | "elevated" | "borderless";
  cornerRadius: "rounded" | "pill" | "sharp";
  accentColor: StoreAccentPreset;
  headerTitleAr: string;
  headerBadgeAr: string;
  submitButtonTextAr: string;
  freeShippingLabelAr: string;
  reassuranceTextAr: string;
  showHeaderSection: boolean;
  showSummaryBox: boolean;
  showOriginalPriceComparison: boolean;
  showSavingsBadge: boolean;
  showReassuranceNote: boolean;
  showCommuneField: boolean;
  requireDeliveryAddress: boolean;
  compactMode: boolean;
  defaultDeliveryType: "DOMICILE" | "STOP_DESK";
}

export const DEFAULT_SPREE_THEME_CONFIG: StorefrontSpreeThemeConfig = {
  accentPreset: "amber",
  heroBadgeAr: "مجموعة ORVA المختارة — جودة أصلية وتوصيل لـ 69 ولاية",
  heroHeadingAr: "تصميم عصري وتجربة تسوق أسرع لكل طلبياتك",
  heroSubheadingAr: "اكتشف الباقات والمنتجات الأصلية مع المعاينة قبل الدفع وشحن سريع نحو باب المنزل أو المكتب.",
  heroPrimaryCtaAr: "تسوّق الآن",
  heroSecondaryCtaAr: "تصفّح كل المنتجات",
  showNoticeBar: true,
  noticeBarTextAr: "الدفع نقداً عند الاستلام • حق المعاينة قبل الدفع • شحن سريع إلى 69 ولاية",
  showHeaderSearch: true,
  showFeaturedSection: true,
  gridColumnsDesktop: 4,
  cardAspectRatio: "square",
  showSaleBadge: true,
  showFreeShippingBadge: true,
  enableGalleryLightbox: true,
  enableShopFilters: true,
  showWhatsappButton: false,
  showStickyMobileBar: true,
};

export const DEFAULT_COD_FORM_CONFIG: CodFormCustomizationConfig = {
  cardStyle: "card",
  cornerRadius: "rounded",
  accentColor: "amber",
  headerTitleAr: "اطلب الآن — الدفع عند الاستلام",
  headerBadgeAr: "توصيل 69 ولاية • المعاينة قبل الدفع",
  submitButtonTextAr: "تأكيد الطلب الآن",
  freeShippingLabelAr: "مجاني (0 د.ج)",
  reassuranceTextAr: "طلب سريع بدون بطاقة بنكية — سيتصل بك فريق التأكيد قبل الشحن.",
  showHeaderSection: true,
  showSummaryBox: true,
  showOriginalPriceComparison: true,
  showSavingsBadge: true,
  showReassuranceNote: true,
  showCommuneField: true,
  requireDeliveryAddress: false,
  compactMode: false,
  defaultDeliveryType: "DOMICILE",
};

const VALID_ACCENTS = new Set<StoreAccentPreset>(["amber", "obsidian", "emerald", "royal"]);

function cleanText(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim().replace(/[<>]/g, "");
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

export function sanitizeThemeTemplateId(raw: unknown): StoreThemeTemplateId {
  return raw === "storefront_spree" ? "storefront_spree" : "orva_classic";
}

export function sanitizeSpreeThemeConfig(
  raw: unknown,
  current?: StorefrontSpreeThemeConfig,
): StorefrontSpreeThemeConfig {
  const base = current ?? DEFAULT_SPREE_THEME_CONFIG;
  if (!raw || typeof raw !== "object") return { ...base };
  const obj = raw as Record<string, unknown>;

  const accentRaw = typeof obj.accentPreset === "string" ? obj.accentPreset.trim() : base.accentPreset;
  const accentPreset: StoreAccentPreset = VALID_ACCENTS.has(accentRaw as StoreAccentPreset)
    ? (accentRaw as StoreAccentPreset)
    : base.accentPreset;

  let gridColumnsDesktop: 3 | 4 = base.gridColumnsDesktop;
  if (obj.gridColumnsDesktop === 3) gridColumnsDesktop = 3;
  else if (obj.gridColumnsDesktop === 4) gridColumnsDesktop = 4;

  let cardAspectRatio: "square" | "portrait" = base.cardAspectRatio;
  if (obj.cardAspectRatio === "portrait") cardAspectRatio = "portrait";
  else if (obj.cardAspectRatio === "square") cardAspectRatio = "square";

  return {
    accentPreset,
    heroBadgeAr: cleanText(obj.heroBadgeAr, base.heroBadgeAr, 120),
    heroHeadingAr: cleanText(obj.heroHeadingAr, base.heroHeadingAr, 140),
    heroSubheadingAr: cleanText(obj.heroSubheadingAr, base.heroSubheadingAr, 240),
    heroPrimaryCtaAr: cleanText(obj.heroPrimaryCtaAr, base.heroPrimaryCtaAr, 48),
    heroSecondaryCtaAr: cleanText(obj.heroSecondaryCtaAr, base.heroSecondaryCtaAr, 48),
    showNoticeBar: obj.showNoticeBar !== undefined ? Boolean(obj.showNoticeBar) : base.showNoticeBar,
    noticeBarTextAr: cleanText(obj.noticeBarTextAr, base.noticeBarTextAr, 160),
    showHeaderSearch: obj.showHeaderSearch !== undefined ? Boolean(obj.showHeaderSearch) : base.showHeaderSearch,
    showFeaturedSection:
      obj.showFeaturedSection !== undefined ? Boolean(obj.showFeaturedSection) : base.showFeaturedSection,
    gridColumnsDesktop,
    cardAspectRatio,
    showSaleBadge: obj.showSaleBadge !== undefined ? Boolean(obj.showSaleBadge) : base.showSaleBadge,
    showFreeShippingBadge:
      obj.showFreeShippingBadge !== undefined ? Boolean(obj.showFreeShippingBadge) : base.showFreeShippingBadge,
    enableGalleryLightbox:
      obj.enableGalleryLightbox !== undefined ? Boolean(obj.enableGalleryLightbox) : base.enableGalleryLightbox,
    enableShopFilters: obj.enableShopFilters !== undefined ? Boolean(obj.enableShopFilters) : base.enableShopFilters,
    showWhatsappButton:
      obj.showWhatsappButton !== undefined ? Boolean(obj.showWhatsappButton) : base.showWhatsappButton,
    showStickyMobileBar:
      obj.showStickyMobileBar !== undefined ? Boolean(obj.showStickyMobileBar) : base.showStickyMobileBar,
  };
}

export function sanitizeCodFormConfig(raw: unknown, current?: CodFormCustomizationConfig): CodFormCustomizationConfig {
  const base = current ?? DEFAULT_COD_FORM_CONFIG;
  if (!raw || typeof raw !== "object") return { ...base };
  const obj = raw as Record<string, unknown>;

  const accentRaw = typeof obj.accentColor === "string" ? obj.accentColor.trim() : base.accentColor;
  const accentColor: StoreAccentPreset = VALID_ACCENTS.has(accentRaw as StoreAccentPreset)
    ? (accentRaw as StoreAccentPreset)
    : base.accentColor;

  const cardStyle =
    obj.cardStyle === "elevated" || obj.cardStyle === "borderless" || obj.cardStyle === "card"
      ? obj.cardStyle
      : base.cardStyle;
  const cornerRadius =
    obj.cornerRadius === "pill" || obj.cornerRadius === "sharp" || obj.cornerRadius === "rounded"
      ? obj.cornerRadius
      : base.cornerRadius;

  let defaultDeliveryType: "DOMICILE" | "STOP_DESK" = base.defaultDeliveryType;
  if (obj.defaultDeliveryType === "STOP_DESK") defaultDeliveryType = "STOP_DESK";
  else if (obj.defaultDeliveryType === "DOMICILE") defaultDeliveryType = "DOMICILE";

  return {
    cardStyle,
    cornerRadius,
    accentColor,
    headerTitleAr: cleanText(obj.headerTitleAr, base.headerTitleAr, 100),
    headerBadgeAr: cleanText(obj.headerBadgeAr, base.headerBadgeAr, 100),
    submitButtonTextAr: cleanText(obj.submitButtonTextAr, base.submitButtonTextAr, 60),
    freeShippingLabelAr: cleanText(obj.freeShippingLabelAr, base.freeShippingLabelAr, 48),
    reassuranceTextAr: cleanText(obj.reassuranceTextAr, base.reassuranceTextAr, 180),
    showHeaderSection: obj.showHeaderSection !== undefined ? Boolean(obj.showHeaderSection) : base.showHeaderSection,
    showSummaryBox: obj.showSummaryBox !== undefined ? Boolean(obj.showSummaryBox) : base.showSummaryBox,
    showOriginalPriceComparison:
      obj.showOriginalPriceComparison !== undefined
        ? Boolean(obj.showOriginalPriceComparison)
        : base.showOriginalPriceComparison,
    showSavingsBadge: obj.showSavingsBadge !== undefined ? Boolean(obj.showSavingsBadge) : base.showSavingsBadge,
    showReassuranceNote:
      obj.showReassuranceNote !== undefined ? Boolean(obj.showReassuranceNote) : base.showReassuranceNote,
    showCommuneField: obj.showCommuneField !== undefined ? Boolean(obj.showCommuneField) : base.showCommuneField,
    requireDeliveryAddress:
      obj.requireDeliveryAddress !== undefined ? Boolean(obj.requireDeliveryAddress) : base.requireDeliveryAddress,
    compactMode: obj.compactMode !== undefined ? Boolean(obj.compactMode) : base.compactMode,
    defaultDeliveryType,
  };
}
