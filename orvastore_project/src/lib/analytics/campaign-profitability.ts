import { extractWilayaCode69 } from "@/lib/geo/algeria-69";
import type { OrvaOrder } from "@/lib/orva-api";
import {
  computeWeightedProductCpa,
  matchOrderToProduct,
  type Product,
  type ProductMetaAdLink,
} from "@/lib/repository/product-types";

export type AdSpendSourceType = "meta_api" | "product_link" | "meta_estimate" | "manual" | "unlinked";
export type ProfitabilityTimeRange = "today" | "yesterday" | "last_7d" | "last_14d" | "last_30d" | "this_month" | "all";
export type ProfitabilityGroupingLevel = "campaign" | "adset" | "ad";

export interface CampaignCostInput {
  adSpendDzd: number;
  isManualOverride?: boolean;
  metaApiSpendDzd?: number;
  unitCogsDzd: number;
  returnShippingLossDzd: number;
  estimatedMetaCpaDzd?: number;
  packagingCostDzd?: number;
  confirmationCommissionDzd?: number;
}

export interface LiveMetaEntityInsight {
  name?: string;
  campaignId?: string;
  campaignName?: string;
  adsetId?: string;
  adsetName?: string;
  adId?: string;
  adName?: string;
  spendDzd: number;
  spendOriginal?: number;
  spendCurrency?: string;
  impressions?: number;
  clicks?: number;
  status?: string;
}

export interface CampaignProfitabilityOptions {
  timeRange?: ProfitabilityTimeRange;
  now?: Date;
  groupLevel?: ProfitabilityGroupingLevel;
  liveMetaSpendByKey?: Record<string, number>;
  liveMetaMetaByKey?: Record<string, LiveMetaEntityInsight>;
  packagingCostDzd?: number;
  confirmationCommissionDzd?: number;
  defaultUnitCogsDzd?: number;
  defaultReturnShippingLossDzd?: number;
}

export interface LinkedCampaignProductSummary {
  productId: string;
  title: string;
  sku: string;
  ordersCount: number;
  deliveredCount: number;
  purchaseCostDzd: number;
  marketingCostPerOrderDzd: number;
  linkedAdName?: string | null;
}

export interface CampaignProfitabilityRow {
  campaignKey: string;
  campaignName: string;
  groupLevel: ProfitabilityGroupingLevel;
  attributionSource: string;
  fbCampaignId: string | null;
  fbAdsetId?: string | null;
  fbAdId?: string | null;
  fbAdsetIds: string[];
  fbAdIds: string[];
  utmCampaign: string | null;
  adsetCount: number;
  adCount: number;
  totalOrders: number;
  confirmedOrders: number;
  confirmationRatePct: number;
  inFlightOrders: number;
  redexMatchedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  cancelledOrders: number;
  deliveryRatePct: number;
  deliveredCodTotalDzd: number;
  deliveredProductRevenueDzd: number;
  adSpendDzd: number;
  estimatedMetaSpendDzd: number;
  adSpendSource: AdSpendSourceType;
  totalCogsDzd: number;
  totalPackagingCostDzd: number;
  totalConfirmationCostDzd: number;
  totalReturnLossDzd: number;
  realizedNetProfitDzd: number;
  projectedNetProfitDzd: number;
  netProfitDzd: number;
  missingCogsCount: number;
  roas: number | null;
  costPerOrderDzd: number | null;
  costPerDeliveredDzd: number | null;
  returnLossSource?: "courier_synced" | "fallback_estimate" | "manual";
  linkedProducts: LinkedCampaignProductSummary[];
}

const SOURCE_LABELS_AR: Record<string, string> = {
  facebook_ads: "إعلانات فيسبوك (Meta)",
  facebook_organic: "فيسبوك (مجاني)",
  instagram_ads: "إعلانات إنستغرام",
  instagram_organic: "إنستغرام (مجاني)",
  tiktok_ads: "إعلانات تيك توك",
  tiktok_organic: "تيك توك (مجاني)",
  google_ads: "إعلانات جوجل",
  google_organic: "بحث جوجل",
  whatsapp: "واتساب (WhatsApp)",
  phone_call: "مكالمة هاتفية",
  manual_admin: "إدخال يدوي (Admin)",
  direct: "زيارة مباشرة (Direct)",
};

const DEFAULT_PRODUCT_COSTS_FALLBACK: Record<
  string,
  { title: string; sku: string; purchaseCost: number; marketingCost: number }
