/**
 * ORVA Store — Free Delivery Policy, Product Variants/Offers & Authoritative Shipping Pricing
 *
 * Shared contract & pure pricing helpers used by both storefront previews and the
 * authoritative server checkout verification action. Scoped cleanly for multi-tenant portability.
 */

import { calculateDeliveryTariff } from "@/lib/types/checkout";

export type ShippingPolicyMode = "standard" | "free_all" | "free_stopdesk" | "free_above_qty" | "free_above_amount";

export interface ProductShippingPolicy {
  mode: ShippingPolicyMode;
  /** Minimum order quantity required when mode === "free_above_qty". */
  minQuantity?: number;
  /** Minimum subtotal (DZD) required when mode === "free_above_amount". */
  minAmountDzd?: number;
  /** Custom Arabic badge text displayed on cards and product pages. */
  badgeTextAr?: string;
}

export interface ProductOptionGroup {
  id: string;
  name: string;
  values: string[];
}

export interface ProductVariantOffer {
  id: string;
  label: string;
  options?: Record<string, string>;
  quantity: number;
  priceDzd: number;
  originalPriceDzd?: number | null;
  stock?: number | null;
  freeShippingOverride?: boolean;
  badgeAr?: string;
  isAvailable: boolean;
}

export interface ProductCustomField {
  id: string;
  label: string;
  value: string;
  type: "text" | "number" | "boolean";
}

export const DEFAULT_SHIPPING_POLICY: ProductShippingPolicy = {
  mode: "standard",
  minQuantity: 2,
  minAmountDzd: 10000,
};

const VALID_SHIPPING_MODES = new Set<ShippingPolicyMode>([
  "standard",
  "free_all",
  "free_stopdesk",
  "free_above_qty",
  "free_above_amount",
]);

function clampPositiveInt(raw: unknown, fallback: number, min = 1, max = 100): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampNonNegativeAmount(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(10_000_000, Math.round(n)));
}

/** Validates and normalizes untrusted shipping policy input from forms or DB JSON. */
export function sanitizeShippingPolicy(raw: unknown): ProductShippingPolicy {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SHIPPING_POLICY };
  }
  const obj = raw as Record<string, unknown>;
  const modeRaw = typeof obj.mode === "string" ? obj.mode.trim() : "standard";
  const mode: ShippingPolicyMode = VALID_SHIPPING_MODES.has(modeRaw as ShippingPolicyMode)
    ? (modeRaw as ShippingPolicyMode)
    : "standard";
  const minQuantity = clampPositiveInt(obj.minQuantity, 2, 1, 50);
  const minAmountDzd = clampNonNegativeAmount(obj.minAmountDzd, 10000);
  const badgeTextAr =
    typeof obj.badgeTextAr === "string" && obj.badgeTextAr.trim() ? obj.badgeTextAr.trim().slice(0, 60) : undefined;

  return {
    mode,
    minQuantity,
    minAmountDzd,
    ...(badgeTextAr ? { badgeTextAr } : {}),
  };
}

/** Sanitizes option groups (e.g. Color, Size, Edition). */
export function sanitizeOptionGroups(raw: unknown): ProductOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductOptionGroup[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && out.length < 6; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 60) : "";
    if (!name) continue;
    const rawValues = Array.isArray(obj.values) ? obj.values : [];
    const values = Array.from(
      new Set(
        rawValues
          .map((v) =>
            String(v ?? "")
              .trim()
              .slice(0, 60),
          )
          .filter(Boolean),
      ),
    ).slice(0, 20);
    if (values.length === 0) continue;

    let id =
      typeof obj.id === "string"
        ? obj.id
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, "")
            .slice(0, 40)
        : "";
    if (!id || seenIds.has(id)) {
      id = `opt_${out.length + 1}`;
    }
    seenIds.add(id);
    out.push({ id, name, values });
  }
  return out;
}

