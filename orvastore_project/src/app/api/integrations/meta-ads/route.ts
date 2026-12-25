import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import {
  type CampaignProfitabilityRow,
  computeCampaignProfitability,
  getAlgiersTimeRangeBounds,
  type LiveMetaEntityInsight,
  type ProfitabilityTimeRange,
} from "@/lib/analytics/campaign-profitability";
import { verifyAdminSession } from "@/lib/auth/admin-auth";
import { adminGetProduct, adminListProducts, adminUpdateProduct } from "@/lib/catalog/server";
import { getDatabaseClient } from "@/lib/db";
import { getReturnFeesByWilayaMap } from "@/lib/geo/coverage";
import {
  fetchLiveMetaAdsSnapshot,
  type LiveMetaCampaignMetric,
  type LiveMetaFetchResult,
  normalizeAdAccountDigits,
  normalizeSingleMetaAdLink,
  resolvePrimaryAndWeightedCpa,
} from "@/lib/integrations/meta/ads-client";
import { getServerMetaConfig } from "@/lib/integrations/meta/capi-service";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { normalizeOrvaOrder, type OrvaOrder } from "@/lib/orva-api";
import type { Product, ProductMetaAdLink } from "@/lib/repository/product-types";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

export interface MetaAdCampaignSummary {
  campaignKey: string;
  campaignId: string;
  campaignName: string;
  adsetId: string | null;
  adId: string | null;
  source: "meta_graph_api" | "store_attribution" | "product_linked";
  status: string;
  totalOrders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  deliveryRatePct: number;
  spendUsd: number | null;
  spendOriginal: number;
  spendCurrency: string;
  spendDzd: number;
  estimatedCpaDzd: number;
  costPerDeliveredDzd: number | null;
  roas: number | null;
  netProfitDzd: number;
  realizedNetProfitDzd: number;
  linkedProductIds: string[];
  linkedProductTitles: string[];
}

export interface MetaAdsDiagnostics {
  hasDedicatedAdsToken: boolean;
  hasAdAccountId: boolean;
  hasCapiFallbackToken: boolean;
  missingEnvVars: string[];
  tokenConfigStatus: "configured" | "capi_only_fallback" | "missing_credentials" | "permission_denied";
  apiVersion: string;
  errorDetail: string | null;
}

const SUPPORTED_TIME_RANGES: readonly ProfitabilityTimeRange[] = [
  "today",
  "yesterday",
  "last_7d",
  "last_14d",
  "last_30d",
  "this_month",
  "all",
];

const metaAdLinkPatchSchema = z
  .object({
    id: z.string().trim().max(120).optional(),
    enabled: z.boolean().optional(),
    campaignId: z.string().trim().max(120).nullable().optional(),
    campaignName: z.string().trim().max(240).nullable().optional(),
    adsetId: z.string().trim().max(120).nullable().optional(),
    adsetName: z.string().trim().max(240).nullable().optional(),
    adId: z.string().trim().max(120).nullable().optional(),
    adName: z.string().trim().max(240).nullable().optional(),
    costMode: z.enum(["manual_cpa", "campaign_budget_cpa"]).optional(),
    campaignSpendUsd: z.number().finite().min(0).optional(),
    campaignSpendDzd: z.number().finite().min(0).optional(),
    exchangeRateDzd: z.number().finite().positive().optional(),
    attributedOrdersCount: z.number().finite().min(1).optional(),
    allocationWeight: z.number().finite().positive().optional(),
    isPrimary: z.boolean().optional(),
    computedCpaDzd: z.number().finite().min(0).optional(),
  })
  .passthrough();

const postMetaAdsSchema = z
  .object({
    action: z.string().trim().max(40).optional(),
    productId: z.string().trim().min(1, "معرف المنتج مطلوب."),
    metaAdsLink: metaAdLinkPatchSchema.nullable().optional(),
    metaAdsLinks: z.array(metaAdLinkPatchSchema).max(30).optional(),
    linkId: z.string().trim().max(120).optional(),
    unlink: z.boolean().optional(),
  })
  .strict();

