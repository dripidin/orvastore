/**
 * ORVA Store Page Builder — Shared type definitions
 */

import type { ProductPageSectionId } from "@/lib/repository/layout-types";

export type DesignerNodeType =
  | "section_title"
  | "section_subtitle"
  | "section_gallery"
  | "section_order_form"
  | "section_description"
  | "section_features"
  | "section_specs"
  | "section_promo_banner"
  | "section_benefits"
  | "section_reviews"
  | "section_faq"
  | "section_related_products";

export type ViewportMode = "desktop" | "tablet" | "mobile";

export type InspectorTab = "content" | "style" | "layout" | "landing" | "theme";

export interface SectionRegistryEntry {
  type: DesignerNodeType;
  sectionId: ProductPageSectionId;
  labelAr: string;
  descriptionAr: string;
  icon: string;
  isEssential: boolean;
  defaultVisible: boolean;
  defaultChildren?: DesignerNodeType[];
}