> = {
  prod_pack_1_pro: {
    title: "باك كومبريسار و المفاتيح 4 في 1",
    sku: "ORVA-P1-4950",
    purchaseCost: 2400,
    marketingCost: 0,
  },
  prod_pack_2_elite: {
    title: "باك الفيسوز كراون CROWN 20V",
    sku: "ORVA-P2-12950",
    purchaseCost: 7200,
    marketingCost: 0,
  },
  prod_pack_3_ultra: {
    title: "باك سودير كراون MMA-200 MINI",
    sku: "ORVA-P3-15950",
    purchaseCost: 9200,
    marketingCost: 0,
  },
  prod_sac_yamaha: {
    title: "Sac Banane Moto Yamaha",
    sku: "ORVA-SAC-YAM",
    purchaseCost: 1900,
    marketingCost: 0,
  },
};

const ALGIERS_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Algiers",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toAlgiersYmd(value: Date | string): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return ALGIERS_DATE_FORMATTER.format(d);
}

function shiftYmdDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  return utc.toISOString().slice(0, 10);
}

/**
 * Computes inclusive Africa/Algiers (UTC+1) YYYY-MM-DD bounds for a profitability timeRange.
 * Returns null for `"all"`.
 */
export function getAlgiersTimeRangeBounds(
  timeRange: ProfitabilityTimeRange = "all",
  now: Date = new Date(),
): { since: string; until: string; sinceIsoUtc: string; untilExclusiveIsoUtc: string } | null {
  if (timeRange === "all") return null;
  const todayYmd = toAlgiersYmd(now) ?? new Date().toISOString().slice(0, 10);
  let since = todayYmd;
  let until = todayYmd;

  switch (timeRange) {
    case "today":
      since = todayYmd;
      until = todayYmd;
      break;
    case "yesterday": {
      const yest = shiftYmdDays(todayYmd, -1);
      since = yest;
      until = yest;
      break;
    }
    case "last_7d":
      since = shiftYmdDays(todayYmd, -6);
      until = todayYmd;
      break;
    case "last_14d":
      since = shiftYmdDays(todayYmd, -13);
      until = todayYmd;
      break;
    case "last_30d":
      since = shiftYmdDays(todayYmd, -29);
      until = todayYmd;
      break;
    case "this_month":
      since = `${todayYmd.slice(0, 7)}-01`;
      until = todayYmd;
      break;
  }

  // Algeria uses fixed UTC+1 (no DST): 00:00 Algiers === previous day 23:00Z
  const nextAfterUntil = shiftYmdDays(until, 1);
  const sinceIsoUtc = new Date(`${since}T00:00:00+01:00`).toISOString();
  const untilExclusiveIsoUtc = new Date(`${nextAfterUntil}T00:00:00+01:00`).toISOString();
  return { since, until, sinceIsoUtc, untilExclusiveIsoUtc };
}

/** Filters orders to the exact Africa/Algiers window matching the selected profitability range. */
export function filterOrdersByProfitabilityTimeRange<T extends { createdAt?: string | null }>(
  orders: T[],
  timeRange: ProfitabilityTimeRange = "all",
  now: Date = new Date(),
): T[] {
  const bounds = getAlgiersTimeRangeBounds(timeRange, now);
  if (!bounds) return orders;
  return orders.filter((order) => {
    if (!order.createdAt) return false;
    const orderYmd = toAlgiersYmd(order.createdAt);
    if (!orderYmd) return false;
    return orderYmd >= bounds.since && orderYmd <= bounds.until;
  });
}

/** Converts Meta Ad Account spend (EUR/USD/DZD) into DZD using configured explicit rates. */
export function convertAdSpendToDzd(
  amount: number,
  currency: string | null | undefined,
  rates: { eurToDzdRate: number; usdToDzdRate: number },
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const code = (currency && currency.trim().length > 0 ? currency : "USD").trim().toUpperCase();
  if (code === "DZD") return Math.round(amount);
  if (code === "EUR") {
    const rate = rates.eurToDzdRate > 0 ? rates.eurToDzdRate : 265;
    return Math.round(amount * rate);
  }
  const usdRate = rates.usdToDzdRate > 0 ? rates.usdToDzdRate : 280;
  return Math.round(amount * usdRate);
}

export function formatAttributionSourceLabel(source?: string | null): string {
  const clean = (source ?? "direct").trim().toLowerCase();
  return SOURCE_LABELS_AR[clean] || source || "زيارة مباشرة (Direct)";
}