function parseTimeRange(raw: string | null): ProfitabilityTimeRange {
  const clean = (raw ?? "last_7d").trim().toLowerCase() as ProfitabilityTimeRange;
  return SUPPORTED_TIME_RANGES.includes(clean) ? clean : "last_7d";
}

function resolvePositiveRate(rawValue: string | null, fallbackRate: number): number {
  const parsed = Number(rawValue);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackRate;
}

async function loadOrdersForMetaAnalytics(timeRange: ProfitabilityTimeRange): Promise<OrvaOrder[]> {
  const out: OrvaOrder[] = [];
  const seen = new Set<string>();
  const bounds = getAlgiersTimeRangeBounds(timeRange);

  try {
    const db = getDatabaseClient() as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (
            col: string,
            val: unknown,
          ) => {
            order: (
              col: string,
              opts: { ascending: boolean },
            ) => {
              limit: (n: number) => {
                gte?: (
                  col: string,
                  val: string,
                ) => { lt?: (col: string, val: string) => Promise<{ data: unknown; error: unknown }> };
              };
            };
          };
        };
      };
    } | null;

    if (db) {
      let query = db
        .from("orders")
        .select("*")
        .eq("is_spam", false)
        .order("created_at", { ascending: false })
        .limit(2500) as unknown as {
        gte: (col: string, val: string) => { lt: (col: string, val: string) => unknown };
      } & Promise<{ data: unknown; error: unknown }>;

      if (bounds) {
        query = query
          .gte("created_at", bounds.sinceIsoUtc)
          .lt("created_at", bounds.untilExclusiveIsoUtc) as typeof query;
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const norm = normalizeOrvaOrder(row);
          if (norm && !seen.has(norm.id)) {
            seen.add(norm.id);
            out.push(norm);
          }
        }
      }
    }
  } catch {
    // Fall back cleanly to local fallback store
  }

  for (const fb of getStoredFallbackOrders()) {
    const norm = normalizeOrvaOrder(fb);
    if (!norm || seen.has(norm.id)) continue;
    if (
      bounds &&
      (!norm.createdAt || norm.createdAt < bounds.sinceIsoUtc || norm.createdAt >= bounds.untilExclusiveIsoUtc)
    ) {
      continue;
    }
    seen.add(norm.id);
    out.push(norm);
  }

  return out;
}

function indexLiveMetaInsights(
  liveResult: LiveMetaFetchResult | null,
  adAccountCurrency: string,
): {
  liveSpendByKey: Record<string, number>;
  liveMetaMetaByKey: Record<string, LiveMetaEntityInsight>;
} {
  const liveSpendByKey: Record<string, number> = {};
  const liveMetaMetaByKey: Record<string, LiveMetaEntityInsight> = {};

  for (const live of liveResult?.campaigns ?? []) {
    if (live.campaignId && live.spendDzd > 0) {
      liveSpendByKey[live.campaignId] = live.spendDzd;
      liveSpendByKey[`fb:${live.campaignId}`] = live.spendDzd;
    }
    if (live.campaignName && live.spendDzd > 0) {
      liveSpendByKey[`utm:${live.campaignName}`] = live.spendDzd;
    }
    if (live.campaignId) {
      liveMetaMetaByKey[live.campaignId] = {
        name: live.campaignName,
        campaignId: live.campaignId,
        campaignName: live.campaignName,
        spendDzd: live.spendDzd,
        spendOriginal: live.spendOriginal,
        spendCurrency: adAccountCurrency,
        impressions: live.impressions,
        clicks: live.clicks,
        status: live.status,
      };
    }
  }

  for (const ins of liveResult?.adsetInsights ?? []) {
    if (!ins.adsetId) continue;
    if (ins.spendDzd > 0) {
      liveSpendByKey[ins.adsetId] = ins.spendDzd;
      liveSpendByKey[`adset:${ins.adsetId}`] = ins.spendDzd;
    }
    liveMetaMetaByKey[ins.adsetId] = ins;
  }

  for (const ins of liveResult?.adInsights ?? []) {
    if (!ins.adId) continue;
    if (ins.spendDzd > 0) {
      liveSpendByKey[ins.adId] = ins.spendDzd;
      liveSpendByKey[`ad:${ins.adId}`] = ins.spendDzd;
    }
    liveMetaMetaByKey[ins.adId] = ins;
  }

  return { liveSpendByKey, liveMetaMetaByKey };
}

