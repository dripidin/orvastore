import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";

import type { ViewportMode } from "../types";

export const SPLIT_LEFT_COLUMN: readonly ProductPageSectionId[] = ["gallery", "title", "subtitle", "description"];

export const SPLIT_BELOW_SECTIONS: readonly ProductPageSectionId[] = [
  "specs",
  "promoBanner",
  "features",
  "benefits",
  "reviews",
  "faq",
  "relatedProducts",
];

type SectionVisibilityKey =
  | "showRelatedProducts"
  | "showDescription"
  | "showFeatures"
  | "showBenefits"
  | "showSpecs"
  | "showPromoBanner"
  | "showReviews"
  | "showFaq";

/** Sections without an entry here are always rendered and cannot be hidden. */
const SECTION_VISIBILITY_KEY: Partial<Record<ProductPageSectionId, SectionVisibilityKey>> = {
  relatedProducts: "showRelatedProducts",
  description: "showDescription",
  features: "showFeatures",
  benefits: "showBenefits",
  specs: "showSpecs",
  promoBanner: "showPromoBanner",
  reviews: "showReviews",
  faq: "showFaq",
};

export function isSectionVisible(config: ProductPageLayoutConfig, sectionId: ProductPageSectionId): boolean {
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

export function canHideSection(sectionId: ProductPageSectionId): boolean {
  return sectionId in SECTION_VISIBILITY_KEY;
}

export function setSectionVisible(
  config: ProductPageLayoutConfig,
  sectionId: ProductPageSectionId,
  visible: boolean,
): ProductPageLayoutConfig {
  const key = SECTION_VISIBILITY_KEY[sectionId];
  if (!key) return config;
  return { ...config, [key]: visible };
}

export function isSplitLayout(config: ProductPageLayoutConfig, viewport: ViewportMode): boolean {
  return viewport === "desktop" && config.desktopLayoutMode === "split";
}

/** Every section in canvas render order, hidden ones included. */
export function getTreeSectionOrder(config: ProductPageLayoutConfig, viewport: ViewportMode): ProductPageSectionId[] {
  if (isSplitLayout(config, viewport)) {
    return [...SPLIT_LEFT_COLUMN, "orderForm", ...SPLIT_BELOW_SECTIONS];
  }
  return viewport === "desktop" ? config.desktopSectionOrder : config.mobileSectionOrder;
}

/** Sections the canvas actually renders: tree order minus hidden sections. */
export function getRenderedSectionOrder(
  config: ProductPageLayoutConfig,
  viewport: ViewportMode,
): ProductPageSectionId[] {
  return getTreeSectionOrder(config, viewport).filter((id) => isSectionVisible(config, id));
}
