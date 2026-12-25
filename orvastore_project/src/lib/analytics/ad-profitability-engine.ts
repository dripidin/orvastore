/**
 * ORVA Store — Per-Ad Delivered-Order Profitability Engine
 *
 * Implements the single-source-of-truth COD Ad Profitability model:
 * - Joins `ad_spend_daily` (USD + DZD) + `ads` creative catalog + `visits` + `orders`
 * - Business dates evaluated strictly in `Africa/Algiers` (`YYYY-MM-DD`); timestamps stored in UTC
 * - Orders & visits without `ad_id` aggregate into `Organic / Unknown` (`__organic__`) so totals reconcile 100%
 * - Never divides by zero: returns `null` for undefined ratios/CPAs
 * - Default sort: Cost Per Delivered Order ASC (`spend / delivered`)
 * - Guardrail badges: `too_early_to_judge`, `results_not_stable` (<20 delivered), `low_delivery` (<60%),
 *   `low_confirmation` (<50%), `above_break_even`, `profitable`, `losing_money`
 * - Computes Product Break-Even Delivered CPA per catalog product
 */

import { extractWilayaCode69 } from "@/lib/geo/algeria-69";
import type { OrvaOrder } from "@/lib/orva-api";
import { matchOrderToProduct, type Product } from "@/lib/repository/product-types";

const ALGIERS_YMD_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Algiers",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const ORGANIC_AD_BUCKET_KEY = "__organic__";

export function toAlgiersBusinessDate(value: Date | string = new Date()): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    return ALGIERS_YMD_FORMATTER.format(new Date());
  }
  return ALGIERS_YMD_FORMATTER.format(d);
}

export interface LandingVisitRecord {
  id: string;
  sessionId: string;
  visitorId: string | null;
  visitDate: string; // YYYY-MM-DD in Africa/Algiers
  adId: string | null;
  adName: string | null;
  adsetId: string | null;
  campaignId: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  fbclid: string | null;
  attributionSource: string;
  landingUrl: string | null;
  landingPath: string | null;
  referrer: string | null;
  device: "mobile" | "tablet" | "desktop";
  createdAtUtc: string;
}

export interface AdSpendDailyRecord {
  id?: string;
  spendDate: string; // YYYY-MM-DD in Africa/Algiers
  adId: string;
  adName: string;
  adsetId: string | null;
  adsetName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  accountCurrency: string;
  spendOriginal: number;
  spendUsd: number;
  usdToDzdRate: number;
  spendDzd: number;
  impressions: number;
  clicks: number;
  metaPurchases: number;
  updatedAtUtc?: string;
}

export interface AdCreativeCatalogRecord {
  adId: string;
  adName: string;
  adsetId: string | null;
  adsetName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  creativeThumbnail: string | null;
  previewUrl: string | null;
  effectiveStatus: string;
  productId: string | null;
  updatedAtUtc?: string;
}

export type AdProfitabilityRangePreset = "today" | "7d" | "30d" | "90d" | "custom";

export type AdGuardrailBadgeId =
  | "too_early_to_judge"
  | "results_not_stable"
  | "low_delivery"
  | "low_confirmation"
  | "above_break_even"
  | "profitable"
  | "losing_money";

export interface AdGuardrailBadge {
  id: AdGuardrailBadgeId;
  labelAr: string;
  labelEn: string;
  reasonAr: string;
  tone: "success" | "warning" | "danger" | "neutral";
}

export interface ProductBreakEvenSummary {
  productId: string;
  slug: string | null;
  sku: string;
  title: string;
  sellingPriceDzd: number;
  unitCogsDzd: number;
  avgShippingCostDzd: number;
  packagingCostDzd: number;
  confirmationCostDzd: number;
  returnAllocationPerDeliveredDzd: number;
  breakEvenDeliveredCpaDzd: number;
  targetDeliveredCpaDzd: number;
  deliveredOrders: number;
  returnedOrders: number;
}

export interface AdFunnelStep {
  stage: "visits" | "orders" | "confirmed" | "delivered";
  labelAr: string;
  count: number;
  stepConversionPct: number | null;
  fromTopPct: number | null;
  dropOffCount: number;
}

export interface AdDailyPoint {
  date: string; // YYYY-MM-DD (Africa/Algiers)
  spendDzd: number;
  spendUsd: number;
  visits: number;
  orders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  revenueDzd: number;
  costPerDeliveredDzd: number | null;
  realProfitDzd: number;
}

export interface AdWilayaBreakdownRow {
  wilayaCode: number | null;
  wilayaLabel: string;
  orders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  deliveryRatePct: number | null;
  revenueDzd: number;
}

export interface AdProfitabilityRow {
  adKey: string; // ad_id or "__organic__"
  adId: string | null;
  isOrganicBucket: boolean;
  adName: string;
  adsetId: string | null;
  adsetName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  effectiveStatus: string;
  matchedProductId: string | null;
  matchedProductTitle: string | null;
  spendDzd: number;
  spendUsd: number;
  spendSharePct: number | null;
  impressions: number;
  clicks: number;
  metaPurchases: number;
  visits: number;
  orders: number;
  confirmedOrders: number;
  shippedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  cancelledOrders: number;
  revenueDzd: number;
  cogsDzd: number;
  shippingCostDzd: number;
  returnCostDzd: number;
  packagingCostDzd: number;
  confirmationCostDzd: number;
  grossProfitDzd: number;
  realProfitDzd: number;
  profitPerDeliveredDzd: number | null;
  profitMarginPct: number | null;
  aovDzd: number | null;
  realRoas: number | null;
  conversionRatePct: number | null;
  visitToDeliveredPct: number | null;
  confirmationRatePct: number | null;
  deliveryRatePct: number | null;
  metaCpaDzd: number | null;
  costPerConfirmedDzd: number | null;
  costPerDeliveredDzd: number | null;
  costPerDeliveredUsd: number | null;
  cpaVsAvgPct: number | null;
  breakEvenDeliveredCpaDzd: number | null;
  badges: AdGuardrailBadge[];
  funnel: AdFunnelStep[];
  dailySeries: AdDailyPoint[];
  wilayaBreakdown: AdWilayaBreakdownRow[];
}

