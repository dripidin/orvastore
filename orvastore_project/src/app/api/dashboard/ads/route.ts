import { type NextRequest, NextResponse } from "next/server";

import {
  type AdProfitabilityRangePreset,
  computeAdProfitabilityReport,
  resolveAdProfitabilityDateRange,
} from "@/lib/analytics/ad-profitability-engine";
import {
  getLastAdSpendSyncTimestamp,
  listAdSpendDailyInRange,
  listAdsCreativeCatalog,
  listLandingVisitsInRange,
} from "@/lib/analytics/ad-profitability-repository";
import { sanitizeProfitabilitySettings } from "@/lib/analytics/profitability-config";
import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { adminListProducts } from "@/lib/catalog/server";
import { getDatabaseClient } from "@/lib/db";
import { getReturnFeesByWilayaMap } from "@/lib/geo/coverage";
import { syncMetaAdSpendDaily } from "@/lib/integrations/meta/ad-spend-sync";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { normalizeOrvaOrder, type OrvaOrder } from "@/lib/orva-api";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

const VALID_PRESETS = new Set<AdProfitabilityRangePreset>(["today", "7d", "30d", "90d", "custom"]);

function parseRangePreset(raw: string | null): AdProfitabilityRangePreset {
  const clean = (raw ?? "30d").trim().toLowerCase() as AdProfitabilityRangePreset;
  if (clean === ("last_7d" as AdProfitabilityRangePreset)) return "7d";
  if (clean === ("last_30d" as AdProfitabilityRangePreset)) return "30d";
  if (clean === ("last_90d" as AdProfitabilityRangePreset)) return "90d";
  return VALID_PRESETS.has(clean) ? clean : "30d";
}

async function loadOrdersInAlgiersWindow(sinceYmd: string, untilYmd: string): Promise<OrvaOrder[]> {
  const out: OrvaOrder[] = [];
  const seen = new Set<string>();
  const sinceIsoUtc = new Date(`${sinceYmd}T00:00:00+01:00`).toISOString();
  const [y, m, d] = untilYmd.split("-").map(Number);
  const nextUtc = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1));
  const nextYmd = nextUtc.toISOString().slice(0, 10);
  const untilExclusiveIsoUtc = new Date(`${nextYmd}T00:00:00+01:00`).toISOString();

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
                gte: (
                  col: string,
                  v1: string,
                ) => {
                  lt: (col: string, v2: string) => Promise<{ data: unknown; error: unknown }>;
                };
              };
            };
          };
        };
      };
    } | null;

    if (db) {
      const { data, error } = await db
        .from("orders")
        .select("*")
        .eq("is_spam", false)
        .order("created_at", { ascending: false })
        .limit(5000)
        .gte("created_at", sinceIsoUtc)
        .lt("created_at", untilExclusiveIsoUtc);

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
    // Fall back cleanly to local fallback orders
  }

  for (const fb of getStoredFallbackOrders()) {
    const norm = normalizeOrvaOrder(fb);
    if (!norm || seen.has(norm.id)) continue;
    seen.add(norm.id);
    out.push(norm);
  }

  return out;
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const rangePreset = parseRangePreset(sp.get("range"));
  const customFrom = sp.get("from");
  const customTo = sp.get("to");
  const campaignIdFilter = sp.get("campaignId") || null;
  const productIdFilter = sp.get("productId") || null;
  const wilayaParam = sp.get("wilaya");
  const wilayaCodeFilter = wilayaParam && Number(wilayaParam) > 0 ? Number(wilayaParam) : null;
  const statusFilter = sp.get("status") || null;

  const { since, until } = resolveAdProfitabilityDateRange(rangePreset, {
    customFrom,
    customTo,
  });

  const [adminSettings, products, returnFeesByWilaya] = await Promise.all([
    getAdminSettingsInternal().catch(() => null),
    adminListProducts().catch(() => []),
    getReturnFeesByWilayaMap().catch(() => ({})),
  ]);

  const profCfg = sanitizeProfitabilitySettings(adminSettings?.profitability);

  let spendDaily = await listAdSpendDailyInRange(since, until);
  const hasAdAccount = Boolean(
    adminSettings?.metaPixel?.metaAdAccountId || process.env.META_AD_ACCOUNT_ID || process.env.FB_AD_ACCOUNT_ID,
  );
  const hasAdsToken = Boolean(
    adminSettings?.metaPixel?.metaAdsAccessToken || process.env.META_ADS_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN,
  );
  // Auto-seed once on cold table if Meta Ads credentials exist so first dashboard load isn't empty
  if (spendDaily.length === 0 && hasAdAccount && hasAdsToken) {
    const autoSync = await syncMetaAdSpendDaily({
      since,
      until,
      usdToDzdRate: profCfg.usdToDzdRate,
      eurToDzdRate: profCfg.eurToDzdRate,
    }).catch(() => null);
    if (autoSync?.ok) {
      spendDaily = await listAdSpendDailyInRange(since, until);
    }
  }

  const [visits, adsCatalog, orders] = await Promise.all([
    listLandingVisitsInRange(since, until),
    listAdsCreativeCatalog(),
    loadOrdersInAlgiersWindow(since, until),
  ]);

  const report = computeAdProfitabilityReport({
    orders,
    spendDaily,
    visits,
    adsCatalog,
    products,
    returnFeesByWilaya,
    rangePreset,
    customFrom,
    customTo,
    campaignIdFilter,
    productIdFilter,
    wilayaCodeFilter,
    statusFilter,
    defaultUnitCogsDzd: profCfg.defaultUnitCogsDzd,
    defaultPackagingCostDzd: profCfg.defaultPackagingCostDzd,
    confirmationCommissionDzd: profCfg.confirmationCommissionDzd,
    defaultReturnShippingLossDzd: profCfg.defaultReturnShippingLossDzd,
    usdToDzdRate: profCfg.usdToDzdRate,
  });

  return NextResponse.json(
    {
      success: true,
      lastSyncedAtUtc: getLastAdSpendSyncTimestamp(),
      metaConfigured: hasAdAccount && hasAdsToken,
      usdToDzdRate: profCfg.usdToDzdRate,
      report,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
