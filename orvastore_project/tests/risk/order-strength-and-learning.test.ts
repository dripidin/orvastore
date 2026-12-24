/**
 * TDD Suite for Track 1:
 * 1. 4-Bar Order Strength Assessment (`computeOrderStrength`) — no returned order ever falsely shows 3-4 bars.
 * 2. Order Lifecycle Risk Learning (`DELIVERED`, `RETURNED`, `CANCELLED`) updates `customer_risk_profiles`,
 *    `orders.risk_score`, and writes `risk_events`.
 * 3. Admin AI Context (`NormalizedAiOrder`, `orderStrengthSummary`, `searchOrdersByQuery` strength filters).
 * 4. UI (`OrderStrengthBars`, `columns.tsx`, `recent-orders.tsx`) renders 4 bars instead of `✓ 0`.
 *
 * Run: npx tsx tests/risk/order-strength-and-learning.test.ts
 */

import { type NormalizedAiOrder, searchOrdersByQuery, summarizeOrderStrength } from "../../src/lib/ai/store-ai-context";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { notifyOrderLifecycleStatusChange } from "../../src/lib/integrations/order-lifecycle-signals";
import { computeOrderStrength, matchesOrderStrengthFilter } from "../../src/lib/risk/order-strength";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}. ${name}`);
}

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

async function run() {
  console.log("── Track 1: 4-Bar Order Strength, Risk Learning & AI Filter Suite ──\n");

  await test("Returned order with historical riskScore=0 never shows 3 or 4 bars (1st return -> 2 bars, 2+ -> 1 bar)", () => {
    const firstReturn = computeOrderStrength({
      status: "returned",
      riskScore: 0,
      customerReturnedCount: 1,
      customerDeliveredCount: 0,
    });
    assert.equal(firstReturn.bars, 2);
    assert.equal(firstReturn.tone, "amber");
    assert.ok(firstReturn.effectiveRiskScore >= 40);

    const repeatReturn = computeOrderStrength({
      status: "returned",
      riskScore: 0,
      customerReturnedCount: 2,
      customerDeliveredCount: 0,
    });
    assert.equal(repeatReturn.bars, 1);
    assert.equal(repeatReturn.tone, "rose");
    assert.ok(repeatReturn.effectiveRiskScore >= 65);
  });

  await test("Cancelled order without delivery history shows 2 bars (cautious)", () => {
    const res = computeOrderStrength({
      status: "cancelled",
      riskScore: 0,
      customerDeliveredCount: 0,
      customerReturnedCount: 0,
    });
    assert.equal(res.bars, 2);
    assert.equal(res.tone, "amber");
    assert.ok(res.effectiveRiskScore >= 25);
  });

  await test("Clean new order -> 3 bars (sky); trusted/delivered order -> 4 bars (emerald); spam/blocked -> 1 bar (rose)", () => {
    const newClean = computeOrderStrength({
      status: "pending",
      riskScore: 0,
      wilayaWarning: false,
      customerDeliveredCount: 0,
      customerReturnedCount: 0,
    });
    assert.equal(newClean.bars, 3);
    assert.equal(newClean.tone, "sky");

    const trusted = computeOrderStrength({
      status: "pending",
      riskScore: 0,
      customerTrustStatus: "TRUSTED_BUYER",
      customerDeliveredCount: 2,
      customerReturnedCount: 0,
    });
    assert.equal(trusted.bars, 4);
    assert.equal(trusted.tone, "emerald");

    const deliveredOrder = computeOrderStrength({
      status: "delivered",
      riskScore: 0,
    });
    assert.equal(deliveredOrder.bars, 4);
    assert.equal(deliveredOrder.tone, "emerald");

    const blocked = computeOrderStrength({
      status: "pending",
      riskScore: 70,
      riskDecision: "BLOCK",
      isSpam: true,
    });
    assert.equal(blocked.bars, 1);
    assert.equal(blocked.tone, "rose");
  });

  await test("RETURNED & CANCELLED lifecycle transitions update customer_risk_profiles, bump orders.risk_score, and insert risk_events", async () => {
    const orderUpdates: Array<{ table: string; patch: Record<string, unknown>; eqCol: string; eqVal: unknown }> = [];
    const riskProfileWrites: Array<{ op: "insert" | "update"; payload: Record<string, unknown> }> = [];
    const riskEventsInserted: Array<Record<string, unknown>> = [];

    const mockOrder = {
      id: "11111111-1111-4111-8111-111111111111",
      order_id: "ORV-RET-100",
      customer_phone: "0551998877",
      status: "SHIPPED",
      risk_score: 0,
      risk_reasons: [],
      metadata: {},
    };
    const mockProfiles: Array<Record<string, unknown>> = [];

    const makeBuilder = (table: string) => {
      const filters: Array<[string, unknown]> = [];
      const b: any = {
        select: () => b,
        eq: (col: string, val: unknown) => {
          filters.push([col, val]);
          return b;
        },
        or: () => b,
        limit: () => b,
        maybeSingle: async () => {
          if (table === "orders") return { data: mockOrder, error: null };
          if (table === "customer_risk_profiles") {
            const phone = filters.find(([c]) => c === "phone_normalized")?.[1];
            const found = mockProfiles.find((p) => p.phone_normalized === phone) ?? null;
            return { data: found, error: null };
          }
          return { data: null, error: null };
        },
        insert: async (payload: Record<string, unknown>) => {
          if (table === "customer_risk_profiles") {
            mockProfiles.push(payload);
            riskProfileWrites.push({ op: "insert", payload });
          } else if (table === "risk_events") {
            riskEventsInserted.push(payload);
          }
          return { data: payload, error: null };
        },
        update: (patch: Record<string, unknown>) => ({
          eq: async (eqCol: string, eqVal: unknown) => {
            if (table === "customer_risk_profiles") {
              const target = mockProfiles.find((p) => p[eqCol] === eqVal);
              if (target) Object.assign(target, patch);
              riskProfileWrites.push({ op: "update", payload: patch });
            } else {
              orderUpdates.push({ table, patch, eqCol, eqVal });
            }
            return { data: null, error: null };
          },
        }),
      };
      return b;
    };

    __testSetDatabaseClient({ from: (t: string) => makeBuilder(t) } as any);
    try {
      await notifyOrderLifecycleStatusChange({
        orderId: "ORV-RET-100",
        previousStatus: "SHIPPED",
        nextStatus: "RETURNED",
        statusSource: "courier_api",
        orderSnapshot: mockOrder,
      });

      assert.equal(mockProfiles[0]?.returned_count, 1);
      const ordPatch = orderUpdates.find((u) => u.table === "orders");
      assert.ok(ordPatch, "Expected RETURNED transition to update orders.risk_score");
      assert.ok(Number(ordPatch.patch.risk_score ?? 0) >= 40);
      assert.ok(
        riskEventsInserted.some((ev) => ev.event_type === "ORDER_RETURNED" && ev.order_id === "ORV-RET-100"),
        "Expected ORDER_RETURNED row in risk_events",
      );

      await notifyOrderLifecycleStatusChange({
        orderId: "ORV-RET-100",
        previousStatus: "PENDING",
        nextStatus: "CANCELLED",
        statusSource: "admin",
        orderSnapshot: { ...mockOrder, status: "PENDING" },
      });

      assert.equal(mockProfiles[0]?.cancelled_count, 1);
      assert.ok(
        riskEventsInserted.some((ev) => ev.event_type === "ORDER_CANCELLED" && ev.order_id === "ORV-RET-100"),
        "Expected ORDER_CANCELLED row in risk_events",
      );
    } finally {
      __testResetDatabaseInstance();
    }
  });

  await test("AI context exposes strengthBars/trust history and filters weak vs strong orders on demand", () => {
    const sampleOrders = [
      {
        id: "ORD-STRONG",
        customer: "كريم موثوق",
        phone: "0550112233",
        wilaya: "25 - Constantine",
        commune: "الخروب",
        deliveryType: "DOMICILE",
        productName: "Pack 1",
        totalDzd: 5450,
        status: "pending",
        redexTrackingId: "",
        campaign: "Camp A",
        source: "facebook_ads",
        createdAt: "2026-12-23T10:00:00Z",
        riskScore: 0,
        riskLevel: "LOW",
        riskDecision: "ALLOW",
        strengthBars: 4,
        strengthLabelAr: "ممتازة / موثوق",
        customerDeliveredCount: 2,
        customerReturnedCount: 0,
        customerTrustStatus: "TRUSTED_BUYER",
      },
      {
        id: "ORD-WEAK",
        customer: "حساب مشبوه",
        phone: "0770998877",
        wilaya: "16 - Alger",
        commune: "الجزائر",
        deliveryType: "DOMICILE",
        productName: "Pack 1",
        totalDzd: 5450,
        status: "returned",
        redexTrackingId: "",
        campaign: "Camp A",
        source: "facebook_ads",
        createdAt: "2026-12-23T11:00:00Z",
        riskScore: 45,
        riskLevel: "MEDIUM",
        riskDecision: "REVIEW",
        strengthBars: 1,
        strengthLabelAr: "ضعيفة / مرتجع متكرر",
        customerDeliveredCount: 0,
        customerReturnedCount: 2,
        customerTrustStatus: "WATCHLIST",
      },
    ] as NormalizedAiOrder[];

    const summary = summarizeOrderStrength(sampleOrders);
    assert.equal(summary.bars4, 1);
    assert.equal(summary.bars1, 1);

    const weakOnly = searchOrdersByQuery(sampleOrders, "اعطيني الطلبيات الضعيفة 1 بار");
    assert.deepEqual(
      weakOnly.map((o) => o.id),
      ["ORD-WEAK"],
    );

    const strongOnly = searchOrdersByQuery(sampleOrders, "الطلبيات القوية الموثوقة 4 بار");
    assert.deepEqual(
      strongOnly.map((o) => o.id),
      ["ORD-STRONG"],
    );
  });

  await test("Dashboard Orders table renders OrderStrengthBars component & filter helper works", () => {
    const compSrc = readRepoFile("src/components/risk/order-strength-bars.tsx");
    assert.match(compSrc, /Tooltip/);
    assert.match(compSrc, /\[1,\s*2,\s*3,\s*4\]/);

    const colsSrc = readRepoFile("src/app/(main)/dashboard/ecommerce/_components/recent-orders-table/columns.tsx");
    assert.match(colsSrc, /OrderStrengthBars/);

    assert.equal(matchesOrderStrengthFilter({ strengthBars: 1 }, "WEAK"), true);
    assert.equal(matchesOrderStrengthFilter({ strengthBars: 3 }, "WEAK"), false);
    assert.equal(matchesOrderStrengthFilter({ strengthBars: 4 }, "4"), true);
  });

  console.log(`\nALL ${passed} TRACK 1 TESTS PASSED.`);
}

run().catch((err) => {
  console.error("\n[FAILED]", err);
  process.exit(1);
});
