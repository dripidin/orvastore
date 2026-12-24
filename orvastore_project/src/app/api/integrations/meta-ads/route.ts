import { type NextRequest, NextResponse } from "next/server";

import {
  computeCampaignProfitability,
  convertAdSpendToDzd,
  getAlgiersTimeRangeBounds,
  type LiveMetaEntityInsight,
  type ProfitabilityTimeRange,
} from "@/lib/analytics/campaign-profitability";
import { verifyAdminSession } from "@/lib/auth/admin-auth";
import { adminGetProduct, adminListProducts, adminUpdateProduct } from "@/lib/catalog/server";
import { getDatabaseClient } from "@/lib/db";
import { getReturnFeesByWilayaMap } from "@/lib/geo/coverage";
import { getServerMetaConfig } from "@/lib/integrations/meta/capi-service";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { normalizeOrvaOrder, type OrvaOrder } from "@/lib/orva-api";
import { computeWeightedProductCpa, type ProductMetaAdLink } from "@/lib/repository/product-types";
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

const SUPPORTED_TIME_RANGES: ProfitabilityTimeRange[] = [
  "today",
  "yesterday",
  "last_7d",
  "last_14d",
  "last_30d",
  "this_month",
  "all",
];

function parseTimeRange(raw: string | null): ProfitabilityTimeRange {
  const clean = (raw ?? "last_7d").trim().toLowerCase() as ProfitabilityTimeRange;
  return SUPPORTED_TIME_RANGES.includes(clean) ? clean : "last_7d";
}

function normalizeAdAccountId(raw?: string | null): string {
  const clean = (raw ?? "").trim();
  if (!clean) return "";
  return clean.startsWith("act_") ? clean.slice(4) : clean;
}