function mapProfitabilityRowToSummary(
  row: CampaignProfitabilityRow,
  liveCampaigns: LiveMetaCampaignMetric[],
  adAccountCurrency: string,
): MetaAdCampaignSummary {
  const liveMatch = liveCampaigns.find((c) => c.campaignId === row.fbCampaignId || c.campaignName === row.utmCampaign);
  const cpa = row.costPerOrderDzd ?? row.linkedProducts[0]?.marketingCostPerOrderDzd ?? 0;

  return {
    campaignKey: row.campaignKey,
    campaignId: row.fbCampaignId ?? row.utmCampaign ?? row.campaignKey,
    campaignName: liveMatch?.campaignName ?? row.campaignName,
    adsetId: row.fbAdsetIds[0] ?? null,
    adId: row.fbAdIds[0] ?? null,
    source: liveMatch
      ? "meta_graph_api"
      : row.adSpendSource === "product_link"
        ? "product_linked"
        : "store_attribution",
    status: liveMatch?.status ?? "TRACKED",
    totalOrders: row.totalOrders,
    confirmedOrders: row.confirmedOrders,
    deliveredOrders: row.deliveredOrders,
    returnedOrders: row.returnedOrders,
    deliveryRatePct: row.deliveryRatePct,
    spendUsd: liveMatch ? liveMatch.spendUsd : null,
    spendOriginal: liveMatch ? liveMatch.spendOriginal : 0,
    spendCurrency: adAccountCurrency,
    spendDzd: row.adSpendDzd,
    estimatedCpaDzd: cpa,
    costPerDeliveredDzd: row.costPerDeliveredDzd,
    roas: row.roas,
    netProfitDzd: row.realizedNetProfitDzd,
    realizedNetProfitDzd: row.realizedNetProfitDzd,
    linkedProductIds: row.linkedProducts.map((p) => p.productId),
    linkedProductTitles: row.linkedProducts.map((p) => p.title),
  };
}

