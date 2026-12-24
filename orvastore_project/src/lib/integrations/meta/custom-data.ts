/**
 * ORVA Store — Shared Meta `custom_data` & `event_id` Builder
 *
 * Dual client/server safe module (zero server-only imports).
 * Guarantees Browser Pixel (`fbq`) and Server CAPI emit identical
 * `value`, `currency`, `order_id`, `payment_method`, and `event_id`.
 */

export const DEFAULT_META_USD_TO_DZD_RATE = 245;
export const META_ORDER_CURRENCY = "USD" as const;
export const META_ORDER_PAYMENT_METHOD = "COD" as const;

export type MetaCustomDataSkipReason =
  | "missing_order_id"
  | "no_usable_amount"
  | "amount_is_string"
  | "amount_not_finite"
  | "amount_negative"
  | "amount_invalid_type"
  | "usd_value_not_positive";

export interface MetaOrderCustomDataInput {
  orderId: string;
  subtotalDzd?: unknown;
  totalDzd?: unknown;
  usdToDzdRate?: number | null;
  contentId?: string | null;
  contentName?: string | null;
  extra?: Record<string, unknown>;
}

export interface MetaOrderCustomDataPayload extends Record<string, unknown> {
  currency: "USD";
  value: number;
  order_id: string;
  payment_method: "COD";
  content_type: "product";
  content_ids: string[];
  content_name?: string;
}

export type MetaOrderCustomDataResult =
  | {
      ok: true;
      basis: "subtotal" | "total";
      amountDzd: number;
      rate: number;
      customData: MetaOrderCustomDataPayload;
    }
  | {
      ok: false;
      reason: MetaCustomDataSkipReason;
    };

/** Builds the canonical deduplication `event_id` for `Purchase` on browser and server. */
export function buildMetaPurchaseEventId(orderNumber: string): string {
  return `purchase:${orderNumber.trim()}`;
}

/** Builds the canonical deduplication `event_id` for `OrderDelivered` on server. */
export function buildMetaDeliveredEventId(orderNumber: string): string {
  return `delivered:${orderNumber.trim()}`;
}

export type MetaFunnelEventPrefix = "vc" | "ic";

/** Builds a deduplication `event_id` shared between Browser Pixel and Server CAPI for `ViewContent` / `InitiateCheckout`. */
export function buildMetaFunnelEventId(prefix: MetaFunnelEventPrefix, nonce?: string): string {
  const cleanNonce = typeof nonce === "string" ? nonce.trim().replace(/[^A-Za-z0-9_-]/g, "") : "";
  if (cleanNonce) {
    return `${prefix}:${cleanNonce}`;
  }
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return `${prefix}:${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}:${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export interface MetaFunnelCustomDataInput {
  contentId: string;
  contentName?: string | null;
  valueDzd?: number | null;
  usdToDzdRate?: number | null;
}

export interface MetaFunnelCustomDataPayload {
  currency: "USD";
  value: number;
  content_type: "product";
  content_ids: string[];
  content_name?: string;
}

/** Builds identical Meta `custom_data` for `ViewContent` and `InitiateCheckout` on both browser and server. */
export function buildMetaFunnelCustomData(input: MetaFunnelCustomDataInput): MetaFunnelCustomDataPayload {
  const cleanContentId = typeof input.contentId === "string" ? input.contentId.trim() : "";
  const cleanContentName = typeof input.contentName === "string" ? input.contentName.trim() : "";
  const rate = resolveEffectiveRate(input.usdToDzdRate);
  const rawDzd =
    typeof input.valueDzd === "number" && Number.isFinite(input.valueDzd) && input.valueDzd > 0 ? input.valueDzd : 0;
  const valueUsd = rawDzd > 0 ? Number((rawDzd / rate).toFixed(2)) : 0;

  return {
    currency: META_ORDER_CURRENCY,
    value: Number.isFinite(valueUsd) && valueUsd > 0 ? valueUsd : 0,
    content_type: "product",
    content_ids: cleanContentId ? [cleanContentId] : [],
    ...(cleanContentName ? { content_name: cleanContentName } : {}),
  };
}

type AmountFieldValidation =
  | { kind: "valid"; value: number }
  | { kind: "empty" }
  | { kind: "invalid"; reason: Extract<MetaCustomDataSkipReason, `amount_${string}`> };

function validateAmountField(raw: unknown): AmountFieldValidation {
  if (raw === null || raw === undefined) return { kind: "empty" };
  if (typeof raw === "string") return { kind: "invalid", reason: "amount_is_string" };
  if (typeof raw !== "number") return { kind: "invalid", reason: "amount_invalid_type" };
  if (!Number.isFinite(raw)) return { kind: "invalid", reason: "amount_not_finite" };
  if (raw < 0) return { kind: "invalid", reason: "amount_negative" };
  if (raw === 0) return { kind: "empty" };
  return { kind: "valid", value: raw };
}

function resolveEffectiveRate(rate?: number | null): number {
  if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
    return rate;
  }
  return DEFAULT_META_USD_TO_DZD_RATE;
}

/**
 * Builds strict Meta `custom_data` shared by browser Pixel (`Purchase`) and server CAPI
 * (`Purchase` and `OrderDelivered`).
 */
export function buildMetaOrderCustomData(input: MetaOrderCustomDataInput): MetaOrderCustomDataResult {
  const cleanOrderId = typeof input.orderId === "string" ? input.orderId.trim() : "";
  if (!cleanOrderId) {
    return { ok: false, reason: "missing_order_id" };
  }

  let basis: "subtotal" | "total" | null = null;
  let amountDzd = 0;

  const subtotalCheck = validateAmountField(input.subtotalDzd);
  if (subtotalCheck.kind === "invalid") {
    return { ok: false, reason: subtotalCheck.reason };
  }
  if (subtotalCheck.kind === "valid") {
    basis = "subtotal";
    amountDzd = subtotalCheck.value;
  } else {
    const totalCheck = validateAmountField(input.totalDzd);
    if (totalCheck.kind === "invalid") {
      return { ok: false, reason: totalCheck.reason };
    }
    if (totalCheck.kind === "valid") {
      basis = "total";
      amountDzd = totalCheck.value;
    }
  }

  if (!basis || amountDzd <= 0) {
    return { ok: false, reason: "no_usable_amount" };
  }

  const rate = resolveEffectiveRate(input.usdToDzdRate);
  const valueUsd = Number((amountDzd / rate).toFixed(2));
  if (typeof valueUsd !== "number" || !Number.isFinite(valueUsd) || valueUsd <= 0) {
    return { ok: false, reason: "usd_value_not_positive" };
  }

  const cleanContentId = typeof input.contentId === "string" ? input.contentId.trim() : "";
  const cleanContentName = typeof input.contentName === "string" ? input.contentName.trim() : "";

  const customData: MetaOrderCustomDataPayload = {
    ...(input.extra ?? {}),
    currency: META_ORDER_CURRENCY,
    value: valueUsd,
    order_id: cleanOrderId,
    payment_method: META_ORDER_PAYMENT_METHOD,
    content_type: "product",
    content_ids: cleanContentId ? [cleanContentId] : [],
    ...(cleanContentName ? { content_name: cleanContentName } : {}),
  };

  return {
    ok: true,
    basis,
    amountDzd,
    rate,
    customData,
  };
}
