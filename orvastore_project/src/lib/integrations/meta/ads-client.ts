/**
 * ORVA Store — Deep Meta Marketing API & Capabilities Module
 *
 * Encapsulates Graph API v25.0 transport behind a small seam:
 * - Always authenticates via `Authorization: Bearer <token>` headers (never URL query strings).
 * - Enforces `assertSafeExternalHttpsUrl` and bounded timeouts on every outbound call.
 * - Coalesces concurrent requests and caches read-only insights for 60s per account/range
 *   to keep API usage and latency minimal.
 * - Provides a read-only (`GET` only, $0 cost) capability & Use Case probe that inspects
 *   `/me/permissions` first so ungranted endpoints are skipped cleanly without hurting
 *   Meta's 85% Testing success-rate threshold.
 */

import {
  convertAdSpendToDzd,
  getAlgiersTimeRangeBounds,
  type LiveMetaEntityInsight,
  type ProfitabilityTimeRange,
} from "@/lib/analytics/campaign-profitability";
import { computeWeightedProductCpa, type ProductMetaAdLink } from "@/lib/repository/product-types";
import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";

import crypto from "node:crypto";

export interface MetaExchangeRates {
  eurToDzdRate: number;
  usdToDzdRate: number;
}

export interface LiveMetaCampaignMetric {
  campaignId: string;
  campaignName: string;
  status: string;
  spendOriginal: number;
  spendDzd: number;
  spendUsd: number | null;
  impressions: number;
  clicks: number;
}

export interface LiveMetaFetchResult {
  connected: boolean;
  adAccountCurrency: string;
  campaigns: LiveMetaCampaignMetric[];
  adsetInsights: LiveMetaEntityInsight[];
  adInsights: LiveMetaEntityInsight[];
  errorMessage?: string;
  permissionDenied?: boolean;
  cacheHit?: boolean;
}

export interface MetaAdAccountOption {
  adAccountId: string;
  name: string;
  currency: string;
  accountStatus: number;
}

export interface MetaUseCaseProbeStatus {
  useCase: string;
  costProfile: "$0_free_api" | "whatsapp_per_template_only";
  ready: boolean;
  grantedPermissions: string[];
  missingPermissions: string[];
  discoveredCount?: number;
  noteAr: string;
}

