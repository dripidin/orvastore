/**
 * ORVA Store Page Builder v2 — Default Component Registry Instance
 */

import { ComponentRegistry } from "../registry";
import { cmsSectionDefinitions } from "./cms-sections";
import { ecommerceBlockDefinitions } from "./ecommerce-blocks";
import { faqItemBlockDefinition, faqSectionDefinition } from "./faq-section";
import { productSectionDefinitions } from "./product-sections";
import { textBlockDefinition } from "./text-block";

export function createDefaultRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.register(textBlockDefinition);
  for (const def of ecommerceBlockDefinitions) {
    registry.register(def);
  }
  registry.register(faqItemBlockDefinition);
  registry.register(faqSectionDefinition);
  for (const def of productSectionDefinitions) {
    registry.register(def);
  }
  for (const def of cmsSectionDefinitions) {
    registry.register(def);
  }
  return registry;
}

export const defaultRegistry = createDefaultRegistry();

export { cmsSectionDefinitions } from "./cms-sections";
export {
  computePriceSummary,
  ecommerceBlockDefinitions,
  freeShippingNoticeBlockDefinition,
  priceDisplayBlockDefinition,
  type ResolvedPriceSummary,
} from "./ecommerce-blocks";
export { faqItemBlockDefinition, faqSectionDefinition } from "./faq-section";
export { productSectionDefinitions } from "./product-sections";
export { textBlockDefinition } from "./text-block";