async function loadOrdersForMetaAnalytics(timeRange: ProfitabilityTimeRange): Promise<OrvaOrder[]> {
  const out: OrvaOrder[] = [];
  const seen = new Set<string>();
  const bounds = getAlgiersTimeRangeBounds(timeRange);

  try {
    const supabase = getDatabaseClient() as { from: (t: string) => any } | null;
    if (supabase) {
      let query = supabase
        .from("orders")
        .select("*")
        .eq("is_spam", false)
        .order("created_at", { ascending: false })
        .limit(2500);

      if (bounds) {
        query = query.gte("created_at", bounds.sinceIsoUtc).lt("created_at", bounds.untilExclusiveIsoUtc);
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
    // fallback below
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

interface LiveMetaFetchResult {
  connected: boolean;
  adAccountCurrency: string;
  campaigns: Array<{
    campaignId: string;
    campaignName: string;
    status: string;
    spendOriginal: number;
    spendDzd: number;
    spendUsd: number | null;
    impressions: number;
    clicks: number;
  }>;
  adsetInsights: LiveMetaEntityInsight[];
  adInsights: LiveMetaEntityInsight[];
  errorMessage?: string;
  permissionDenied?: boolean;
}

async function fetchMetaGraphInsightsLevel(params: {
  adAccountId: string;
  accessToken: string;
  apiVersion: string;
  level: "adset" | "ad";
  timeRangeParam: string;
  fields: string;
  rates: { eurToDzdRate: number; usdToDzdRate: number };
  accountCurrency: string;
}): Promise<LiveMetaEntityInsight[]> {
  try {
    const url = `https://graph.facebook.com/${params.apiVersion}/act_${encodeURIComponent(params.adAccountId)}/insights?level=${params.level}&fields=${encodeURIComponent(params.fields)}&${params.timeRangeParam}&limit=200&access_token=${encodeURIComponent(params.accessToken)}`;
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(7500) });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    if (!Array.isArray(json.data)) return [];

    return json.data.map((row) => {
      const spendOriginal = Number(row.spend ?? 0) || 0;
      const spendDzd = convertAdSpendToDzd(spendOriginal, params.accountCurrency, params.rates);
      const fallbackName =
        params.level === "ad" ? String(row.ad_name ?? row.ad_id ?? "") : String(row.adset_name ?? row.adset_id ?? "");
      return {
        name: fallbackName,
        campaignId: row.campaign_id ? String(row.campaign_id) : undefined,
        campaignName: row.campaign_name ? String(row.campaign_name) : undefined,
        adsetId: row.adset_id ? String(row.adset_id) : undefined,
        adsetName: row.adset_name ? String(row.adset_name) : undefined,
        adId: row.ad_id ? String(row.ad_id) : undefined,
        adName: row.ad_name ? String(row.ad_name) : undefined,
        spendDzd,
        spendOriginal: Math.round(spendOriginal * 100) / 100,
        spendCurrency: params.accountCurrency,
        impressions: Math.round(Number(row.impressions ?? 0) || 0),
        clicks: Math.round(Number(row.clicks ?? 0) || 0),
      };
    });
  } catch {
    return [];
  }
}

async function fetchLiveMetaGraphData(params: {
  adAccountId: string;
  accessToken: string;
  apiVersion: string;
  timeRange: ProfitabilityTimeRange;
  rates: { eurToDzdRate: number; usdToDzdRate: number };
}): Promise<LiveMetaFetchResult> {
  const { adAccountId, accessToken, apiVersion, timeRange, rates } = params;
  const bounds = getAlgiersTimeRangeBounds(timeRange);
  const timeRangeParam = bounds
    ? `time_range=${encodeURIComponent(JSON.stringify({ since: bounds.since, until: bounds.until }))}`
    : "date_preset=maximum";

  try {
    const accountUrl = `https://graph.facebook.com/${apiVersion}/act_${encodeURIComponent(adAccountId)}?fields=currency,name,account_status&access_token=${encodeURIComponent(accessToken)}`;
    const fields =
      timeRangeParam === "date_preset=maximum"
        ? "id,name,status,effective_status,insights.date_preset(maximum){spend,impressions,clicks}"
        : `id,name,status,effective_status,insights.time_range(${JSON.stringify({ since: bounds?.since, until: bounds?.until })}){spend,impressions,clicks}`;
    const campaignsUrl = `https://graph.facebook.com/${apiVersion}/act_${encodeURIComponent(adAccountId)}/campaigns?fields=${encodeURIComponent(fields)}&limit=50&access_token=${encodeURIComponent(accessToken)}`;

    const [acctRes, campRes] = await Promise.all([
      fetch(accountUrl, { cache: "no-store", signal: AbortSignal.timeout(7000) }),
      fetch(campaignsUrl, { cache: "no-store", signal: AbortSignal.timeout(8000) }),
    ]);

    const acctJson = (await acctRes.json()) as { currency?: string; error?: { message?: string } };
    const campJson = (await campRes.json()) as {
      data?: Array<Record<string, unknown>>;
      error?: { message?: string };
    };

    const rawCurr = typeof acctJson.currency === "string" && acctJson.currency.trim() ? acctJson.currency : "USD";
    const accountCurrency = rawCurr.trim().toUpperCase();

    if (!campRes.ok || campJson.error) {
      const errMsg = campJson.error?.message ?? acctJson.error?.message ?? `Meta Graph HTTP ${campRes.status}`;
      const isPerm =
        campRes.status === 401 || campRes.status === 403 || /ads_read|permission|oauth|token/i.test(errMsg);
      return {
        connected: false,
        adAccountCurrency: accountCurrency,
        campaigns: [],
        adsetInsights: [],
        adInsights: [],
        errorMessage: errMsg,
        permissionDenied: isPerm,
      };
    }

    const campaigns = (campJson.data ?? []).map((row) => {
      const insWrap = row.insights as { data?: Array<Record<string, unknown>> } | undefined;
      const ins = Array.isArray(insWrap?.data) ? (insWrap.data[0] ?? {}) : {};
      const spendOriginal = Number(ins.spend ?? 0) || 0;
      const spendDzd = convertAdSpendToDzd(spendOriginal, accountCurrency, rates);
      return {
        campaignId: String(row.id ?? ""),
        campaignName: String(row.name ?? row.id ?? ""),
        status: String(row.effective_status ?? row.status ?? "UNKNOWN"),
        spendOriginal: Math.round(spendOriginal * 100) / 100,
        spendDzd,
        spendUsd: accountCurrency === "USD" ? Math.round(spendOriginal * 100) / 100 : null,
        impressions: Math.round(Number(ins.impressions ?? 0) || 0),
        clicks: Math.round(Number(ins.clicks ?? 0) || 0),
      };
    });

    const [adsetInsights, adInsights] = await Promise.all([
      fetchMetaGraphInsightsLevel({
        adAccountId,
        accessToken,
        apiVersion,
        level: "adset",
        timeRangeParam,
        fields: "campaign_id,campaign_name,adset_id,adset_name,spend,impressions,clicks",
        rates,
        accountCurrency,
      }),
      fetchMetaGraphInsightsLevel({
        adAccountId,
        accessToken,
        apiVersion,
        level: "ad",
        timeRangeParam,
        fields: "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks",
        rates,
        accountCurrency,
      }),
    ]);

    return {
      connected: true,
      adAccountCurrency: accountCurrency,
      campaigns,
      adsetInsights,
      adInsights,
    };
  } catch (err: unknown) {
    return {
      connected: false,
      adAccountCurrency: "USD",
      campaigns: [],
      adsetInsights: [],
      adInsights: [],
      errorMessage: err instanceof Error ? err.message : "Network error connecting to Meta Graph API",
    };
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
    const explicitAccountId = normalizeAdAccountId(search.get("adAccountId"));

    const [orders, products, settings, metaConfig, returnFeesByWilaya] = await Promise.all([
      loadOrdersForMetaAnalytics(timeRange),
      adminListProducts(),
      getAdminSettingsInternal(),
      getServerMetaConfig(),
      getReturnFeesByWilayaMap(),
    ]);

    const profSettings = settings.profitability;
    const eurQuery = Number(search.get("eurToDzdRate"));
    const usdQuery = Number(search.get("usdToDzdRate") ?? search.get("exchangeRateDzd"));
    const eurToDzdRate = Number.isFinite(eurQuery) && eurQuery > 0 ? eurQuery : profSettings.eurToDzdRate;
    const usdToDzdRate =
      Number.isFinite(usdQuery) && usdQuery > 0 ? usdQuery : (profSettings.usdToDzdRate ?? metaConfig.usdToDzdRate);
    const rates = { eurToDzdRate, usdToDzdRate };

    const dbAccountId = normalizeAdAccountId(settings.metaPixel?.metaAdAccountId);
    const envAccountId = normalizeAdAccountId(process.env.META_AD_ACCOUNT_ID ?? process.env.FB_AD_ACCOUNT_ID);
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
        ? await fetchLiveMetaGraphData({
            accessToken: marketingApiToken,
            adAccountId,
            apiVersion,
            timeRange,
            rates,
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
      if (ins.adsetId) {
        if (ins.spendDzd > 0) {
          liveSpendByKey[ins.adsetId] = ins.spendDzd;
          liveSpendByKey[`adset:${ins.adsetId}`] = ins.spendDzd;
        }
        liveMetaMetaByKey[ins.adsetId] = ins;
      }
    }
    for (const ins of liveResult?.adInsights ?? []) {
      if (ins.adId) {
        if (ins.spendDzd > 0) {
          liveSpendByKey[ins.adId] = ins.spendDzd;
          liveSpendByKey[`ad:${ins.adId}`] = ins.spendDzd;
        }
        liveMetaMetaByKey[ins.adId] = ins;
      }
    }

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

    const campaigns: MetaAdCampaignSummary[] = profitabilityRows.map((row) => {
      const liveMatch = (liveResult?.campaigns ?? []).find(
        (c) => c.campaignId === row.fbCampaignId || c.campaignName === row.utmCampaign,
      );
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
    });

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

    const totalCampaignsCount = campaigns.length;
    const pagedCampaigns = campaigns.slice(0, limitParam);

    const statusMessage = liveApiConnected
      ? `تم جلب ${campaigns.length} حملة بعملة الحساب (${adAccountCurrency}).`
      : missingEnvVars.length > 0
        ? `مفاتيح Meta Ads للقراءة غير مكتملة في إعدادات الخادم: ${missingEnvVars.join("، ")}.`
        : (liveFetchError ?? "لم يتم العثور على بيانات حية من Meta Ads حالياً.");

    return NextResponse.json({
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
    });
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
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      productId?: string;
      metaAdsLink?: Partial<ProductMetaAdLink> | null;
      metaAdsLinks?: Array<Partial<ProductMetaAdLink>>;
      linkId?: string;
      unlink?: boolean;
    };

    const productId = (body.productId ?? "").trim();
    if (!productId) {
      return NextResponse.json({ success: false, error: "معرف المنتج مطلوب." }, { status: 400 });
    }

    const existingProduct = await adminGetProduct(productId);
    if (!existingProduct) {
      return NextResponse.json({ success: false, error: "المنتج غير موجود." }, { status: 404 });
    }

    const [settings, metaConfig] = await Promise.all([getAdminSettingsInternal(), getServerMetaConfig()]);
    const defaultUsdRate = settings.profitability.usdToDzdRate || metaConfig.usdToDzdRate || 280;

    const normalizeSingleLink = (linkInput: Partial<ProductMetaAdLink>, idx: number): ProductMetaAdLink => {
      const costMode = linkInput.costMode ?? "campaign_budget_cpa";
      const exchangeRateDzd = Math.max(1, Number(linkInput.exchangeRateDzd ?? defaultUsdRate) || defaultUsdRate);
      const campaignSpendUsd = Math.max(0, Number(linkInput.campaignSpendUsd ?? 0) || 0);
      const rawSpendDzd = Math.max(0, Number(linkInput.campaignSpendDzd ?? 0) || 0);
      const campaignSpendDzd =
        rawSpendDzd > 0 ? Math.round(rawSpendDzd) : Math.round(campaignSpendUsd * exchangeRateDzd);
      const attributedOrdersCount = Math.max(1, Math.round(Number(linkInput.attributedOrdersCount ?? 1) || 1));

      let computedCpaDzd = Math.max(0, Math.round(Number(linkInput.computedCpaDzd ?? 0) || 0));
      if (costMode === "campaign_budget_cpa" && campaignSpendDzd > 0) {
        computedCpaDzd = Math.max(1, Math.round(campaignSpendDzd / attributedOrdersCount));
      } else if (computedCpaDzd <= 0 && campaignSpendDzd > 0) {
        computedCpaDzd = Math.round(campaignSpendDzd / attributedOrdersCount);
      }

      return {
        id: linkInput.id ?? `adlink-${Date.now()}-${idx}`,
        enabled: linkInput.enabled ?? true,
        campaignId: linkInput.campaignId ?? null,
        campaignName: linkInput.campaignName ?? null,
        adsetId: linkInput.adsetId ?? null,
        adsetName: linkInput.adsetName ?? null,
        adId: linkInput.adId ?? null,
        adName: linkInput.adName ?? null,
        costMode,
        campaignSpendUsd,
        campaignSpendDzd,
        exchangeRateDzd,
        attributedOrdersCount,
        allocationWeight: Math.max(0.1, Number(linkInput.allocationWeight ?? 1) || 1),
        isPrimary: linkInput.isPrimary ?? idx === 0,
        computedCpaDzd,
        lastSyncedAt: new Date().toISOString(),
      };
    };

    if (body.unlink || body.action === "unlink") {
      if (body.linkId && Array.isArray(existingProduct.metaAdsLinks)) {
        const remaining = existingProduct.metaAdsLinks.filter((l) => l.id !== body.linkId);
        const primary = remaining.find((l) => l.isPrimary && l.enabled) ?? remaining.find((l) => l.enabled) ?? null;
        const nextCpa = computeWeightedProductCpa(remaining, existingProduct.marketingCostPerOrder);
        const updated = await adminUpdateProduct(productId, {
          marketingCostPerOrder: remaining.length > 0 ? nextCpa : existingProduct.marketingCostPerOrder,
          metaAdsLink: primary,
          metaAdsLinks: remaining,
        });
        return NextResponse.json({
          success: true,
          product: updated,
          message: "تم حذف رابط الحملة بنجاح.",
        });
      }

      const updated = await adminUpdateProduct(productId, {
        metaAdsLink: null,
        metaAdsLinks: [],
      });
      return NextResponse.json({
        success: true,
        product: updated,
        message: "تم فك ربط الإعلانات عن المنتج.",
      });
    }

    if (Array.isArray(body.metaAdsLinks)) {
      const normalizedList = body.metaAdsLinks.map((l, i) => normalizeSingleLink(l, i));
      const primary =
        normalizedList.find((l) => l.isPrimary && l.enabled) ?? normalizedList.find((l) => l.enabled) ?? null;
      const weightedCpa = computeWeightedProductCpa(normalizedList, existingProduct.marketingCostPerOrder);
      const updated = await adminUpdateProduct(productId, {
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

    const singleLink = normalizeSingleLink(body.metaAdsLink ?? {}, 0);
    const updated = await adminUpdateProduct(productId, {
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
