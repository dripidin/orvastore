/**
 * ORVA Store — Ad Profitability Persistence Layer (`visits`, `ad_spend_daily`, `ads`)
 *
 * - Business dates (`visit_date`, `spend_date`) use `Africa/Algiers` (`YYYY-MM-DD`).
 * - Timestamps (`created_at`, `updated_at`) are stored in UTC.
 * - Upserts `ad_spend_daily` on unique `(spend_date, ad_id)` storing both `spend_usd` and `spend_dzd`.
 * - Auto-ensures MySQL tables idempotently on first write/read and falls back gracefully to
 *   an in-memory store when local dev runs without remote MySQL connectivity.
 */

import {
  type AdCreativeCatalogRecord,
  type AdSpendDailyRecord,
  type LandingVisitRecord,
  ORGANIC_AD_BUCKET_KEY,
  toAlgiersBusinessDate,
} from "@/lib/analytics/ad-profitability-engine";
import { executeSql, isDatabaseConfigured, isUsingMockDatabaseClient, queryRows } from "@/lib/db/mysql";

import crypto from "node:crypto";

export {
  type AdCreativeCatalogRecord,
  type AdSpendDailyRecord,
  type LandingVisitRecord,
  ORGANIC_AD_BUCKET_KEY,
  toAlgiersBusinessDate,
};

// ── Resilience In-Memory Fallback (used in unit tests & offline local dev) ──

const memoryVisits = new Map<string, LandingVisitRecord>();
const memoryAdSpendDaily = new Map<string, AdSpendDailyRecord>();
const memoryAdsCatalog = new Map<string, AdCreativeCatalogRecord>();
let lastMetaSyncAtUtc: string | null = null;

export function __resetAdProfitabilityMemoryStore(): void {
  memoryVisits.clear();
  memoryAdSpendDaily.clear();
  memoryAdsCatalog.clear();
  lastMetaSyncAtUtc = null;
}

export function getLastAdSpendSyncTimestamp(): string | null {
  return lastMetaSyncAtUtc;
}

export function setLastAdSpendSyncTimestamp(isoUtc: string): void {
  lastMetaSyncAtUtc = isoUtc;
}

let ddlEnsuredPromise: Promise<boolean> | null = null;

