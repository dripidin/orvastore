/**
 * ORVA Store — Storefront Theme Templates & COD Form Customization Contracts
 *
 * Allows switching between "orva_classic" and "storefront_spree" (adapted cleanly from
 * the Spree storefront visual language to ORVA Base UI + Arabic RTL + Thmanyah), and
 * customizing the EmbeddedCodOrderForm look & options without altering checkout architecture.
 */

export type StoreThemeTemplateId = "orva_classic" | "storefront_spree";

export type StoreAccentPreset = "amber" | "obsidian" | "emerald" | "royal";

/** Contrast for the order form container. Used only when the form style is MONOCHROM. */
export type FormContrastPreset = "black" | "charcoal" | "store";

/**
 * Product page and order form look.
 * "default" is the colored page from before the monochrome pass.
 * "monochrome" grays the page and uses the form as the contrast area.
 * A missing value stays on "default" for existing stores.
 */
export type OrderFormStyle = "default" | "monochrome";

export interface StorefrontSpreeThemeConfig {
  accentPreset: StoreAccentPreset;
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
  /** Product-page blocks. Missing values stay visible for existing stores. */
  showPriceBefore: boolean;
  showPriceNow: boolean;
  showHeadline: boolean;
  showOfferTimer: boolean;
  showOrderForm: boolean;
  /** Home delivery vs office pickup. Off keeps the saved default fulfillment. */
  showDeliveryChoice: boolean;
  /** Optional street / neighborhood field. Off hides it and never requires it. */
  showCustomerAddress: boolean;
  /** "No pickup office in this commune" notice. Off never shows that banner. */
  showPickupOfficeWarning: boolean;
  /** Optional email field on COD checkout (kept false by default; post-purchase opt-in runs on confirmation). */
  showCustomerEmail?: boolean;
  /** Background and border of the order form only. Ignored unless formStyle is monochrome. */
  formContrast: FormContrastPreset;
  /** Colored page by default. MONOCHROM is an explicit choice. */
  formStyle: OrderFormStyle;
  /** Absolute end time (ISO). Null means the timer block stays off. */
  offerTimerEndsAt: string | null;
}

export const DEFAULT_SPREE_THEME_CONFIG: StorefrontSpreeThemeConfig = {
  accentPreset: "amber",
  heroHeadingAr: "عتاد الورش الاحترافي — الدفع عند الاستلام في 69 ولاية",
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
  showPriceBefore: true,
  showPriceNow: true,
  showHeadline: true,
  showOfferTimer: true,
  showOrderForm: true,
  showDeliveryChoice: true,
  showCustomerAddress: true,
  showPickupOfficeWarning: true,
  showCustomerEmail: false,
  formContrast: "black",
  formStyle: "default",
  offerTimerEndsAt: null,
};

const VALID_ACCENTS = new Set<StoreAccentPreset>(["amber", "obsidian", "emerald", "royal"]);
const VALID_FORM_CONTRAST = new Set<FormContrastPreset>(["black", "charcoal", "store"]);
const VALID_FORM_STYLES = new Set<OrderFormStyle>(["default", "monochrome"]);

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
  const base = { ...DEFAULT_COD_FORM_CONFIG, ...(current ?? {}) };
  if (!raw || typeof raw !== "object") return { ...base, offerTimerEndsAt: base.offerTimerEndsAt ?? null };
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

  const contrastRaw = typeof obj.formContrast === "string" ? obj.formContrast.trim() : base.formContrast;
  const formContrast: FormContrastPreset = VALID_FORM_CONTRAST.has(contrastRaw as FormContrastPreset)
    ? (contrastRaw as FormContrastPreset)
    : (base.formContrast ?? "black");

  const styleRaw = typeof obj.formStyle === "string" ? obj.formStyle.trim() : base.formStyle;
  const formStyle: OrderFormStyle = VALID_FORM_STYLES.has(styleRaw as OrderFormStyle)
    ? (styleRaw as OrderFormStyle)
    : "default";

  let offerTimerEndsAt: string | null = base.offerTimerEndsAt ?? null;
  if (obj.offerTimerEndsAt === null || obj.offerTimerEndsAt === "") {
    offerTimerEndsAt = null;
  } else if (typeof obj.offerTimerEndsAt === "string") {
    const parsed = Date.parse(obj.offerTimerEndsAt);
    offerTimerEndsAt = Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }

  const flag = (key: keyof CodFormCustomizationConfig, fallback: boolean): boolean => {
    if (obj[key] === undefined) return fallback;
    return Boolean(obj[key]);
  };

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
    showPriceBefore: flag("showPriceBefore", base.showPriceBefore !== false),
    showPriceNow: flag("showPriceNow", base.showPriceNow !== false),
    showHeadline: flag("showHeadline", base.showHeadline !== false),
    showOfferTimer: flag("showOfferTimer", base.showOfferTimer !== false),
    showOrderForm: flag("showOrderForm", base.showOrderForm !== false),
    showDeliveryChoice: flag("showDeliveryChoice", base.showDeliveryChoice !== false),
    showCustomerAddress: flag("showCustomerAddress", base.showCustomerAddress !== false),
    showPickupOfficeWarning: flag("showPickupOfficeWarning", base.showPickupOfficeWarning !== false),
    showCustomerEmail: flag("showCustomerEmail", base.showCustomerEmail === true),
    formContrast,
    formStyle,
    offerTimerEndsAt,
  };
}