export function getOrderCampaignGroup(
  order: OrvaOrder,
  groupLevel: ProfitabilityGroupingLevel = "campaign",
  liveMetaMetaByKey?: Record<string, LiveMetaEntityInsight>,
): {
  campaignKey: string;
  campaignName: string;
  attributionSource: string;
  fbCampaignId: string | null;
  fbAdsetId: string | null;
  fbAdId: string | null;
  utmCampaign: string | null;
} {
  const attributionSource = (order.attributionSource ?? "direct").trim().toLowerCase() || "direct";
  const fbCampaignId = order.fbCampaignId?.trim() || null;
  const fbAdsetId = order.fbAdsetId?.trim() || null;
  const fbAdId = order.fbAdId?.trim() || null;
  const utmCampaign = order.utmCampaign?.trim() || null;

  if (groupLevel === "ad" && fbAdId) {
    const liveName = liveMetaMetaByKey?.[fbAdId]?.adName || liveMetaMetaByKey?.[fbAdId]?.name;
    return {
      campaignKey: `ad:${fbAdId}`,
      campaignName: liveName || `Ad #${fbAdId}`,
      attributionSource: attributionSource === "direct" ? "facebook_ads" : attributionSource,
      fbCampaignId,
      fbAdsetId,
      fbAdId,
      utmCampaign,
    };
  }

  if ((groupLevel === "adset" || groupLevel === "ad") && fbAdsetId) {
    const liveName = liveMetaMetaByKey?.[fbAdsetId]?.adsetName || liveMetaMetaByKey?.[fbAdsetId]?.name;
    return {
      campaignKey: `adset:${fbAdsetId}`,
      campaignName: liveName || `AdSet #${fbAdsetId}`,
      attributionSource: attributionSource === "direct" ? "facebook_ads" : attributionSource,
      fbCampaignId,
      fbAdsetId,
      fbAdId: null,
      utmCampaign,
    };
  }

  if (fbCampaignId) {
    const liveName = liveMetaMetaByKey?.[fbCampaignId]?.campaignName || liveMetaMetaByKey?.[fbCampaignId]?.name;
    return {
      campaignKey: `fb:${fbCampaignId}`,
      campaignName: utmCampaign || liveName || `Meta Campaign #${fbCampaignId}`,
      attributionSource: attributionSource === "direct" ? "facebook_ads" : attributionSource,
      fbCampaignId,
      fbAdsetId: null,
      fbAdId: null,
      utmCampaign,
    };
  }

  if (utmCampaign) {
    return {
      campaignKey: `utm:${utmCampaign}`,
      campaignName: utmCampaign,
      attributionSource: attributionSource === "direct" ? "facebook_ads" : attributionSource,
      fbCampaignId: null,
      fbAdsetId: null,
      fbAdId: null,
      utmCampaign,
    };
  }

  return {
    campaignKey: `src:${attributionSource}`,
    campaignName: formatAttributionSourceLabel(attributionSource),
    attributionSource,
    fbCampaignId: null,
    fbAdsetId: null,
    fbAdId: null,
    utmCampaign: null,
  };
}