/** Sanitizes variant/bundle offers while keeping prices strictly positive integers. */
export function sanitizeVariantOffers(raw: unknown): ProductVariantOffer[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductVariantOffer[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && out.length < 24; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 120) : "";
    const priceDzd = clampNonNegativeAmount(obj.priceDzd, 0);
    if (!label || priceDzd <= 0) continue;

    let id =
      typeof obj.id === "string"
        ? obj.id
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, "")
            .slice(0, 48)
        : "";
    if (!id || seenIds.has(id)) {
      id = `var_${out.length + 1}`;
    }
    seenIds.add(id);

    const optionsOut: Record<string, string> = {};
    if (obj.options && typeof obj.options === "object") {
      for (const [k, v] of Object.entries(obj.options as Record<string, unknown>)) {
        const cleanK = String(k).trim().slice(0, 60);
        const cleanV = String(v ?? "")
          .trim()
          .slice(0, 60);
        if (cleanK && cleanV) optionsOut[cleanK] = cleanV;
      }
    }

    const originalRaw = obj.originalPriceDzd == null ? null : clampNonNegativeAmount(obj.originalPriceDzd, 0);
    const originalPriceDzd = originalRaw && originalRaw > priceDzd ? originalRaw : null;
    const stockRaw =
      obj.stock === null || obj.stock === undefined || obj.stock === "" ? null : clampNonNegativeAmount(obj.stock, 0);
    const badgeAr = typeof obj.badgeAr === "string" && obj.badgeAr.trim() ? obj.badgeAr.trim().slice(0, 48) : undefined;

    out.push({
      id,
      label,
      ...(Object.keys(optionsOut).length > 0 ? { options: optionsOut } : {}),
      quantity: clampPositiveInt(obj.quantity, 1, 1, 20),
      priceDzd,
      originalPriceDzd,
      stock: stockRaw,
      freeShippingOverride: obj.freeShippingOverride === true,
      ...(badgeAr ? { badgeAr } : {}),
      isAvailable: obj.isAvailable !== false,
    });
  }
  return out;
}

/** Sanitizes product custom specification rows. */
export function sanitizeCustomFields(raw: unknown): ProductCustomField[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductCustomField[] = [];
  for (let i = 0; i < raw.length && out.length < 24; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 80) : "";
    const value =
      typeof obj.value === "string"
        ? obj.value.trim().slice(0, 240)
        : String(obj.value ?? "")
            .trim()
            .slice(0, 240);
    if (!label || !value) continue;
    const rawType = typeof obj.type === "string" ? obj.type.trim() : "text";
    const type: ProductCustomField["type"] = rawType === "number" || rawType === "boolean" ? rawType : "text";
    const id =
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, "")
            .slice(0, 40)
        : `spec_${out.length + 1}`;
    out.push({ id, label, value, type });
  }
  return out;
}

/** Generates a customer-facing Arabic shipping badge for storefront cards & headers. */
export function formatShippingBadgeAr(policy?: ProductShippingPolicy | null): string | null {
  if (!policy || policy.mode === "standard") return null;
  if (policy.badgeTextAr?.trim()) return policy.badgeTextAr.trim();

  switch (policy.mode) {
    case "free_all":
      return "توصيل مجاني";
    case "free_stopdesk":
      return "توصيل مجاني للمكتب";
    case "free_above_qty": {
      const qty = Math.max(1, policy.minQuantity ?? 2);
      return qty === 2 ? "توصيل مجاني عند طلب قطعتين+" : `توصيل مجاني من ${qty} قطع+`;
    }
    case "free_above_amount": {
      const amt = Math.max(0, policy.minAmountDzd ?? 10000);
      return `توصيل مجاني فوق ${new Intl.NumberFormat("fr-DZ").format(amt)} د.ج`;
    }
    default:
      return null;
  }
}

export interface DeliveryResolutionInput {
  wilayaCode: number;
  deliveryType: "DOMICILE" | "STOP_DESK";
  quantity?: number;
  subtotalDzd: number;
  shippingPolicy?: ProductShippingPolicy | null;
  variantFreeShippingOverride?: boolean;
}

export interface DeliveryResolutionResult {
  baseTariffDzd: number;
  shippingFeeDzd: number;
  isFreeShipping: boolean;
  reasonAr: string | null;
}

/**
 * Authoritatively computes the shipping fee (in DZD) for a wilaya + delivery method + product/offer rules.
 * Called on the storefront for live total previews and enforced on the server inside submitCodOrderAction.
 */
