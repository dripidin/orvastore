/**
 * ORVA Store Page Builder v2 — Lossless v3 -> v4 Layout Migrator
 *
 * Pure, deterministic converter from flat `ProductPageLayoutConfig` (v3)
 * into versioned `PageSchema` (v4). Never mutates its input.
 */

import {
  ALL_LAYOUT_SECTIONS,
  DEFAULT_DESKTOP_SECTION_ORDER,
  DEFAULT_MOBILE_SECTION_ORDER,
  type LandingRichBlock,
  type ProductFaqItem,
  type ProductPageLayoutConfig,
  type ProductPageSectionId,
  type SectionStyleOverride,
} from "@/lib/repository/layout-types";

import { type BlockNode, type PageSchema, SCHEMA_VERSION, type SectionNode, type Settings } from "./types";

const MAX_FAQ_ITEMS = 20;
const SECTION_LABELS = new Map<ProductPageSectionId, string>(ALL_LAYOUT_SECTIONS.map((s) => [s.id, s.labelAr]));

function cloneJsonSafe<T>(val: T): T {
  if (val === undefined || val === null) return val;
  return JSON.parse(JSON.stringify(val)) as T;
}

function sectionIdToNodeId(sectionId: ProductPageSectionId): string {
  return `sec_${sectionId}`;
}

