/**
 * Regression tests for the Dec 2026 production blackout:
 * 1. Key-by-key typing of an Algerian 10-digit phone number must keep phoneChangeCount = 0.
 * 2. Small typo correction (1-2 digits) must keep phoneChangeCount = 0.
 * 3. Algiers (wilaya 16, low delivery rate) + normal typing stays ALLOW with wilayaWarning.
 * 4. Bots, fake names, fake phones, and blocked numbers remain quarantined.
 * 5. No-black-hole invariant: any row hidden from Orders Management appears in Spams.
 * 6. checkout.ts keeps is_spam in baseOrderRow and omits nonexistent product_id from order_items.
 *
 * Run: npx tsx tests/risk/checkout-phone-typing-and-spam-visibility.test.ts
 */

import { StorefrontBehaviorTracker } from "../../src/lib/analytics/behavioral-telemetry";
import type { CheckoutWilayaRiskEvaluation } from "../../src/lib/analytics/wilaya-risk-guardrails";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { evaluateOrderRiskForCheckout } from "../../src/lib/risk/order-risk-engine";
import { countActiveSpamRows, isOrderInSpamQueue } from "../../src/lib/risk/spam-queue-count";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const NOW = new Date("2026-12-23T10:00:00.000Z");

const ALGIERS_LOW_DELIVERY: CheckoutWilayaRiskEvaluation = {
  wilayaCode: 16,
  wilayaName: "الجزائر",
  warningTriggered: true,
  deliveryRatePct: 11,
  outcomesCount: 40,
  returnedOrders: 15,
  riskScore: 0,
  riskLevel: "LOW",
  riskDecision: "REVIEW",
  riskReasons: ["ولاية منخفضة التسليم (16): نسبة التسليم 11%"],
  recommendedActionAr: "تأكيد هاتفي صارم",
  telegramWarningLine: "⚠️ نسبة التسليم في الولاية: <b>11%</b>",
};

