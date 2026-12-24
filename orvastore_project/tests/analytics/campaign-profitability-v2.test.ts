/**
 * TDD Suite for Stage 2B: Meta Ads + COD Profitability v2 Engine & Settings
 * Run: npx tsx tests/analytics/campaign-profitability-v2.test.ts
 */

import {
  computeCampaignProfitability,
  convertAdSpendToDzd,
  filterOrdersByProfitabilityTimeRange,
} from "../../src/lib/analytics/campaign-profitability";
import {
  DEFAULT_PROFITABILITY_SETTINGS,
  sanitizeProfitabilitySettings,
} from "../../src/lib/analytics/profitability-config";
import type { OrvaOrder } from "../../src/lib/orva-api";
import type { Product } from "../../src/lib/repository/product-types";
import { sanitizeSettingsForClient } from "../../src/lib/settings/settings-store";
import assert from "node:assert/strict";

function makeOrder(overrides: Partial<OrvaOrder> & { id: string }): OrvaOrder {
  return {
    createdAt: "2026-12-22T12:00:00.000Z",
    customer: "أحمد بن علي",
    phone: "0555123456",
    productName: "باك كومبريسار و المفاتيح 4 في 1",
    status: "pending",
    wilaya: "16 - Alger",
    commune: "Bab Ezzouar",
    deliveryType: "DOMICILE",
    priceDzd: 4950,
    shippingDzd: 500,
    grandTotalDzd: 5450,
    quantity: 1,
    inRedex: false,
    redexTrackingCode: null,
    remarks: [],
    raw: {},
    ...overrides,
  } as OrvaOrder;
}