function mergeSectionOrder(
  order: readonly ProductPageSectionId[] | undefined,
  defaults: readonly ProductPageSectionId[],
): ProductPageSectionId[] {
  const valid = new Set<ProductPageSectionId>(defaults);
  const result: ProductPageSectionId[] = [];
  const seen = new Set<ProductPageSectionId>();

  if (Array.isArray(order)) {
    for (const item of order) {
      if (valid.has(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  for (const fallback of defaults) {
    if (!seen.has(fallback)) {
      seen.add(fallback);
      result.push(fallback);
    }
  }
  return result;
}

function isLegacySectionVisible(config: ProductPageLayoutConfig, sectionId: ProductPageSectionId): boolean {
  switch (sectionId) {
    case "relatedProducts":
      return config.showRelatedProducts;
    case "description":
      return config.showDescription;
    case "features":
      return config.showFeatures;
    case "benefits":
      return config.showBenefits;
    case "specs":
      return config.showSpecs !== false;
    case "promoBanner":
      return config.showPromoBanner !== false;
    case "reviews":
      return config.showReviews !== false;
    case "faq":
      return config.showFaq !== false;
    default:
      return true;
  }
}

function mapSectionStyleToSettings(style: SectionStyleOverride | undefined): Settings {
  if (!style) return {};
  const mapped: Settings = {};

  if (style.backgroundColor !== undefined) {
    mapped["style.backgroundColor"] = style.backgroundColor;
  }
  if (style.textColor !== undefined) {
    mapped["style.textColor"] = style.textColor;
  }
  if (style.borderRadius !== undefined) {
    mapped["style.radius"] = style.borderRadius;
  }

  const padding: Record<string, number> = {};
  if (style.paddingTop !== undefined) padding.top = style.paddingTop;
  if (style.paddingRight !== undefined) padding.right = style.paddingRight;
  if (style.paddingBottom !== undefined) padding.bottom = style.paddingBottom;
  if (style.paddingLeft !== undefined) padding.left = style.paddingLeft;
  if (Object.keys(padding).length > 0) {
    mapped["style.padding"] = padding;
  }

  const margin: Record<string, number> = {};
  if (style.marginTop !== undefined) margin.top = style.marginTop;
  if (style.marginRight !== undefined) margin.right = style.marginRight;
  if (style.marginBottom !== undefined) margin.bottom = style.marginBottom;
  if (style.marginLeft !== undefined) margin.left = style.marginLeft;
  if (Object.keys(margin).length > 0) {
    mapped["style.margin"] = margin;
  }

  return mapped;
}

function allocateUniqueId(candidate: string, seenIds: Set<string>): string {
  const base = candidate.trim() || "node";
  if (!seenIds.has(base)) {
    seenIds.add(base);
    return base;
  }
  let suffix = 2;
  while (seenIds.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  const unique = `${base}_${suffix}`;
  seenIds.add(unique);
  return unique;
}

function migrateFaqBlocks(faqItems: readonly ProductFaqItem[] | undefined, seenIds: Set<string>): BlockNode[] {
  if (!Array.isArray(faqItems) || faqItems.length === 0) return [];
  return faqItems.slice(0, MAX_FAQ_ITEMS).map((item, idx) => {
    const id = allocateUniqueId(item.id ? String(item.id) : `faq_${idx + 1}`, seenIds);
    return {
      id,
      type: "faq_item",
      settings: {
        question: item.question,
        answer: item.answer,
      },
    };
  });
}

function migrateLandingBlocks(
  landingBlocks: readonly LandingRichBlock[] | undefined,
  seenIds: Set<string>,
): BlockNode[] {
  if (!Array.isArray(landingBlocks) || landingBlocks.length === 0) return [];
  return landingBlocks.map((blk, idx) => {
    const id = allocateUniqueId(blk.id ? String(blk.id) : `blk_${idx + 1}`, seenIds);
    const settings: Settings = {
      titleAr: blk.titleAr,
      ...(blk.bodyAr !== undefined ? { bodyAr: blk.bodyAr } : {}),
      ...(blk.imageUrl !== undefined ? { imageUrl: blk.imageUrl } : {}),
      ...(blk.badgeAr !== undefined ? { badgeAr: blk.badgeAr } : {}),
      "badge.enabled": Boolean(blk.badgeAr),
      "badge.text": blk.badgeAr ?? "",
      ...(blk.ctaLabelAr !== undefined ? { ctaLabelAr: blk.ctaLabelAr } : {}),
      ...(blk.items !== undefined ? { items: [...blk.items] } : {}),
      ...(blk.beforeLabelAr !== undefined ? { beforeLabelAr: blk.beforeLabelAr } : {}),
      ...(blk.afterLabelAr !== undefined ? { afterLabelAr: blk.afterLabelAr } : {}),
      ...(blk.beforePoints !== undefined ? { beforePoints: [...blk.beforePoints] } : {}),
      ...(blk.afterPoints !== undefined ? { afterPoints: [...blk.afterPoints] } : {}),
    };
    return {
      id,
      type: `landing_${blk.type}`,
      settings,
    };
  });
}

const CORE_MIGRATED_KEYS = new Set<string>([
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

function extractLegacyPreservedBag(config: ProductPageLayoutConfig): Record<string, unknown> {
  const legacy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config as unknown as Record<string, unknown>)) {
    if (!CORE_MIGRATED_KEYS.has(key) && value !== undefined) {
      legacy[key] = cloneJsonSafe(value);
    }
  }
  return legacy;
}

export interface MigrateV3Options {
  pageId?: string;
  slug?: string;
  title?: string;
  status?: "draft" | "published";
}

/**
 * Deterministically converts a v3 ProductPageLayoutConfig into a PageSchema v4 AST.
 */
export function migrateLayoutV3(config: ProductPageLayoutConfig, options?: MigrateV3Options): PageSchema {
  const desktopOrder = mergeSectionOrder(config.desktopSectionOrder, DEFAULT_DESKTOP_SECTION_ORDER);
  const mobileOrder = mergeSectionOrder(config.mobileSectionOrder, DEFAULT_MOBILE_SECTION_ORDER);
  const seenBlockIds = new Set<string>();

  const sections: SectionNode[] = desktopOrder.map((sectionId) => {
    const isOrderForm = sectionId === "orderForm";
    const styleSettings = mapSectionStyleToSettings(config.sectionStyles?.[sectionId]);
    let blocks: BlockNode[] = [];
    if (sectionId === "faq") {
      blocks = migrateFaqBlocks(config.faqItems, seenBlockIds);
    } else if (sectionId === "promoBanner") {
      blocks = migrateLandingBlocks(config.landingBlocks, seenBlockIds);
    }

    const node: SectionNode = {
      id: sectionIdToNodeId(sectionId),
      type: sectionId,
      label: SECTION_LABELS.get(sectionId) ?? sectionId,
      visible: isOrderForm ? true : isLegacySectionVisible(config, sectionId),
      locked: isOrderForm,
      settings: styleSettings,
      responsive: {},
      blocks,
      ...(sectionId === "faq" ? { maxBlocks: MAX_FAQ_ITEMS } : {}),
    };
    return node;
  });

  const legacyBag = extractLegacyPreservedBag(config);
  const resolvedPageId = options?.pageId ?? `page_${config.productId || "global_default"}`;

  return {
    schemaVersion: SCHEMA_VERSION,
    id: resolvedPageId,
    slug: options?.slug ?? config.productId,
    title: options?.title ?? `تخطيط المنتج (${config.productId})`,
    templateType: "product",
    status: options?.status ?? "draft",
    themeOverrides: {},
    sections,
    mobileSectionOrder: mobileOrder.map(sectionIdToNodeId),
    settings: {
      legacy: legacyBag,
    },
  };
}
