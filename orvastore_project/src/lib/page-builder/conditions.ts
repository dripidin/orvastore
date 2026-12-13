/**
 * ORVA Store Page Builder v2 — Declarative Visibility Condition Evaluator
 *
 * Evaluates merchant-configured display rules against live or mock product/store data
 * and active responsive viewport. Never hides locked sections or prevents editing in Studio.
 */

import { type DataContextValue, MOCK_PREVIEW_PRODUCT } from "./bindings";
import type { Breakpoint, Settings } from "./types";

export type VisibilityConditionRule =
  | "always"
  | "free_shipping_only"
  | "has_discount"
  | "in_stock_only"
  | "desktop_only"
  | "mobile_only";

export const VISIBILITY_CONDITION_LABELS: Record<VisibilityConditionRule, string> = {
  always: "دائماً ظاهر",
  free_shipping_only: "شحن مجاني فقط",
  has_discount: "عند وجود خصم فقط",
  in_stock_only: "متوفر في المخزون فقط",
  desktop_only: "سطح المكتب فقط",
  mobile_only: "الموبايل فقط",
};

const VALID_RULES = new Set<VisibilityConditionRule>([
  "always",
  "free_shipping_only",
  "has_discount",
  "in_stock_only",
  "desktop_only",
  "mobile_only",
]);

export function normalizeVisibilityRule(raw: unknown): VisibilityConditionRule {
  if (typeof raw === "string" && VALID_RULES.has(raw as VisibilityConditionRule)) {
    return raw as VisibilityConditionRule;
  }
  return "always";
}

export function evaluateDisplayCondition(
  settings: Settings,
  viewport: Breakpoint,
  ctx: DataContextValue,
): { visible: boolean; reason?: string } {
  const rule = normalizeVisibilityRule(settings["visibility.condition"]);
  if (rule === "always") {
    return { visible: true };
  }

  if (rule === "desktop_only") {
    return viewport === "desktop"
      ? { visible: true }
      : { visible: false, reason: VISIBILITY_CONDITION_LABELS.desktop_only };
  }

  if (rule === "mobile_only") {
    return viewport === "mobile"
      ? { visible: true }
      : { visible: false, reason: VISIBILITY_CONDITION_LABELS.mobile_only };
  }

  const product = ctx.product ?? (ctx.useMockFallback ? MOCK_PREVIEW_PRODUCT : null);

  if (rule === "free_shipping_only") {
    const mode = product?.shippingPolicy?.mode;
    const hasFreePolicy = typeof mode === "string" && mode !== "standard";
    const hasFreeVariant = Boolean(product?.variants?.some((v) => v.isAvailable && v.freeShippingOverride === true));
    return hasFreePolicy || hasFreeVariant
      ? { visible: true }
      : { visible: false, reason: VISIBILITY_CONDITION_LABELS.free_shipping_only };
  }

  if (rule === "has_discount") {
    const selling = Number(product?.sellingPrice ?? 0);
    const original = Number(product?.originalPrice ?? 0);
    const hasDiscount = Number.isFinite(original) && Number.isFinite(selling) && selling > 0 && original > selling;
    return hasDiscount ? { visible: true } : { visible: false, reason: VISIBILITY_CONDITION_LABELS.has_discount };
  }

  if (rule === "in_stock_only") {
    if (!product) {
      return { visible: false, reason: VISIBILITY_CONDITION_LABELS.in_stock_only };
    }
    const outOfStockFlag = product.showOutOfStock === true;
    const qtyZero = typeof product.stockQuantity === "number" && product.stockQuantity <= 0;
    return !outOfStockFlag && !qtyZero
      ? { visible: true }
      : { visible: false, reason: VISIBILITY_CONDITION_LABELS.in_stock_only };
  }

  return { visible: true };
}
