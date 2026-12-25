/**
 * ORVA Store — Hourly & On-Demand Meta Ads Daily Spend Sync (`ad_spend_daily` + `ads`)
 *
 * Syncs ad-level insights with `time_increment=1` into `ad_spend_daily` (unique `(spend_date, ad_id)`),
 * storing both USD and DZD amounts at the active exchange rate snapshot, plus creative thumbnails
 * and effective status into `ads`.
 */

import {
  type AdCreativeCatalogRecord,
  type AdSpendDailyRecord,
  toAlgiersBusinessDate,
  upsertAdSpendDailyBatch,
  upsertAdsCreativeBatch,
} from "@/lib/analytics/ad-profitability-repository";
import { convertAdSpendToDzd } from "@/lib/analytics/campaign-profitability";
import { normalizeAdAccountDigits } from "@/lib/integrations/meta/ads-client";
import { getServerMetaConfig } from "@/lib/integrations/meta/capi-service";
import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";
import { getAdminSettingsInternal } from "@/lib/settings/server";

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const PURCHASE_ACTION_TYPES = new Set([
  "purchase",
  "omni_purchase",
  "offsite_conversion.fb_pixel_purchase",
  "onsite_web_purchase",
  "onsite_web_app_purchase",
]);

function shiftYmdDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  return utc.toISOString().slice(0, 10);
}

export function extractMetaPurchasesFromActions(actions: unknown): number {
  if (!Array.isArray(actions)) return 0;
  let maxPurchases = 0;
  for (const entry of actions) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as { action_type?: unknown; value?: unknown };
    const type = typeof rec.action_type === "string" ? rec.action_type.trim().toLowerCase() : "";
    if (!PURCHASE_ACTION_TYPES.has(type)) continue;
    const val = Math.max(0, Math.round(Number(rec.value) || 0));
    if (val > maxPurchases) {
      maxPurchases = val;
    }
  }
  return maxPurchases;
}

export function convertSpendToUsdAndDzd(
  spendOriginal: number,
  accountCurrency: string,
  rates: { usdToDzdRate: number; eurToDzdRate: number },
): { spendUsd: number; spendDzd: number; effectiveUsdRate: number } {
  const safeOriginal = Number.isFinite(spendOriginal) && spendOriginal > 0 ? spendOriginal : 0;
  const usdRate = rates.usdToDzdRate > 0 ? rates.usdToDzdRate : 280;
  const eurRate = rates.eurToDzdRate > 0 ? rates.eurToDzdRate : 280;
  const currency = (accountCurrency || "USD").trim().toUpperCase();

  if (safeOriginal === 0) {
    return { spendUsd: 0, spendDzd: 0, effectiveUsdRate: usdRate };
  }

  if (currency === "USD") {
    const spendUsd = Math.round(safeOriginal * 10000) / 10000;
    const spendDzd = Math.round(safeOriginal * usdRate * 100) / 100;
    return { spendUsd, spendDzd, effectiveUsdRate: usdRate };
  }

  const spendDzd = convertAdSpendToDzd(safeOriginal, currency, {
    usdToDzdRate: usdRate,
    eurToDzdRate: eurRate,
  });
  const spendUsd = Math.round((spendDzd / usdRate) * 10000) / 10000;
  return { spendUsd, spendDzd, effectiveUsdRate: usdRate };
}

async function metaBearerGet<T>(
  url: URL,
  accessToken: string,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 10_000,
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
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
      error: json?.error?.message ?? `Meta Graph HTTP ${res.status}`,
    };
  }
  return { ok: true, status: res.status, data: json };
}

export interface SyncMetaAdSpendOptions {
  since?: string; // YYYY-MM-DD (Africa/Algiers)
  until?: string; // YYYY-MM-DD (Africa/Algiers)
  days?: number; // default 7 (today + 7-day restatement reconciliation)
  adAccountId?: string;
  accessToken?: string;
  apiVersion?: string;
  usdToDzdRate?: number;
  eurToDzdRate?: number;
  now?: Date;
  fetchImpl?: FetchLike;
}

export interface SyncMetaAdSpendResult {
  ok: boolean;
  since: string;
  until: string;
  accountCurrency: string;
  upsertedSpendRows: number;
  upsertedAdsCount: number;
  storage: "mysql" | "memory";
  syncedAtUtc: string;
  error?: string;
}

