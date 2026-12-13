/**
 * ORVA Store — Phase 7C Product Page Layout Contracts & Types
 *
 * Defines the schema for storefront product-page visual configurations,
 * section ordering for Desktop vs Mobile, visibility toggles, and mock layout persistence.
 */

import type { CSSProperties } from "react";

import { type CodFormCustomizationConfig, sanitizeCodFormConfig } from "@/lib/settings/storefront-theme";

export type ProductPageSectionId =
  | "title"
  | "subtitle"
  | "gallery"
  | "orderForm"
  | "description"
  | "features"
  | "specs"
  | "promoBanner"
  | "benefits"
  | "reviews"
  | "faq"
  | "relatedProducts";

export type LandingRichBlockType =
  | "text"
  | "banner"
  | "benefit_highlight"
  | "countdown"
  | "hero_offer"
  | "before_after"
  | "comparison_table"
  | "how_it_works"
  | "trust_guarantee"
  | "stock_scarcity"
  | "studio_showcase";

export interface LandingRichBlock {
  id: string;
  type: LandingRichBlockType;
  titleAr: string;
  bodyAr?: string;
  imageUrl?: string;
  badgeAr?: string;
  ctaLabelAr?: string;
  items?: string[];
  beforeLabelAr?: string;
  afterLabelAr?: string;
  beforePoints?: string[];
  afterPoints?: string[];
}

export interface ProductReviewItem {
  id: string;
  author: string;
  wilaya?: string;
  rating: number;
  comment: string;
  verified?: boolean;
}

export interface ProductFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface SectionDescriptor {
  id: ProductPageSectionId;
  labelAr: string;
  descriptionAr: string;
  isEssential: boolean; // Essential sections (like orderForm) can NEVER be hidden
  defaultVisible: boolean;
}

export const ALL_LAYOUT_SECTIONS: readonly SectionDescriptor[] = [
  {
    id: "title",
    labelAr: "عنوان المنتج الرئيسي",
    descriptionAr: "الاسم الرسمي للباقة أو المنتج وسعر البيع البارز",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "subtitle",
    labelAr: "الشارة والوصف الفرعي",
    descriptionAr: "شارة الباقة والتعريف الموجز لمحتوى العرض",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "gallery",
    labelAr: "معرض الصور وصورة الغلاف",
    descriptionAr: "الصورة الرئيسية ومعرض الصور التوضيحية للسلعة",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "orderForm",
    labelAr: "نموذج الطلب السريع (Checkout)",
    descriptionAr: "إستمارة تأكيد الطلب السريع مع اختيار الولاية والبلدية وخيارات الاستلام",
    isEssential: true, // Cannot be disabled or hidden
    defaultVisible: true,
  },
  {
    id: "description",
    labelAr: "الوصف التفصيلي للمنتج",
    descriptionAr: "شرح كامل لمحتويات الباقة وطريقة الاستخدام",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "features",
    labelAr: "قائمة المميزات والقطع المرفقة",
    descriptionAr: "تفصيل الأدوات أو الملحقات برؤوس نقاط وأيقونات توضيحية",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "specs",
    labelAr: "جدول المواصفات المخصّص",
    descriptionAr: "عرض الحقول والخصائص الفنية للمنتج في جدول مرتب",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "promoBanner",
    labelAr: "بلوكات العرض وصور الهبوط الوصفية",
    descriptionAr: "إدراج صور بانر إعلانية طويلة أو عدّاد ندرة العرض داخل الصفحة",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "benefits",
    labelAr: "بطاقات الضمان ومزايا الشراء",
    descriptionAr: "حق المعاينة قبل الدفع، التوصيل السريع والدفع عند الاستلام",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "reviews",
    labelAr: "آراء وتقييمات الزبائن",
    descriptionAr: "شهادات العملاء الموثوقة لكل منتج",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "faq",
    labelAr: "الأسئلة الشائعة للمنتج",
    descriptionAr: "إجابات سريعة حول الاستخدام والضمان والتوصيل",
    isEssential: false,
    defaultVisible: true,
  },
  {
    id: "relatedProducts",
    labelAr: "المنتجات المقترحة (Cross-sell)",
    descriptionAr: "عرض الباقات البديلة أو الملحقات الإضافية في نهاية الصفحة",
    isEssential: false,
    defaultVisible: true,
  },
];

