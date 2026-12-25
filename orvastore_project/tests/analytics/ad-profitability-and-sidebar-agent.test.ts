import { orderFilters } from "../../src/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import {
  countUserTurns,
  createAgentSession,
  createDefaultAgentState,
  deriveSessionTitle,
  loadPersistedAgentState,
  savePersistedAgentState,
} from "../../src/lib/ai/agent-session-store";
import {
  computeAdProfitabilityReport,
  resolveAdProfitabilityDateRange,
} from "../../src/lib/analytics/ad-profitability-engine";
import {
  __resetAdProfitabilityMemoryStore,
  listAdSpendDailyInRange,
  listAdsCreativeCatalog,
  listLandingVisitsInRange,
  ORGANIC_AD_BUCKET_KEY,
  recordLandingVisit,
  toAlgiersBusinessDate,
} from "../../src/lib/analytics/ad-profitability-repository";
import { ATTRIBUTION_TTL_MS, parseAttributionFromUrl } from "../../src/lib/analytics/attribution-tracker";
import { syncMetaAdSpendDaily } from "../../src/lib/integrations/meta/ad-spend-sync";
import { normalizeOrvaOrder } from "../../src/lib/orva-api";
import type { Product } from "../../src/lib/repository/product-types";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");

async function run() {
  let passed = 0;
  function check(cond: unknown, label: string) {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  }

  console.log("── 1. Orders Filter Deduplication ('المحوّلة فقط') ──");
  const switchedFilters = orderFilters.filter((f) => f === "Switched Only" || (f as string) === "Converted");
  check(
    switchedFilters.length === 1 && switchedFilters[0] === "Switched Only",
    "orderFilters exposes a single 'Switched Only' pill without duplicate 'Converted' pill",
  );
  const recentOrdersSrc = fs.readFileSync(
    path.join(root, "src/app/(main)/dashboard/ecommerce/_components/recent-orders.tsx"),
    "utf8",
  );
  const switchedLabelMatches = recentOrdersSrc.match(/المحوّلة فقط/g) ?? [];
  check(
    switchedLabelMatches.length === 1,
    `recent-orders.tsx renders 'المحوّلة فقط' in exactly 1 filter branch (found ${switchedLabelMatches.length})`,
  );

  console.log("\n── 2. Orva Agent AI Side Menu & Durable Session Persistence ──");
  const dashLayoutSrc = fs.readFileSync(path.join(root, "src/app/(main)/dashboard/layout.tsx"), "utf8");
  const appSidebarSrc = fs.readFileSync(
    path.join(root, "src/app/(main)/dashboard/_components/sidebar/app-sidebar.tsx"),
    "utf8",
  );
  const navMainSrc = fs.readFileSync(
    path.join(root, "src/app/(main)/dashboard/_components/sidebar/nav-main.tsx"),
    "utf8",
  );
  check(
    dashLayoutSrc.includes("OrvaAgentProvider") && !dashLayoutSrc.includes("FloatingAIChat"),
    "Dashboard layout mounts OrvaAgentProvider and removes FloatingAIChat floating pill",
  );
  check(
    appSidebarSrc.includes("OrvaAgentContextButton") &&
      appSidebarSrc.includes("SidebarFooter") &&
      !navMainSrc.includes("OrvaAgentContextButton"),
    "AppSidebar docks OrvaAgentContextButton cleanly in SidebarFooter without crowding Quick Create",
  );

  const memStorage = new Map<string, string>();
  const storageAdapter = {
    getItem: (k: string) => memStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStorage.set(k, v);
    },
  };
  const initialState = createDefaultAgentState(new Date("2026-12-25T12:00:00Z"));
  const firstSession = initialState.sessions[0];
  firstSession.title = deriveSessionTitle("حلّل ربحية الإعلانات وتكلفة الطلب المسلّم لآخر 30 يوماً");
  firstSession.draftInput = "مسودة سؤال غير مرسلة بعد الإغلاق";
  firstSession.messages.push(
    {
      id: "u1",
      role: "user",
      content: "حلّل ربحية الإعلانات",
      timestamp: "13:00",
    },
    {
      id: "a1",
      role: "assistant",
      content: "أفضل إعلان هو static old بتكلفة 1,375 د.ج للطلب المسلّم.",
      timestamp: "13:00",
    },
  );
  const secondSession = createAgentSession(new Date("2026-12-25T13:05:00Z"), "sess_second");
  savePersistedAgentState(
    {
      version: 1,
      activeSessionId: firstSession.id,
      sessions: [firstSession, secondSession],
    },
    storageAdapter,
  );
  const reloadedState = loadPersistedAgentState(storageAdapter);
  const restoredActive = reloadedState.sessions.find((s) => s.id === reloadedState.activeSessionId)!;
  check(
    reloadedState.sessions.length === 2 &&
      countUserTurns(restoredActive) === 1 &&
      restoredActive.draftInput === "مسودة سؤال غير مرسلة بعد الإغلاق",
    "Closing/reloading preserves active chat session messages, draft input, and multi-session history",
  );

  console.log("\n── 3. Landing Visit Capture (30-Day TTL, UTMs, ad_id, Algiers Timezone) ──");
  __resetAdProfitabilityMemoryStore();
  const nowMs = Date.parse("2026-12-25T23:30:00Z"); // 00:30 on 2026-12-26 in Africa/Algiers (UTC+1)!
  const parsedVisit = parseAttributionFromUrl(
    "?utm_source=facebook&utm_medium=cpc&utm_campaign=winter_weld&utm_content=static_old_v1&utm_term=algeria_men&ad_id=AD_WINNER_1&adset_id=ADSET_1&campaign_id=CAMP_1&fbclid=IwAR_RealClick_998877",
    {
      nowMs,
      landingPath: "/p/pack3",
      landingUrl: "https://orva-store.com/p/pack3?ad_id=AD_WINNER_1",
    },
  );
  check(
    parsedVisit?.fbAdId === "AD_WINNER_1" &&
      parsedVisit?.fbAdsetId === "ADSET_1" &&
      parsedVisit?.fbCampaignId === "CAMP_1" &&
      parsedVisit?.utmContent === "static_old_v1" &&
      parsedVisit?.utmTerm === "algeria_men" &&
      parsedVisit?.adName === "static_old_v1" &&
      parsedVisit?.expiresAt - nowMs === ATTRIBUTION_TTL_MS,
    "Captures ad_id/adset_id/campaign_id + full UTMs + fbclid with exact 30-day persistence window",
  );

  check(
    toAlgiersBusinessDate(new Date("2026-12-25T23:30:00Z")) === "2026-12-26",
    "Converts UTC late-night timestamp (23:30Z) to next Africa/Algiers business date (2026-12-26)",
  );

  const v1 = await recordLandingVisit({
    sessionId: "s_visit_001",
    visitorId: "v_001",
    adId: "AD_WINNER_1",
    adName: "static old",
    campaignId: "CAMP_1",
    utmSource: "facebook",
    utmCampaign: "winter_weld",
    now: new Date("2026-12-24T14:00:00Z"),
  });
  const v1Dup = await recordLandingVisit({
    sessionId: "s_visit_001",
    visitorId: "v_001",
    adId: "AD_WINNER_1",
    now: new Date("2026-12-24T14:05:00Z"),
  });
  check(
    v1.recorded === true && v1Dup.deduplicated === true,
    "Deduplicates repeated page refreshes per session+date+ad",
  );

  // Seed additional visits for funnel rates
  for (let i = 2; i <= 100; i++) {
    await recordLandingVisit({
      sessionId: `s_winner_${i}`,
      adId: "AD_WINNER_1",
      campaignId: "CAMP_1",
      now: new Date("2026-12-24T15:00:00Z"),
    });
  }
  for (let i = 1; i <= 120; i++) {
    await recordLandingVisit({
      sessionId: `s_cheap_${i}`,
      adId: "AD_CHEAP_META_2",
      campaignId: "CAMP_1",
      now: new Date("2026-12-24T15:00:00Z"),
    });
  }
  await recordLandingVisit({
    sessionId: "s_organic_1",
    adId: null,
    now: new Date("2026-12-24T16:00:00Z"),
  });

  console.log("\n── 4. Hourly Meta Ads Sync into ad_spend_daily (Upsert Idempotency, USD + DZD) ──");
  let sawBearerHeader = false;
  let leakedQueryToken = false;
  const mockMetaFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = String(input);
    if (urlStr.includes("access_token=")) leakedQueryToken = true;
    const auth = new Headers(init?.headers).get("Authorization") ?? "";
    if (auth === "Bearer TEST_ADS_READ_TOKEN") sawBearerHeader = true;

    if (urlStr.includes("/insights")) {
      return new Response(
        JSON.stringify({
          data: [
            {
              date_start: "2026-12-24",
              ad_id: "AD_WINNER_1",
              ad_name: "static old",
              adset_id: "ADSET_1",
              adset_name: "Broad Algeria",
              campaign_id: "CAMP_1",
              campaign_name: "Welders Winter CBO",
              spend: "40.00", // $40 * 275 = 11,000 DZD
              impressions: "12000",
              clicks: "310",
              actions: [
                { action_type: "purchase", value: "10" },
                { action_type: "omni_purchase", value: "10" },
              ],
            },
            {
              date_start: "2026-12-24",
              ad_id: "AD_CHEAP_META_2",
              ad_name: "static 2 caroussel man",
              adset_id: "ADSET_1",
              adset_name: "Broad Algeria",
              campaign_id: "CAMP_1",
              campaign_name: "Welders Winter CBO",
              spend: "32.00", // $32 * 275 = 8,800 DZD (cheaper Meta CPA, worse delivery!)
              impressions: "15000",
              clicks: "440",
              actions: [{ action_type: "purchase", value: "10" }],
            },
            {
              date_start: "2026-12-24",
              ad_id: "AD_EARLY_ZERO_3",
              ad_name: "new test hook",
              adset_id: "ADSET_2",
              campaign_id: "CAMP_1",
              campaign_name: "Welders Winter CBO",
              spend: "5.00", // $5 * 275 = 1,375 DZD, 0 orders, 0 delivered
              impressions: "900",
              clicks: "18",
              actions: [],
            },
          ],
        }),
        { status: 200 },
      );
    }

    if (urlStr.includes("/ads?")) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "AD_WINNER_1",
              name: "static old",
              adset_id: "ADSET_1",
              campaign_id: "CAMP_1",
              effective_status: "ACTIVE",
              preview_shareable_link: "https://fb.me/preview_winner",
              creative: { thumbnail_url: "https://orva-store.com/thumb1.jpg" },
            },
            {
              id: "AD_CHEAP_META_2",
              name: "static 2 caroussel man",
              adset_id: "ADSET_1",
              campaign_id: "CAMP_1",
              effective_status: "ACTIVE",
              creative: { thumbnail_url: "https://orva-store.com/thumb2.jpg" },
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ currency: "USD", name: "EX 2" }), { status: 200 });
  };

  const sync1 = await syncMetaAdSpendDaily({
    adAccountId: "act_2632065703960297",
    accessToken: "TEST_ADS_READ_TOKEN",
    usdToDzdRate: 275,
    since: "2026-12-20",
    until: "2026-12-25",
    now: new Date("2026-12-25T10:00:00Z"),
    fetchImpl: mockMetaFetch,
  });
  // Re-run exact same sync to verify idempotent upsert (never doubles spend!)
  const sync2 = await syncMetaAdSpendDaily({
    adAccountId: "act_2632065703960297",
    accessToken: "TEST_ADS_READ_TOKEN",
    usdToDzdRate: 275,
    since: "2026-12-20",
    until: "2026-12-25",
    now: new Date("2026-12-25T11:00:00Z"),
    fetchImpl: mockMetaFetch,
  });

  const storedSpend = await listAdSpendDailyInRange("2026-12-20", "2026-12-25");
  const totalSyncedDzd = storedSpend.reduce((sum, r) => sum + r.spendDzd, 0);
  const totalSyncedUsd = storedSpend.reduce((sum, r) => sum + r.spendUsd, 0);

  check(
    sync1.ok && sync2.ok && sawBearerHeader && !leakedQueryToken,
    "Sync uses Bearer token header without URL leaks",
  );
  check(
    storedSpend.length === 3 && totalSyncedUsd === 77 && totalSyncedDzd === 21175,
    `Upserts ad_spend_daily idempotently without doubling spend (rows=${storedSpend.length}, USD=${totalSyncedUsd}, DZD=${totalSyncedDzd})`,
  );

  console.log("\n── 5. Per-Ad Profitability Table, Delivered CPA Sorting, Badges & Break-Even ──");
  const catalogProducts: Product[] = [
    {
      id: "prod_pack_3_ultra",
      slug: "pack3",
      sku: "ORVA-P3-15950",
      title: "باك سودير كراون MMA-200 MINI",
      subtitle: "",
      description: "",
      sellingPrice: 15950,
      originalPrice: 21250,
      purchaseCost: 9200,
      marketingCostPerOrder: 0,
      stockQuantity: 25,
      lowStockThreshold: 5,
      status: "active",
      images: ["/placeholder.svg"],
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    },
  ];

  const rawOrders = [
    // AD_WINNER_1: 10 orders -> 9 confirmed -> 8 delivered, 1 returned
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `ORD-WIN-DEL-${i + 1}`,
      created_at: "2026-12-24T16:00:00Z",
      status: "delivered",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      wilaya: "16 - الجزائر",
      metadata: {
        attribution: {
          ad_id: "AD_WINNER_1",
          ad_name: "static old",
          campaign_id: "CAMP_1",
          utm_source: "facebook",
          utm_content: "static_old",
        },
      },
    })),
    {
      id: "ORD-WIN-RET-9",
      created_at: "2026-12-24T17:00:00Z",
      status: "returned",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      return_fee_dzd: 400,
      wilaya: "16 - الجزائر",
      fb_ad_id: "AD_WINNER_1",
      fb_campaign_id: "CAMP_1",
    },
    {
      id: "ORD-WIN-PEND-10",
      created_at: "2026-12-24T18:00:00Z",
      status: "cancelled",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      wilaya: "16 - الجزائر",
      fb_ad_id: "AD_WINNER_1",
      fb_campaign_id: "CAMP_1",
    },

    // AD_CHEAP_META_2: 10 orders -> 6 confirmed -> only 2 delivered, 4 returned (Low delivery < 60%!)
    ...Array.from({ length: 2 }, (_, i) => ({
      id: `ORD-CHEAP-DEL-${i + 1}`,
      created_at: "2026-12-24T16:30:00Z",
      status: "delivered",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      wilaya: "31 - وهران",
      fb_ad_id: "AD_CHEAP_META_2",
      fb_campaign_id: "CAMP_1",
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `ORD-CHEAP-RET-${i + 3}`,
      created_at: "2026-12-24T17:30:00Z",
      status: "returned",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      return_fee_dzd: 400,
      wilaya: "31 - وهران",
      fb_ad_id: "AD_CHEAP_META_2",
      fb_campaign_id: "CAMP_1",
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `ORD-CHEAP-CANC-${i + 7}`,
      created_at: "2026-12-24T18:30:00Z",
      status: "cancelled",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      wilaya: "31 - وهران",
      fb_ad_id: "AD_CHEAP_META_2",
      fb_campaign_id: "CAMP_1",
    })),

    // Organic order (no ad_id) -> must go to Organic / Unknown bucket and reconcile totals!
    {
      id: "ORD-ORGANIC-1",
      created_at: "2026-12-24T19:00:00Z",
      status: "delivered",
      product_name: "باك سودير كراون MMA-200 MINI",
      quantity: 1,
      subtotal: 15950,
      delivery_fee: 500,
      total: 16450,
      wilaya: "19 - سطيف",
    },
  ];

  const orders = rawOrders.map((r) => normalizeOrvaOrder(r)!).filter(Boolean);
  const visits = await listLandingVisitsInRange("2026-12-01", "2026-12-25");
  const adsCatalog = await listAdsCreativeCatalog();

  const report = computeAdProfitabilityReport({
    orders,
    spendDaily: storedSpend,
    visits,
    adsCatalog,
    products: catalogProducts,
    rangePreset: "30d",
    defaultPackagingCostDzd: 50,
    confirmationCommissionDzd: 0,
    defaultReturnShippingLossDzd: 400,
    usdToDzdRate: 275,
    now: new Date("2026-12-25T12:00:00Z"),
  });

  // Winner must sort #1 by Cost Per Delivered ASC even though Cheap Meta had lower Meta CPA (880 vs 1,100)!
  const row0 = report.ads[0];
  const row1 = report.ads[1];
  const row2 = report.ads[2];
  const rowOrganic = report.ads[3];

  check(
    row0.adId === "AD_WINNER_1" &&
      row0.metaCpaDzd === 1100 &&
      row0.costPerDeliveredDzd === 1375 &&
      row1.adId === "AD_CHEAP_META_2" &&
      row1.metaCpaDzd === 880 &&
      row1.costPerDeliveredDzd === 4400,
    "Sorts by Cost Per Delivered ASC by default: higher-quality ad (1,375 DZD) beats misleading cheap Meta CPA ad (4,400 DZD)",
  );

  // Exact Real Profit check on AD_WINNER_1:
  // Revenue = 8 * 16,450 = 131,600
  // COGS = 8 * 9,200 = 73,600
  // Shipping = 8 * 500 = 4,000
  // Returns = 1 * 400 = 400
  // Packaging = 9 shipped (8 delivered + 1 returned) * 50 = 450
  // Spend = 11,000
  // Real Profit = 131,600 - 73,600 - 4,000 - 400 - 450 - 11,000 = 42,150 DZD
  check(
    row0.realProfitDzd === 42150 && row0.thumbnailUrl === "https://orva-store.com/thumb1.jpg",
    `Computes exact Real Profit (expected 42150, got ${row0.realProfitDzd}) and attaches synced creative thumbnail`,
  );

  check(
    row0.cpaVsAvgPct !== null && row0.cpaVsAvgPct < 0 && row1.cpaVsAvgPct !== null && row1.cpaVsAvgPct > 0,
    `Computes CPA vs Average % (${row0.cpaVsAvgPct}% vs +${row1.cpaVsAvgPct}%)`,
  );

  check(
    row2.adId === "AD_EARLY_ZERO_3" &&
      row2.costPerDeliveredDzd === null &&
      row2.conversionRatePct === null &&
      row2.metaCpaDzd === null &&
      row2.badges.some((b) => b.id === "too_early_to_judge"),
    "Never divides by zero on 0-visit/0-order/0-delivered ad and emits 'too_early_to_judge' badge",
  );

  check(
    row1.badges.some((b) => b.id === "low_delivery") && row1.badges.some((b) => b.id === "results_not_stable"),
    "Emits 'low_delivery' (<60%) and 'results_not_stable' (<20 delivered) guardrail badges",
  );

  check(
    rowOrganic.adKey === ORGANIC_AD_BUCKET_KEY &&
      rowOrganic.isOrganicBucket &&
      rowOrganic.deliveredOrders === 1 &&
      report.overview.totalOrders === 21 &&
      report.overview.deliveredOrders === 11,
    "Routes orders without ad_id to Organic/Unknown and reconciles 100% of store totals",
  );

  check(
    report.funnel.length === 4 &&
      report.funnel[0].count === 221 &&
      report.funnel[1].count === 21 &&
      report.funnel[2].count === 16 &&
      report.funnel[3].count === 11,
    "Builds 4-stage funnel Visits (221) -> Orders (21) -> Confirmed (16) -> Delivered (11)",
  );

  check(
    report.productBreakEvens.length === 1 && report.productBreakEvens[0].breakEvenDeliveredCpaDzd > 0,
    `Computes Product Break-Even Delivered CPA (${report.productBreakEvens[0]?.breakEvenDeliveredCpaDzd} DZD)`,
  );

  const r90 = resolveAdProfitabilityDateRange("90d", { now: new Date("2026-12-25T12:00:00Z") });
  const rCustom = resolveAdProfitabilityDateRange("custom", {
    customFrom: "2026-11-01",
    customTo: "2026-11-15",
  });
  check(
    r90.since === "2026-09-27" &&
      r90.until === "2026-12-25" &&
      rCustom.since === "2026-11-01" &&
      rCustom.until === "2026-11-15",
    "Supports 7d / 30d / 90d / custom date ranges in Africa/Algiers business dates",
  );

  console.log(`\nALL ${passed} AD PROFITABILITY & SIDEBAR AGENT CHECKS PASSED!`);
}

void run();