function resolveProductForOrder(
  order: OrvaOrder,
  products: Product[],
): {
  productId: string;
  title: string;
  sku: string;
  purchaseCostDzd: number;
  marketingCostPerOrderDzd: number;
  linkedAdName: string | null;
  hasExplicitAdLink: boolean;
  campaignBudgetSpendDzd: number | null;
} | null {
  const rawName = (order.productName ?? "").trim();
  const lowerName = rawName.toLowerCase();
  const matched = matchOrderToProduct(rawName);

  const getProdLinks = (p: Product): ProductMetaAdLink[] =>
    p.metaAdsLinks && p.metaAdsLinks.length > 0 ? p.metaAdsLinks : p.metaAdsLink ? [p.metaAdsLink] : [];

  const linkMatches = (link: ProductMetaAdLink): boolean =>
    Boolean(link.enabled) &&
    Boolean(
      (Boolean(link.campaignId && order.fbCampaignId) && link.campaignId?.trim() === order.fbCampaignId?.trim()) ||
        (Boolean(link.adId && order.fbAdId) && link.adId?.trim() === order.fbAdId?.trim()) ||
        (Boolean(link.adsetId && order.fbAdsetId) && link.adsetId?.trim() === order.fbAdsetId?.trim()) ||
        (Boolean(link.campaignName && order.utmCampaign) &&
          link.campaignName?.trim().toLowerCase() === order.utmCampaign?.trim().toLowerCase()),
    );

  // 1. Score live catalog products: prioritize BOTH name+campaign match (Tier 3) > name match (Tier 2) > campaign link match (Tier 1)
  let bestCandidate: {
    score: number;
    prod: Product;
    matchingLink: ProductMetaAdLink | null;
    primaryLink: ProductMetaAdLink | null;
    links: ProductMetaAdLink[];
  } | null = null;

  for (const prod of products) {
    const links = getProdLinks(prod);
    const matchingLink = links.find(linkMatches) ?? null;
    const primaryLink =
      matchingLink ?? links.find((l) => l.isPrimary && l.enabled) ?? links.find((l) => l.enabled) ?? null;

    const nameMatchesProd = Boolean(
      (matched.matchedProductId && prod.id === matched.matchedProductId) ||
        (matched.matchedSku && prod.sku && prod.sku.toLowerCase() === matched.matchedSku.toLowerCase()) ||
        (prod.title &&
          lowerName &&
          (lowerName.includes(prod.title.toLowerCase()) || prod.title.toLowerCase().includes(lowerName))) ||
        (prod.slug && lowerName.includes(prod.slug.toLowerCase())) ||
        (prod.sku && lowerName.includes(prod.sku.toLowerCase())) ||
        (matched.matchedProductId === "prod_pack_1_pro" && (prod.slug === "pack1" || prod.sku?.includes("P1"))) ||
        (matched.matchedProductId === "prod_pack_2_elite" && (prod.slug === "pack2" || prod.sku?.includes("P2"))) ||
        (matched.matchedProductId === "prod_pack_3_ultra" && (prod.slug === "pack3" || prod.sku?.includes("P3"))),
    );

    if (!matchingLink && !nameMatchesProd) continue;
    const score = matchingLink && nameMatchesProd ? 3 : nameMatchesProd ? 2 : 1;
    if (!bestCandidate || score > bestCandidate.score) {
      bestCandidate = { score, prod, matchingLink, primaryLink, links };
    }
    if (score === 3) break;
  }

  if (bestCandidate) {
    const { prod, matchingLink, primaryLink, links } = bestCandidate;
    const fallbackDefaults = matched.matchedProductId
      ? DEFAULT_PRODUCT_COSTS_FALLBACK[matched.matchedProductId]
      : undefined;
    const weightedCpa = computeWeightedProductCpa(links, 0);
    const cpaFromMatchedLink =
      matchingLink && Number(matchingLink.computedCpaDzd) > 0
        ? Math.round(Number(matchingLink.computedCpaDzd))
        : weightedCpa;
    const marketingCost =
      cpaFromMatchedLink > 0
        ? cpaFromMatchedLink
        : prod.marketingCostPerOrder > 0
          ? prod.marketingCostPerOrder
          : (fallbackDefaults?.marketingCost ?? 0);
    const purchaseCost = prod.purchaseCost > 0 ? prod.purchaseCost : (fallbackDefaults?.purchaseCost ?? 0);

    // Total campaign budget spend is attributed per unique campaign bucket (not summed twice)
    const budgetSpend =
      matchingLink?.costMode === "campaign_budget_cpa" && Number(matchingLink.campaignSpendDzd) > 0
        ? Math.round(Number(matchingLink.campaignSpendDzd))
        : primaryLink?.costMode === "campaign_budget_cpa" && matchingLink && Number(primaryLink.campaignSpendDzd) > 0
          ? Math.round(Number(primaryLink.campaignSpendDzd))
          : null;

    return {
      productId: prod.id,
      title: prod.title,
      sku: prod.sku || fallbackDefaults?.sku || "ORVA-PROD",
      purchaseCostDzd: purchaseCost,
      marketingCostPerOrderDzd: marketingCost,
      linkedAdName: primaryLink?.enabled
        ? (primaryLink.adName ?? primaryLink.campaignName ?? primaryLink.campaignId ?? "Meta Ad")
        : null,
      hasExplicitAdLink: Boolean(primaryLink?.enabled),
      campaignBudgetSpendDzd: budgetSpend,
    };
  }

  // 2. Fallback to known ORVA pack mappings if catalog products aren't loaded yet
  if (matched.matchedProductId && DEFAULT_PRODUCT_COSTS_FALLBACK[matched.matchedProductId]) {
    const fb = DEFAULT_PRODUCT_COSTS_FALLBACK[matched.matchedProductId];
    return {
      productId: matched.matchedProductId,
      title: fb.title,
      sku: fb.sku,
      purchaseCostDzd: fb.purchaseCost,
      marketingCostPerOrderDzd: fb.marketingCost,
      linkedAdName: null,
      hasExplicitAdLink: false,
      campaignBudgetSpendDzd: null,
    };
  }

  return null;
}

