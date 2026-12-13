/**
 * ORVA Store Page Builder v2 — Non-Destructive Bidirectional Sync Bridge (v3 <-> v4)
 *
 * Keeps `PageSchema` (v4 AST) and `ProductPageLayoutConfig` (v3) synchronized cleanly
 * without ever destroying custom AST sections, micro-blocks (`free_shipping_notice`,
 * `price_display`, `text`), SVG shape dividers, gallery dot controls, display conditions,
 * responsive overrides, or themeOverrides.
 */

import {
  ALL_LAYOUT_SECTIONS,
  DEFAULT_DESKTOP_SECTION_ORDER,
  DEFAULT_MOBILE_SECTION_ORDER,
  type DesktopLayoutMode,
  type LandingRichBlock,
  type ProductFaqItem,
  type ProductPageLayoutConfig,
  type ProductPageSectionId,
  type ProductPageTemplateStyle,
  type SectionStyleOverride,
} from "@/lib/repository/layout-types";
import { type CodFormCustomizationConfig, sanitizeCodFormConfig } from "@/lib/settings/storefront-theme";

import type { BlockNode, PageSchema, SectionNode, Settings } from "./types";

const KNOWN_SECTION_IDS = new Set<ProductPageSectionId>(ALL_LAYOUT_SECTIONS.map((s) => s.id));
const SECTION_LABELS = new Map<ProductPageSectionId, string>(ALL_LAYOUT_SECTIONS.map((s) => [s.id, s.labelAr]));

const LEGACY_SKIP_KEYS = new Set<string>([
  "desktopSectionOrder",
  "mobileSectionOrder",
  "showRelatedProducts",
  "showDescription",
  "showFeatures",
  "showBenefits",
  "showSpecs",
  "showPromoBanner",
  "showReviews",
  "showFaq",
  "sectionStyles",
  "faqItems",
  "landingBlocks",
]);

function clonePlain<T>(val: T): T {
  return val === undefined || val === null ? val : (JSON.parse(JSON.stringify(val)) as T);
}

function getLegacyBag(doc: PageSchema): Record<string, unknown> {
  const raw = doc.settings?.legacy;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function extractLegacyBagFromConfig(config: ProductPageLayoutConfig): Record<string, unknown> {
  const bag: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config as unknown as Record<string, unknown>)) {
    if (!LEGACY_SKIP_KEYS.has(k) && v !== undefined) {
      bag[k] = clonePlain(v);
    }
  }
  return bag;
}

function isKnownSectionId(value: string): value is ProductPageSectionId {
  return KNOWN_SECTION_IDS.has(value as ProductPageSectionId);
}

function sectionIdFromSection(section: SectionNode): ProductPageSectionId | null {
  if (isKnownSectionId(section.type)) return section.type;
  if (section.id.startsWith("sec_")) {
    const stripped = section.id.slice(4);
    if (isKnownSectionId(stripped)) return stripped;
  }
  return null;
}

function isLegacySectionVisibleInConfig(cfg: ProductPageLayoutConfig, sectionId: ProductPageSectionId): boolean {
  switch (sectionId) {
    case "relatedProducts":
      return cfg.showRelatedProducts;
    case "description":
      return cfg.showDescription;
    case "features":
      return cfg.showFeatures;
    case "benefits":
      return cfg.showBenefits;
    case "specs":
      return cfg.showSpecs !== false;
    case "promoBanner":
      return cfg.showPromoBanner !== false;
    case "reviews":
      return cfg.showReviews !== false;
    case "faq":
      return cfg.showFaq !== false;
    default:
      return true;
  }
}

export interface PageStylePatch {
  templateStyle?: ProductPageTemplateStyle;
  desktopLayoutMode?: DesktopLayoutMode;
  promoCountdownTextAr?: string;
  codFormConfig?: CodFormCustomizationConfig;
}

export function readSchemaTemplateStyle(
  doc: PageSchema,
  fallback: ProductPageTemplateStyle = "cod_landing",
): ProductPageTemplateStyle {
  const legacy = getLegacyBag(doc);
  const raw = doc.settings?.templateStyle ?? legacy.templateStyle;
  if (raw === "storefront_classic") return "storefront_classic";
  if (raw === "cod_landing") return "cod_landing";
  return fallback;
}