function createEmptyDb() {
  const builder: any = {
    select: () => builder,
    eq: () => builder,
    gte: () => builder,
    limit: () => builder,
    maybeSingle: async () => ({ data: null, error: null }),
    then: (onfulfilled?: any, onrejected?: any) =>
      Promise.resolve({ data: [], error: null }).then(onfulfilled, onrejected),
  };
  return { from: () => builder } as any;
}

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}. ${name}`);
}

async function run() {
  console.log("── Phone Typing, Anti-Spam Calibration & Zero-Black-Hole Suite ──\n");
  process.env.ADMIN_JWT_SECRET = "hotfix_test_secret_32_characters_ok";
  __testSetDatabaseClient(createEmptyDb());

  await test("Typing a 10-digit Algerian phone digit-by-digit keeps phoneChangeCount === 0 and ALLOW", async () => {
    const tracker = new StorefrontBehaviorTracker(1000);
    const full = "0552847193";
    for (let i = 1; i <= full.length; i += 1) {
      tracker.recordKeystroke(2000 + i * 250);
      tracker.recordPhoneValue(full.slice(0, i), 2000 + i * 250);
    }
    const signals = tracker.snapshot({ nowMs: 18_000 });
    assert.equal(signals.phoneChangeCount, 0);

    const res = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: full,
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: signals,
      wilayaRisk: ALGIERS_LOW_DELIVERY,
      now: NOW,
    });
    assert.equal(res.isSpam, false);
    assert.equal(res.decision, "ALLOW");
    assert.equal(res.score, 0);
    assert.equal(res.wilayaWarning, true);
  });

  await test("Fixing a 1-2 digit typo in phone number keeps phoneChangeCount === 0", () => {
    const tracker = new StorefrontBehaviorTracker(1000);
    tracker.recordPhoneValue("0552847199", 2000);
    tracker.recordPhoneValue("055284719", 2500);
    tracker.recordPhoneValue("0552847193", 3000);
    assert.equal(tracker.snapshot({ nowMs: 4000 }).phoneChangeCount, 0);
  });

  await test("Switching to 3 completely different phone numbers increments phoneChangeCount accurately", () => {
    const tracker = new StorefrontBehaviorTracker(1000);
    tracker.recordPhoneValue("0552847193", 2000);
    tracker.recordPhoneValue("0661239845", 4000);
    tracker.recordPhoneValue("0770948213", 6000);
    tracker.recordPhoneValue("0560118274", 8000);
    assert.equal(tracker.snapshot({ nowMs: 9000 }).phoneChangeCount, 3);
  });

  await test("3 full phone swaps + Algiers low delivery rate still stays ALLOW (score 20, no escalation)", async () => {
    const res = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: "0560118274",
      wilayaCode: 16,
      packId: "PACK1",
      behavioralSignals: {
        formFillDurationMs: 25_000,
        keystrokeCount: 30,
        phoneChangeCount: 3,
      },
      wilayaRisk: ALGIERS_LOW_DELIVERY,
      now: NOW,
    });
    assert.equal(res.isSpam, false);
    assert.equal(res.decision, "ALLOW");
    assert.equal(res.score, 20);
  });

  await test("Bots, placeholder names, and fake phones remain quarantined as SPAM", async () => {
    const bot = await evaluateOrderRiskForCheckout({
      customerName: "سمير لعماري",
      customerPhone: "0552847193",
      wilayaCode: 25,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 1200, keystrokeCount: 0 },
      wilayaRisk: { ...ALGIERS_LOW_DELIVERY, warningTriggered: false, deliveryRatePct: 90 },
      now: NOW,
    });
    assert.equal(bot.isSpam, true);
    assert.equal(bot.decision, "SPAM");

    const fakeName = await evaluateOrderRiskForCheckout({
      customerName: "test",
      customerPhone: "0552847193",
      wilayaCode: 25,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 15_000, keystrokeCount: 20 },
      wilayaRisk: { ...ALGIERS_LOW_DELIVERY, warningTriggered: false, deliveryRatePct: 90 },
      now: NOW,
    });
    assert.equal(fakeName.isSpam, true);

    const fakePhone = await evaluateOrderRiskForCheckout({
      customerName: "بلال بن علي",
      customerPhone: "0555555555",
      wilayaCode: 25,
      packId: "PACK1",
      behavioralSignals: { formFillDurationMs: 15_000, keystrokeCount: 20 },
      wilayaRisk: { ...ALGIERS_LOW_DELIVERY, warningTriggered: false, deliveryRatePct: 90 },
      now: NOW,
    });
    assert.equal(fakePhone.isSpam, true);
  });

  await test("Zero-black-hole invariant: legacy row with is_spam=false + risk_decision=SPAM stays in Spams queue", () => {
    const ghostRow = {
      is_spam: false,
      risk_decision: "SPAM",
      metadata: { risk: { isSpam: true } },
    };
    assert.equal(isOrderInSpamQueue(ghostRow), true);

    const blockRow = {
      is_spam: false,
      risk_decision: "BLOCK",
      metadata: {},
    };
    assert.equal(isOrderInSpamQueue(blockRow), true);

    const rescuedRow = {
      is_spam: false,
      risk_decision: "ALLOW",
      metadata: { risk: { isSpam: false, releasedByAdmin: true } },
    };
    assert.equal(isOrderInSpamQueue(rescuedRow), false);

    assert.equal(countActiveSpamRows([ghostRow, blockRow, rescuedRow]), 2);
  });

  await test("checkout.ts persists is_spam inside baseOrderRow and omits nonexistent product_id from order_items", () => {
    const root = path.resolve(__dirname, "..", "..");
    const checkoutSrc = fs.readFileSync(path.join(root, "src/app/actions/checkout.ts"), "utf8");
    assert.match(checkoutSrc, /baseOrderRow[\s\S]*?is_spam:\s*riskAssessment\.isSpam/);
    assert.ok(!/orderItemsTable\.insert\(\{[\s\S]*?product_id:/.test(checkoutSrc));
  });

  __testResetDatabaseInstance();
  console.log(`\nALL ${passed} REGRESSION TESTS PASSED.`);
}

run().catch((err) => {
  console.error("\n[FAILED]", err);
  process.exit(1);
});