export type DesktopLayoutMode = "stacked" | "split";

export type ProductPageTemplateStyle = "cod_landing" | "storefront_classic";

/** Per-section box overrides authored in the designer inspector. Sides are physical, not logical. */
export interface SectionStyleOverride {
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  marginTop?: number;
  marginRight?: number;
  marginBottom?: number;
  marginLeft?: number;
  backgroundColor?: string;
  textColor?: string;
  borderRadius?: number;
}

export type SectionStyleMap = Partial<Record<ProductPageSectionId, SectionStyleOverride>>;

export interface ProductPageLayoutConfig {
  layoutVersion: number;
  productId: string; // Specific product ID or "global_default"
  templateStyle?: ProductPageTemplateStyle;
  desktopLayoutMode: DesktopLayoutMode; // "split" = gallery and form side-by-side on desktop
  desktopSectionOrder: ProductPageSectionId[];
  mobileSectionOrder: ProductPageSectionId[];
  showRelatedProducts: boolean;
  showDescription: boolean;
  showFeatures: boolean;
  showBenefits: boolean;
  showSpecs?: boolean;
  showPromoBanner?: boolean;
  showReviews?: boolean;
  showFaq?: boolean;
  showCommuneOfficeNotice?: boolean;
  showTitleBadge?: boolean;
  showTitleRating?: boolean;
  showTitleSubtitle?: boolean;
  showTitlePriceBox?: boolean;
  showTitleTrustStrip?: boolean;
  showTitleQuickCta?: boolean;
  galleryStudioBackground?: "default" | "pure_white";
  sectionStyles?: SectionStyleMap;
  landingBlocks?: LandingRichBlock[];
  reviews?: ProductReviewItem[];
  faqItems?: ProductFaqItem[];
  promoCountdownTextAr?: string;
  codFormConfig?: CodFormCustomizationConfig;
  updatedAt: string;
}

export const DEFAULT_DESKTOP_SECTION_ORDER: ProductPageSectionId[] = [
  "gallery",
  "orderForm",
  "title",
  "subtitle",
  "specs",
  "promoBanner",
  "description",
  "features",
  "benefits",
  "reviews",
  "faq",
  "relatedProducts",
];

export const DEFAULT_MOBILE_SECTION_ORDER: ProductPageSectionId[] = [
  "title",
  "subtitle",
  "gallery",
  "orderForm",
  "features",
  "specs",
  "promoBanner",
  "description",
  "benefits",
  "reviews",
  "faq",
  "relatedProducts",
];

export function createDefaultLayoutConfig(productId = "global_default"): ProductPageLayoutConfig {
  return {
    layoutVersion: 3,
    productId,
    templateStyle: "cod_landing",
    desktopLayoutMode: "split",
    desktopSectionOrder: [...DEFAULT_DESKTOP_SECTION_ORDER],
    mobileSectionOrder: [...DEFAULT_MOBILE_SECTION_ORDER],
    showRelatedProducts: true,
    showDescription: true,
    showFeatures: true,
    showBenefits: true,
    showSpecs: true,
    showPromoBanner: true,
    showReviews: true,
    showFaq: true,
    showCommuneOfficeNotice: true,
    showTitleBadge: true,
    showTitleRating: true,
    showTitleSubtitle: true,
    showTitlePriceBox: true,
    showTitleTrustStrip: true,
    showTitleQuickCta: true,
    galleryStudioBackground: "default",
    landingBlocks: [],
    reviews: [],
    faqItems: [],
    updatedAt: new Date().toISOString(),
  };
}