export function readSchemaDesktopLayoutMode(doc: PageSchema, fallback: DesktopLayoutMode = "split"): DesktopLayoutMode {
  const legacy = getLegacyBag(doc);
  const raw = doc.settings?.desktopLayoutMode ?? legacy.desktopLayoutMode;
  if (raw === "stacked") return "stacked";
  if (raw === "split") return "split";
  return fallback;
}

export function readSchemaPromoCountdown(doc: PageSchema, fallback = ""): string {
  const promoSec = doc.sections.find((s) => s.id === "sec_promoBanner" || s.type === "promoBanner");
  if (typeof promoSec?.settings.countdownTextAr === "string") {
    return promoSec.settings.countdownTextAr;
  }
  if (typeof doc.settings?.promoCountdownTextAr === "string") {
    return doc.settings.promoCountdownTextAr;
  }
  const legacy = getLegacyBag(doc);
  if (typeof legacy.promoCountdownTextAr === "string") {
    return legacy.promoCountdownTextAr;
  }
  return fallback;
}

export function writeSchemaPageStyle(doc: PageSchema, patch: PageStylePatch): PageSchema {
  const currentLegacy = getLegacyBag(doc);
  const nextLegacy: Record<string, unknown> = { ...currentLegacy };
  const nextSettings: Record<string, unknown> = { ...(doc.settings ?? {}) };

  if (patch.templateStyle !== undefined) {
    nextSettings.templateStyle = patch.templateStyle;
    nextLegacy.templateStyle = patch.templateStyle;
  }
  if (patch.desktopLayoutMode !== undefined) {
    nextSettings.desktopLayoutMode = patch.desktopLayoutMode;
    nextLegacy.desktopLayoutMode = patch.desktopLayoutMode;
  }
  if (patch.promoCountdownTextAr !== undefined) {
    nextSettings.promoCountdownTextAr = patch.promoCountdownTextAr;
    nextLegacy.promoCountdownTextAr = patch.promoCountdownTextAr;
  }
  if (patch.codFormConfig !== undefined) {
    nextLegacy.codFormConfig = clonePlain(patch.codFormConfig);
  }

  nextSettings.legacy = nextLegacy;

  const nextSections =
    patch.promoCountdownTextAr === undefined
      ? doc.sections
      : doc.sections.map((section) =>
          section.id === "sec_promoBanner" || section.type === "promoBanner"
            ? {
                ...section,
                settings: {
                  ...section.settings,
                  countdownTextAr: patch.promoCountdownTextAr,
                },
              }
            : section,
        );

  return {
    ...doc,
    settings: nextSettings,
    sections: nextSections,
  };
}

function applyLegacyStyleOverrideToSettings(base: Settings, override: SectionStyleOverride | undefined): Settings {
  if (!override) return { ...base };
  const next: Settings = { ...base };
  if (override.backgroundColor !== undefined) next["style.backgroundColor"] = override.backgroundColor;
  if (override.textColor !== undefined) next["style.textColor"] = override.textColor;
  if (override.borderRadius !== undefined) next["style.radius"] = override.borderRadius;

  const pad: Record<string, number> = {};
  if (override.paddingTop !== undefined) pad.top = override.paddingTop;
  if (override.paddingRight !== undefined) pad.right = override.paddingRight;
  if (override.paddingBottom !== undefined) pad.bottom = override.paddingBottom;
  if (override.paddingLeft !== undefined) pad.left = override.paddingLeft;
  if (Object.keys(pad).length > 0) next["style.padding"] = pad;

  const margin: Record<string, number> = {};
  if (override.marginTop !== undefined) margin.top = override.marginTop;
  if (override.marginRight !== undefined) margin.right = override.marginRight;
  if (override.marginBottom !== undefined) margin.bottom = override.marginBottom;
  if (override.marginLeft !== undefined) margin.left = override.marginLeft;
  if (Object.keys(margin).length > 0) next["style.margin"] = margin;

  return next;
}

function mergeFaqItemsIntoBlocks(
  existingBlocks: BlockNode[],
  faqItems: readonly ProductFaqItem[] | undefined,
): BlockNode[] {
  if (!Array.isArray(faqItems)) return existingBlocks;
  const byId = new Map<string, BlockNode>();
  for (const b of existingBlocks) {
    if (b.type === "faq_item") byId.set(b.id, b);
  }
  const nonFaqBlocks = existingBlocks.filter((b) => b.type !== "faq_item");
  const updatedFaqs: BlockNode[] = faqItems.slice(0, 20).map((item, idx) => {
    const id = item.id ? String(item.id) : `faq_${idx + 1}`;
    const prev = byId.get(id);
    return {
      ...(prev ?? { id, type: "faq_item", settings: {} }),
      id,
      type: "faq_item",
      settings: {
        ...(prev?.settings ?? {}),
        question: item.question,
        answer: item.answer,
      },
    };
  });
  return [...updatedFaqs, ...nonFaqBlocks];
}