export interface AdProfitabilityOverview {
  since: string;
  until: string;
  totalSpendDzd: number;
  totalSpendUsd: number;
  totalVisits: number;
  totalOrders: number;
  confirmedOrders: number;
  shippedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  revenueDzd: number;
  totalCogsDzd: number;
  totalShippingCostDzd: number;
  totalReturnCostDzd: number;
  totalPackagingCostDzd: number;
  totalConfirmationCostDzd: number;
  realProfitDzd: number;
  profitMarginPct: number | null;
  aovDzd: number | null;
  confirmationRatePct: number | null;
  deliveryRatePct: number | null;
  visitToDeliveredPct: number | null;
  avgCostPerDeliveredDzd: number | null;
  avgCostPerDeliveredUsd: number | null;
  overallMetaCpaDzd: number | null;
}

export interface AdProfitabilityReport {
  rangePreset: AdProfitabilityRangePreset;
  since: string;
  until: string;
  overview: AdProfitabilityOverview;
  ads: AdProfitabilityRow[];
  funnel: AdFunnelStep[];
  dailySeries: AdDailyPoint[];
  productBreakEvens: ProductBreakEvenSummary[];
}

export interface ComputeAdProfitabilityInput {
  orders: OrvaOrder[];
  spendDaily: AdSpendDailyRecord[];
  visits: LandingVisitRecord[];
  adsCatalog?: Record<string, AdCreativeCatalogRecord>;
  products?: Product[];
  returnFeesByWilaya?: Record<number, number>;
  rangePreset?: AdProfitabilityRangePreset;
  customFrom?: string | null;
  customTo?: string | null;
  campaignIdFilter?: string | null;
  productIdFilter?: string | null;
  wilayaCodeFilter?: number | null;
  statusFilter?: string | null;
  defaultUnitCogsDzd?: number;
  defaultPackagingCostDzd?: number;
  confirmationCommissionDzd?: number;
  defaultReturnShippingLossDzd?: number;
  usdToDzdRate?: number;
  now?: Date;
}

const DEFAULT_PACK_COGS_FALLBACK: Record<string, { title: string; sku: string; sellingPrice: number; cogs: number }> = {
  prod_pack_1_pro: {
    title: "باك كومبريسار و المفاتيح 4 في 1",
    sku: "ORVA-P1-4950",
    sellingPrice: 4950,
    cogs: 2400,
  },
  prod_pack_2_elite: {
    title: "باك الفيسوز كراون CROWN 20V",
    sku: "ORVA-P2-12950",
    sellingPrice: 12950,
    cogs: 7200,
  },
  prod_pack_3_ultra: {
    title: "باك سودير كراون MMA-200 MINI",
    sku: "ORVA-P3-15950",
    sellingPrice: 15950,
    cogs: 9200,
  },
  prod_sac_yamaha: {
    title: "Sac Banane Moto Yamaha",
    sku: "ORVA-SAC-YAM",
    sellingPrice: 4500,
    cogs: 1900,
  },
};

function shiftYmdDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  return utc.toISOString().slice(0, 10);
}

export function resolveAdProfitabilityDateRange(
  preset: AdProfitabilityRangePreset = "30d",
  options?: { customFrom?: string | null; customTo?: string | null; now?: Date },
): { since: string; until: string } {
  const today = toAlgiersBusinessDate(options?.now ?? new Date());
  if (preset === "today") {
    return { since: today, until: today };
  }
  if (preset === "7d") {
    return { since: shiftYmdDays(today, -6), until: today };
  }
  if (preset === "90d") {
    return { since: shiftYmdDays(today, -89), until: today };
  }
  if (preset === "custom") {
    const validFrom =
      options?.customFrom && /^\d{4}-\d{2}-\d{2}$/.test(options.customFrom)
        ? options.customFrom
        : shiftYmdDays(today, -29);
    const validTo = options?.customTo && /^\d{4}-\d{2}-\d{2}$/.test(options.customTo) ? options.customTo : today;
    return validFrom <= validTo ? { since: validFrom, until: validTo } : { since: validTo, until: validFrom };
  }
  // Default: 30d
  return { since: shiftYmdDays(today, -29), until: today };
}

export function safePct(numerator: number, denominator: number, decimals = 1): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  const factor = 10 ** decimals;
  return Math.round((numerator / denominator) * 100 * factor) / factor;
}

export function safeRatio(numerator: number, denominator: number, decimals = 0): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  if (decimals <= 0) {
    return Math.round(numerator / denominator);
  }
  const factor = 10 ** decimals;
  return Math.round((numerator / denominator) * factor) / factor;
}

export function buildFunnelSteps(counts: {
  visits: number;
  orders: number;
  confirmed: number;
  delivered: number;
}): AdFunnelStep[] {
  const topDenominator = counts.visits > 0 ? counts.visits : counts.orders;
  return [
    {
      stage: "visits",
      labelAr: "الزيارات (Visits)",
      count: counts.visits,
      stepConversionPct: counts.visits > 0 ? 100 : null,
      fromTopPct: counts.visits > 0 ? 100 : null,
      dropOffCount: 0,
    },
    {
      stage: "orders",
      labelAr: "الطلبيات المسجلة (Orders)",
      count: counts.orders,
      stepConversionPct: safePct(counts.orders, counts.visits, 1),
      fromTopPct: safePct(counts.orders, topDenominator, 1),
      dropOffCount: counts.visits > counts.orders ? counts.visits - counts.orders : 0,
    },
    {
      stage: "confirmed",
      labelAr: "الطلبيات المؤكدة (Confirmed)",
      count: counts.confirmed,
      stepConversionPct: safePct(counts.confirmed, counts.orders, 1),
      fromTopPct: safePct(counts.confirmed, topDenominator, 2),
      dropOffCount: Math.max(0, counts.orders - counts.confirmed),
    },
    {
      stage: "delivered",
      labelAr: "الطلبيات المسلّمة (Delivered)",
      count: counts.delivered,
      stepConversionPct: safePct(counts.delivered, counts.confirmed, 1),
      fromTopPct: safePct(counts.delivered, topDenominator, 2),
      dropOffCount: Math.max(0, counts.confirmed - counts.delivered),
    },
  ];
}