function appendProductLinkedCampaigns(campaigns: MetaAdCampaignSummary[], products: Product[]): void {
  for (const prod of products) {
    const links =
      prod.metaAdsLinks && prod.metaAdsLinks.length > 0
        ? prod.metaAdsLinks
        : prod.metaAdsLink
          ? [prod.metaAdsLink]
          : [];
    for (const link of links) {
      if (!link?.enabled) continue;
      const cid = link.campaignId ?? link.adId ?? link.campaignName ?? `prod-ad-${prod.id}`;
      const existing = campaigns.find((c) => c.campaignId === cid || c.campaignName === link.campaignName);
      if (existing) {
        if (!existing.linkedProductIds.includes(prod.id)) {
          existing.linkedProductIds.push(prod.id);
          existing.linkedProductTitles.push(prod.title);
        }
        continue;
      }
      const spendDzd = Number(link.campaignSpendDzd) || prod.marketingCostPerOrder;
      campaigns.push({
        campaignKey: `link:${cid}`,
        campaignId: cid,
        campaignName: link.campaignName ?? link.adName ?? `حملة ${prod.title}`,
        adsetId: link.adsetId ?? null,
        adId: link.adId ?? null,
        source: "product_linked",
        status: "ACTIVE",
        totalOrders: Number(link.attributedOrdersCount) || 0,
        confirmedOrders: 0,
        deliveredOrders: 0,
        returnedOrders: 0,
        deliveryRatePct: 0,
        spendUsd: Number(link.campaignSpendUsd) || null,
        spendOriginal: Number(link.campaignSpendUsd) || spendDzd,
        spendCurrency: Number(link.campaignSpendUsd) > 0 ? "USD" : "DZD",
        spendDzd,
        estimatedCpaDzd: link.computedCpaDzd || prod.marketingCostPerOrder,
        costPerDeliveredDzd: null,
        roas: null,
        netProfitDzd: 0,
        realizedNetProfitDzd: 0,
        linkedProductIds: [prod.id],
        linkedProductTitles: [prod.title],
      });
    }
  }
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const search = request.nextUrl.searchParams;
    const timeRange = parseTimeRange(search.get("timeRange"));
    const limitParam = Math.min(100, Math.max(1, Number(search.get("limit") ?? 50) || 50));
    const explicitAccountId = normalizeAdAccountDigits(search.get("adAccountId"));
    const bypassCache = search.get("refresh") === "1" || search.get("fresh") === "1";

    const [orders, products, settings, metaConfig, returnFeesByWilaya] = await Promise.all([
      loadOrdersForMetaAnalytics(timeRange),
      adminListProducts(),
      getAdminSettingsInternal(),
      getServerMetaConfig(),
      getReturnFeesByWilayaMap(),
    ]);

    const profSettings = settings.profitability;
    const eurToDzdRate = resolvePositiveRate(search.get("eurToDzdRate"), profSettings.eurToDzdRate);
    const usdToDzdRate = resolvePositiveRate(
      search.get("usdToDzdRate") ?? search.get("exchangeRateDzd"),
      profSettings.usdToDzdRate ?? metaConfig.usdToDzdRate,
    );
    const rates = { eurToDzdRate, usdToDzdRate };

    const dbAccountId = normalizeAdAccountDigits(settings.metaPixel?.metaAdAccountId);
    const envAccountId = normalizeAdAccountDigits(process.env.META_AD_ACCOUNT_ID ?? process.env.FB_AD_ACCOUNT_ID);
    const adAccountId = explicitAccountId || dbAccountId || envAccountId;
    const dbAdsToken = (settings.metaPixel?.metaAdsAccessToken ?? "").trim();
    const envAdsToken = (process.env.META_ADS_ACCESS_TOKEN ?? "").trim();
    const dedicatedAdsToken = dbAdsToken || envAdsToken;
    const capiTokenFallback = (process.env.META_ACCESS_TOKEN ?? metaConfig.capiToken ?? "").trim();
    const marketingApiToken = dedicatedAdsToken || capiTokenFallback;

    const missingEnvVars: string[] = [];
    if (!dedicatedAdsToken) missingEnvVars.push("META_ADS_ACCESS_TOKEN (ads_read)");
    if (!adAccountId) missingEnvVars.push("META_AD_ACCOUNT_ID");

    const apiVersion = metaConfig.apiVersion || "v25.0";
    const diagnostics: MetaAdsDiagnostics = {
      hasDedicatedAdsToken: Boolean(dedicatedAdsToken),
      hasAdAccountId: Boolean(adAccountId),
      hasCapiFallbackToken: Boolean(capiTokenFallback),
      missingEnvVars,
      tokenConfigStatus:
        dedicatedAdsToken && adAccountId
          ? "configured"
          : capiTokenFallback && adAccountId
            ? "capi_only_fallback"
            : "missing_credentials",
      apiVersion,
      errorDetail: null,
    };

    const liveResult =
      marketingApiToken && adAccountId
        ? await fetchLiveMetaAdsSnapshot({
            accessToken: marketingApiToken,
            adAccountId,
            apiVersion,
            timeRange,
            rates,
            bypassCache,
          })
        : null;

    const adAccountCurrency = liveResult?.adAccountCurrency ?? "EUR";
    const liveApiConnected = Boolean(liveResult?.connected);
    const liveFetchError = liveResult && !liveResult.connected ? (liveResult.errorMessage ?? null) : null;
    if (liveResult?.permissionDenied) {
      diagnostics.tokenConfigStatus = "permission_denied";
    }
    if (liveFetchError) {
      diagnostics.errorDetail = liveFetchError;
    }

    const { liveSpendByKey, liveMetaMetaByKey } = indexLiveMetaInsights(liveResult, adAccountCurrency);

    const costConfigs: Record<string, { adSpendDzd?: number; isManualOverride?: boolean; metaApiSpendDzd?: number }> =
      {};
    for (const [k, v] of Object.entries(profSettings.campaigns)) {
      costConfigs[k] = {
        adSpendDzd: v.adSpendDzd,
        isManualOverride: typeof v.adSpendDzd === "number",
      };
    }

    const profitabilityRows = computeCampaignProfitability(orders, costConfigs, {}, products, returnFeesByWilaya, {
      timeRange,
      liveMetaSpendByKey: liveSpendByKey,
      liveMetaMetaByKey,
      packagingCostDzd: profSettings.defaultPackagingCostDzd,
      confirmationCommissionDzd: profSettings.confirmationCommissionDzd,
      defaultUnitCogsDzd: profSettings.defaultUnitCogsDzd,
      defaultReturnShippingLossDzd: profSettings.defaultReturnShippingLossDzd,
    });

    const campaigns: MetaAdCampaignSummary[] = profitabilityRows.map((row) =>
      mapProfitabilityRowToSummary(row, liveResult?.campaigns ?? [], adAccountCurrency),
    );
    appendProductLinkedCampaigns(campaigns, products);

    const totalCampaignsCount = campaigns.length;
    const pagedCampaigns = campaigns.slice(0, limitParam);

    let statusMessage: string;
    if (liveApiConnected) {
      statusMessage = `تم جلب ${campaigns.length} حملة بعملة الحساب (${adAccountCurrency}).`;
    } else if (missingEnvVars.length > 0) {
      statusMessage =
        adAccountId && !dedicatedAdsToken
          ? `الحساب الإعلاني مربوط (act_${adAccountId}) — أضف رمز ads_read أو اضغط «ربط Meta» لجلب الصرف الحقيقي.`
          : `مفاتيح Meta Ads غير مكتملة: ${missingEnvVars.join("، ")}.`;
    } else {
      statusMessage = liveFetchError ?? "لم يتم العثور على بيانات حية من Meta Ads حالياً.";
    }

    return NextResponse.json(
      {
        success: true,
        metaMcpCompatible: true,
        pixelId: settings.metaPixel?.pixelId ?? null,
        liveApiConnected,
        liveGraphConnected: liveApiConnected,
        adAccountConfigured: Boolean(adAccountId),
        adAccountId: adAccountId || null,
        adAccountCurrency,
        eurToDzdRate,
        usdToDzdRate,
        exchangeRateDzd: usdToDzdRate,
        timeRange,
        limit: limitParam,
        totalCampaignsCount,
        hasMore: totalCampaignsCount > pagedCampaigns.length,
        liveFetchError,
        diagnostics,
        lastSyncedAt: liveApiConnected ? new Date().toISOString() : null,
        message: statusMessage,
        returnFeesByWilaya,
        returnFeeWilayasSynced: Object.keys(returnFeesByWilaya).length,
        campaigns: pagedCampaigns,
        allCampaignsCount: totalCampaignsCount,
        adsetInsights: liveResult?.adsetInsights ?? [],
        adInsights: liveResult?.adInsights ?? [],
        liveSpendByKey,
        liveMetaMetaByKey,
        products: products.map((p) => ({
          id: p.id,
          sku: p.sku,
          title: p.title,
          sellingPrice: p.sellingPrice,
          purchaseCost: p.purchaseCost,
          marketingCostPerOrder: p.marketingCostPerOrder,
          metaAdsLink: p.metaAdsLink ?? null,
          metaAdsLinks: p.metaAdsLinks ?? (p.metaAdsLink ? [p.metaAdsLink] : []),
        })),
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
        },
      },
    );
  } catch (err) {
    console.error("[API /api/integrations/meta-ads] GET error:", err);
    return NextResponse.json(
      {
        success: false,
        error: safePublicErrorMessage(err, "تعذر تحميل بيانات Meta Ads."),
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = postMetaAdsSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstMsg = parsed.error.issues[0]?.message ?? "معطيات ربط الحملة غير صالحة.";
      return NextResponse.json(
        {
          success: false,
          error: firstMsg,
          errorCode: "VALIDATION_ERROR",
        },
        { status: 400 },
      );
    }

    const body = parsed.data;
    const existingProduct = await adminGetProduct(body.productId);
    if (!existingProduct) {
      return NextResponse.json({ success: false, error: "المنتج غير موجود." }, { status: 404 });
    }

    if (body.unlink || body.action === "unlink") {
      if (body.linkId && Array.isArray(existingProduct.metaAdsLinks)) {
        const remaining = existingProduct.metaAdsLinks.filter((l) => l.id !== body.linkId);
        const { primary, weightedCpa } = resolvePrimaryAndWeightedCpa(remaining, existingProduct.marketingCostPerOrder);
        const updated = await adminUpdateProduct(body.productId, {
          marketingCostPerOrder: remaining.length > 0 ? weightedCpa : existingProduct.marketingCostPerOrder,
          metaAdsLink: primary,
          metaAdsLinks: remaining,
        });
        return NextResponse.json({ success: true, product: updated, message: "تم حذف رابط الحملة بنجاح." });
      }

      const updated = await adminUpdateProduct(body.productId, { metaAdsLink: null, metaAdsLinks: [] });
      return NextResponse.json({ success: true, product: updated, message: "تم فك ربط الإعلانات عن المنتج." });
    }

    const [settings, metaConfig] = await Promise.all([getAdminSettingsInternal(), getServerMetaConfig()]);
    const defaultUsdRate = settings.profitability.usdToDzdRate || metaConfig.usdToDzdRate || 280;

    if (Array.isArray(body.metaAdsLinks)) {
      const normalizedList = body.metaAdsLinks.map((l, i) =>
        normalizeSingleMetaAdLink(l as Partial<ProductMetaAdLink>, i, defaultUsdRate),
      );
      const { primary, weightedCpa } = resolvePrimaryAndWeightedCpa(
        normalizedList,
        existingProduct.marketingCostPerOrder,
      );
      const updated = await adminUpdateProduct(body.productId, {
        marketingCostPerOrder: weightedCpa,
        metaAdsLink: primary,
        metaAdsLinks: normalizedList,
      });
      return NextResponse.json({
        success: true,
        product: updated,
        computedCpaDzd: weightedCpa,
        metaAdsLink: primary,
        metaAdsLinks: normalizedList,
        message: `تم ربط المنتج بـ ${normalizedList.length} حملات وحساب متوسط CPA المرجّح بـ ${weightedCpa} د.ج.`,
      });
    }

    const singleLink = normalizeSingleMetaAdLink(
      (body.metaAdsLink ?? {}) as Partial<ProductMetaAdLink>,
      0,
      defaultUsdRate,
    );
    const updated = await adminUpdateProduct(body.productId, {
      marketingCostPerOrder: singleLink.computedCpaDzd,
      metaAdsLink: singleLink,
      metaAdsLinks: [singleLink],
    });

    return NextResponse.json({
      success: true,
      product: updated,
      computedCpaDzd: singleLink.computedCpaDzd,
      metaAdsLink: singleLink,
      metaAdsLinks: [singleLink],
      message: `تم ربط المنتج بالحملة الإعلانية وتحديد تكلفة التسويق تلقائياً بـ ${singleLink.computedCpaDzd} د.ج لكل طلب.`,
    });
  } catch (err) {
    console.error("[API /api/integrations/meta-ads] POST error:", err);
    return NextResponse.json(
      {
        success: false,
        error: safePublicErrorMessage(err, "تعذر حفظ ربط الإعلان بالمنتج."),
      },
      { status: 500 },
    );
  }
}