function mergeLandingBlocksIntoBlocks(
  existingBlocks: BlockNode[],
  landingBlocks: readonly LandingRichBlock[] | undefined,
): BlockNode[] {
  if (!Array.isArray(landingBlocks)) return existingBlocks;
  const byId = new Map<string, BlockNode>();
  for (const b of existingBlocks) {
    if (b.type.startsWith("landing_")) byId.set(b.id, b);
  }
  const customAstBlocks = existingBlocks.filter((b) => !b.type.startsWith("landing_"));
  const updatedLanding: BlockNode[] = landingBlocks.map((blk, idx) => {
    const id = blk.id ? String(blk.id) : `blk_${idx + 1}`;
    const prev = byId.get(id);
    return {
      ...(prev ?? { id, type: `landing_${blk.type}`, settings: {} }),
      id,
      type: `landing_${blk.type}`,
      settings: {
        ...(prev?.settings ?? {}),
        titleAr: blk.titleAr,
        ...(blk.bodyAr !== undefined ? { bodyAr: blk.bodyAr } : {}),
        ...(blk.imageUrl !== undefined ? { imageUrl: blk.imageUrl } : {}),
        ...(blk.badgeAr !== undefined
          ? { badgeAr: blk.badgeAr, "badge.enabled": true, "badge.text": blk.badgeAr }
          : {}),
        ...(blk.ctaLabelAr !== undefined ? { ctaLabelAr: blk.ctaLabelAr } : {}),
        ...(blk.items !== undefined ? { items: [...blk.items] } : {}),
        ...(blk.beforeLabelAr !== undefined ? { beforeLabelAr: blk.beforeLabelAr } : {}),
        ...(blk.afterLabelAr !== undefined ? { afterLabelAr: blk.afterLabelAr } : {}),
        ...(blk.beforePoints !== undefined ? { beforePoints: [...blk.beforePoints] } : {}),
        ...(blk.afterPoints !== undefined ? { afterPoints: [...blk.afterPoints] } : {}),
      },
    };
  });
  return [...updatedLanding, ...customAstBlocks];
}

/**
 * Merges a legacy ProductPageLayoutConfig update INTO an existing PageSchema v4 AST
 * without destroying custom sections, micro-blocks, dividers, gallery dots, or responsive overrides.
 */