const VALID_BLOCK_TYPES = new Set<LandingRichBlockType>([
  "text",
  "banner",
  "benefit_highlight",
  "countdown",
  "hero_offer",
  "before_after",
  "comparison_table",
  "how_it_works",
  "trust_guarantee",
  "stock_scarcity",
  "studio_showcase",
]);

function sanitizeBlockList(raw: unknown): LandingRichBlock[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: LandingRichBlock[] = [];
  for (let i = 0; i < Math.min(raw.length, 14); i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawType = typeof rec.type === "string" ? rec.type.trim() : "banner";
    const blockType: LandingRichBlockType = VALID_BLOCK_TYPES.has(rawType as LandingRichBlockType)
      ? (rawType as LandingRichBlockType)
      : "banner";
    const titleAr = String(rec.titleAr ?? "")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, 140);
    const bodyAr = typeof rec.bodyAr === "string" ? rec.bodyAr.replace(/[<>]/g, "").trim().slice(0, 800) : undefined;
    if (!titleAr && !(blockType === "text" && bodyAr)) continue;
    const badgeAr = typeof rec.badgeAr === "string" ? rec.badgeAr.replace(/[<>]/g, "").trim().slice(0, 60) : undefined;
    const ctaLabelAr =
      typeof rec.ctaLabelAr === "string" ? rec.ctaLabelAr.replace(/[<>]/g, "").trim().slice(0, 50) : undefined;
    const imageUrlRaw = typeof rec.imageUrl === "string" ? rec.imageUrl.trim() : "";
    const imageUrl =
      imageUrlRaw.startsWith("/") || imageUrlRaw.startsWith("https://") || imageUrlRaw.startsWith("data:image/")
        ? imageUrlRaw.slice(0, 4000)
        : undefined;
    const cleanStringArray = (val: unknown) =>
      Array.isArray(val)
        ? val
            .map((v) =>
              String(v ?? "")
                .replace(/[<>]/g, "")
                .trim()
                .slice(0, 140),
            )
            .filter(Boolean)
            .slice(0, 8)
        : undefined;

    cleaned.push({
      id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim().slice(0, 48) : `blk_${i + 1}`,
      type: blockType,
      titleAr,
      ...(bodyAr ? { bodyAr } : {}),
      ...(badgeAr ? { badgeAr } : {}),
      ...(ctaLabelAr ? { ctaLabelAr } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(Array.isArray(rec.items) ? { items: cleanStringArray(rec.items) } : {}),
      ...(typeof rec.beforeLabelAr === "string"
        ? { beforeLabelAr: rec.beforeLabelAr.replace(/[<>]/g, "").trim().slice(0, 60) }
        : {}),
      ...(typeof rec.afterLabelAr === "string"
        ? { afterLabelAr: rec.afterLabelAr.replace(/[<>]/g, "").trim().slice(0, 60) }
        : {}),
      ...(Array.isArray(rec.beforePoints) ? { beforePoints: cleanStringArray(rec.beforePoints) } : {}),
      ...(Array.isArray(rec.afterPoints) ? { afterPoints: cleanStringArray(rec.afterPoints) } : {}),
    });
  }
  return cleaned;
}

const SECTION_STYLE_IDS = new Set<string>(ALL_LAYOUT_SECTIONS.map((section) => section.id));

const SPACING_KEYS = [
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
] as const satisfies readonly (keyof SectionStyleOverride)[];

const COLOR_KEYS = ["backgroundColor", "textColor"] as const satisfies readonly (keyof SectionStyleOverride)[];

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function toBoundedNumber(raw: unknown, max: number): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  return Math.round(Math.min(Math.max(raw, 0), max));
}