export interface MetaCapabilitiesProbeResult {
  ok: boolean;
  apiVersion: string;
  userId: string | null;
  userName: string | null;
  grantedPermissions: string[];
  declinedPermissions: string[];
  hasAdsRead: boolean;
  adAccounts: MetaAdAccountOption[];
  catalogs: Array<{ id: string; name: string }>;
  pages: Array<{ id: string; name: string }>;
  useCases: MetaUseCaseProbeStatus[];
  error?: string;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const INSIGHTS_CACHE_TTL_MS = 60_000;
const INSIGHTS_CACHE_MAX_ENTRIES = 64;

const insightsCache = new Map<string, { expiresAt: number; value: LiveMetaFetchResult }>();
const inFlightInsights = new Map<string, Promise<LiveMetaFetchResult>>();

export function clearMetaAdsReadCache(): void {
  insightsCache.clear();
  inFlightInsights.clear();
}

export function normalizeAdAccountDigits(raw?: string | null): string {
  const clean = (raw ?? "").trim();
  if (!clean) return "";
  return (clean.startsWith("act_") ? clean.slice(4) : clean).replace(/[^\d]/g, "");
}

function buildInsightsCacheKey(
  adAccountDigits: string,
  timeRange: ProfitabilityTimeRange,
  apiVersion: string,
  rates: MetaExchangeRates,
  accessToken: string,
): string {
  const tokenHash = crypto.createHash("sha256").update(accessToken).digest("hex").slice(0, 12);
  return `${apiVersion}:${adAccountDigits}:${timeRange}:${rates.eurToDzdRate}:${rates.usdToDzdRate}:${tokenHash}`;
}

async function metaGraphGetJson<T>(
  url: URL,
  accessToken: string,
  timeoutMs = 8_000,
  fetchImpl: FetchLike = fetch,
): Promise<{ ok: boolean; status: number; data: T | null; errorMessage?: string }> {
  await assertSafeExternalHttpsUrl(`${url.origin}${url.pathname}`);
  const res = await fetchImpl(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || json?.error) {
    return {
      ok: false,
      status: res.status,
      data: json,
      errorMessage: json?.error?.message ?? `Meta Graph HTTP ${res.status}`,
    };
  }
  return { ok: true, status: res.status, data: json };
}

async function fetchInsightsSlice(params: {
  adAccountDigits: string;
  accessToken: string;
  apiVersion: string;
  level: "adset" | "ad";
  timeRangeBounds: { since: string; until: string } | null;
  rates: MetaExchangeRates;
  accountCurrency: string;
  fetchImpl?: FetchLike;
}): Promise<LiveMetaEntityInsight[]> {
  const fields =
    params.level === "ad"
      ? "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks"
      : "campaign_id,campaign_name,adset_id,adset_name,spend,impressions,clicks";

  const url = new URL(
    `https://graph.facebook.com/${params.apiVersion}/act_${encodeURIComponent(params.adAccountDigits)}/insights`,
  );
  url.searchParams.set("level", params.level);
  url.searchParams.set("fields", fields);
  url.searchParams.set("limit", "200");
  if (params.timeRangeBounds) {
    url.searchParams.set("time_range", JSON.stringify(params.timeRangeBounds));
  } else {
    url.searchParams.set("date_preset", "maximum");
  }

  try {
    const res = await metaGraphGetJson<{ data?: Array<Record<string, unknown>> }>(
      url,
      params.accessToken,
      7_500,
      params.fetchImpl,
    );
    if (!res.ok || !Array.isArray(res.data?.data)) return [];

    return res.data.data.map((row) => {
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

export async function fetchLiveMetaAdsSnapshot(params: {
  adAccountId: string;
  accessToken: string;
  apiVersion: string;
  timeRange: ProfitabilityTimeRange;
  rates: MetaExchangeRates;
  bypassCache?: boolean;
  fetchImpl?: FetchLike;
}): Promise<LiveMetaFetchResult> {
  const adAccountDigits = normalizeAdAccountDigits(params.adAccountId);
  const accessToken = params.accessToken.trim();
  if (!adAccountDigits || !accessToken) {
    return {
      connected: false,
      adAccountCurrency: "EUR",
      campaigns: [],
      adsetInsights: [],
      adInsights: [],
      errorMessage: "Ad Account ID أو رمز ads_read غير متوفر.",
    };
  }

  const cacheKey = buildInsightsCacheKey(
    adAccountDigits,
    params.timeRange,
    params.apiVersion,
    params.rates,
    accessToken,
  );
  if (!params.bypassCache) {
    const cached = insightsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, cacheHit: true };
    }
    const pending = inFlightInsights.get(cacheKey);
    if (pending) return pending;
  }

  const run = (async (): Promise<LiveMetaFetchResult> => {
    const bounds = getAlgiersTimeRangeBounds(params.timeRange);
    const timeBounds = bounds ? { since: bounds.since, until: bounds.until } : null;

    try {
      const accountUrl = new URL(`https://graph.facebook.com/${params.apiVersion}/act_${adAccountDigits}`);
      accountUrl.searchParams.set("fields", "currency,name,account_status");

      const campaignInsightFields = timeBounds
        ? `id,name,status,effective_status,insights.time_range(${JSON.stringify(timeBounds)}){spend,impressions,clicks}`
        : "id,name,status,effective_status,insights.date_preset(maximum){spend,impressions,clicks}";

      const campaignsUrl = new URL(`https://graph.facebook.com/${params.apiVersion}/act_${adAccountDigits}/campaigns`);
      campaignsUrl.searchParams.set("fields", campaignInsightFields);
      campaignsUrl.searchParams.set("limit", "50");

      const [acctRes, campRes] = await Promise.all([
        metaGraphGetJson<{ currency?: string }>(accountUrl, accessToken, 7_000, params.fetchImpl),
        metaGraphGetJson<{ data?: Array<Record<string, unknown>> }>(campaignsUrl, accessToken, 8_000, params.fetchImpl),
      ]);

      const rawCurrency =
        typeof acctRes.data?.currency === "string" && acctRes.data.currency.trim() ? acctRes.data.currency : "USD";
      const accountCurrency = rawCurrency.trim().toUpperCase();

      if (!campRes.ok) {
        const errMsg = campRes.errorMessage ?? acctRes.errorMessage ?? `Meta Graph HTTP ${campRes.status}`;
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

      const campaigns: LiveMetaCampaignMetric[] = (campRes.data?.data ?? []).map((row) => {
        const insWrap = row.insights as { data?: Array<Record<string, unknown>> } | undefined;
        const ins = Array.isArray(insWrap?.data) ? (insWrap.data[0] ?? {}) : {};
        const spendOriginal = Number(ins.spend ?? 0) || 0;
        const spendDzd = convertAdSpendToDzd(spendOriginal, accountCurrency, params.rates);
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
        fetchInsightsSlice({
          adAccountDigits,
          accessToken,
          apiVersion: params.apiVersion,
          level: "adset",
          timeRangeBounds: timeBounds,
          rates: params.rates,
          accountCurrency,
          fetchImpl: params.fetchImpl,
        }),
        fetchInsightsSlice({
          adAccountDigits,
          accessToken,
          apiVersion: params.apiVersion,
          level: "ad",
          timeRangeBounds: timeBounds,
          rates: params.rates,
          accountCurrency,
          fetchImpl: params.fetchImpl,
        }),
      ]);

      const result: LiveMetaFetchResult = {
        connected: true,
        adAccountCurrency: accountCurrency,
        campaigns,
        adsetInsights,
        adInsights,
      };

      if (insightsCache.size >= INSIGHTS_CACHE_MAX_ENTRIES) {
        const firstKey = insightsCache.keys().next().value;
        if (firstKey) insightsCache.delete(firstKey);
      }
      insightsCache.set(cacheKey, { expiresAt: Date.now() + INSIGHTS_CACHE_TTL_MS, value: result });
      return result;
    } catch (err: unknown) {
      return {
        connected: false,
        adAccountCurrency: "USD",
        campaigns: [],
        adsetInsights: [],
        adInsights: [],
        errorMessage: err instanceof Error ? err.message : "Network error connecting to Meta Graph API",
      };
    } finally {
      inFlightInsights.delete(cacheKey);
    }
  })();

  if (!params.bypassCache) {
    inFlightInsights.set(cacheKey, run);
  }
  return run;
}

/**
 * Safe read-only ($0 cost) Meta Token & Use Case capability probe.
 * Reads `/me` + `/me/permissions` first so optional endpoints (`adaccounts`, `catalogs`, `pages`)
 * are only called when their prerequisite permissions are actually granted.
 */
export async function probeMetaTokenCapabilities(params: {
  accessToken: string;
  apiVersion?: string;
  fetchImpl?: FetchLike;
}): Promise<MetaCapabilitiesProbeResult> {
  const rawVersion = (params.apiVersion ?? "").trim();
  const apiVersion = rawVersion.length > 0 ? rawVersion : "v25.0";
  const accessToken = params.accessToken.trim();
  if (!accessToken) {
    return {
      ok: false,
      apiVersion,
      userId: null,
      userName: null,
      grantedPermissions: [],
      declinedPermissions: [],
      hasAdsRead: false,
      adAccounts: [],
      catalogs: [],
      pages: [],
      useCases: [],
      error: "لا يوجد رمز Meta Ads محفوظ لفحصه.",
    };
  }

  try {
    const meUrl = new URL(`https://graph.facebook.com/${apiVersion}/me`);
    meUrl.searchParams.set("fields", "id,name");
    const permsUrl = new URL(`https://graph.facebook.com/${apiVersion}/me/permissions`);

    const [meRes, permsRes] = await Promise.all([
      metaGraphGetJson<{ id?: string; name?: string }>(meUrl, accessToken, 7_000, params.fetchImpl),
      metaGraphGetJson<{ data?: Array<{ permission?: string; status?: string }> }>(
        permsUrl,
        accessToken,
        7_000,
        params.fetchImpl,
      ),
    ]);

    if (!meRes.ok) {
      return {
        ok: false,
        apiVersion,
        userId: null,
        userName: null,
        grantedPermissions: [],
        declinedPermissions: [],
        hasAdsRead: false,
        adAccounts: [],
        catalogs: [],
        pages: [],
        useCases: [],
        error: meRes.errorMessage ?? "تعذر التحقق من رمز Meta.",
      };
    }

    const grantedPermissions: string[] = [];
    const declinedPermissions: string[] = [];
    for (const entry of permsRes.data?.data ?? []) {
      const perm = String(entry.permission ?? "").trim();
      if (!perm) continue;
      if (entry.status === "granted") grantedPermissions.push(perm);
      else declinedPermissions.push(perm);
    }
    const grantedSet = new Set(grantedPermissions);
    const hasAdsRead = grantedSet.has("ads_read") || grantedSet.has("ads_management");
    const hasBizMgmt = grantedSet.has("business_management");
    const hasCatalogMgmt = grantedSet.has("catalog_management");
    const hasPages = grantedSet.has("pages_show_list") || grantedSet.has("pages_read_engagement");

    const adAccountsPromise =
      hasAdsRead || !permsRes.ok
        ? metaGraphGetJson<{
            data?: Array<{ id?: string; name?: string; currency?: string; account_status?: number }>;
          }>(
            new URL(
              `https://graph.facebook.com/${apiVersion}/me/adaccounts?fields=id,name,currency,account_status&limit=20`,
            ),
            accessToken,
            7_000,
            params.fetchImpl,
          )
        : Promise.resolve(null);

    const catalogsPromise =
      hasCatalogMgmt && hasBizMgmt
        ? metaGraphGetJson<{
            data?: Array<{
              id?: string;
              name?: string;
              owned_product_catalogs?: { data?: Array<{ id?: string; name?: string }> };
            }>;
          }>(
            new URL(
              `https://graph.facebook.com/${apiVersion}/me/businesses?fields=id,name,owned_product_catalogs{id,name}&limit=10`,
            ),
            accessToken,
            7_000,
            params.fetchImpl,
          )
        : Promise.resolve(null);

    const pagesPromise = hasPages
      ? metaGraphGetJson<{ data?: Array<{ id?: string; name?: string }> }>(
          new URL(`https://graph.facebook.com/${apiVersion}/me/accounts?fields=id,name&limit=20`),
          accessToken,
          7_000,
          params.fetchImpl,
        )
      : Promise.resolve(null);

    const [adAccountsRes, catalogsRes, pagesRes] = await Promise.all([
      adAccountsPromise,
      catalogsPromise,
      pagesPromise,
    ]);

    const adAccounts: MetaAdAccountOption[] = (adAccountsRes?.ok ? (adAccountsRes.data?.data ?? []) : [])
      .filter((a) => Boolean(a?.id))
      .map((a) => {
        const digits = normalizeAdAccountDigits(String(a.id));
        return {
          adAccountId: digits ? `act_${digits}` : String(a.id),
          name: String(a.name ?? a.id),
          currency: String(a.currency ?? "USD").toUpperCase(),
          accountStatus: Number(a.account_status ?? 0),
        };
      });

    const catalogs: Array<{ id: string; name: string }> = [];
    for (const biz of catalogsRes?.ok ? (catalogsRes.data?.data ?? []) : []) {
      for (const cat of biz.owned_product_catalogs?.data ?? []) {
        if (cat?.id) catalogs.push({ id: String(cat.id), name: String(cat.name ?? cat.id) });
      }
    }

    const pages: Array<{ id: string; name: string }> = (pagesRes?.ok ? (pagesRes.data?.data ?? []) : [])
      .filter((p) => Boolean(p?.id))
      .map((p) => ({ id: String(p.id), name: String(p.name ?? p.id) }));

    const buildUseCase = (
      useCase: string,
      costProfile: MetaUseCaseProbeStatus["costProfile"],
      required: string[],
      discoveredCount: number | undefined,
      noteAr: string,
    ): MetaUseCaseProbeStatus => {
      const granted = required.filter((p) => grantedSet.has(p));
      const missing = required.filter((p) => !grantedSet.has(p));
      return {
        useCase,
        costProfile,
        ready: missing.length === 0,
        grantedPermissions: granted,
        missingPermissions: missing,
        ...(discoveredCount !== undefined ? { discoveredCount } : {}),
        noteAr,
      };
    };

    const useCases: MetaUseCaseProbeStatus[] = [
      buildUseCase(
        "Measure ad performance & Profit ROI (ads_read)",
        "$0_free_api",
        ["ads_read"],
        adAccounts.length,
        "مجاني بالكامل — يجلب صرف الحملات والـ AdSets لصفحة الربحية.",
      ),
      buildUseCase(
        "Manage products with Catalog API",
        "$0_free_api",
        ["catalog_management", "business_management"],
        catalogs.length,
        "مجاني بالكامل — لمزامنة كتالوج المتجر وإعلانات المنتجات الديناميكية.",
      ),
      buildUseCase(
        "Capture & manage ad leads",
        "$0_free_api",
        ["leads_retrieval", "pages_show_list"],
        pages.length,
        "مجاني — يُفعّل فقط عند استخدام نماذج فيسبوك الفورية (Instant Forms).",
      ),
      buildUseCase(
        "Connect on WhatsApp Cloud API",
        "whatsapp_per_template_only",
        ["whatsapp_business_management", "whatsapp_business_messaging"],
        undefined,
        "ردود العملاء 24 ساعة وروابط wa.me مجانية؛ قوالب Utility تحاسب فقط لكل رسالة مسلّمة.",
      ),
    ];

    return {
      ok: true,
      apiVersion,
      userId: meRes.data?.id ? String(meRes.data.id) : null,
      userName: meRes.data?.name ? String(meRes.data.name) : null,
      grantedPermissions,
      declinedPermissions,
      hasAdsRead: hasAdsRead || adAccounts.length > 0,
      adAccounts,
      catalogs,
      pages,
      useCases,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      apiVersion,
      userId: null,
      userName: null,
      grantedPermissions: [],
      declinedPermissions: [],
      hasAdsRead: false,
      adAccounts: [],
      catalogs: [],
      pages: [],
      useCases: [],
      error: err instanceof Error ? err.message : "تعذر فحص صلاحيات Meta.",
    };
  }
}

export function normalizeSingleMetaAdLink(
  linkInput: Partial<ProductMetaAdLink>,
  idx: number,
  defaultUsdRate: number,
): ProductMetaAdLink {
  const costMode = linkInput.costMode ?? "campaign_budget_cpa";
  const exchangeRateDzd = Math.max(1, Number(linkInput.exchangeRateDzd ?? defaultUsdRate) || defaultUsdRate);
  const campaignSpendUsd = Math.max(0, Number(linkInput.campaignSpendUsd ?? 0) || 0);
  const rawSpendDzd = Math.max(0, Number(linkInput.campaignSpendDzd ?? 0) || 0);
  const campaignSpendDzd = rawSpendDzd > 0 ? Math.round(rawSpendDzd) : Math.round(campaignSpendUsd * exchangeRateDzd);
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
}

export function resolvePrimaryAndWeightedCpa(
  links: ProductMetaAdLink[],
  fallbackMarketingCost: number,
): { primary: ProductMetaAdLink | null; weightedCpa: number } {
  const primary = links.find((l) => l.isPrimary && l.enabled) ?? links.find((l) => l.enabled) ?? null;
  const weightedCpa = computeWeightedProductCpa(links, fallbackMarketingCost);
  return { primary, weightedCpa };
}