export function mergeLegacyConfigIntoSchema(doc: PageSchema, nextConfig: ProductPageLayoutConfig): PageSchema {
  const desktopOrder =
    Array.isArray(nextConfig.desktopSectionOrder) && nextConfig.desktopSectionOrder.length > 0
      ? nextConfig.desktopSectionOrder
      : DEFAULT_DESKTOP_SECTION_ORDER;

  const existingBySectionId = new Map<ProductPageSectionId, SectionNode>();
  const customSections: SectionNode[] = [];

  for (const section of doc.sections) {
    const knownId = sectionIdFromSection(section);
    if (knownId && !existingBySectionId.has(knownId)) {
      existingBySectionId.set(knownId, section);
    } else {
      customSections.push(section);
    }
  }

  const orderedKnownSections: SectionNode[] = desktopOrder.map((secId) => {
    const prev = existingBySectionId.get(secId);
    const isOrderForm = secId === "orderForm";
    const visible = isOrderForm ? true : isLegacySectionVisibleInConfig(nextConfig, secId);

    const baseNode: SectionNode = prev
      ? clonePlain(prev)
      : {
          id: `sec_${secId}`,
          type: secId,
          label: SECTION_LABELS.get(secId) ?? secId,
          visible,
          locked: isOrderForm,
          settings: {},
          responsive: {},
          blocks: [],
          ...(secId === "faq" ? { maxBlocks: 20 } : {}),
        };

    baseNode.visible = visible;
    baseNode.settings = applyLegacyStyleOverrideToSettings(baseNode.settings, nextConfig.sectionStyles?.[secId]);

    if (secId === "gallery" && nextConfig.galleryStudioBackground) {
      baseNode.settings.studioBackground = nextConfig.galleryStudioBackground;
    }

    if (secId === "title") {
      if (nextConfig.showTitleBadge !== undefined) baseNode.settings.showBadge = nextConfig.showTitleBadge;
      if (nextConfig.showTitleRating !== undefined) baseNode.settings.showRating = nextConfig.showTitleRating;
      if (nextConfig.showTitleSubtitle !== undefined) baseNode.settings.showSubtitle = nextConfig.showTitleSubtitle;
      if (nextConfig.showTitlePriceBox !== undefined) baseNode.settings.showPriceBox = nextConfig.showTitlePriceBox;
      if (nextConfig.showTitleTrustStrip !== undefined)
        baseNode.settings.showTrustStrip = nextConfig.showTitleTrustStrip;
      if (nextConfig.showTitleQuickCta !== undefined) baseNode.settings.showQuickCta = nextConfig.showTitleQuickCta;
    }

    if (secId === "orderForm" && nextConfig.showCommuneOfficeNotice !== undefined) {
      baseNode.settings.showCommuneOfficeNotice = nextConfig.showCommuneOfficeNotice;
    }

    if (secId === "promoBanner") {
      if (nextConfig.promoCountdownTextAr !== undefined) {
        baseNode.settings.countdownTextAr = nextConfig.promoCountdownTextAr;
      }
      baseNode.blocks = mergeLandingBlocksIntoBlocks(baseNode.blocks, nextConfig.landingBlocks);
    }

    if (secId === "faq") {
      baseNode.blocks = mergeFaqItemsIntoBlocks(baseNode.blocks, nextConfig.faqItems);
    }

    return baseNode;
  });

  const mobileOrder =
    Array.isArray(nextConfig.mobileSectionOrder) && nextConfig.mobileSectionOrder.length > 0
      ? nextConfig.mobileSectionOrder
      : DEFAULT_MOBILE_SECTION_ORDER;

  const mobileIds = [
    ...mobileOrder.map((id) => existingBySectionId.get(id)?.id ?? `sec_${id}`),
    ...customSections.map((s) => s.id),
  ];

  const legacyBag = extractLegacyBagFromConfig(nextConfig);

  return {
    ...doc,
    sections: [...orderedKnownSections, ...customSections],
    mobileSectionOrder: mobileIds,
    settings: {
      ...(doc.settings ?? {}),
      templateStyle: nextConfig.templateStyle ?? readSchemaTemplateStyle(doc),
      desktopLayoutMode: nextConfig.desktopLayoutMode,
      ...(nextConfig.promoCountdownTextAr !== undefined
        ? { promoCountdownTextAr: nextConfig.promoCountdownTextAr }
        : {}),
      legacy: legacyBag,
    },
  };
}

function extractStyleOverrideFromSettings(settings: Settings): SectionStyleOverride | null {
  const out: SectionStyleOverride = {};
  const bg = settings["style.backgroundColor"];
  if (typeof bg === "string" && bg.trim() && bg !== "transparent") out.backgroundColor = bg.trim();

  const text = settings["style.textColor"];
  if (typeof text === "string" && text.trim()) out.textColor = text.trim();

  const radius = settings["style.radius"];
  if (typeof radius === "number" && Number.isFinite(radius)) out.borderRadius = Math.max(0, Math.round(radius));

  const pad = settings["style.padding"];
  if (pad && typeof pad === "object") {
    const p = pad as Record<string, unknown>;
    if (typeof p.top === "number" && Number.isFinite(p.top)) out.paddingTop = p.top;
    if (typeof p.right === "number" && Number.isFinite(p.right)) out.paddingRight = p.right;
    if (typeof p.bottom === "number" && Number.isFinite(p.bottom)) out.paddingBottom = p.bottom;
    if (typeof p.left === "number" && Number.isFinite(p.left)) out.paddingLeft = p.left;
  }

  const margin = settings["style.margin"];
  if (margin && typeof margin === "object") {
    const m = margin as Record<string, unknown>;
    if (typeof m.top === "number" && Number.isFinite(m.top)) out.marginTop = m.top;
    if (typeof m.right === "number" && Number.isFinite(m.right)) out.marginRight = m.right;
    if (typeof m.bottom === "number" && Number.isFinite(m.bottom)) out.marginBottom = m.bottom;
    if (typeof m.left === "number" && Number.isFinite(m.left)) out.marginLeft = m.left;
  }

  return Object.keys(out).length > 0 ? out : null;
}