function classifyOrderLifecycle(rawStatus?: string | null): {
  isConfirmed: boolean;
  isShipped: boolean;
  isDelivered: boolean;
  isReturned: boolean;
  isCancelled: boolean;
} {
  const s = (rawStatus ?? "").trim().toLowerCase();
  const isDelivered = s === "delivered";
  const isReturned = s === "returned" || s === "refused";
  const isCancelled = s === "cancelled" || s === "canceled" || s === "deleted" || s === "fake" || s === "duplicate";
  const isShipped =
    isDelivered ||
    isReturned ||
    s === "shipped" ||
    s === "in_transit" ||
    s === "out_for_delivery" ||
    s === "redex_station" ||
    s === "exchanged";
  const isConfirmed = isShipped || s === "confirmed" || s === "pushed";

  return { isConfirmed, isShipped, isDelivered, isReturned, isCancelled };
}

function resolveOrderProductInfo(
  order: OrvaOrder,
  products: Product[],
  defaultUnitCogsDzd: number,
): {
  productId: string | null;
  title: string | null;
  sku: string | null;
  sellingPriceDzd: number;
  unitCogsDzd: number;
} {
  const rawName = (order.productName ?? "").trim();
  const lower = rawName.toLowerCase();
  const matched = matchOrderToProduct(rawName);

  for (const prod of products) {
    const idMatch = Boolean(matched.matchedProductId && prod.id === matched.matchedProductId);
    const skuMatch = Boolean(
      matched.matchedSku && prod.sku && prod.sku.toLowerCase() === matched.matchedSku.toLowerCase(),
    );
    const titleMatch = Boolean(
      prod.title && lower && (lower.includes(prod.title.toLowerCase()) || prod.title.toLowerCase().includes(lower)),
    );
    const slugOrSkuSubstr = Boolean(
      (prod.slug && lower.includes(prod.slug.toLowerCase())) || (prod.sku && lower.includes(prod.sku.toLowerCase())),
    );
    const isMatch = idMatch || skuMatch || titleMatch || slugOrSkuSubstr;

    if (isMatch) {
      const fb = matched.matchedProductId ? DEFAULT_PACK_COGS_FALLBACK[matched.matchedProductId] : undefined;
      const unitCogs =
        prod.purchaseCost > 0 ? prod.purchaseCost : defaultUnitCogsDzd > 0 ? defaultUnitCogsDzd : (fb?.cogs ?? 0);
      return {
        productId: prod.id,
        title: prod.title,
        sku: prod.sku || fb?.sku || null,
        sellingPriceDzd: prod.sellingPrice > 0 ? prod.sellingPrice : (fb?.sellingPrice ?? 0),
        unitCogsDzd: unitCogs,
      };
    }
  }

  if (matched.matchedProductId && DEFAULT_PACK_COGS_FALLBACK[matched.matchedProductId]) {
    const fb = DEFAULT_PACK_COGS_FALLBACK[matched.matchedProductId];
    return {
      productId: matched.matchedProductId,
      title: fb.title,
      sku: fb.sku,
      sellingPriceDzd: fb.sellingPrice,
      unitCogsDzd: defaultUnitCogsDzd > 0 ? defaultUnitCogsDzd : fb.cogs,
    };
  }

  return {
    productId: null,
    title: rawName || null,
    sku: null,
    sellingPriceDzd: Math.max(0, Number(order.priceDzd ?? order.grandTotalDzd ?? 0)),
    unitCogsDzd: defaultUnitCogsDzd,
  };
}

export function evaluateAdGuardrailBadges(input: {
  isOrganicBucket: boolean;
  spendDzd: number;
  orders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  confirmationRatePct: number | null;
  deliveryRatePct: number | null;
  costPerDeliveredDzd: number | null;
  breakEvenDeliveredCpaDzd: number | null;
  realProfitDzd: number;
}): AdGuardrailBadge[] {
  if (input.isOrganicBucket) return [];

  const badges: AdGuardrailBadge[] = [];
  const earlySpendThresholdDzd = Math.max(
    3000,
    (input.breakEvenDeliveredCpaDzd && input.breakEvenDeliveredCpaDzd > 0 ? input.breakEvenDeliveredCpaDzd : 1500) * 3,
  );

  if (input.spendDzd > 0 && input.spendDzd < earlySpendThresholdDzd && input.deliveredOrders < 5) {
    badges.push({
      id: "too_early_to_judge",
      labelAr: "مبكر للحكم",
      labelEn: "Too early to judge",
      reasonAr: `الصرف (${Math.round(input.spendDzd).toLocaleString("fr-DZ")} د.ج) أقل من 3× تكلفة التعادل (${Math.round(earlySpendThresholdDzd).toLocaleString("fr-DZ")} د.ج).`,
      tone: "neutral",
    });
  }

  if ((input.spendDzd > 0 || input.orders > 0) && input.deliveredOrders < 20) {
    badges.push({
      id: "results_not_stable",
      labelAr: "غير مستقر (<20 مسلّم)",
      labelEn: "Results not stable",
      reasonAr: `عدد الطلبيات المسلّمة (${input.deliveredOrders}) أقل من 20 طلبية مسلّمة لاعتماد القرار النهائي.`,
      tone: "warning",
    });
  }

  if (input.deliveryRatePct !== null && input.deliveryRatePct < 60) {
    badges.push({
      id: "low_delivery",
      labelAr: "تسليم منخفض (<60%)",
      labelEn: "Low delivery",
      reasonAr: `نسبة التسليم ${input.deliveryRatePct}% أقل من الحد الصحي 60% — راجع جودة الوعود الإعلانية أو الولايات.`,
      tone: "danger",
    });
  }

  if (input.confirmationRatePct !== null && input.orders >= 3 && input.confirmationRatePct < 50) {
    badges.push({
      id: "low_confirmation",
      labelAr: "تأكيد منخفض (<50%)",
      labelEn: "Low confirmation",
      reasonAr: `نسبة التأكيد ${input.confirmationRatePct}% أقل من 50% — الإعلان يجلب طلبات ضعيفة الجدية.`,
      tone: "warning",
    });
  }

  if (
    input.costPerDeliveredDzd !== null &&
    input.breakEvenDeliveredCpaDzd !== null &&
    input.breakEvenDeliveredCpaDzd > 0 &&
    input.costPerDeliveredDzd > input.breakEvenDeliveredCpaDzd
  ) {
    badges.push({
      id: "above_break_even",
      labelAr: "تجاوز التعادل",
      labelEn: "Above break-even",
      reasonAr: `تكلفة الطلب المسلّم (${input.costPerDeliveredDzd.toLocaleString("fr-DZ")} د.ج) تتجاوز سقف التعادل للمنتج (${input.breakEvenDeliveredCpaDzd.toLocaleString("fr-DZ")} د.ج).`,
      tone: "danger",
    });
  }

  if (input.spendDzd > 0 || input.deliveredOrders > 0) {
    if (input.realProfitDzd > 0) {
      badges.push({
        id: "profitable",
        labelAr: "رابح",
        labelEn: "Profitable",
        reasonAr: `صافي الربح الحقيقي موجب (+${Math.round(input.realProfitDzd).toLocaleString("fr-DZ")} د.ج).`,
        tone: "success",
      });
    } else if (input.realProfitDzd < 0) {
      badges.push({
        id: "losing_money",
        labelAr: "خاسر",
        labelEn: "Losing money",
        reasonAr: `صافي الربح الحقيقي سالب (${Math.round(input.realProfitDzd).toLocaleString("fr-DZ")} د.ج).`,
        tone: "danger",
      });
    }
  }

  return badges;
}

