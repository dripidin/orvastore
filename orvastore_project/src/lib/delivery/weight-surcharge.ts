export interface WeightPricing {
  thresholdKg: number;
  homePerKgDzd: number;
  deskPerKgDzd: number;
  verified: boolean;
}

export const DEFAULT_WEIGHT_PRICING: WeightPricing = {
  thresholdKg: 3,
  homePerKgDzd: 100,
  deskPerKgDzd: 100,
  verified: false,
};

export interface WeightSurchargeResult {
  surchargeDzd: number;
  requiresWeight: boolean;
  billableKg: number;
  withinThreshold: boolean;
}

function nonNegative(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

export function normalizeWeightPricing(raw: unknown): WeightPricing {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    thresholdKg: nonNegative(record.thresholdKg, DEFAULT_WEIGHT_PRICING.thresholdKg),
    homePerKgDzd: nonNegative(record.homePerKgDzd, DEFAULT_WEIGHT_PRICING.homePerKgDzd),
    deskPerKgDzd: nonNegative(record.deskPerKgDzd, DEFAULT_WEIGHT_PRICING.deskPerKgDzd),
    verified: record.verified === true,
  };
}

/**
 * Extra parcel fee for the admin conversion flow.
 * Nothing is added at or under the courier threshold.
 * Above it, each started kilogram is billed at the home or desk rate.
 */
export function calculateWeightSurcharge(params: {
  weightKg: number | null;
  deliveryType: "DOMICILE" | "STOP_DESK";
  pricing: WeightPricing;
  totalQuantity: number;
}): WeightSurchargeResult {
  const requiresWeight = params.totalQuantity > 2;
  const weight = params.weightKg;
  if (weight == null || !Number.isFinite(weight) || weight < 0 || weight <= params.pricing.thresholdKg) {
    return { surchargeDzd: 0, requiresWeight, billableKg: 0, withinThreshold: true };
  }
  const billableKg = Math.ceil(weight - params.pricing.thresholdKg);
  const rate = params.deliveryType === "STOP_DESK" ? params.pricing.deskPerKgDzd : params.pricing.homePerKgDzd;
  return {
    surchargeDzd: billableKg * rate,
    requiresWeight,
    billableKg,
    withinThreshold: false,
  };
}