function makeProduct(overrides: Partial<Product> & { id: string; slug: string }): Product {
  return {
    sku: overrides.slug.toUpperCase(),
    title: overrides.slug,
    subtitle: "",
    description: "",
    sellingPrice: 4950,
    purchaseCost: 2400,
    marketingCostPerOrder: 0,
    stockQuantity: 10,
    lowStockThreshold: 2,
    images: ["/img.jpg"],
    status: "active",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}. ${name}`);
}

console.log("── Stage 2B Profitability v2 TDD Suite ──\n");

test("filterOrdersByProfitabilityTimeRange aligns today/yesterday/last_7d/this_month to Africa/Algiers", () => {
  const now = new Date("2026-12-23T15:00:00.000Z"); // 16:00 Algiers (UTC+1)
  const orders = [
    makeOrder({ id: "O-TODAY-EDGE", createdAt: "2026-12-22T23:30:00.000Z" }), // 2026-12-23 00:30 Algiers
    makeOrder({ id: "O-YEST", createdAt: "2026-12-22T10:00:00.000Z" }), // 2026-12-22 11:00 Algiers
    makeOrder({ id: "O-6D", createdAt: "2026-12-17T08:00:00.000Z" }), // within last_7d (17..23)
    makeOrder({ id: "O-OLD-MONTH", createdAt: "2026-12-01T10:00:00.000Z" }), // within this_month, outside last_7d
    makeOrder({ id: "O-PREV-MONTH", createdAt: "2026-11-28T10:00:00.000Z" }), // outside this_month
  ];

  assert.deepEqual(
    filterOrdersByProfitabilityTimeRange(orders, "today", now).map((o) => o.id),
    ["O-TODAY-EDGE"],
  );
  assert.deepEqual(
    filterOrdersByProfitabilityTimeRange(orders, "yesterday", now).map((o) => o.id),
    ["O-YEST"],
  );
  assert.deepEqual(
    filterOrdersByProfitabilityTimeRange(orders, "last_7d", now).map((o) => o.id),
    ["O-TODAY-EDGE", "O-YEST", "O-6D"],
  );
  assert.deepEqual(
    filterOrdersByProfitabilityTimeRange(orders, "this_month", now).map((o) => o.id),
    ["O-TODAY-EDGE", "O-YEST", "O-6D", "O-OLD-MONTH"],
  );
  assert.equal(filterOrdersByProfitabilityTimeRange(orders, "all", now).length, 5);
});

test("convertAdSpendToDzd converts EUR, USD, and DZD accurately without silent fallbacks", () => {
  const rates = { eurToDzdRate: 265, usdToDzdRate: 280 };
  assert.equal(convertAdSpendToDzd(10, "EUR", rates), 2650);
  assert.equal(convertAdSpendToDzd(10, "USD", rates), 2800);
  assert.equal(convertAdSpendToDzd(1500.4, "DZD", rates), 1500);
});

test("Unlinked campaign with no live spend or manual override reports 0 adSpendDzd (never silent 850)", () => {
  const prod = makeProduct({
    id: "p1",
    slug: "pack1",
    title: "باك كومبريسار و المفاتيح 4 في 1",
    purchaseCost: 2400,
    marketingCostPerOrder: 0,
  });
  const orders = [
    makeOrder({
      id: "ORD-1",
      status: "delivered",
      fbCampaignId: "CAMP_NO_SPEND",
      utmCampaign: "Organic / Unlinked",
      grandTotalDzd: 5450,
    }),
  ];

  const rows = computeCampaignProfitability(orders, {}, {}, [prod], {});
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.adSpendDzd, 0);
  assert.equal(rows[0]?.adSpendSource, "unlinked");
});

test("COGS multiplies by order.quantity, includes packaging + confirmation commission, and flags purchaseCost=0", () => {
  const pricedProd = makeProduct({
    id: "p1",
    slug: "pack2",
    title: "باك الفيسوز كراون CROWN 20V",
    sellingPrice: 6600,
    purchaseCost: 3500,
  });
  const zeroCostProd = makeProduct({
    id: "p2",
    slug: "custom_speaker",
    title: "سماعة بلوتوث مخصصة",
    sellingPrice: 5600,
    purchaseCost: 0,
  });

  const orders = [
    makeOrder({
      id: "ORD-Q2",
      productName: "باك الفيسوز كراون CROWN 20V",
      status: "delivered",
      quantity: 2,
      priceDzd: 13200,
      grandTotalDzd: 13200,
      fbCampaignId: "CAMP_A",
      utmCampaign: "Camp A",
      attributionSource: "facebook_ads",
    }),
    makeOrder({
      id: "ORD-RET",
      productName: "باك الفيسوز كراون CROWN 20V",
      status: "returned",
      quantity: 1,
      wilaya: "31 - Oran",
      fbCampaignId: "CAMP_A",
      utmCampaign: "Camp A",
      attributionSource: "facebook_ads",
    }),
    makeOrder({
      id: "ORD-PEND",
      productName: "سماعة بلوتوث مخصصة",
      status: "pending",
      quantity: 1,
      fbCampaignId: "CAMP_A",
      utmCampaign: "Camp A",
      attributionSource: "facebook_ads",
    }),
    makeOrder({
      id: "ORD-CONF",
      productName: "سماعة بلوتوث مخصصة",
      status: "confirmed",
      quantity: 1,
      priceDzd: 5600,
      grandTotalDzd: 6100,
      fbCampaignId: "CAMP_A",
      utmCampaign: "Camp A",
      attributionSource: "facebook_ads",
    }),
  ];

  const rows = computeCampaignProfitability(
    orders,
    { CAMP_A: { adSpendDzd: 2000 } },
    {},
    [pricedProd, zeroCostProd],
    { 31: 350 },
    {
      packagingCostDzd: 100,
      confirmationCommissionDzd: 50,
    },
  );

  const row = rows[0];
  assert.ok(row);
  // Confirmed includes delivered + returned + confirmed = 3 out of 4 (pending excluded)
  assert.equal(row.confirmedOrders, 3);
  assert.equal(row.confirmationRatePct, 75);
  // Realized COGS = 2 * 3500 = 7000
  assert.equal(row.totalCogsDzd, 7000);
  // Dispatched for packaging = delivered(1) + returned(1) = 2 * 100 = 200
  assert.equal(row.totalPackagingCostDzd, 200);
  // Confirmation commission = 3 * 50 = 150
  assert.equal(row.totalConfirmationCostDzd, 150);
  // Return loss = 350
  assert.equal(row.totalReturnLossDzd, 350);
  // Realized net profit = 13200 - 7000 - 200 - 150 - 350 - 2000 = 3500
  assert.equal(row.realizedNetProfitDzd, 3500);
  assert.equal(row.netProfitDzd, 3500);
  // In-flight = 1 confirmed order, missing COGS = 2 orders matched to zero-cost product (purchaseCost === 0)
  assert.equal(row.inFlightOrders, 1);
  assert.ok(row.projectedNetProfitDzd !== row.realizedNetProfitDzd);
  assert.equal(row.missingCogsCount, 2);
});

test("computeCampaignProfitability groups by adset and ad when groupLevel is set", () => {
  const prod = makeProduct({
    id: "p1",
    slug: "pack3",
    title: "باك سودير كراون MMA-200 MINI",
    sellingPrice: 5600,
    purchaseCost: 2800,
  });

  const orders = [
    makeOrder({
      id: "ORD-AD1",
      productName: "باك سودير كراون MMA-200 MINI",
      status: "delivered",
      grandTotalDzd: 5600,
      fbCampaignId: "CAMP_MAIN",
      fbAdsetId: "ADSET_STATIC",
      fbAdId: "AD_01",
      utmCampaign: "ORVA Campaign",
      attributionSource: "facebook_ads",
    }),
    makeOrder({
      id: "ORD-AD2",
      productName: "باك سودير كراون MMA-200 MINI",
      status: "delivered",
      grandTotalDzd: 5600,
      fbCampaignId: "CAMP_MAIN",
      fbAdsetId: "ADSET_REELS",
      fbAdId: "AD_02",
      utmCampaign: "ORVA Campaign",
      attributionSource: "facebook_ads",
    }),
  ];

  const adsetRows = computeCampaignProfitability(
    orders,
    {},
    {},
    [prod],
    {},
    {
      groupLevel: "adset",
      liveMetaSpendByKey: {
        ADSET_STATIC: 1325,
        ADSET_REELS: 2650,
      },
    },
  );
  assert.equal(adsetRows.length, 2);
  assert.equal(adsetRows.find((r) => r.fbAdsetId === "ADSET_STATIC")?.adSpendDzd, 1325);
  assert.equal(adsetRows.find((r) => r.fbAdsetId === "ADSET_REELS")?.adSpendDzd, 2650);

  const adRows = computeCampaignProfitability(
    orders,
    {},
    {},
    [prod],
    {},
    {
      groupLevel: "ad",
    },
  );
  assert.equal(adRows.length, 2);
  assert.ok(adRows.some((r) => r.fbAdId === "AD_01"));
  assert.ok(adRows.some((r) => r.fbAdId === "AD_02"));
});

test("sanitizeProfitabilitySettings clamps invalid values and preserves campaigns map in site_settings client record", () => {
  const clean = sanitizeProfitabilitySettings({
    eurToDzdRate: 262.5,
    usdToDzdRate: 280,
    defaultUnitCogsDzd: -50,
    defaultPackagingCostDzd: 120,
    confirmationCommissionDzd: 80,
    defaultReturnShippingLossDzd: 250,
    campaigns: {
      "120252347623510036": { adSpendDzd: 4500, unitCogsDzd: 3100 },
      badKey: { adSpendDzd: -10 },
    },
  });

  assert.equal(clean.eurToDzdRate, 262.5);
  assert.equal(clean.usdToDzdRate, 280);
  assert.equal(clean.defaultUnitCogsDzd, 0);
  assert.equal(clean.defaultPackagingCostDzd, 120);
  assert.equal(clean.confirmationCommissionDzd, 80);
  assert.equal(clean.campaigns["120252347623510036"]?.adSpendDzd, 4500);
  assert.equal(clean.campaigns.badKey?.adSpendDzd, 0);
  assert.ok(DEFAULT_PROFITABILITY_SETTINGS.eurToDzdRate > 0);
  assert.equal(typeof sanitizeSettingsForClient, "function");
});

console.log(`\nALL ${passed} PROFITABILITY V2 TESTS PASSED`);