function sanitizeSectionStyles(raw: unknown): SectionStyleMap | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const cleaned: SectionStyleMap = {};
  for (const [sectionId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!SECTION_STYLE_IDS.has(sectionId) || !value || typeof value !== "object") continue;
    const rec = value as Record<string, unknown>;
    const style: SectionStyleOverride = {};
    for (const key of SPACING_KEYS) {
      const spacing = toBoundedNumber(rec[key], 200);
      if (spacing) style[key] = spacing;
    }
    const radius = toBoundedNumber(rec.borderRadius, 64);
    if (radius !== undefined) style.borderRadius = radius;
    for (const key of COLOR_KEYS) {
      const color = rec[key];
      if (typeof color === "string" && HEX_COLOR.test(color)) style[key] = color.toLowerCase();
    }
    if (Object.keys(style).length > 0) cleaned[sectionId as ProductPageSectionId] = style;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function getSectionStyleCss(style: SectionStyleOverride | undefined): CSSProperties | undefined {
  if (!style) return undefined;
  const { textColor, ...box } = style;
  const css: CSSProperties = { ...box };
  if (textColor) css.color = textColor;
  return Object.keys(css).length > 0 ? css : undefined;
}

/** Upgrades legacy v1 layout configs seamlessly while preserving custom ordering & visibility. */
export function normalizeProductPageLayout(
  raw: ProductPageLayoutConfig | null | undefined,
  productId = "global_default",
): ProductPageLayoutConfig {
  const base = createDefaultLayoutConfig(productId);
  if (!raw || typeof raw !== "object") return base;
  const mergeOrder = (existing: unknown, defaults: ProductPageSectionId[]): ProductPageSectionId[] => {
    const validSet = new Set<ProductPageSectionId>(defaults);
    const cleaned = Array.isArray(existing)
      ? existing.filter(
          (s): s is ProductPageSectionId => typeof s === "string" && validSet.has(s as ProductPageSectionId),
        )
      : [];
    const seen = new Set(cleaned);
    for (const d of defaults) {
      if (!seen.has(d)) cleaned.push(d);
    }
    return cleaned;
  };
  return {
    ...base,
    ...raw,
    layoutVersion: Math.max(3, Number(raw.layoutVersion) || 3),
    templateStyle: raw.templateStyle === "storefront_classic" ? "storefront_classic" : "cod_landing",
    desktopSectionOrder: mergeOrder(raw.desktopSectionOrder, DEFAULT_DESKTOP_SECTION_ORDER),
    mobileSectionOrder: mergeOrder(raw.mobileSectionOrder, DEFAULT_MOBILE_SECTION_ORDER),
    showSpecs: raw.showSpecs !== false,
    showPromoBanner: raw.showPromoBanner !== false,
    showReviews: raw.showReviews !== false,
    showFaq: raw.showFaq !== false,
    showCommuneOfficeNotice: raw.showCommuneOfficeNotice !== false,
    showTitleBadge: raw.showTitleBadge !== false,
    showTitleRating: raw.showTitleRating !== false,
    showTitleSubtitle: raw.showTitleSubtitle !== false,
    showTitlePriceBox: raw.showTitlePriceBox !== false,
    showTitleTrustStrip: raw.showTitleTrustStrip !== false,
    showTitleQuickCta: raw.showTitleQuickCta !== false,
    galleryStudioBackground: raw.galleryStudioBackground === "pure_white" ? "pure_white" : "default",
    sectionStyles: sanitizeSectionStyles(raw.sectionStyles),
    landingBlocks: sanitizeBlockList(raw.landingBlocks),
    reviews: Array.isArray(raw.reviews) ? raw.reviews.slice(0, 20) : [],
    faqItems: Array.isArray(raw.faqItems) ? raw.faqItems.slice(0, 20) : [],
    codFormConfig: raw.codFormConfig ? sanitizeCodFormConfig(raw.codFormConfig) : undefined,
  };
}

export interface ILayoutRepository {
  getLayoutConfig(productId?: string): Promise<ProductPageLayoutConfig>;
  saveLayoutConfig(config: ProductPageLayoutConfig): Promise<ProductPageLayoutConfig>;
  resetLayoutConfig(productId?: string): Promise<ProductPageLayoutConfig>;
  restoreDefaultLayout(productId?: string): Promise<ProductPageLayoutConfig>;
}