export interface GlobalDesignSourceCandidate {
  pageSchemaDraft?: PageSchema | null;
  pageSchema?: PageSchema | null;
  layoutDraft?: ProductPageLayoutConfig | null;
  layout?: ProductPageLayoutConfig | null;
}

function readCandidateDesignTimestamp(candidate: GlobalDesignSourceCandidate): number {
  const schema = candidate.pageSchemaDraft ?? candidate.pageSchema;
  const rawTs = schema?.settings?.designUpdatedAt;
  if (typeof rawTs === "string") {
    const parsed = Date.parse(rawTs);
    if (Number.isFinite(parsed)) return parsed;
  }
  const legacyTs = (candidate.layoutDraft ?? candidate.layout)?.updatedAt;
  if (typeof legacyTs === "string") {
    const parsed = Date.parse(legacyTs);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/**
 * Selects the canonical source product when opening `"global_default"` ("All Products"):
 * 1) Latest product whose active schema/draft is stamped with `designScope === "global_default"`
 * 2) Otherwise the first product that has any saved schema or layout
 * 3) Otherwise the first product in the catalog
 */
export function resolveGlobalSourceProduct<T extends GlobalDesignSourceCandidate>(
  products: readonly T[],
): T | undefined {
  if (products.length === 0) return undefined;

  let bestGlobal: T | undefined;
  let bestGlobalTs = -1;
  let firstWithDesign: T | undefined;

  for (const candidate of products) {
    const schema = candidate.pageSchemaDraft ?? candidate.pageSchema;
    const hasDesign = Boolean(schema ?? candidate.layoutDraft ?? candidate.layout);
    if (hasDesign && !firstWithDesign) {
      firstWithDesign = candidate;
    }
    if (schema?.settings?.designScope === "global_default") {
      const ts = readCandidateDesignTimestamp(candidate);
      if (!bestGlobal || ts >= bestGlobalTs) {
        bestGlobal = candidate;
        bestGlobalTs = ts;
      }
    }
  }

  return bestGlobal ?? firstWithDesign ?? products[0];
}

/**
 * Derives a synchronized ProductPageLayoutConfig (v3) from PageSchema (v4)
 * so legacy storefront renderers and APIs always stay up to date.
 */
export function syncSchemaToLegacyConfig(
  doc: PageSchema,
  baseConfig: ProductPageLayoutConfig,
): ProductPageLayoutConfig {
  const knownDesktopOrder: ProductPageSectionId[] = [];
  const seenDesktop = new Set<ProductPageSectionId>();
  const visibilityMap = new Map<ProductPageSectionId, boolean>();
  const sectionStyles: Partial<Record<ProductPageSectionId, SectionStyleOverride>> = {};

  let galleryStudioBackground = baseConfig.galleryStudioBackground ?? "default";
  let showTitleBadge = baseConfig.showTitleBadge;
  let showTitleRating = baseConfig.showTitleRating;
  let showTitleSubtitle = baseConfig.showTitleSubtitle;
  let showTitlePriceBox = baseConfig.showTitlePriceBox;
  let showTitleTrustStrip = baseConfig.showTitleTrustStrip;
  let showTitleQuickCta = baseConfig.showTitleQuickCta;
  let showCommuneOfficeNotice = baseConfig.showCommuneOfficeNotice;
  let promoCountdownTextAr = readSchemaPromoCountdown(doc, baseConfig.promoCountdownTextAr ?? "");
  let faqItems = baseConfig.faqItems;

  for (const section of doc.sections) {
    const secId = sectionIdFromSection(section);
    if (!secId) continue;

    if (!seenDesktop.has(secId)) {
      seenDesktop.add(secId);
      knownDesktopOrder.push(secId);
      visibilityMap.set(secId, section.visible);
    }

    const override = extractStyleOverrideFromSettings(section.settings);
    if (override) {
      sectionStyles[secId] = override;
    }

    if (secId === "gallery") {
      if (section.settings.studioBackground === "pure_white" || section.settings.studioBackground === "default") {
        galleryStudioBackground = section.settings.studioBackground;
      }
    }

    if (secId === "title") {
      if (typeof section.settings.showBadge === "boolean") showTitleBadge = section.settings.showBadge;
      if (typeof section.settings.showRating === "boolean") showTitleRating = section.settings.showRating;
      if (typeof section.settings.showSubtitle === "boolean") showTitleSubtitle = section.settings.showSubtitle;
      if (typeof section.settings.showPriceBox === "boolean") showTitlePriceBox = section.settings.showPriceBox;
      if (typeof section.settings.showTrustStrip === "boolean") showTitleTrustStrip = section.settings.showTrustStrip;
      if (typeof section.settings.showQuickCta === "boolean") showTitleQuickCta = section.settings.showQuickCta;
    }

    if (secId === "orderForm" && typeof section.settings.showCommuneOfficeNotice === "boolean") {
      showCommuneOfficeNotice = section.settings.showCommuneOfficeNotice;
    }

    if (secId === "promoBanner" && typeof section.settings.countdownTextAr === "string") {
      promoCountdownTextAr = section.settings.countdownTextAr;
    }

    if (secId === "faq") {
      const astFaqs = section.blocks
        .filter((b) => b.type === "faq_item")
        .map((b) => ({
          id: b.id,
          question: String(b.settings.question ?? ""),
          answer: String(b.settings.answer ?? ""),
        }))
        .filter((f) => f.question.trim().length > 0 || f.answer.trim().length > 0);
      if (astFaqs.length > 0) {
        faqItems = astFaqs;
      }
    }
  }

  for (const fallbackId of baseConfig.desktopSectionOrder) {
    if (!seenDesktop.has(fallbackId)) {
      seenDesktop.add(fallbackId);
      knownDesktopOrder.push(fallbackId);
    }
  }

  const nodeIdToSectionId = new Map<string, ProductPageSectionId>();
  for (const section of doc.sections) {
    const secId = sectionIdFromSection(section);
    if (secId) nodeIdToSectionId.set(section.id, secId);
  }

  const knownMobileOrder: ProductPageSectionId[] = [];
  const seenMobile = new Set<ProductPageSectionId>();
  for (const nodeId of doc.mobileSectionOrder ?? []) {
    const mapped =
      nodeIdToSectionId.get(nodeId) ??
      (nodeId.startsWith("sec_") && isKnownSectionId(nodeId.slice(4))
        ? (nodeId.slice(4) as ProductPageSectionId)
        : null);
    if (mapped && !seenMobile.has(mapped)) {
      seenMobile.add(mapped);
      knownMobileOrder.push(mapped);
    }
  }
  for (const fallbackId of baseConfig.mobileSectionOrder) {
    if (!seenMobile.has(fallbackId)) {
      seenMobile.add(fallbackId);
      knownMobileOrder.push(fallbackId);
    }
  }

  const legacyBag = getLegacyBag(doc);
  const codFormConfig =
    legacyBag.codFormConfig !== undefined
      ? sanitizeCodFormConfig(legacyBag.codFormConfig, baseConfig.codFormConfig)
      : baseConfig.codFormConfig;

  return {
    ...baseConfig,
    desktopSectionOrder: knownDesktopOrder,
    mobileSectionOrder: knownMobileOrder,
    showRelatedProducts: visibilityMap.get("relatedProducts") ?? false,
    showDescription: visibilityMap.get("description") ?? false,
    showFeatures: visibilityMap.get("features") ?? false,
    showBenefits: visibilityMap.get("benefits") ?? false,
    showSpecs: visibilityMap.get("specs") ?? false,
    showPromoBanner: visibilityMap.get("promoBanner") ?? false,
    showReviews: visibilityMap.get("reviews") ?? false,
    showFaq: visibilityMap.get("faq") ?? false,
    galleryStudioBackground,
    showTitleBadge,
    showTitleRating,
    showTitleSubtitle,
    showTitlePriceBox,
    showTitleTrustStrip,
    showTitleQuickCta,
    showCommuneOfficeNotice,
    promoCountdownTextAr,
    templateStyle: readSchemaTemplateStyle(doc, baseConfig.templateStyle ?? "cod_landing"),
    desktopLayoutMode: readSchemaDesktopLayoutMode(doc, baseConfig.desktopLayoutMode),
    ...(codFormConfig ? { codFormConfig } : {}),
    ...(faqItems ? { faqItems } : {}),
    sectionStyles: Object.keys(sectionStyles).length > 0 ? sectionStyles : undefined,
  };
}