export async function syncMetaAdSpendDaily(options: SyncMetaAdSpendOptions = {}): Promise<SyncMetaAdSpendResult> {
  const now = options.now ?? new Date();
  const todayAlgiers = toAlgiersBusinessDate(now);
  const clampedDays = Math.min(90, Math.max(1, Math.round(options.days ?? 7)));
  const since =
    options.since && /^\d{4}-\d{2}-\d{2}$/.test(options.since)
      ? options.since
      : shiftYmdDays(todayAlgiers, -(clampedDays - 1));
  const until = options.until && /^\d{4}-\d{2}-\d{2}$/.test(options.until) ? options.until : todayAlgiers;

  const adminSettings = await getAdminSettingsInternal().catch(() => null);
  const capiCfg = await getServerMetaConfig().catch(() => null);

  const rawAdAccount =
    options.adAccountId ??
    adminSettings?.metaPixel?.metaAdAccountId ??
    process.env.META_AD_ACCOUNT_ID ??
    process.env.FB_AD_ACCOUNT_ID ??
    process.env.FACEBOOK_AD_ACCOUNT_ID ??
    "";
  const adAccountDigits = normalizeAdAccountDigits(rawAdAccount);

  const accessToken = (
    options.accessToken ??
    adminSettings?.metaPixel?.metaAdsAccessToken ??
    process.env.META_ADS_ACCESS_TOKEN ??
    process.env.META_ACCESS_TOKEN ??
    capiCfg?.capiToken ??
    ""
  ).trim();

  const apiVersion = (
    options.apiVersion ??
    capiCfg?.apiVersion ??
    process.env.META_GRAPH_API_VERSION ??
    "v25.0"
  ).trim();
  const usdToDzdRate =
    options.usdToDzdRate ??
    (adminSettings?.profitability?.usdToDzdRate && adminSettings.profitability.usdToDzdRate > 0
      ? adminSettings.profitability.usdToDzdRate
      : 280);
  const eurToDzdRate =
    options.eurToDzdRate ??
    (adminSettings?.profitability?.eurToDzdRate && adminSettings.profitability.eurToDzdRate > 0
      ? adminSettings.profitability.eurToDzdRate
      : 280);

  if (!adAccountDigits || !accessToken) {
    return {
      ok: false,
      since,
      until,
      accountCurrency: "USD",
      upsertedSpendRows: 0,
      upsertedAdsCount: 0,
      storage: "memory",
      syncedAtUtc: now.toISOString(),
      error: "معرّف الحساب الإعلاني (Ad Account ID) أو رمز ads_read غير مضبوط بعد في البوابات الزمنية.",
    };
  }

  try {
    const accountUrl = new URL(`https://graph.facebook.com/${apiVersion}/act_${adAccountDigits}`);
    accountUrl.searchParams.set("fields", "currency,name");

    const insightsUrl = new URL(`https://graph.facebook.com/${apiVersion}/act_${adAccountDigits}/insights`);
    insightsUrl.searchParams.set("level", "ad");
    insightsUrl.searchParams.set("time_increment", "1");
    insightsUrl.searchParams.set("time_range", JSON.stringify({ since, until }));
    insightsUrl.searchParams.set(
      "fields",
      "date_start,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,clicks,actions",
    );
    insightsUrl.searchParams.set("limit", "250");

    const adsUrl = new URL(`https://graph.facebook.com/${apiVersion}/act_${adAccountDigits}/ads`);
    adsUrl.searchParams.set(
      "fields",
      "id,name,adset_id,campaign_id,effective_status,preview_shareable_link,creative{id,thumbnail_url,image_url}",
    );
    adsUrl.searchParams.set("limit", "100");

    const [acctRes, insightsRes, adsRes] = await Promise.all([
      metaBearerGet<{ currency?: string }>(accountUrl, accessToken, options.fetchImpl, 8_000),
      metaBearerGet<{ data?: Array<Record<string, unknown>> }>(insightsUrl, accessToken, options.fetchImpl, 12_000),
      metaBearerGet<{ data?: Array<Record<string, unknown>> }>(adsUrl, accessToken, options.fetchImpl, 10_000),
    ]);

    const accountCurrency =
      typeof acctRes.data?.currency === "string" && acctRes.data.currency.trim()
        ? acctRes.data.currency.trim().toUpperCase()
        : "USD";

    if (!insightsRes.ok) {
      return {
        ok: false,
        since,
        until,
        accountCurrency,
        upsertedSpendRows: 0,
        upsertedAdsCount: 0,
        storage: "memory",
        syncedAtUtc: now.toISOString(),
        error: insightsRes.error ?? "تعذر جلب بيانات الصرف اليومي من Meta Marketing API.",
      };
    }

    const spendRows: AdSpendDailyRecord[] = [];
    const seenAdMeta = new Map<string, AdCreativeCatalogRecord>();

    for (const raw of insightsRes.data?.data ?? []) {
      const adId = String(raw.ad_id ?? "").trim();
      const spendDate = String(raw.date_start ?? "")
        .trim()
        .slice(0, 10);
      if (!adId || !/^\d{4}-\d{2}-\d{2}$/.test(spendDate)) continue;

      const spendOriginal = Number(raw.spend ?? 0) || 0;
      const converted = convertSpendToUsdAndDzd(spendOriginal, accountCurrency, { usdToDzdRate, eurToDzdRate });
      const adName = String(raw.ad_name ?? adId).trim() || adId;
      const adsetId = raw.adset_id ? String(raw.adset_id).trim() : null;
      const adsetName = raw.adset_name ? String(raw.adset_name).trim() : null;
      const campaignId = raw.campaign_id ? String(raw.campaign_id).trim() : null;
      const campaignName = raw.campaign_name ? String(raw.campaign_name).trim() : null;

      spendRows.push({
        spendDate,
        adId,
        adName,
        adsetId,
        adsetName,
        campaignId,
        campaignName,
        accountCurrency,
        spendOriginal,
        spendUsd: converted.spendUsd,
        usdToDzdRate: converted.effectiveUsdRate,
        spendDzd: converted.spendDzd,
        impressions: Math.max(0, Math.round(Number(raw.impressions ?? 0) || 0)),
        clicks: Math.max(0, Math.round(Number(raw.clicks ?? 0) || 0)),
        metaPurchases: extractMetaPurchasesFromActions(raw.actions),
      });

      if (!seenAdMeta.has(adId)) {
        seenAdMeta.set(adId, {
          adId,
          adName,
          adsetId,
          adsetName,
          campaignId,
          campaignName,
          creativeThumbnail: null,
          previewUrl: null,
          effectiveStatus: "ACTIVE",
          productId: null,
        });
      }
    }

    if (adsRes.ok && Array.isArray(adsRes.data?.data)) {
      for (const rawAd of adsRes.data.data) {
        const adId = String(rawAd.id ?? "").trim();
        if (!adId) continue;
        const creative =
          rawAd.creative && typeof rawAd.creative === "object" ? (rawAd.creative as Record<string, unknown>) : null;
        const thumb =
          (typeof creative?.thumbnail_url === "string" && creative.thumbnail_url.trim()) ||
          (typeof creative?.image_url === "string" && creative.image_url.trim()) ||
          null;
        const preview =
          typeof rawAd.preview_shareable_link === "string" && rawAd.preview_shareable_link.trim()
            ? rawAd.preview_shareable_link.trim()
            : null;
        const existing = seenAdMeta.get(adId);
        seenAdMeta.set(adId, {
          adId,
          adName: String(rawAd.name ?? existing?.adName ?? adId).trim() || adId,
          adsetId: rawAd.adset_id ? String(rawAd.adset_id).trim() : (existing?.adsetId ?? null),
          adsetName: existing?.adsetName ?? null,
          campaignId: rawAd.campaign_id ? String(rawAd.campaign_id).trim() : (existing?.campaignId ?? null),
          campaignName: existing?.campaignName ?? null,
          creativeThumbnail: thumb,
          previewUrl: preview,
          effectiveStatus: String(rawAd.effective_status ?? existing?.effectiveStatus ?? "UNKNOWN"),
          productId: existing?.productId ?? null,
        });
      }
    }

    const [spendUpsert, adsUpsert] = await Promise.all([
      upsertAdSpendDailyBatch(spendRows, now),
      upsertAdsCreativeBatch(Array.from(seenAdMeta.values()), now),
    ]);

    return {
      ok: true,
      since,
      until,
      accountCurrency,
      upsertedSpendRows: spendUpsert.upsertedCount,
      upsertedAdsCount: adsUpsert.upsertedCount,
      storage: spendUpsert.storage,
      syncedAtUtc: now.toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      since,
      until,
      accountCurrency: "USD",
      upsertedSpendRows: 0,
      upsertedAdsCount: 0,
      storage: "memory",
      syncedAtUtc: now.toISOString(),
      error: err instanceof Error ? err.message : "خطأ غير متوقع أثناء مزامنة Meta Ads.",
    };
  }
}
