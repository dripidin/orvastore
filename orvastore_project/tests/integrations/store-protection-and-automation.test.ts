import {
  detectVpnProxySignals,
  sanitizeAppsExtensionsConfig,
  validateStorefrontCssSyntax,
} from "@/lib/integrations/apps-extensions";
import { notifyLowStockIfNeeded, sendLowStockDigestToTelegram } from "@/lib/integrations/outbound-webhooks";
import { evaluateOrderRiskForCheckout } from "@/lib/risk/order-risk-engine";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");

function testVpnAndNonAlgeriaSignals() {
  const cleanDzHeaders = new Headers({ "cf-ipcountry": "DZ", "x-forwarded-for": "105.105.67.117" });
  assert.equal(
    detectVpnProxySignals(cleanDzHeaders, { blockVpnProxy: true, quarantineNonAlgeriaIp: true }).flagged,
    false,
    "Clean Algerian residential/mobile headers must never be flagged",
  );

  const torHeaders = new Headers({ "cf-ipcountry": "T1" });
  assert.equal(detectVpnProxySignals(torHeaders).flagged, true, "Tor exit country T1 must be flagged");

  const privoxyHeaders = new Headers({ via: "1.1 privoxy" });
  assert.equal(detectVpnProxySignals(privoxyHeaders).flagged, true, "Anonymizing proxy Via header must be flagged");

  const foreignHeaders = new Headers({ "x-vercel-ip-country": "FR" });
  assert.equal(
    detectVpnProxySignals(foreignHeaders, { blockVpnProxy: true, quarantineNonAlgeriaIp: false }).flagged,
    false,
    "Non-DZ geo should only flag when quarantineNonAlgeriaIp is enabled",
  );
  assert.equal(
    detectVpnProxySignals(foreignHeaders, { blockVpnProxy: false, quarantineNonAlgeriaIp: true }).flagged,
    true,
    "Non-DZ geo must flag when quarantineNonAlgeriaIp is enabled",
  );
}

async function testVpnEscalatesToSpams() {
  const vpnAssessment = await evaluateOrderRiskForCheckout({
    customerName: "كريم بن محمد",
    customerPhone: "0550123499",
    wilayaCode: 16,
    packId: "pack1",
    vpnReasons: ["رصد مؤشر اتصال VPN أو Proxy صريح في ترويسات الطلب"],
    wilayaRisk: {
      wilayaCode: 16,
      wilayaName: "الجزائر",
      warningTriggered: false,
      deliveryRatePct: 91,
      outcomesCount: 22,
      returnedOrders: 2,
      riskScore: 0,
      riskLevel: "LOW",
      riskDecision: "ALLOW",
      riskReasons: [],
      recommendedActionAr: "متابعة عادية",
      telegramWarningLine: null,
    },
  });

  assert.equal(vpnAssessment.isSpam, true, "Flagged VPN order must cross >= 50 score and route to Spams");
  assert.ok(vpnAssessment.score >= 55, "VPN assessment score should be >= 55");
}

function testConfigSanitizationAndCssCheck() {
  const sanitized = sanitizeAppsExtensionsConfig({
    quarantineNonAlgeriaIp: true,
    duplicateOrderGuardMinutes: 30,
    pauseStorefrontOrders: true,
    pauseOrdersMessage: "  <script>alert(1)</script>متجر مغلق للجرد اليوم  ",
    customCss: ".btn { color: red; }",
  });

  assert.equal(sanitized.quarantineNonAlgeriaIp, true);
  assert.equal(sanitized.duplicateOrderGuardMinutes, 30);
  assert.equal(sanitized.pauseStorefrontOrders, true);
  assert.equal(sanitized.pauseOrdersMessage, "scriptalert(1)/scriptمتجر مغلق للجرد اليوم");
  assert.equal(validateStorefrontCssSyntax(sanitized.customCss).valid, true);
  assert.equal(validateStorefrontCssSyntax(".btn { color: red;").valid, false);
}

async function testStockAlertsAndCooldown() {
  const originalFetch = globalThis.fetch;
  let telegramCalls = 0;
  let lastPayload = "";

  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    telegramCalls += 1;
    lastPayload = String(init?.body ?? "");
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const first = await notifyLowStockIfNeeded({
      packId: "pack-test-99",
      productName: "عرض *خاص* _تيست_",
      remainingStock: 3,
      threshold: 5,
      telegramEnabled: true,
      telegramBotToken: "123:abc",
      telegramChatId: "-1001",
    });
    assert.equal(first, true);
    assert.equal(telegramCalls, 1);
    assert.ok(lastPayload.includes('"parse_mode":"HTML"'), "Telegram low-stock alert must use safe HTML mode");

    // Repeated alert at same stock within 30-min cooldown is suppressed cleanly
    const second = await notifyLowStockIfNeeded({
      packId: "pack-test-99",
      productName: "عرض *خاص* _تيست_",
      remainingStock: 2,
      threshold: 5,
      telegramEnabled: true,
      telegramBotToken: "123:abc",
      telegramChatId: "-1001",
    });
    assert.equal(second, false);
    assert.equal(telegramCalls, 1);

    // Crossing to 0 out-of-stock MUST override cooldown immediately
    const zeroTransition = await notifyLowStockIfNeeded({
      packId: "pack-test-99",
      productName: "عرض *خاص* _تيست_",
      remainingStock: 0,
      threshold: 5,
      telegramEnabled: true,
      telegramBotToken: "123:abc",
      telegramChatId: "-1001",
    });
    assert.equal(zeroTransition, true);
    assert.equal(telegramCalls, 2);

    const digest = await sendLowStockDigestToTelegram({
      items: [
        { id: "p1", title: "منتج 1", stockQuantity: 2, threshold: 5 },
        { id: "p2", title: "منتج 2", stockQuantity: 0, threshold: 5 },
        { id: "p3", title: "منتج 3", stockQuantity: 20, threshold: 5 },
      ],
      defaultThreshold: 5,
      telegramEnabled: true,
      telegramBotToken: "123:abc",
      telegramChatId: "-1001",
    });
    assert.equal(digest.sent, true);
    assert.equal(digest.lowCount, 2);
    assert.equal(digest.outOfStockCount, 1);
    assert.equal(telegramCalls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function testRuntimeWiringPresent() {
  const checkoutSrc = fs.readFileSync(path.join(ROOT, "src/app/actions/checkout.ts"), "utf8");
  const settingsServerSrc = fs.readFileSync(path.join(ROOT, "src/lib/settings/server.ts"), "utf8");
  assert.ok(checkoutSrc.includes("pauseStorefrontOrders"), "Checkout action must enforce pauseStorefrontOrders");
  assert.ok(checkoutSrc.includes("duplicateGuardMinutes"), "Checkout action must use configurable duplicate window");
  assert.ok(checkoutSrc.includes("listPublishedProducts"), "Checkout stock lookup must support catalog/MySQL fallback");
  assert.ok(
    settingsServerSrc.includes("quarantine_non_algeria_ip"),
    "server.ts must persist & hydrate quarantine_non_algeria_ip",
  );
  assert.ok(
    settingsServerSrc.includes("pause_storefront_orders"),
    "server.ts must persist & hydrate pause_storefront_orders",
  );
}

async function main() {
  testVpnAndNonAlgeriaSignals();
  await testVpnEscalatesToSpams();
  testConfigSanitizationAndCssCheck();
  await testStockAlertsAndCooldown();
  testRuntimeWiringPresent();
  console.log("PASSED ALL 5 TESTS: store-protection-and-automation");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
