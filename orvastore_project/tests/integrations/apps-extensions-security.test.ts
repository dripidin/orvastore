import { GET as getCatalogFeedXml } from "../../src/app/api/catalog/feed.xml/route";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import {
  detectVpnProxySignals,
  escapeXml,
  sanitizeAppsExtensionsConfig,
  sanitizeGa4Id,
  sanitizeGtmId,
  sanitizeStorefrontCss,
} from "../../src/lib/integrations/apps-extensions";
import { dispatchSafeWebhookPost } from "../../src/lib/integrations/outbound-webhooks";
import { evaluateOrderRiskForCheckout } from "../../src/lib/risk/order-risk-engine";
import { __testSetDnsLookupOverride } from "../../src/lib/security/url-guard";
import { fallbackSettingsStore, sanitizeSettingsForClient } from "../../src/lib/settings/settings-store";
import assert from "node:assert/strict";

async function runTests() {
  console.log("── Wave 3 Unified Apps, Catalog XML, SSRF Webhooks & Security Suite ──");
  const originalFetch = globalThis.fetch;
  let passed = 0;

  async function check(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed++;
    console.log(`  [PASS] ${passed.toString().padStart(2, "0")}. ${name}`);
  }

  try {
    await check("GA4/GTM IDs, Custom CSS sanitizer, and multi-pixel allowlists neutralize injection payloads", () => {
      assert.equal(sanitizeGa4Id("g-abc12345"), "G-ABC12345");
      assert.equal(sanitizeGa4Id("G-BAD<script>"), "");
      assert.equal(sanitizeGtmId("gtm-wxyz99"), "GTM-WXYZ99");
      assert.equal(sanitizeGtmId("invalid"), "");

      const dirtyCss = `
        </style><script>alert(1)</script>
        @import url("https://evil.example/x.css");
        .hero { color: red; background: expression(alert(1)); }
        .btn { background-image: url("javascript:alert(1)"); behavior: url(x.htc); }
      `;
      const cleanCss = sanitizeStorefrontCss(dirtyCss);
      assert.equal(cleanCss.includes("</style>"), false);
      assert.equal(cleanCss.includes("<script>"), false);
      assert.equal(cleanCss.toLowerCase().includes("@import"), false);
      assert.equal(cleanCss.toLowerCase().includes("expression("), false);
      assert.equal(cleanCss.toLowerCase().includes("javascript:"), false);
      assert.ok(cleanCss.includes("color: red"));

      const cfg = sanitizeAppsExtensionsConfig({
        extraMetaPixels: ["1234567890123", "<script>", "bad", "9876543210987"],
        extraTikTokPixels: ["DC4QJAJC77U6QF2N05JG", "invalid pixel!"],
        outgoingWebhookUrl: "http://127.0.0.1:8080/hook",
        googleSheetsWebhookUrl: "https://script.google.com/macros/s/test/exec",
      });
      assert.deepEqual(cfg.extraMetaPixels, ["1234567890123", "9876543210987"]);
      assert.deepEqual(cfg.extraTikTokPixels, ["DC4QJAJC77U6QF2N05JG"]);
      assert.equal(cfg.outgoingWebhookUrl, "");
      assert.equal(cfg.googleSheetsWebhookUrl, "https://script.google.com/macros/s/test/exec");
    });

    await check(
      "dispatchSafeWebhookPost blocks SSRF private/loopback targets and signs valid HTTPS webhooks",
      async () => {
        let fetchedCount = 0;
        let capturedSig = "";
        __testSetDnsLookupOverride(async (host) => {
          if (host === "rebind.example.com") {
            return [{ address: "169.254.169.254", family: 4 }];
          }
          return [{ address: "93.184.216.34", family: 4 }];
        });
        globalThis.fetch = (async (_url, init) => {
          fetchedCount += 1;
          const headersObj = (init?.headers ?? {}) as Record<string, string>;
          capturedSig = headersObj["X-Orva-Signature"] ?? "";
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as typeof fetch;

        await assert.rejects(() =>
          dispatchSafeWebhookPost({ url: "http://localhost:3000/hook", payload: { test: 1 } }),
        );
        await assert.rejects(() =>
          dispatchSafeWebhookPost({ url: "https://rebind.example.com/hook", payload: { test: 1 } }),
        );
        assert.equal(fetchedCount, 0);

        const res = await dispatchSafeWebhookPost({
          url: "https://hooks.example.com/orders",
          payload: { orderNumber: "PACK1-555" },
          hmacSecret: "webhook-secret-hmac-key",
        });
        assert.equal(res.success, true);
        assert.equal(fetchedCount, 1);
        assert.ok(capturedSig.startsWith("sha256="));
      },
    );

    await check("Catalog XML feed outputs escaped RSS 2.0 items when enabled", async () => {
      const mockProducts = [
        {
          id: "p1",
          slug: "pack-xml-1",
          sku: "XML1",
          name: 'مثقاب <500W> & "قوي"',
          subtitle: "وصف مختصر",
          description: "شرح",
          base_price: 5000,
          original_price: 6500,
          stock_quantity: 8,
          status: "PUBLISHED",
          images: ["/images/pack1.png"],
          metadata: {},
        },
      ];
      __testSetDatabaseClient({
        from: (table: string) => {
          if (table === "products") {
            return {
              select: () => ({
                eq: async () => ({
                  data: mockProducts,
                  error: null,
                }),
              }),
            };
          }
          if (table === "categories") {
            return {
              select: async () => ({ data: [], error: null }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        },
      } as unknown as Parameters<typeof __testSetDatabaseClient>[0]);

      assert.equal(escapeXml(`a & <b> "c" 'd'`), "a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;");
      const resp = await getCatalogFeedXml();
      assert.equal(resp.status, 200);
      assert.ok((resp.headers.get("Content-Type") ?? "").includes("application/xml"));
      const body = await resp.text();
      assert.ok(body.includes('<rss version="2.0"'));
      assert.equal(body.includes("<500W>"), false);
      assert.ok(body.includes("&lt;500W&gt; &amp; &quot;قوي&quot;"));
    });

    await check(
      "VPN/Proxy detection flags Tor/anonymizer headers and escalates risk without false positives",
      async () => {
        const cleanHdrs = new Headers({ "x-forwarded-for": "105.101.20.4" });
        assert.equal(detectVpnProxySignals(cleanHdrs).flagged, false);

        const torHdrs = new Headers({ "cf-ipcountry": "T1", "x-vpn": "true" });
        const detected = detectVpnProxySignals(torHdrs);
        assert.equal(detected.flagged, true);
        assert.ok(detected.reasons.length >= 2);

        const risk = await evaluateOrderRiskForCheckout({
          customerName: "أمين بن صالح",
          customerPhone: "0551234567",
          wilayaCode: 16,
          packId: "PACK1",
          vpnReasons: detected.reasons,
          wilayaRisk: {
            wilayaCode: 16,
            wilayaName: "الجزائر",
            warningTriggered: false,
            deliveryRatePct: 92,
            outcomesCount: 20,
            returnedOrders: 1,
            riskScore: 0,
            riskLevel: "LOW",
            riskDecision: "ALLOW",
            riskReasons: [],
            recommendedActionAr: "تأكيد قياسي",
            telegramWarningLine: null,
          },
        });
        assert.equal(risk.isSpam, true);
        assert.ok(risk.score >= 45);
      },
    );

    await check("sanitizeSettingsForClient masks outgoingWebhookSecret while keeping presence flags", () => {
      const raw = structuredClone(fallbackSettingsStore);
      raw.appsExtensions.outgoingWebhookSecret = "whsec_live_secret_token_987654";
      const clientSafe = sanitizeSettingsForClient(raw);
      assert.equal(clientSafe.appsExtensions.outgoingWebhookSecret, "");
      assert.equal(clientSafe.appsExtensions.hasOutgoingWebhookSecret, true);
      assert.ok(clientSafe.appsExtensions.outgoingWebhookSecretMask);
    });

    console.log("\nALL 5 WAVE 3 APPS & SECURITY TESTS PASSED!\n");
  } finally {
    globalThis.fetch = originalFetch;
    __testSetDnsLookupOverride(null);
    __testResetDatabaseInstance();
  }
}

runTests().catch((err) => {
  console.error("Wave 3 test failed:", err);
  process.exit(1);
});
