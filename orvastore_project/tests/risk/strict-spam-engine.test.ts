/**
 * Strict Anti-Spam Mode & Push Dialog baseUrl Removal Tests
 *
 * Run: npx tsx tests/risk/strict-spam-engine.test.ts
 */

import type { CheckoutWilayaRiskEvaluation } from "../../src/lib/analytics/wilaya-risk-guardrails";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import {
  evaluateOrderRiskForCheckout,
  hashClientIp,
  isGibberishOrPlaceholderName,
  isRepeatedDigitFakePhone,
} from "../../src/lib/risk/order-risk-engine";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type Row = Record<string, any>;

function createDb(initial: Partial<Record<string, Row[]>> = {}) {
  const tables: Record<string, Row[]> = {
    orders: initial.orders ? [...initial.orders] : [],
    customer_risk_profiles: initial.customer_risk_profiles ? [...initial.customer_risk_profiles] : [],
  };

  function makeBuilder(tableName: string) {
    const table = (tables[tableName] ??= []);
    const filters: Array<(row: Row) => boolean> = [];
    let maxRows: number | null = null;

    const execute = () => {
      let rows = table.filter((row) => filters.every((fn) => fn(row)));
      if (maxRows !== null) rows = rows.slice(0, maxRows);
      return { data: rows, error: null };
    };

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? "") >= String(val));
        return builder;
      },
      limit: (n: number) => {
        maxRows = n;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: res.data[0] ?? null, error: null };
      },
      then: (onfulfilled?: any, onrejected?: any) => Promise.resolve(execute()).then(onfulfilled, onrejected),
    };

    return builder;
  }

  return {
    tables,
    client: {
      from: (tableName: string) => makeBuilder(tableName),
    } as any,
  };
}

const GOOD_WILAYA: CheckoutWilayaRiskEvaluation = {
  wilayaCode: 16,
  wilayaName: "الجزائر",
  warningTriggered: false,
  deliveryRatePct: 90,
  outcomesCount: 50,
  returnedOrders: 5,
  riskScore: 0,
  riskLevel: "LOW",
  riskDecision: "ALLOW",
  riskReasons: [],
  recommendedActionAr: "تأكيد قياسي",
  telegramWarningLine: null,
};

const LOW_WILAYA: CheckoutWilayaRiskEvaluation = {
  wilayaCode: 58,
  wilayaName: "المنيعة",
  warningTriggered: true,
  deliveryRatePct: 54,
  outcomesCount: 20,
  returnedOrders: 9,
  riskScore: 0,
  riskLevel: "LOW",
  riskDecision: "REVIEW",
  riskReasons: ["ولاية منخفضة التسليم (58): نسبة التسليم 54%"],
  recommendedActionAr: "تأكيد هاتفي صارم",
  telegramWarningLine: "⚠️ نسبة التسليم في الولاية: <b>54%</b>",
};