async function ensureAdProfitabilityTables(): Promise<boolean> {
  if (!isDatabaseConfigured() || isUsingMockDatabaseClient()) {
    return false;
  }
  if (ddlEnsuredPromise !== null) {
    return await ddlEnsuredPromise;
  }

  ddlEnsuredPromise = (async () => {
    try {
      await executeSql(`
        CREATE TABLE IF NOT EXISTS visits (
          id CHAR(36) PRIMARY KEY,
          session_id VARCHAR(100) NOT NULL,
          visitor_id VARCHAR(100) NULL,
          visit_date DATE NOT NULL,
          ad_key VARCHAR(128) NOT NULL DEFAULT '__organic__',
          ad_id VARCHAR(128) NULL,
          ad_name VARCHAR(255) NULL,
          adset_id VARCHAR(128) NULL,
          campaign_id VARCHAR(128) NULL,
          utm_source VARCHAR(191) NULL,
          utm_medium VARCHAR(191) NULL,
          utm_campaign VARCHAR(191) NULL,
          utm_content VARCHAR(255) NULL,
          utm_term VARCHAR(255) NULL,
          fbclid TEXT NULL,
          attribution_source VARCHAR(100) NOT NULL DEFAULT 'direct',
          landing_url VARCHAR(512) NULL,
          landing_path VARCHAR(255) NULL,
          referrer VARCHAR(512) NULL,
          device VARCHAR(32) NOT NULL DEFAULT 'desktop',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_visits_session_date_ad (session_id, visit_date, ad_key),
          KEY idx_visits_date_ad (visit_date, ad_id),
          KEY idx_visits_campaign (visit_date, campaign_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await executeSql(`
        CREATE TABLE IF NOT EXISTS ad_spend_daily (
          id CHAR(36) PRIMARY KEY,
          spend_date DATE NOT NULL,
          ad_id VARCHAR(128) NOT NULL,
          ad_name VARCHAR(255) NOT NULL DEFAULT '',
          adset_id VARCHAR(128) NULL,
          adset_name VARCHAR(255) NULL,
          campaign_id VARCHAR(128) NULL,
          campaign_name VARCHAR(255) NULL,
          account_currency VARCHAR(12) NOT NULL DEFAULT 'USD',
          spend_original DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
          spend_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
          usd_to_dzd_rate DECIMAL(12,4) NOT NULL DEFAULT 280.0000,
          spend_dzd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
          impressions INT NOT NULL DEFAULT 0,
          clicks INT NOT NULL DEFAULT 0,
          meta_purchases INT NOT NULL DEFAULT 0,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_ad_spend_daily_date_ad (spend_date, ad_id),
          KEY idx_ad_spend_daily_date (spend_date),
          KEY idx_ad_spend_daily_campaign (spend_date, campaign_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await executeSql(`
        CREATE TABLE IF NOT EXISTS ads (
          ad_id VARCHAR(128) PRIMARY KEY,
          ad_name VARCHAR(255) NOT NULL DEFAULT '',
          adset_id VARCHAR(128) NULL,
          adset_name VARCHAR(255) NULL,
          campaign_id VARCHAR(128) NULL,
          campaign_name VARCHAR(255) NULL,
          creative_thumbnail TEXT NULL,
          preview_url TEXT NULL,
          effective_status VARCHAR(64) NOT NULL DEFAULT 'UNKNOWN',
          product_id VARCHAR(128) NULL,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          KEY idx_ads_campaign (campaign_id),
          KEY idx_ads_product (product_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      return true;
    } catch {
      ddlEnsuredPromise = null;
      return false;
    }
  })();

  return ddlEnsuredPromise;
}

function toMysqlUtcDatetime(date = new Date()): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function normalizeDateCell(raw: unknown): string {
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10);
  }
  const str = String(raw ?? "").trim();
  return str.slice(0, 10);
}

// ── 1. Landing Visits (`POST /api/visits`) ──────────────────────────────────

export interface RecordVisitInput {
  sessionId: string;
  visitorId?: string | null;
  adId?: string | null;
  adName?: string | null;
  adsetId?: string | null;
  campaignId?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  fbclid?: string | null;
  attributionSource?: string | null;
  landingUrl?: string | null;
  landingPath?: string | null;
  referrer?: string | null;
  device?: "mobile" | "tablet" | "desktop" | null;
  now?: Date;
}

export async function recordLandingVisit(
  input: RecordVisitInput,
): Promise<{ recorded: boolean; deduplicated: boolean; visitDate: string; storage: "mysql" | "memory" }> {
  const now = input.now ?? new Date();
  const visitDate = toAlgiersBusinessDate(now);
  const cleanSession = input.sessionId.trim().slice(0, 100);
  const cleanAdId = input.adId?.trim() ? input.adId.trim().slice(0, 128) : null;
  const adKey = cleanAdId ?? ORGANIC_AD_BUCKET_KEY;
  const dedupKey = `${cleanSession}::${visitDate}::${adKey}`;

  const record: LandingVisitRecord = {
    id: crypto.randomUUID(),
    sessionId: cleanSession,
    visitorId: input.visitorId?.trim() ? input.visitorId.trim().slice(0, 100) : null,
    visitDate,
    adId: cleanAdId,
    adName: input.adName?.trim() ? input.adName.trim().slice(0, 255) : null,
    adsetId: input.adsetId?.trim() ? input.adsetId.trim().slice(0, 128) : null,
    campaignId: input.campaignId?.trim() ? input.campaignId.trim().slice(0, 128) : null,
    utmSource: input.utmSource?.trim() ? input.utmSource.trim().slice(0, 191) : null,
    utmMedium: input.utmMedium?.trim() ? input.utmMedium.trim().slice(0, 191) : null,
    utmCampaign: input.utmCampaign?.trim() ? input.utmCampaign.trim().slice(0, 191) : null,
    utmContent: input.utmContent?.trim() ? input.utmContent.trim().slice(0, 255) : null,
    utmTerm: input.utmTerm?.trim() ? input.utmTerm.trim().slice(0, 255) : null,
    fbclid: input.fbclid?.trim() ? input.fbclid.trim().slice(0, 2048) : null,
    attributionSource: input.attributionSource?.trim() ? input.attributionSource.trim().slice(0, 100) : "direct",
    landingUrl: input.landingUrl?.trim() ? input.landingUrl.trim().slice(0, 512) : null,
    landingPath: input.landingPath?.trim() ? input.landingPath.trim().slice(0, 255) : null,
    referrer: input.referrer?.trim() ? input.referrer.trim().slice(0, 512) : null,
    device: input.device === "mobile" || input.device === "tablet" ? input.device : "desktop",
    createdAtUtc: now.toISOString(),
  };

  if (await ensureAdProfitabilityTables()) {
    try {
      const res = await executeSql(
        `INSERT IGNORE INTO visits (
          id, session_id, visitor_id, visit_date, ad_key, ad_id, ad_name, adset_id, campaign_id,
          utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid,
          attribution_source, landing_url, landing_path, referrer, device, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.sessionId,
          record.visitorId,
          record.visitDate,
          adKey,
          record.adId,
          record.adName,
          record.adsetId,
          record.campaignId,
          record.utmSource,
          record.utmMedium,
          record.utmCampaign,
          record.utmContent,
          record.utmTerm,
          record.fbclid,
          record.attributionSource,
          record.landingUrl,
          record.landingPath,
          record.referrer,
          record.device,
          toMysqlUtcDatetime(now),
        ],
      );
      return {
        recorded: res.affectedRows > 0,
        deduplicated: res.affectedRows === 0,
        visitDate,
        storage: "mysql",
      };
    } catch {
      // Fall through to in-memory resilience store
    }
  }

  const existed = memoryVisits.has(dedupKey);
  if (!existed) {
    memoryVisits.set(dedupKey, record);
  }
  return {
    recorded: !existed,
    deduplicated: existed,
    visitDate,
    storage: "memory",
  };
}

let devProfitabilitySeeded = false;

function seedDevAdProfitabilityIfEmpty(): void {
  if (process.env.NODE_ENV !== "development" || devProfitabilitySeeded) return;
  if (memoryAdSpendDaily.size > 0 || memoryVisits.size > 0 || memoryAdsCatalog.size > 0) {
    devProfitabilitySeeded = true;
    return;
  }
  devProfitabilitySeeded = true;

  const adsMeta = [
    {
      adId: "12021984120213",
      adName: "Pack 3 Ultra — Scale Reel AR",
      adsetId: "12021984120112",
      adsetName: "Broad DZ 24-50",
      campaignId: "12021984120011",
      campaignName: "ORVA Pack3 Dec Scale",
      productId: "legacy-pack3",
      dailyUsd: 26,
      dailyClicks: 220,
      dailyImpr: 9800,
    },
    {
      adId: "12021984120215",
      adName: "Pack 2 Elite — UGC Demo",
      adsetId: "12021984120114",
      adsetName: "Workshops & Mechanics",
      campaignId: "12021984120011",
      campaignName: "ORVA Pack3 Dec Scale",
      productId: "legacy-pack2",
      dailyUsd: 18,
      dailyClicks: 165,
      dailyImpr: 7400,
    },
    {
      adId: "12021984550223",
      adName: "Pack 1 Pro — Retarget Carousel",
      adsetId: "12021984550122",
      adsetName: "30d Visitors & Engagers",
      campaignId: "12021984550022",
      campaignName: "ORVA Retargeting Q4",
      productId: "legacy-pack1",
      dailyUsd: 11,
      dailyClicks: 115,
      dailyImpr: 4200,
    },
    {
      adId: "tt_884122",
      adName: "Workshop Kit — TikTok Spark",
      adsetId: "tt_884121",
      adsetName: "Algeria Men 22-45",
      campaignId: "tt_884120",
      campaignName: "TikTok Workshop Q4",
      productId: "legacy-pack2",
      dailyUsd: 14,
      dailyClicks: 190,
      dailyImpr: 11500,
    },
  ];

  const now = new Date();
  const nowIso = now.toISOString();
  const rate = 280;

  for (const ad of adsMeta) {
    memoryAdsCatalog.set(ad.adId, {
      adId: ad.adId,
      adName: ad.adName,
      adsetId: ad.adsetId,
      adsetName: ad.adsetName,
      campaignId: ad.campaignId,
      campaignName: ad.campaignName,
      creativeThumbnail: null,
      previewUrl: null,
      effectiveStatus: "ACTIVE",
      productId: ad.productId,
      updatedAtUtc: nowIso,
    });
  }

  for (let d = 0; d < 28; d += 1) {
    const dt = new Date(now.getTime() - d * 86_400_000);
    const ymd = toAlgiersBusinessDate(dt);
    const factor = 0.8 + ((d * 7) % 5) * 0.1;

    for (const ad of adsMeta) {
      const spendUsd = Math.round(ad.dailyUsd * factor * 100) / 100;
      const spendDzd = Math.round(spendUsd * rate);
      const key = `${ymd}:${ad.adId}`;
      memoryAdSpendDaily.set(key, {
        id: `dev-spend-${ymd}-${ad.adId}`,
        spendDate: ymd,
        adId: ad.adId,
        adName: ad.adName,
        adsetId: ad.adsetId,
        adsetName: ad.adsetName,
        campaignId: ad.campaignId,
        campaignName: ad.campaignName,
        accountCurrency: "USD",
        spendOriginal: spendUsd,
        spendUsd,
        usdToDzdRate: rate,
        spendDzd,
        impressions: Math.round(ad.dailyImpr * factor),
        clicks: Math.round(ad.dailyClicks * factor),
        metaPurchases: 1 + ((d + ad.dailyUsd) % 3),
        updatedAtUtc: nowIso,
      });

      // Seed representative daily landing visits
      for (let v = 0; v < 4; v += 1) {
        const sid = `dev-visit-${ymd}-${ad.adId}-${v}`;
        memoryVisits.set(`${sid}:${ymd}:${ad.adId}`, {
          id: sid,
          sessionId: sid,
          visitorId: `vis-${d}-${v}`,
          visitDate: ymd,
          adId: ad.adId,
          adName: ad.adName,
          adsetId: ad.adsetId,
          campaignId: ad.campaignId,
          utmSource: ad.adId.startsWith("tt_") ? "tiktok" : "facebook",
          utmMedium: "paid_social",
          utmCampaign: ad.campaignName,
          utmContent: ad.adName,
          utmTerm: null,
          fbclid: ad.adId.startsWith("tt_") ? null : `IwZXh0bgDev${d}${v}`,
          attributionSource: ad.adId.startsWith("tt_") ? "tiktok_ads" : "meta_ads",
          landingUrl: `https://orva-store.com/${ad.productId.replace("legacy-", "")}/`,
          landingPath: `/${ad.productId.replace("legacy-", "")}/`,
          referrer: ad.adId.startsWith("tt_") ? "https://www.tiktok.com/" : "https://l.facebook.com/",
          device: v % 4 === 0 ? "desktop" : "mobile",
          createdAtUtc: dt.toISOString(),
        });
      }
    }
  }
  lastMetaSyncAtUtc = nowIso;
}

export async function listLandingVisitsInRange(
  sinceYmd?: string | null,
  untilYmd?: string | null,
): Promise<LandingVisitRecord[]> {
  if (await ensureAdProfitabilityTables()) {
    try {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (sinceYmd) {
        clauses.push("visit_date >= ?");
        params.push(sinceYmd);
      }
      if (untilYmd) {
        clauses.push("visit_date <= ?");
        params.push(untilYmd);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const rows = await queryRows<Record<string, unknown>>(
        `SELECT * FROM visits ${whereSql} ORDER BY visit_date DESC, created_at DESC LIMIT 25000`,
        params,
      );
      return rows.map((r) => ({
        id: String(r.id ?? ""),
        sessionId: String(r.session_id ?? ""),
        visitorId: r.visitor_id ? String(r.visitor_id) : null,
        visitDate: normalizeDateCell(r.visit_date),
        adId: r.ad_id ? String(r.ad_id) : null,
        adName: r.ad_name ? String(r.ad_name) : null,
        adsetId: r.adset_id ? String(r.adset_id) : null,
        campaignId: r.campaign_id ? String(r.campaign_id) : null,
        utmSource: r.utm_source ? String(r.utm_source) : null,
        utmMedium: r.utm_medium ? String(r.utm_medium) : null,
        utmCampaign: r.utm_campaign ? String(r.utm_campaign) : null,
        utmContent: r.utm_content ? String(r.utm_content) : null,
        utmTerm: r.utm_term ? String(r.utm_term) : null,
        fbclid: r.fbclid ? String(r.fbclid) : null,
        attributionSource: String(r.attribution_source ?? "direct"),
        landingUrl: r.landing_url ? String(r.landing_url) : null,
        landingPath: r.landing_path ? String(r.landing_path) : null,
        referrer: r.referrer ? String(r.referrer) : null,
        device: r.device === "mobile" || r.device === "tablet" ? r.device : "desktop",
        createdAtUtc: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at ?? ""),
      }));
    } catch {
      // Fall through to memory store
    }
  }

  seedDevAdProfitabilityIfEmpty();
  return Array.from(memoryVisits.values()).filter((v) => {
    if (sinceYmd && v.visitDate < sinceYmd) return false;
    if (untilYmd && v.visitDate > untilYmd) return false;
    return true;
  });
}

// ── 2. Daily Ad Spend (`ad_spend_daily` — Unique `(spend_date, ad_id)` Upsert) ──

export async function upsertAdSpendDailyBatch(
  rows: AdSpendDailyRecord[],
  now = new Date(),
): Promise<{ upsertedCount: number; storage: "mysql" | "memory" }> {
  if (rows.length === 0) {
    return { upsertedCount: 0, storage: (await ensureAdProfitabilityTables()) ? "mysql" : "memory" };
  }

  const nowSql = toMysqlUtcDatetime(now);
  const nowIso = now.toISOString();

  if (await ensureAdProfitabilityTables()) {
    try {
      let count = 0;
      for (const r of rows) {
        const cleanAdId = r.adId.trim();
        const cleanDate = r.spendDate.trim().slice(0, 10);
        if (!cleanAdId || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) continue;

        await executeSql(
          `INSERT INTO ad_spend_daily (
            id, spend_date, ad_id, ad_name, adset_id, adset_name, campaign_id, campaign_name,
            account_currency, spend_original, spend_usd, usd_to_dzd_rate, spend_dzd,
            impressions, clicks, meta_purchases, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            ad_name = VALUES(ad_name),
            adset_id = COALESCE(VALUES(adset_id), adset_id),
            adset_name = COALESCE(VALUES(adset_name), adset_name),
            campaign_id = COALESCE(VALUES(campaign_id), campaign_id),
            campaign_name = COALESCE(VALUES(campaign_name), campaign_name),
            account_currency = VALUES(account_currency),
            spend_original = VALUES(spend_original),
            spend_usd = VALUES(spend_usd),
            usd_to_dzd_rate = VALUES(usd_to_dzd_rate),
            spend_dzd = VALUES(spend_dzd),
            impressions = VALUES(impressions),
            clicks = VALUES(clicks),
            meta_purchases = VALUES(meta_purchases),
            updated_at = VALUES(updated_at)`,
          [
            r.id ?? crypto.randomUUID(),
            cleanDate,
            cleanAdId.slice(0, 128),
            (r.adName || cleanAdId).slice(0, 255),
            r.adsetId ? r.adsetId.slice(0, 128) : null,
            r.adsetName ? r.adsetName.slice(0, 255) : null,
            r.campaignId ? r.campaignId.slice(0, 128) : null,
            r.campaignName ? r.campaignName.slice(0, 255) : null,
            (r.accountCurrency || "USD").toUpperCase().slice(0, 12),
            Number(r.spendOriginal) || 0,
            Number(r.spendUsd) || 0,
            Number(r.usdToDzdRate) || 280,
            Number(r.spendDzd) || 0,
            Math.max(0, Math.round(Number(r.impressions) || 0)),
            Math.max(0, Math.round(Number(r.clicks) || 0)),
            Math.max(0, Math.round(Number(r.metaPurchases) || 0)),
            nowSql,
            nowSql,
          ],
        );
        count += 1;
      }
      lastMetaSyncAtUtc = nowIso;
      return { upsertedCount: count, storage: "mysql" };
    } catch {
      // Fall through to memory store
    }
  }

  let count = 0;
  for (const r of rows) {
    const cleanAdId = r.adId.trim();
    const cleanDate = r.spendDate.trim().slice(0, 10);
    if (!cleanAdId || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) continue;
    const key = `${cleanDate}::${cleanAdId}`;
    const prev = memoryAdSpendDaily.get(key);
    memoryAdSpendDaily.set(key, {
      ...r,
      id: prev?.id ?? r.id ?? crypto.randomUUID(),
      spendDate: cleanDate,
      adId: cleanAdId,
      adsetId: r.adsetId ?? prev?.adsetId ?? null,
      adsetName: r.adsetName ?? prev?.adsetName ?? null,
      campaignId: r.campaignId ?? prev?.campaignId ?? null,
      campaignName: r.campaignName ?? prev?.campaignName ?? null,
      updatedAtUtc: nowIso,
    });
    count += 1;
  }
  lastMetaSyncAtUtc = nowIso;
  return { upsertedCount: count, storage: "memory" };
}

export async function listAdSpendDailyInRange(
  sinceYmd?: string | null,
  untilYmd?: string | null,
): Promise<AdSpendDailyRecord[]> {
  if (await ensureAdProfitabilityTables()) {
    try {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (sinceYmd) {
        clauses.push("spend_date >= ?");
        params.push(sinceYmd);
      }
      if (untilYmd) {
        clauses.push("spend_date <= ?");
        params.push(untilYmd);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const rows = await queryRows<Record<string, unknown>>(
        `SELECT * FROM ad_spend_daily ${whereSql} ORDER BY spend_date ASC, ad_id ASC LIMIT 20000`,
        params,
      );
      return rows.map((r) => ({
        id: String(r.id ?? ""),
        spendDate: normalizeDateCell(r.spend_date),
        adId: String(r.ad_id ?? ""),
        adName: String(r.ad_name ?? r.ad_id ?? ""),
        adsetId: r.adset_id ? String(r.adset_id) : null,
        adsetName: r.adset_name ? String(r.adset_name) : null,
        campaignId: r.campaign_id ? String(r.campaign_id) : null,
        campaignName: r.campaign_name ? String(r.campaign_name) : null,
        accountCurrency: String(r.account_currency ?? "USD"),
        spendOriginal: Number(r.spend_original) || 0,
        spendUsd: Number(r.spend_usd) || 0,
        usdToDzdRate: Number(r.usd_to_dzd_rate) || 280,
        spendDzd: Number(r.spend_dzd) || 0,
        impressions: Number(r.impressions) || 0,
        clicks: Number(r.clicks) || 0,
        metaPurchases: Number(r.meta_purchases) || 0,
        updatedAtUtc: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at ?? ""),
      }));
    } catch {
      // Fall through to memory store
    }
  }

  seedDevAdProfitabilityIfEmpty();
  return Array.from(memoryAdSpendDaily.values()).filter((r) => {
    if (sinceYmd && r.spendDate < sinceYmd) return false;
    if (untilYmd && r.spendDate > untilYmd) return false;
    return true;
  });
}

// ── 3. Ads Creative Metadata (`ads`) ────────────────────────────────────────

export async function upsertAdsCreativeBatch(
  items: AdCreativeCatalogRecord[],
  now = new Date(),
): Promise<{ upsertedCount: number; storage: "mysql" | "memory" }> {
  if (items.length === 0) {
    return { upsertedCount: 0, storage: (await ensureAdProfitabilityTables()) ? "mysql" : "memory" };
  }
  const nowSql = toMysqlUtcDatetime(now);
  const nowIso = now.toISOString();

  if (await ensureAdProfitabilityTables()) {
    try {
      let count = 0;
      for (const ad of items) {
        const cleanAdId = ad.adId.trim();
        if (!cleanAdId) continue;
        await executeSql(
          `INSERT INTO ads (
            ad_id, ad_name, adset_id, adset_name, campaign_id, campaign_name,
            creative_thumbnail, preview_url, effective_status, product_id, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            ad_name = VALUES(ad_name),
            adset_id = COALESCE(VALUES(adset_id), adset_id),
            adset_name = COALESCE(VALUES(adset_name), adset_name),
            campaign_id = COALESCE(VALUES(campaign_id), campaign_id),
            campaign_name = COALESCE(VALUES(campaign_name), campaign_name),
            creative_thumbnail = COALESCE(VALUES(creative_thumbnail), creative_thumbnail),
            preview_url = COALESCE(VALUES(preview_url), preview_url),
            effective_status = VALUES(effective_status),
            product_id = COALESCE(VALUES(product_id), product_id),
            updated_at = VALUES(updated_at)`,
          [
            cleanAdId.slice(0, 128),
            (ad.adName || cleanAdId).slice(0, 255),
            ad.adsetId ? ad.adsetId.slice(0, 128) : null,
            ad.adsetName ? ad.adsetName.slice(0, 255) : null,
            ad.campaignId ? ad.campaignId.slice(0, 128) : null,
            ad.campaignName ? ad.campaignName.slice(0, 255) : null,
            ad.creativeThumbnail ?? null,
            ad.previewUrl ?? null,
            (ad.effectiveStatus || "UNKNOWN").slice(0, 64),
            ad.productId ? ad.productId.slice(0, 128) : null,
            nowSql,
          ],
        );
        count += 1;
      }
      return { upsertedCount: count, storage: "mysql" };
    } catch {
      // Fall through to memory store
    }
  }

  let count = 0;
  for (const ad of items) {
    const cleanAdId = ad.adId.trim();
    if (!cleanAdId) continue;
    const prev = memoryAdsCatalog.get(cleanAdId);
    memoryAdsCatalog.set(cleanAdId, {
      ...ad,
      adId: cleanAdId,
      creativeThumbnail: ad.creativeThumbnail ?? prev?.creativeThumbnail ?? null,
      previewUrl: ad.previewUrl ?? prev?.previewUrl ?? null,
      productId: ad.productId ?? prev?.productId ?? null,
      updatedAtUtc: nowIso,
    });
    count += 1;
  }
  return { upsertedCount: count, storage: "memory" };
}

export async function listAdsCreativeCatalog(): Promise<Record<string, AdCreativeCatalogRecord>> {
  const out: Record<string, AdCreativeCatalogRecord> = {};
  if (await ensureAdProfitabilityTables()) {
    try {
      const rows = await queryRows<Record<string, unknown>>("SELECT * FROM ads ORDER BY updated_at DESC LIMIT 5000");
      for (const r of rows) {
        const id = String(r.ad_id ?? "").trim();
        if (!id) continue;
        out[id] = {
          adId: id,
          adName: String(r.ad_name ?? id),
          adsetId: r.adset_id ? String(r.adset_id) : null,
          adsetName: r.adset_name ? String(r.adset_name) : null,
          campaignId: r.campaign_id ? String(r.campaign_id) : null,
          campaignName: r.campaign_name ? String(r.campaign_name) : null,
          creativeThumbnail: r.creative_thumbnail ? String(r.creative_thumbnail) : null,
          previewUrl: r.preview_url ? String(r.preview_url) : null,
          effectiveStatus: String(r.effective_status ?? "UNKNOWN"),
          productId: r.product_id ? String(r.product_id) : null,
          updatedAtUtc: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at ?? ""),
        };
      }
      return out;
    } catch {
      // Fall through to memory store
    }
  }

  seedDevAdProfitabilityIfEmpty();
  for (const [id, rec] of memoryAdsCatalog.entries()) {
    out[id] = rec;
  }
  return out;
}