export function resolveAuthoritativeDeliveryFee(input: DeliveryResolutionInput): DeliveryResolutionResult {
  const baseTariffDzd = calculateDeliveryTariff(input.wilayaCode, input.deliveryType);
  const qty = Math.max(1, Math.round(Number(input.quantity ?? 1) || 1));
  const subtotal = Math.max(0, Number(input.subtotalDzd) || 0);
  const policy = input.shippingPolicy;

  if (input.variantFreeShippingOverride === true) {
    return {
      baseTariffDzd,
      shippingFeeDzd: 0,
      isFreeShipping: true,
      reasonAr: "توصيل مجاني مع هذا العرض",
    };
  }

  if (!policy || policy.mode === "standard") {
    return {
      baseTariffDzd,
      shippingFeeDzd: baseTariffDzd,
      isFreeShipping: false,
      reasonAr: null,
    };
  }

  if (policy.mode === "free_all") {
    return {
      baseTariffDzd,
      shippingFeeDzd: 0,
      isFreeShipping: true,
      reasonAr: policy.badgeTextAr ?? "توصيل مجاني 100%",
    };
  }

  if (policy.mode === "free_stopdesk" && input.deliveryType === "STOP_DESK") {
    return {
      baseTariffDzd,
      shippingFeeDzd: 0,
      isFreeShipping: true,
      reasonAr: policy.badgeTextAr ?? "توصيل مجاني لمكتب التوصيل",
    };
  }

  if (policy.mode === "free_above_qty" && qty >= Math.max(1, policy.minQuantity ?? 2)) {
    return {
      baseTariffDzd,
      shippingFeeDzd: 0,
      isFreeShipping: true,
      reasonAr: policy.badgeTextAr ?? "توصيل مجاني للكمية المختارة",
    };
  }

  if (policy.mode === "free_above_amount" && subtotal >= Math.max(0, policy.minAmountDzd ?? 10000)) {
    return {
      baseTariffDzd,
      shippingFeeDzd: 0,
      isFreeShipping: true,
      reasonAr: policy.badgeTextAr ?? "توصيل مجاني لقيمة الطلب",
    };
  }

  return {
    baseTariffDzd,
    shippingFeeDzd: baseTariffDzd,
    isFreeShipping: false,
    reasonAr: null,
  };
}

/** Resolves all server-authorized unit/bundle prices and validates a client-selected variant/quantity. */
export function resolveCatalogSelection(params: {
  basePriceDzd: number;
  alternatePriceDzd?: number | null;
  variants?: ProductVariantOffer[] | null;
  submittedPriceDzd: number;
  quantity?: number;
  variantId?: string | null;
}): {
  valid: boolean;
  quantity: number;
  matchedVariant: ProductVariantOffer | null;
  expectedSubtotalDzd: number;
} {
  const qty = Math.max(1, Math.min(20, Math.round(Number(params.quantity ?? 1) || 1)));
  const activeVariants = (params.variants ?? []).filter((v) => v.isAvailable);

  if (params.variantId) {
    const found = activeVariants.find((v) => v.id === params.variantId);
    if (!found) {
      return { valid: false, quantity: qty, matchedVariant: null, expectedSubtotalDzd: 0 };
    }
    if (found.stock !== null && found.stock !== undefined && found.stock <= 0) {
      return { valid: false, quantity: qty, matchedVariant: found, expectedSubtotalDzd: found.priceDzd };
    }
    const expected = found.priceDzd;
    return {
      valid: params.submittedPriceDzd === expected,
      quantity: found.quantity,
      matchedVariant: found,
      expectedSubtotalDzd: expected,
    };
  }

  const baseUnitPrices = [Math.round(params.basePriceDzd)];
  if (params.alternatePriceDzd && params.alternatePriceDzd > 0) {
    baseUnitPrices.push(Math.round(params.alternatePriceDzd));
  }

  for (const unit of baseUnitPrices) {
    if (params.submittedPriceDzd === unit * qty || (qty === 1 && params.submittedPriceDzd === unit)) {
      return {
        valid: true,
        quantity: qty,
        matchedVariant: null,
        expectedSubtotalDzd: unit * qty,
      };
    }
  }

  // Fallback match when client selected a bundle offer without explicit variantId
  const bundleMatch = activeVariants.find(
    (v) => v.priceDzd === params.submittedPriceDzd && v.quantity === qty && (v.stock == null || v.stock > 0),
  );
  if (bundleMatch) {
    return {
      valid: true,
      quantity: bundleMatch.quantity,
      matchedVariant: bundleMatch,
      expectedSubtotalDzd: bundleMatch.priceDzd,
    };
  }

  return {
    valid: false,
    quantity: qty,
    matchedVariant: null,
    expectedSubtotalDzd: baseUnitPrices[0] * qty,
  };
}