function lookupByBucketKeys<T>(
  map: Record<string, T> | undefined,
  group: { campaignKey: string; fbCampaignId: string | null; fbAdsetId: string | null; fbAdId: string | null },
): T | undefined {
  if (!map) return undefined;
  const candidates = [group.campaignKey, group.fbAdId, group.fbAdsetId, group.fbCampaignId].filter((k): k is string =>
    Boolean(k),
  );
  for (const key of candidates) {
    if (map[key] !== undefined) return map[key];
  }
  return undefined;
}

export function computeCampaignProfitability(
  orders: OrvaOrder[],
  costConfigs: Record<string, Partial<CampaignCostInput>> = {},
  defaultCosts: Partial<CampaignCostInput> = {},
  products: Product[] = [],
  returnFeesByWilaya: Record<number, number> = {},
  options: CampaignProfitabilityOptions = {},
): CampaignProfitabilityRow[] {
  const groupLevel: ProfitabilityGroupingLevel = options.groupLevel ?? "campaign";
  const scopedOrders = options.timeRange
    ? filterOrdersByProfitabilityTimeRange(orders, options.timeRange, options.now)
    : orders;

  const defaultUnitCogs = Math.max(0, Number(options.defaultUnitCogsDzd ?? defaultCosts.unitCogsDzd ?? 0));
  const defaultReturnLoss = Math.max(
    0,
    Number(options.defaultReturnShippingLossDzd ?? defaultCosts.returnShippingLossDzd ?? 450),
  );
  const defaultEstimatedMetaCpa = Math.max(0, Number(defaultCosts.estimatedMetaCpaDzd ?? 0));
  const defaultPackagingCost = Math.max(0, Number(options.packagingCostDzd ?? defaultCosts.packagingCostDzd ?? 0));
  const defaultConfirmComm = Math.max(
    0,
    Number(options.confirmationCommissionDzd ?? defaultCosts.confirmationCommissionDzd ?? 0),
  );

  interface InFlightOrderProjection {
    productRevenueDzd: number;
    quantity: number;
    unitCogsDzd: number;
    returnFeeDzd: number;
    alreadyDispatched: boolean;
  }

  interface Bucket {
    meta: ReturnType<typeof getOrderCampaignGroup>;
    adsets: Set<string>;
    ads: Set<string>;
    totalOrders: number;
    confirmedOrders: number;
    inFlightOrders: number;
    dispatchedOrders: number;
    redexMatchedOrders: number;
    deliveredOrders: number;
    deliveredUnits: number;
    returnedOrders: number;
    cancelledOrders: number;
    deliveredCodTotalDzd: number;
    deliveredProductRevenueDzd: number;
    estimatedOrderMarketingSpendDzd: number;
    productCalculatedCogsDzd: number;
    syncedReturnLossDzd: number;
    usedSyncedReturnFee: boolean;
    hasExplicitProductAdLink: boolean;
    explicitCampaignBudgetSpendDzd: number | null;
    zeroCogsOrderCount: number;
    inFlightQueue: InFlightOrderProjection[];
    productStats: Map<string, LinkedCampaignProductSummary>;
  }

  const buckets = new Map<string, Bucket>();

  for (const order of scopedOrders) {
    if (order.isSpam || order.conversionArchived) continue;
    const group = getOrderCampaignGroup(order, groupLevel, options.liveMetaMetaByKey);
    let bucket = buckets.get(group.campaignKey);
    if (!bucket) {
      bucket = {
        meta: group,
        adsets: new Set<string>(),
        ads: new Set<string>(),
        totalOrders: 0,
        confirmedOrders: 0,
        inFlightOrders: 0,
        dispatchedOrders: 0,
        redexMatchedOrders: 0,
        deliveredOrders: 0,
        deliveredUnits: 0,
        returnedOrders: 0,
        cancelledOrders: 0,
        deliveredCodTotalDzd: 0,
        deliveredProductRevenueDzd: 0,
        estimatedOrderMarketingSpendDzd: 0,
        productCalculatedCogsDzd: 0,
        syncedReturnLossDzd: 0,
        usedSyncedReturnFee: false,
        hasExplicitProductAdLink: false,
        explicitCampaignBudgetSpendDzd: null,
        zeroCogsOrderCount: 0,
        inFlightQueue: [],
        productStats: new Map<string, LinkedCampaignProductSummary>(),
      };
      buckets.set(group.campaignKey, bucket);
    }

    if (order.fbAdsetId) bucket.adsets.add(order.fbAdsetId);
    if (order.fbAdId) bucket.ads.add(order.fbAdId);

    bucket.totalOrders += 1;

    const status = (order.status || "").toLowerCase();
    const tracking = order.redexTrackingId ?? order.redexTrackingCode;
    if (order.inRedex || tracking) {
      bucket.redexMatchedOrders += 1;
    }

    const matchedProd = resolveProductForOrder(order, products);
    const qty = Math.max(1, Number(order.quantity ?? 1) || 1);
    const orderCpaDzd = matchedProd ? matchedProd.marketingCostPerOrderDzd : defaultEstimatedMetaCpa;

    bucket.estimatedOrderMarketingSpendDzd += orderCpaDzd;

    if (matchedProd) {
      if (matchedProd.hasExplicitAdLink) {
        bucket.hasExplicitProductAdLink = true;
      }
      if (matchedProd.campaignBudgetSpendDzd && matchedProd.campaignBudgetSpendDzd > 0) {
        bucket.explicitCampaignBudgetSpendDzd = Math.max(
          bucket.explicitCampaignBudgetSpendDzd ?? 0,
          matchedProd.campaignBudgetSpendDzd,
        );
      }
      const existingProdStat = bucket.productStats.get(matchedProd.productId) ?? {
        productId: matchedProd.productId,
        title: matchedProd.title,
        sku: matchedProd.sku,
        ordersCount: 0,
        deliveredCount: 0,
        purchaseCostDzd: matchedProd.purchaseCostDzd,
        marketingCostPerOrderDzd: matchedProd.marketingCostPerOrderDzd,
        linkedAdName: matchedProd.linkedAdName,
      };
      existingProdStat.ordersCount += 1;
      if (status === "delivered") {
        existingProdStat.deliveredCount += 1;
      }
      bucket.productStats.set(matchedProd.productId, existingProdStat);
    }

    const effectiveProductUnitCogs = matchedProd && matchedProd.purchaseCostDzd > 0 ? matchedProd.purchaseCostDzd : 0;
    const isCancelled = status === "cancelled" || status === "canceled" || status === "deleted";
    if (!isCancelled && effectiveProductUnitCogs === 0) {
      bucket.zeroCogsOrderCount += 1;
    }

    const wCode = extractWilayaCode69(order.wilaya);
    const resolvedReturnFee =
      order.returnFeeDzd && order.returnFeeDzd > 0
        ? { fee: order.returnFeeDzd, synced: true }
        : wCode && returnFeesByWilaya[wCode] > 0
          ? { fee: returnFeesByWilaya[wCode], synced: true }
          : { fee: defaultReturnLoss, synced: false };

    if (
      status === "confirmed" ||
      status === "pushed" ||
      status === "shipped" ||
      status === "in_transit" ||
      status === "out_for_delivery" ||
      status === "redex_station"
    ) {
      bucket.confirmedOrders += 1;
      bucket.inFlightOrders += 1;
      const alreadyDispatched =
        status === "shipped" || status === "in_transit" || status === "out_for_delivery" || status === "redex_station";
      if (alreadyDispatched) {
        bucket.dispatchedOrders += 1;
      }
      const codTotal = order.grandTotalDzd ?? order.priceDzd ?? 0;
      const shipping = order.shippingDzd ?? 0;
      const productRev = order.priceDzd ?? Math.max(0, codTotal - shipping);
      bucket.inFlightQueue.push({
        productRevenueDzd: productRev,
        quantity: qty,
        unitCogsDzd: effectiveProductUnitCogs,
        returnFeeDzd: resolvedReturnFee.fee,
        alreadyDispatched,
      });
    } else if (status === "delivered") {
      bucket.confirmedOrders += 1;
      bucket.dispatchedOrders += 1;
      bucket.deliveredOrders += 1;
      bucket.deliveredUnits += qty;
      const codTotal = order.grandTotalDzd ?? order.priceDzd ?? 0;
      const shipping = order.shippingDzd ?? 0;
      const productRev = order.priceDzd ?? Math.max(0, codTotal - shipping);
      bucket.deliveredCodTotalDzd += codTotal;
      bucket.deliveredProductRevenueDzd += productRev;

      const unitPurchaseCost = defaultUnitCogs > 0 ? defaultUnitCogs : effectiveProductUnitCogs;
      bucket.productCalculatedCogsDzd += unitPurchaseCost * qty;
    } else if (status === "returned") {
      bucket.confirmedOrders += 1;
      bucket.dispatchedOrders += 1;
      bucket.returnedOrders += 1;
      bucket.syncedReturnLossDzd += resolvedReturnFee.fee;
      if (resolvedReturnFee.synced) {
        bucket.usedSyncedReturnFee = true;
      }
    } else if (isCancelled) {
      bucket.cancelledOrders += 1;
    }
  }

  const rows: CampaignProfitabilityRow[] = [];

  for (const bucket of buckets.values()) {
    const cfg = lookupByBucketKeys(costConfigs, bucket.meta) ?? {};
    const liveSpendOption = lookupByBucketKeys(options.liveMetaSpendByKey, bucket.meta);

    // Spend resolution: Manual override > Live Meta API insights > Product Campaign Link > 0 (unlinked)
    const estimatedMetaSpendDzd =
      bucket.explicitCampaignBudgetSpendDzd && bucket.explicitCampaignBudgetSpendDzd > 0
        ? bucket.explicitCampaignBudgetSpendDzd
        : Math.round(bucket.estimatedOrderMarketingSpendDzd);

    let adSpendDzd = 0;
    let adSpendSource: AdSpendSourceType = "unlinked";

    const hasManualOverride =
      cfg.isManualOverride === true ||
      (cfg.isManualOverride === undefined && typeof cfg.adSpendDzd === "number" && cfg.adSpendDzd > 0);

    const apiSpendDzd =
      typeof cfg.metaApiSpendDzd === "number" && cfg.metaApiSpendDzd > 0
        ? cfg.metaApiSpendDzd
        : typeof liveSpendOption === "number" && liveSpendOption > 0
          ? liveSpendOption
          : 0;

    const isNonPaidAttribution =
      bucket.meta.attributionSource === "direct" ||
      bucket.meta.attributionSource === "whatsapp" ||
      bucket.meta.attributionSource === "phone_call" ||
      bucket.meta.attributionSource === "manual_admin" ||
      bucket.meta.attributionSource.endsWith("_organic");

    if (hasManualOverride && typeof cfg.adSpendDzd === "number" && cfg.adSpendDzd >= 0) {
      adSpendDzd = Math.round(cfg.adSpendDzd);
      adSpendSource = "manual";
    } else if (apiSpendDzd > 0) {
      adSpendDzd = Math.round(apiSpendDzd);
      adSpendSource = "meta_api";
    } else if (bucket.hasExplicitProductAdLink && estimatedMetaSpendDzd > 0 && !isNonPaidAttribution) {
      adSpendDzd = estimatedMetaSpendDzd;
      adSpendSource = "product_link";
    } else {
      // Never charge hidden product CPA estimates (e.g. 1400 DZD * orders) as real ad spend
      // when Meta Marketing API is disconnected or the order came from organic/direct traffic.
      adSpendDzd = 0;
      adSpendSource = "unlinked";
    }

    const customUnitCogs = cfg.unitCogsDzd !== undefined ? Math.max(0, Number(cfg.unitCogsDzd)) : null;
    const effectiveFallbackUnitCogs = customUnitCogs !== null && customUnitCogs > 0 ? customUnitCogs : defaultUnitCogs;
    const missingCogsCount = effectiveFallbackUnitCogs > 0 ? 0 : bucket.zeroCogsOrderCount;

    const packagingCostPerOrder = Math.max(0, Number(cfg.packagingCostDzd ?? defaultPackagingCost));
    const confirmationCommissionPerOrder = Math.max(0, Number(cfg.confirmationCommissionDzd ?? defaultConfirmComm));
    const returnShippingLossDzd = Math.max(0, Number(cfg.returnShippingLossDzd ?? defaultReturnLoss));

    const outcomes = bucket.deliveredOrders + bucket.returnedOrders;
    const deliveryRatePct = outcomes > 0 ? Math.round((bucket.deliveredOrders / outcomes) * 100) : 0;
    const confirmationRatePct =
      bucket.totalOrders > 0 ? Math.round((bucket.confirmedOrders / bucket.totalOrders) * 100) : 0;

    const totalCogsDzd =
      customUnitCogs !== null && customUnitCogs > 0
        ? bucket.deliveredUnits * customUnitCogs
        : defaultUnitCogs > 0
          ? bucket.deliveredUnits * defaultUnitCogs
          : Math.round(bucket.productCalculatedCogsDzd);

    const totalPackagingCostDzd = Math.round(bucket.dispatchedOrders * packagingCostPerOrder);
    const totalConfirmationCostDzd = Math.round(bucket.confirmedOrders * confirmationCommissionPerOrder);

    const hasManualReturnOverride = cfg.returnShippingLossDzd !== undefined;
    const totalReturnLossDzd = hasManualReturnOverride
      ? bucket.returnedOrders * returnShippingLossDzd
      : bucket.syncedReturnLossDzd;
    const returnLossSource: CampaignProfitabilityRow["returnLossSource"] = hasManualReturnOverride
      ? "manual"
      : bucket.usedSyncedReturnFee
        ? "courier_synced"
        : "fallback_estimate";

    const realizedNetProfitDzd =
      bucket.deliveredProductRevenueDzd -
      totalCogsDzd -
      totalPackagingCostDzd -
      totalConfirmationCostDzd -
      totalReturnLossDzd -
      adSpendDzd;

    const effectiveDeliveryProb = outcomes > 0 ? bucket.deliveredOrders / outcomes : 0.6;
    let projectedInFlightDelta = 0;
    for (const item of bucket.inFlightQueue) {
      const unitCost = effectiveFallbackUnitCogs > 0 ? effectiveFallbackUnitCogs : item.unitCogsDzd;
      const orderCogs = unitCost * item.quantity;
      const retLoss = hasManualReturnOverride ? returnShippingLossDzd : item.returnFeeDzd;
      const extraPackaging = item.alreadyDispatched ? 0 : packagingCostPerOrder;
      projectedInFlightDelta +=
        effectiveDeliveryProb * (item.productRevenueDzd - orderCogs) -
        (1 - effectiveDeliveryProb) * retLoss -
        extraPackaging;
    }
    const projectedNetProfitDzd = Math.round(realizedNetProfitDzd + projectedInFlightDelta);

    const roas = adSpendDzd > 0 ? Number((bucket.deliveredProductRevenueDzd / adSpendDzd).toFixed(2)) : null;
    const costPerOrderDzd =
      adSpendDzd > 0 && bucket.totalOrders > 0 ? Math.round(adSpendDzd / bucket.totalOrders) : null;
    const costPerDeliveredDzd =
      adSpendDzd > 0 && bucket.deliveredOrders > 0 ? Math.round(adSpendDzd / bucket.deliveredOrders) : null;

    rows.push({
      campaignKey: bucket.meta.campaignKey,
      campaignName: bucket.meta.campaignName,
      groupLevel,
      attributionSource: bucket.meta.attributionSource,
      fbCampaignId: bucket.meta.fbCampaignId,
      fbAdsetId: bucket.meta.fbAdsetId,
      fbAdId: bucket.meta.fbAdId,
      fbAdsetIds: Array.from(bucket.adsets),
      fbAdIds: Array.from(bucket.ads),
      utmCampaign: bucket.meta.utmCampaign,
      adsetCount: bucket.adsets.size,
      adCount: bucket.ads.size,
      totalOrders: bucket.totalOrders,
      confirmedOrders: bucket.confirmedOrders,
      confirmationRatePct,
      inFlightOrders: bucket.inFlightOrders,
      redexMatchedOrders: bucket.redexMatchedOrders,
      deliveredOrders: bucket.deliveredOrders,
      returnedOrders: bucket.returnedOrders,
      cancelledOrders: bucket.cancelledOrders,
      deliveryRatePct,
      deliveredCodTotalDzd: bucket.deliveredCodTotalDzd,
      deliveredProductRevenueDzd: bucket.deliveredProductRevenueDzd,
      adSpendDzd,
      estimatedMetaSpendDzd,
      adSpendSource,
      totalCogsDzd,
      totalPackagingCostDzd,
      totalConfirmationCostDzd,
      totalReturnLossDzd,
      realizedNetProfitDzd,
      projectedNetProfitDzd,
      netProfitDzd: realizedNetProfitDzd,
      missingCogsCount,
      roas,
      costPerOrderDzd,
      costPerDeliveredDzd,
      returnLossSource,
      linkedProducts: Array.from(bucket.productStats.values()),
    });
  }

  return rows.sort(
    (a, b) =>
      b.deliveredOrders - a.deliveredOrders ||
      b.totalOrders - a.totalOrders ||
      a.campaignName.localeCompare(b.campaignName),
  );
}