const NOW = new Date("2026-12-21T16:00:00.000Z");
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60 * 1000).toISOString();
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000).toISOString();

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}. ${name}`);
}

async function run() {
  console.log("── Strict Anti-Spam Engine & Push baseUrl Fix Suite ──\n");
  process.env.ORVA_DEMO_MODE = "false";
  process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE = "false";
  process.env.ADMIN_JWT_SECRET = "strict_spam_test_secret_32_characters_ok";

  await test("Client push callers omit baseUrl while delivery route preserves SSRF guard", () => {
    const root = path.resolve(__dirname, "..", "..");
    const dialogSrc = fs.readFileSync(
      path.join(root, "src/app/(main)/dashboard/ecommerce/_components/order-push-dialog.tsx"),
      "utf8",
    );
    const recentSrc = fs.readFileSync(
      path.join(root, "src/app/(main)/dashboard/ecommerce/_components/recent-orders.tsx"),
      "utf8",
    );
    const deliveryRouteSrc = fs.readFileSync(path.join(root, "src/app/api/delivery/route.ts"), "utf8");

    assert.ok(
      !/baseUrl\s*:\s*selectedCourier\.baseUrl/.test(dialogSrc),
      "order-push-dialog.tsx must not pass baseUrl to pushOrder()",
    );
    assert.ok(
      !/baseUrl\s*:\s*activeCourier\.baseUrl/.test(recentSrc),
      "recent-orders.tsx must not pass baseUrl to pushOrder()",
    );
    assert.ok(
      deliveryRouteSrc.includes("if (body.baseUrl !== undefined)"),
      "delivery/route.ts must keep the SSRF guard rejecting client-supplied baseUrl",
    );
  });

  await test("isGibberishOrPlaceholderName catches strict fake names and keeps real Arabic/Latin names", () => {
    for (const fake of [
      "aa",
      "a",
      "123",
      "!!!",
      "تجريب",
      "تجربة",
      "تيست",
      "وهمي",
      "بلا",
      "xxx",
      "أأأأ",
      "ahmed123",
      "azd",
      "sdf",
      "bot",
      "spam user",
    ]) {
      assert.equal(isGibberishOrPlaceholderName(fake), true, `Expected fake name rejected: "${fake}"`);
    }
    for (const real of ["بلال بن علي", "رياض منصوري", "عبد الله محمد", "حمزة دياب", "Haddad khaoula", "Amin Benali"]) {
      assert.equal(isGibberishOrPlaceholderName(real), false, `Expected real name allowed: "${real}"`);
    }
  });

  await test("isRepeatedDigitFakePhone catches repeated, sequential, and alternating fake numbers", () => {
    for (const fake of [
      "0555555555",
      "0666666666",
      "0551234567",
      "0669876543",
      "0550123456",
      "0550505050",
      "0551112223",
    ]) {
      assert.equal(isRepeatedDigitFakePhone(fake), true, `Expected fake phone rejected: ${fake}`);
    }
    for (const real of ["0662147852", "0552847193", "0770394815", "0663210215", "0560455185"]) {
      assert.equal(isRepeatedDigitFakePhone(real), false, `Expected real phone allowed: ${real}`);
    }
  });

  await test("Clean legitimate order passes with ALLOW (isSpam: false)", async () => {
    __testSetDatabaseClient(createDb().client);
    const res = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      clientIp: "105.100.20.11",
      behavioralSignals: {
        deviceId: "dev_legit_1",
        formFillDurationMs: 14_000,
        keystrokeCount: 22,
        namePasted: false,
        phonePasted: false,
        phoneChangeCount: 0,
      },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(res.isSpam, false);
    assert.equal(res.decision, "ALLOW");
    assert.equal(res.score, 0);
  });

  await test("Standalone low-delivery wilaya stays in Orders Management with wilayaWarning=true", async () => {
    __testSetDatabaseClient(createDb().client);
    const res = await evaluateOrderRiskForCheckout({
      customerName: "كريم بن يوسف",
      customerPhone: "0662147852",
      wilayaCode: 58,
      packId: "PACK2",
      clientIp: "105.100.20.12",
      behavioralSignals: {
        deviceId: "dev_legit_wilaya",
        formFillDurationMs: 12_000,
        keystrokeCount: 18,
      },
      wilayaRisk: LOW_WILAYA,
      now: NOW,
    });
    assert.equal(res.isSpam, false);
    assert.equal(res.decision, "ALLOW");
    assert.equal(res.wilayaWarning, true);
  });

  await test("Single non-completed order on same phone within 1h triggers SPAM (+50)", async () => {
    __testSetDatabaseClient(
      createDb({
        orders: [{ order_id: "ORD-1", customer_phone: "0552847193", status: "PENDING", created_at: minsAgo(25) }],
      }).client,
    );
    const res = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      clientIp: "105.100.20.13",
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(res.isSpam, true);
    assert.equal(res.level, "HIGH");
    assert.ok(res.score >= 50);
  });

  await test("Two non-completed orders on same phone within 24h (outside 1h) trigger SPAM (+55)", async () => {
    __testSetDatabaseClient(
      createDb({
        orders: [
          { order_id: "ORD-A", customer_phone: "0552847193", status: "PENDING", created_at: hoursAgo(4) },
          { order_id: "ORD-B", customer_phone: "0552847193", status: "CANCELLED", created_at: hoursAgo(9) },
        ],
      }).client,
    );
    const res = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      clientIp: "105.100.20.14",
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(res.isSpam, true);
    assert.ok(res.score >= 55);
  });

  await test("Device velocity: 2 orders in 1h -> SPAM (+60); 2 distinct phones in 1h -> SPAM (+55); 3 orders in 24h -> SPAM (+45)", async () => {
    __testSetDatabaseClient(
      createDb({
        orders: [
          {
            order_id: "D1",
            device_id: "dev_fast",
            customer_phone: "0770394815",
            status: "PENDING",
            created_at: minsAgo(15),
          },
          {
            order_id: "D2",
            device_id: "dev_fast",
            customer_phone: "0663210215",
            status: "PENDING",
            created_at: minsAgo(40),
          },
        ],
      }).client,
    );
    const burst = await evaluateOrderRiskForCheckout({
      customerName: "سمير لعماري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { deviceId: "dev_fast", formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(burst.isSpam, true);
    assert.ok(burst.score >= 60);

    __testSetDatabaseClient(
      createDb({
        orders: [
          {
            order_id: "D3",
            device_id: "dev_multi",
            customer_phone: "0770394815",
            status: "PENDING",
            created_at: minsAgo(20),
          },
        ],
      }).client,
    );
    const multiPhone = await evaluateOrderRiskForCheckout({
      customerName: "سمير لعماري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { deviceId: "dev_multi", formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(multiPhone.isSpam, true);
    assert.ok(multiPhone.score >= 55);

    __testSetDatabaseClient(
      createDb({
        orders: [
          {
            order_id: "D4",
            device_id: "dev_24h",
            customer_phone: "0770394815",
            status: "DELIVERED",
            created_at: hoursAgo(3),
          },
          {
            order_id: "D5",
            device_id: "dev_24h",
            customer_phone: "0663210215",
            status: "DELIVERED",
            created_at: hoursAgo(8),
          },
          {
            order_id: "D6",
            device_id: "dev_24h",
            customer_phone: "0662147852",
            status: "DELIVERED",
            created_at: hoursAgo(12),
          },
        ],
      }).client,
    );
    const dayBurst = await evaluateOrderRiskForCheckout({
      customerName: "سمير لعماري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { deviceId: "dev_24h", formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    // 45 points flags MEDIUM for visual review without silently hiding a repeat buyer.
    assert.equal(dayBurst.isSpam, false);
    assert.equal(dayBurst.level, "MEDIUM");
    assert.ok(dayBurst.score >= 45);
  });

  await test("IP velocity: 2 orders in 1h -> SPAM (+50); 4 orders in 24h -> MEDIUM (+45)", async () => {
    const ip = "41.102.55.9";
    const ipHash = hashClientIp(ip);
    __testSetDatabaseClient(
      createDb({
        orders: [
          { order_id: "I1", client_ip_hash: ipHash, status: "PENDING", created_at: minsAgo(10) },
          { order_id: "I2", client_ip_hash: ipHash, status: "PENDING", created_at: minsAgo(35) },
        ],
      }).client,
    );
    const ip1h = await evaluateOrderRiskForCheckout({
      customerName: "نذير بوزيد",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      clientIp: ip,
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(ip1h.isSpam, true);
    assert.ok(ip1h.score >= 50);

    __testSetDatabaseClient(
      createDb({
        orders: [
          { order_id: "I3", client_ip_hash: ipHash, status: "PENDING", created_at: hoursAgo(3) },
          { order_id: "I4", client_ip_hash: ipHash, status: "PENDING", created_at: hoursAgo(6) },
          { order_id: "I5", client_ip_hash: ipHash, status: "PENDING", created_at: hoursAgo(10) },
          { order_id: "I6", client_ip_hash: ipHash, status: "PENDING", created_at: hoursAgo(14) },
        ],
      }).client,
    );
    const ip24h = await evaluateOrderRiskForCheckout({
      customerName: "نذير بوزيد",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      clientIp: ip,
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(ip24h.isSpam, false);
    assert.equal(ip24h.level, "MEDIUM");
    assert.ok(ip24h.score >= 45);
  });

  await test("Behavioral signals: <4s fast fill and dual paste w/ 0 keys trigger SPAM; phone swaps alone never quarantine", async () => {
    __testSetDatabaseClient(createDb().client);

    const fastFill = await evaluateOrderRiskForCheckout({
      customerName: "طارق حداد",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 3_500, keystrokeCount: 2 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(fastFill.isSpam, true);
    assert.ok(fastFill.score >= 55);

    const dualPaste = await evaluateOrderRiskForCheckout({
      customerName: "طارق حداد",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 9_000, namePasted: true, phonePasted: true, keystrokeCount: 0 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(dualPaste.isSpam, true);
    assert.ok(dualPaste.score >= 40);

    const phoneSwap = await evaluateOrderRiskForCheckout({
      customerName: "طارق حداد",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 12_000, keystrokeCount: 15, phoneChangeCount: 2 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(phoneSwap.isSpam, false);
    assert.equal(phoneSwap.level, "LOW");
    assert.equal(phoneSwap.score, 0);

    const threeSwaps = await evaluateOrderRiskForCheckout({
      customerName: "طارق حداد",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 12_000, keystrokeCount: 15, phoneChangeCount: 3 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(threeSwaps.isSpam, false);
    assert.equal(threeSwaps.score, 20);
  });

  await test("Single prior return (+25) stays ALLOW (never silently hides real buyers)", async () => {
    __testSetDatabaseClient(
      createDb({
        customer_risk_profiles: [
          {
            id: crypto.randomUUID(),
            phone_normalized: "0552847193",
            trust_status: "NEUTRAL",
            delivered_count: 0,
            returned_count: 1,
          },
        ],
      }).client,
    );
    const res = await evaluateOrderRiskForCheckout({
      customerName: "بلال بن علي",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(res.isSpam, false);
    assert.equal(res.level, "LOW");
    assert.equal(res.score, 25);
  });

  await test("Reduced trustBonus (15) reduces score for TRUSTED_BUYER while keeping risk reasons visible", async () => {
    __testSetDatabaseClient(
      createDb({
        customer_risk_profiles: [
          {
            id: crypto.randomUUID(),
            phone_normalized: "0552847193",
            trust_status: "TRUSTED_BUYER",
            delivered_count: 2,
            returned_count: 0,
          },
        ],
        orders: [{ order_id: "T1", customer_phone: "0552847193", status: "PENDING", created_at: minsAgo(12) }],
      }).client,
    );

    const trustedVelocity = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(trustedVelocity.isSpam, false);
    assert.equal(trustedVelocity.score, 35); // 50 - 15
    assert.equal(trustedVelocity.level, "MEDIUM");

    __testSetDatabaseClient(
      createDb({
        customer_risk_profiles: [
          {
            id: crypto.randomUUID(),
            phone_normalized: "0551234567",
            trust_status: "TRUSTED_BUYER",
            delivered_count: 2,
            returned_count: 0,
          },
        ],
      }).client,
    );
    const trustedFakePhone = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: "0551234567",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(trustedFakePhone.isSpam, false);
    assert.equal(trustedFakePhone.score, 35); // 50 - 15
    assert.equal(trustedFakePhone.level, "MEDIUM");

    __testSetDatabaseClient(
      createDb({
        customer_risk_profiles: [
          {
            id: crypto.randomUUID(),
            phone_normalized: "0552847193",
            trust_status: "TRUSTED_BUYER",
            delivered_count: 2,
            returned_count: 0,
          },
        ],
      }).client,
    );
    const trustedFakeName = await evaluateOrderRiskForCheckout({
      customerName: "تجريب",
      customerPhone: "0552847193",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 12_000, keystrokeCount: 18 },
      wilayaRisk: GOOD_WILAYA,
      now: NOW,
    });
    assert.equal(trustedFakeName.isSpam, false);
    assert.equal(trustedFakeName.score, 35); // 50 - 15
    assert.equal(trustedFakeName.level, "MEDIUM");
  });

  __testResetDatabaseInstance();
  console.log(`\nALL ${passed} STRICT ANTI-SPAM & PUSH BASEURL TESTS PASSED.`);
}

run().catch((err) => {
  console.error("\n[FAILED]", err);
  process.exit(1);
});