/** Default sort: Cost Per Delivered Order ASC (ranked delivered ads first, zero-delivered spenders next, Organic last). */
export function sortAdProfitabilityRows(rows: AdProfitabilityRow[]): AdProfitabilityRow[] {
  return [...rows].sort((a, b) => {
    if (a.isOrganicBucket !== b.isOrganicBucket) {
      return a.isOrganicBucket ? 1 : -1;
    }
    const aHasCpa = a.costPerDeliveredDzd !== null;
    const bHasCpa = b.costPerDeliveredDzd !== null;
    if (aHasCpa && bHasCpa) {
      const diff = (a.costPerDeliveredDzd as number) - (b.costPerDeliveredDzd as number);
      if (diff !== 0) return diff;
      return b.realProfitDzd - a.realProfitDzd;
    }
    if (aHasCpa !== bHasCpa) {
      return aHasCpa ? -1 : 1;
    }
    return b.spendDzd - a.spendDzd || b.orders - a.orders || a.adName.localeCompare(b.adName);
  });
}

export function computeAdProfitabilityReport(input: ComputeAdProfitabilityInput): AdProfitabilityReport {
  const preset = input.rangePreset ?? "30d";
  const { since, until } = resolveAdProfitabilityDateRange(preset, {
    customFrom: input.customFrom,
    customTo: input.customTo,
    now: input.now,
  });

  const defaultUnitCogs = Math.max(0, Number(input.defaultUnitCogsDzd ?? 0));
  const packagingPerShipped = Math.max(0, Number(input.defaultPackagingCostDzd ?? 0));
  const confirmCommPerConfirmed = Math.max(0, Number(input.confirmationCommissionDzd ?? 0));
  const defaultReturnFee = Math.max(0, Number(input.defaultReturnShippingLossDzd ?? 450));
  const usdRate = input.usdToDzdRate && input.usdToDzdRate > 0 ? input.usdToDzdRate : 280;
  const products = input.products ?? [];
  const adsCatalog = input.adsCatalog ?? {};
  const returnFeesByWilaya = input.returnFeesByWilaya ?? {};

  // 1. Compute Product Break-Even Delivered CPA summary
  const prodAgg = new Map<
    string,
    {
      productId: string;
      slug: string | null;
      sku: string;
      title: string;
      sellingPriceDzd: number;
      unitCogsDzd: number;
      deliveredOrders: number;
      returnedOrders: number;
      shippingSumDzd: number;
      returnLossSumDzd: number;
    }
  >();

  for (const p of products) {
    if (p.status === "archived") continue;
    prodAgg.set(p.id, {
      productId: p.id,
      slug: p.slug ?? null,
      sku: p.sku || "ORVA-SKU",
      title: p.title,
      sellingPriceDzd: Math.max(0, Number(p.sellingPrice) || 0),
      unitCogsDzd: p.purchaseCost > 0 ? p.purchaseCost : defaultUnitCogs,
      deliveredOrders: 0,
      returnedOrders: 0,
      shippingSumDzd: 0,
      returnLossSumDzd: 0,
    });
  }

  interface InternalBucket {
    adKey: string;
    adId: string | null;
    isOrganicBucket: boolean;
    adName: string;
    adsetId: string | null;
    adsetName: string | null;
    campaignId: string | null;
    campaignName: string | null;
    spendDzd: number;
    spendUsd: number;
    impressions: number;
    clicks: number;
    metaPurchases: number;
    visits: number;
    orders: number;
    confirmedOrders: number;
    shippedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    cancelledOrders: number;
    revenueDzd: number;
    cogsDzd: number;
    shippingCostDzd: number;
    returnCostDzd: number;
    productOrderCounts: Map<string, { title: string; count: number }>;
    daily: Map<
      string,
      {
        spendDzd: number;
        spendUsd: number;
        visits: number;
        orders: number;
        confirmedOrders: number;
        deliveredOrders: number;
        revenueDzd: number;
        cogsDzd: number;
        shippingDzd: number;
        returnDzd: number;
        shippedOrders: number;
      }
    >;
    wilayas: Map<
      string,
      {
        wilayaCode: number | null;
        wilayaLabel: string;
        orders: number;
        confirmedOrders: number;
        deliveredOrders: number;
        returnedOrders: number;
        revenueDzd: number;
      }
    >;
  }

  const buckets = new Map<string, InternalBucket>();
  const globalDaily = new Map<
    string,
    {
      spendDzd: number;
      spendUsd: number;
      visits: number;
      orders: number;
      confirmedOrders: number;
      deliveredOrders: number;
      revenueDzd: number;
      cogsDzd: number;
      shippingDzd: number;
      returnDzd: number;
      shippedOrders: number;
    }
  >();

  const ensureDaily = (map: typeof globalDaily, ymd: string) => {
    let slot = map.get(ymd);
    if (!slot) {
      slot = {
        spendDzd: 0,
        spendUsd: 0,
        visits: 0,
        orders: 0,
        confirmedOrders: 0,
        deliveredOrders: 0,
        revenueDzd: 0,
        cogsDzd: 0,
        shippingDzd: 0,
        returnDzd: 0,
        shippedOrders: 0,
      };
      map.set(ymd, slot);
    }
    return slot;
  };

  const ensureBucket = (adIdRaw: string | null, hints?: Partial<InternalBucket>): InternalBucket => {
    const cleanAdId = adIdRaw && adIdRaw.trim() && adIdRaw.trim() !== ORGANIC_AD_BUCKET_KEY ? adIdRaw.trim() : null;
    const key = cleanAdId ?? ORGANIC_AD_BUCKET_KEY;
    let b = buckets.get(key);
    if (!b) {
      const cat = cleanAdId ? adsCatalog[cleanAdId] : undefined;
      b = {
        adKey: key,
        adId: cleanAdId,
        isOrganicBucket: cleanAdId === null,
        adName:
          cleanAdId === null
            ? "Organic / Unknown (زيارات وطلبات بدون ad_id)"
            : cat?.adName || hints?.adName || `Ad #${cleanAdId}`,
        adsetId: cat?.adsetId ?? hints?.adsetId ?? null,
        adsetName: cat?.adsetName ?? hints?.adsetName ?? null,
        campaignId: cat?.campaignId ?? hints?.campaignId ?? null,
        campaignName:
          cleanAdId === null
            ? "زيارات مباشرة / عضوية / غير منسوبة لإعلان"
            : (cat?.campaignName ?? hints?.campaignName ?? null),
        spendDzd: 0,
        spendUsd: 0,
        impressions: 0,
        clicks: 0,
        metaPurchases: 0,
        visits: 0,
        orders: 0,
        confirmedOrders: 0,
        shippedOrders: 0,
        deliveredOrders: 0,
        returnedOrders: 0,
        cancelledOrders: 0,
        revenueDzd: 0,
        cogsDzd: 0,
        shippingCostDzd: 0,
        returnCostDzd: 0,
        productOrderCounts: new Map(),
        daily: new Map(),
        wilayas: new Map(),
      };
      buckets.set(key, b);
    } else if (cleanAdId && hints) {
      if ((!b.adName || b.adName === `Ad #${cleanAdId}`) && hints.adName) b.adName = hints.adName;
      if (!b.adsetId && hints.adsetId) b.adsetId = hints.adsetId;
      if (!b.adsetName && hints.adsetName) b.adsetName = hints.adsetName;
      if (!b.campaignId && hints.campaignId) b.campaignId = hints.campaignId;
      if (!b.campaignName && hints.campaignName) b.campaignName = hints.campaignName;
    }
    return b;
  };

  // 2. Aggregate `ad_spend_daily` in `[since, until]`
  for (const s of input.spendDaily) {
    if (!s.spendDate || s.spendDate < since || s.spendDate > until) continue;
    if (input.campaignIdFilter && input.campaignIdFilter !== "all" && s.campaignId !== input.campaignIdFilter) {
      continue;
    }
    const cat = adsCatalog[s.adId];
    if (
      input.productIdFilter &&
      input.productIdFilter !== "all" &&
      cat?.productId &&
      cat.productId !== input.productIdFilter
    ) {
      continue;
    }
    if (
      input.statusFilter &&
      input.statusFilter !== "all" &&
      cat?.effectiveStatus &&
      cat.effectiveStatus.toUpperCase() !== input.statusFilter.toUpperCase()
    ) {
      continue;
    }

    const b = ensureBucket(s.adId, {
      adName: s.adName,
      adsetId: s.adsetId,
      adsetName: s.adsetName,
      campaignId: s.campaignId,
      campaignName: s.campaignName,
    });

    const rowSpendDzd = Number(s.spendDzd) || 0;
    const rowSpendUsd = Number(s.spendUsd) > 0 ? Number(s.spendUsd) : rowSpendDzd / usdRate;

    b.spendDzd += rowSpendDzd;
    b.spendUsd += rowSpendUsd;
    b.impressions += Math.max(0, Number(s.impressions) || 0);
    b.clicks += Math.max(0, Number(s.clicks) || 0);
    b.metaPurchases += Math.max(0, Number(s.metaPurchases) || 0);

    const dSlot = ensureDaily(b.daily, s.spendDate);
    dSlot.spendDzd += rowSpendDzd;
    dSlot.spendUsd += rowSpendUsd;

    const gSlot = ensureDaily(globalDaily, s.spendDate);
    gSlot.spendDzd += rowSpendDzd;
    gSlot.spendUsd += rowSpendUsd;
  }

  // 3. Aggregate `visits` in `[since, until]`
  for (const v of input.visits) {
    if (!v.visitDate || v.visitDate < since || v.visitDate > until) continue;
    if (input.campaignIdFilter && input.campaignIdFilter !== "all" && v.campaignId !== input.campaignIdFilter) {
      continue;
    }
    const b = ensureBucket(v.adId, {
      adName: v.adName ?? undefined,
      adsetId: v.adsetId,
      campaignId: v.campaignId,
      campaignName: v.utmCampaign,
    });
    b.visits += 1;
    ensureDaily(b.daily, v.visitDate).visits += 1;
    ensureDaily(globalDaily, v.visitDate).visits += 1;
  }

  // 4. Aggregate `orders` placed in `[since, until]` (Africa/Algiers business dates)
  for (const order of input.orders) {
    if (order.isSpam || order.conversionArchived) continue;
    if (!order.createdAt) continue;
    const orderYmd = toAlgiersBusinessDate(order.createdAt);
    if (orderYmd < since || orderYmd > until) continue;

    const wCode = extractWilayaCode69(order.wilaya);
    if (input.wilayaCodeFilter && wCode !== input.wilayaCodeFilter) {
      continue;
    }
    if (
      input.campaignIdFilter &&
      input.campaignIdFilter !== "all" &&
      (order.fbCampaignId ?? "") !== input.campaignIdFilter
    ) {
      continue;
    }

    const prodInfo = resolveOrderProductInfo(order, products, defaultUnitCogs);
    if (input.productIdFilter && input.productIdFilter !== "all" && prodInfo.productId !== input.productIdFilter) {
      continue;
    }

    const cat = order.fbAdId ? adsCatalog[order.fbAdId] : undefined;
    if (
      input.statusFilter &&
      input.statusFilter !== "all" &&
      cat?.effectiveStatus &&
      cat.effectiveStatus.toUpperCase() !== input.statusFilter.toUpperCase()
    ) {
      continue;
    }

    const b = ensureBucket(order.fbAdId ?? null, {
      adName: order.adName ?? undefined,
      adsetId: order.fbAdsetId ?? null,
      campaignId: order.fbCampaignId ?? null,
      campaignName: order.utmCampaign ?? null,
    });

    const qty = Math.max(1, Number(order.quantity ?? 1) || 1);
    const life = classifyOrderLifecycle(order.status);

    b.orders += 1;
    const dSlot = ensureDaily(b.daily, orderYmd);
    const gSlot = ensureDaily(globalDaily, orderYmd);
    dSlot.orders += 1;
    gSlot.orders += 1;

    if (prodInfo.productId) {
      const prevProd = b.productOrderCounts.get(prodInfo.productId) ?? {
        title: prodInfo.title ?? prodInfo.productId,
        count: 0,
      };
      prevProd.count += 1;
      b.productOrderCounts.set(prodInfo.productId, prevProd);
    }

    const wilayaKey = wCode ? String(wCode) : order.wilaya?.trim() || "غير محدد";
    const wilayaSlot = b.wilayas.get(wilayaKey) ?? {
      wilayaCode: wCode ?? null,
      wilayaLabel: order.wilaya?.trim() || (wCode ? `ولاية ${wCode}` : "غير محدد"),
      orders: 0,
      confirmedOrders: 0,
      deliveredOrders: 0,
      returnedOrders: 0,
      revenueDzd: 0,
    };
    wilayaSlot.orders += 1;

    if (life.isConfirmed) {
      b.confirmedOrders += 1;
      dSlot.confirmedOrders += 1;
      gSlot.confirmedOrders += 1;
      wilayaSlot.confirmedOrders += 1;
    }
    if (life.isShipped) {
      b.shippedOrders += 1;
      dSlot.shippedOrders += 1;
      gSlot.shippedOrders += 1;
    }
    if (life.isCancelled) {
      b.cancelledOrders += 1;
    }

    if (life.isDelivered) {
      b.deliveredOrders += 1;
      dSlot.deliveredOrders += 1;
      gSlot.deliveredOrders += 1;
      wilayaSlot.deliveredOrders += 1;

      const shippingFee = Math.max(0, Number(order.shippingDzd ?? 0) || 0);
      const productTotal = Math.max(0, Number(order.priceDzd ?? 0) || 0);
      const codTotal =
        order.grandTotalDzd !== null && order.grandTotalDzd !== undefined && order.grandTotalDzd > 0
          ? Number(order.grandTotalDzd)
          : productTotal + shippingFee;
      const orderCogs = prodInfo.unitCogsDzd * qty;

      b.revenueDzd += codTotal;
      b.cogsDzd += orderCogs;
      b.shippingCostDzd += shippingFee;

      dSlot.revenueDzd += codTotal;
      dSlot.cogsDzd += orderCogs;
      dSlot.shippingDzd += shippingFee;

      gSlot.revenueDzd += codTotal;
      gSlot.cogsDzd += orderCogs;
      gSlot.shippingDzd += shippingFee;
      wilayaSlot.revenueDzd += codTotal;

      if (prodInfo.productId) {
        const pAgg = prodAgg.get(prodInfo.productId) ?? {
          productId: prodInfo.productId,
          slug: null,
          sku: prodInfo.sku ?? "ORVA-SKU",
          title: prodInfo.title ?? prodInfo.productId,
          sellingPriceDzd: prodInfo.sellingPriceDzd,
          unitCogsDzd: prodInfo.unitCogsDzd,
          deliveredOrders: 0,
          returnedOrders: 0,
          shippingSumDzd: 0,
          returnLossSumDzd: 0,
        };
        pAgg.deliveredOrders += 1;
        pAgg.shippingSumDzd += shippingFee;
        prodAgg.set(prodInfo.productId, pAgg);
      }
    } else if (life.isReturned) {
      b.returnedOrders += 1;
      wilayaSlot.returnedOrders += 1;
      const retFee =
        order.returnFeeDzd && order.returnFeeDzd > 0
          ? order.returnFeeDzd
          : wCode && returnFeesByWilaya[wCode] > 0
            ? returnFeesByWilaya[wCode]
            : defaultReturnFee;
      b.returnCostDzd += retFee;
      dSlot.returnDzd += retFee;
      gSlot.returnDzd += retFee;

      if (prodInfo.productId && prodAgg.has(prodInfo.productId)) {
        const pAgg = prodAgg.get(prodInfo.productId)!;
        pAgg.returnedOrders += 1;
        pAgg.returnLossSumDzd += retFee;
      }
    }

    b.wilayas.set(wilayaKey, wilayaSlot);
  }

  // 5. Finalize Product Break-Even Delivered CPA table
  const productBreakEvenMap = new Map<string, number>();
  const productBreakEvens: ProductBreakEvenSummary[] = [];

  for (const p of prodAgg.values()) {
    const avgShipping = p.deliveredOrders > 0 ? Math.round(p.shippingSumDzd / p.deliveredOrders) : 0;
    const returnAlloc =
      p.deliveredOrders > 0 ? Math.round(p.returnLossSumDzd / p.deliveredOrders) : Math.round(defaultReturnFee * 0.25);
    const maxBreakEven = Math.round(
      p.sellingPriceDzd - p.unitCogsDzd - avgShipping - packagingPerShipped - confirmCommPerConfirmed - returnAlloc,
    );
    const targetCpa = Math.round(maxBreakEven * 0.8);
    productBreakEvenMap.set(p.productId, maxBreakEven);
    productBreakEvens.push({
      productId: p.productId,
      slug: p.slug,
      sku: p.sku,
      title: p.title,
      sellingPriceDzd: p.sellingPriceDzd,
      unitCogsDzd: p.unitCogsDzd,
      avgShippingCostDzd: avgShipping,
      packagingCostDzd: packagingPerShipped,
      confirmationCostDzd: confirmCommPerConfirmed,
      returnAllocationPerDeliveredDzd: returnAlloc,
      breakEvenDeliveredCpaDzd: maxBreakEven,
      targetDeliveredCpaDzd: targetCpa,
      deliveredOrders: p.deliveredOrders,
      returnedOrders: p.returnedOrders,
    });
  }

  // 6. Compute Totals & Paid Average Cost Per Delivered Order
  let totalSpendDzd = 0;
  let totalSpendUsd = 0;
  let totalPaidDelivered = 0;

  for (const b of buckets.values()) {
    totalSpendDzd += b.spendDzd;
    totalSpendUsd += b.spendUsd;
    if (!b.isOrganicBucket) {
      totalPaidDelivered += b.deliveredOrders;
    }
  }

  const avgPaidDeliveredCpaDzd = safeRatio(totalSpendDzd, totalPaidDelivered, 0);

  // 7. Build Per-Ad Rows
  const unsortedRows: AdProfitabilityRow[] = [];

  let sumVisits = 0;
  let sumOrders = 0;
  let sumConfirmed = 0;
  let sumShipped = 0;
  let sumDelivered = 0;
  let sumReturned = 0;
  let sumRevenueDzd = 0;
  let sumCogsDzd = 0;
  let sumShippingDzd = 0;
  let sumReturnDzd = 0;
  let sumPackagingDzd = 0;
  let sumConfirmCommDzd = 0;

  for (const b of buckets.values()) {
    const cat = b.adId ? adsCatalog[b.adId] : undefined;
    let dominantProdId: string | null = cat?.productId ?? null;
    let dominantProdTitle: string | null = null;
    if (!dominantProdId && b.productOrderCounts.size > 0) {
      let topCount = -1;
      for (const [pid, info] of b.productOrderCounts.entries()) {
        if (info.count > topCount) {
          topCount = info.count;
          dominantProdId = pid;
          dominantProdTitle = info.title;
        }
      }
    } else if (dominantProdId) {
      dominantProdTitle = prodAgg.get(dominantProdId)?.title ?? null;
    }

    const spendDzd = Math.round(b.spendDzd);
    const spendUsd = Math.round(b.spendUsd * 100) / 100;
    const revenueDzd = Math.round(b.revenueDzd);
    const cogsDzd = Math.round(b.cogsDzd);
    const shippingCostDzd = Math.round(b.shippingCostDzd);
    const returnCostDzd = Math.round(b.returnCostDzd);
    const packagingCostDzd = Math.round(b.shippedOrders * packagingPerShipped);
    const confirmationCostDzd = Math.round(b.confirmedOrders * confirmCommPerConfirmed);

    const grossProfitDzd =
      revenueDzd - cogsDzd - shippingCostDzd - returnCostDzd - packagingCostDzd - confirmationCostDzd;
    const realProfitDzd = grossProfitDzd - spendDzd;

    const conversionRatePct = safePct(b.orders, b.visits, 1);
    const visitToDeliveredPct = safePct(b.deliveredOrders, b.visits, 2);
    const confirmationRatePct = safePct(b.confirmedOrders, b.orders, 1);
    const deliveryRatePct = safePct(b.deliveredOrders, b.confirmedOrders, 1);

    const metaCpaDzd = !b.isOrganicBucket && spendDzd > 0 ? safeRatio(spendDzd, b.orders, 0) : null;
    const costPerConfirmedDzd = !b.isOrganicBucket && spendDzd > 0 ? safeRatio(spendDzd, b.confirmedOrders, 0) : null;
    const costPerDeliveredDzd = !b.isOrganicBucket ? safeRatio(spendDzd, b.deliveredOrders, 0) : null;
    const costPerDeliveredUsd = !b.isOrganicBucket ? safeRatio(spendUsd, b.deliveredOrders, 2) : null;

    const cpaVsAvgPct =
      costPerDeliveredDzd !== null && avgPaidDeliveredCpaDzd !== null && avgPaidDeliveredCpaDzd > 0
        ? Math.round(((costPerDeliveredDzd - avgPaidDeliveredCpaDzd) / avgPaidDeliveredCpaDzd) * 1000) / 10
        : null;

    const breakEvenDeliveredCpaDzd =
      dominantProdId && productBreakEvenMap.has(dominantProdId)
        ? (productBreakEvenMap.get(dominantProdId) ?? null)
        : null;

    const badges = evaluateAdGuardrailBadges({
      isOrganicBucket: b.isOrganicBucket,
      spendDzd,
      orders: b.orders,
      confirmedOrders: b.confirmedOrders,
      deliveredOrders: b.deliveredOrders,
      confirmationRatePct,
      deliveryRatePct,
      costPerDeliveredDzd,
      breakEvenDeliveredCpaDzd,
      realProfitDzd,
    });

    const dailySeries: AdDailyPoint[] = Array.from(b.daily.entries())
      .sort(([d1], [d2]) => d1.localeCompare(d2))
      .map(([date, d]) => {
        const dPkg = Math.round(d.shippedOrders * packagingPerShipped);
        const dConf = Math.round(d.confirmedOrders * confirmCommPerConfirmed);
        const dSpend = Math.round(d.spendDzd);
        const dProfit = Math.round(d.revenueDzd - d.cogsDzd - d.shippingDzd - d.returnDzd - dPkg - dConf - dSpend);
        return {
          date,
          spendDzd: dSpend,
          spendUsd: Math.round(d.spendUsd * 100) / 100,
          visits: d.visits,
          orders: d.orders,
          confirmedOrders: d.confirmedOrders,
          deliveredOrders: d.deliveredOrders,
          revenueDzd: Math.round(d.revenueDzd),
          costPerDeliveredDzd: !b.isOrganicBucket ? safeRatio(dSpend, d.deliveredOrders, 0) : null,
          realProfitDzd: dProfit,
        };
      });

    const wilayaBreakdown: AdWilayaBreakdownRow[] = Array.from(b.wilayas.values())
      .sort((w1, w2) => w2.deliveredOrders - w1.deliveredOrders || w2.orders - w1.orders)
      .map((w) => ({
        ...w,
        revenueDzd: Math.round(w.revenueDzd),
        deliveryRatePct: safePct(w.deliveredOrders, w.confirmedOrders, 1),
      }));

    unsortedRows.push({
      adKey: b.adKey,
      adId: b.adId,
      isOrganicBucket: b.isOrganicBucket,
      adName: b.adName,
      adsetId: b.adsetId,
      adsetName: b.adsetName,
      campaignId: b.campaignId,
      campaignName: b.campaignName,
      thumbnailUrl: cat?.creativeThumbnail ?? null,
      previewUrl: cat?.previewUrl ?? null,
      effectiveStatus: b.isOrganicBucket ? "ORGANIC" : (cat?.effectiveStatus ?? "ACTIVE"),
      matchedProductId: dominantProdId,
      matchedProductTitle: dominantProdTitle,
      spendDzd,
      spendUsd,
      spendSharePct: !b.isOrganicBucket ? safePct(spendDzd, totalSpendDzd, 1) : null,
      impressions: b.impressions,
      clicks: b.clicks,
      metaPurchases: b.metaPurchases,
      visits: b.visits,
      orders: b.orders,
      confirmedOrders: b.confirmedOrders,
      shippedOrders: b.shippedOrders,
      deliveredOrders: b.deliveredOrders,
      returnedOrders: b.returnedOrders,
      cancelledOrders: b.cancelledOrders,
      revenueDzd,
      cogsDzd,
      shippingCostDzd,
      returnCostDzd,
      packagingCostDzd,
      confirmationCostDzd,
      grossProfitDzd,
      realProfitDzd,
      profitPerDeliveredDzd: safeRatio(realProfitDzd, b.deliveredOrders, 0),
      profitMarginPct: revenueDzd > 0 ? Math.round((realProfitDzd / revenueDzd) * 1000) / 10 : null,
      aovDzd: safeRatio(revenueDzd, b.deliveredOrders, 0),
      realRoas: spendDzd > 0 ? safeRatio(revenueDzd, spendDzd, 2) : null,
      conversionRatePct,
      visitToDeliveredPct,
      confirmationRatePct,
      deliveryRatePct,
      metaCpaDzd,
      costPerConfirmedDzd,
      costPerDeliveredDzd,
      costPerDeliveredUsd,
      cpaVsAvgPct,
      breakEvenDeliveredCpaDzd,
      badges,
      funnel: buildFunnelSteps({
        visits: b.visits,
        orders: b.orders,
        confirmed: b.confirmedOrders,
        delivered: b.deliveredOrders,
      }),
      dailySeries,
      wilayaBreakdown,
    });

    sumVisits += b.visits;
    sumOrders += b.orders;
    sumConfirmed += b.confirmedOrders;
    sumShipped += b.shippedOrders;
    sumDelivered += b.deliveredOrders;
    sumReturned += b.returnedOrders;
    sumRevenueDzd += revenueDzd;
    sumCogsDzd += cogsDzd;
    sumShippingDzd += shippingCostDzd;
    sumReturnDzd += returnCostDzd;
    sumPackagingDzd += packagingCostDzd;
    sumConfirmCommDzd += confirmationCostDzd;
  }

  const roundedTotalSpendDzd = Math.round(totalSpendDzd);
  const roundedTotalSpendUsd = Math.round(totalSpendUsd * 100) / 100;
  const totalRealProfitDzd =
    sumRevenueDzd -
    sumCogsDzd -
    sumShippingDzd -
    sumReturnDzd -
    sumPackagingDzd -
    sumConfirmCommDzd -
    roundedTotalSpendDzd;

  const overallDailySeries: AdDailyPoint[] = Array.from(globalDaily.entries())
    .sort(([d1], [d2]) => d1.localeCompare(d2))
    .map(([date, d]) => {
      const dPkg = Math.round(d.shippedOrders * packagingPerShipped);
      const dConf = Math.round(d.confirmedOrders * confirmCommPerConfirmed);
      const dSpend = Math.round(d.spendDzd);
      const dProfit = Math.round(d.revenueDzd - d.cogsDzd - d.shippingDzd - d.returnDzd - dPkg - dConf - dSpend);
      return {
        date,
        spendDzd: dSpend,
        spendUsd: Math.round(d.spendUsd * 100) / 100,
        visits: d.visits,
        orders: d.orders,
        confirmedOrders: d.confirmedOrders,
        deliveredOrders: d.deliveredOrders,
        revenueDzd: Math.round(d.revenueDzd),
        costPerDeliveredDzd: safeRatio(dSpend, d.deliveredOrders, 0),
        realProfitDzd: dProfit,
      };
    });

  return {
    rangePreset: preset,
    since,
    until,
    overview: {
      since,
      until,
      totalSpendDzd: roundedTotalSpendDzd,
      totalSpendUsd: roundedTotalSpendUsd,
      totalVisits: sumVisits,
      totalOrders: sumOrders,
      confirmedOrders: sumConfirmed,
      shippedOrders: sumShipped,
      deliveredOrders: sumDelivered,
      returnedOrders: sumReturned,
      revenueDzd: sumRevenueDzd,
      totalCogsDzd: sumCogsDzd,
      totalShippingCostDzd: sumShippingDzd,
      totalReturnCostDzd: sumReturnDzd,
      totalPackagingCostDzd: sumPackagingDzd,
      totalConfirmationCostDzd: sumConfirmCommDzd,
      realProfitDzd: totalRealProfitDzd,
      profitMarginPct: sumRevenueDzd > 0 ? Math.round((totalRealProfitDzd / sumRevenueDzd) * 1000) / 10 : null,
      aovDzd: safeRatio(sumRevenueDzd, sumDelivered, 0),
      confirmationRatePct: safePct(sumConfirmed, sumOrders, 1),
      deliveryRatePct: safePct(sumDelivered, sumConfirmed, 1),
      visitToDeliveredPct: safePct(sumDelivered, sumVisits, 2),
      avgCostPerDeliveredDzd: safeRatio(roundedTotalSpendDzd, sumDelivered, 0),
      avgCostPerDeliveredUsd: safeRatio(roundedTotalSpendUsd, sumDelivered, 2),
      overallMetaCpaDzd: safeRatio(roundedTotalSpendDzd, sumOrders, 0),
    },
    ads: sortAdProfitabilityRows(unsortedRows),
    funnel: buildFunnelSteps({
      visits: sumVisits,
      orders: sumOrders,
      confirmed: sumConfirmed,
      delivered: sumDelivered,
    }),
    dailySeries: overallDailySeries,
    productBreakEvens: productBreakEvens.sort(
      (a, b) => b.deliveredOrders - a.deliveredOrders || b.breakEvenDeliveredCpaDzd - a.breakEvenDeliveredCpaDzd,
    ),
  };
}
