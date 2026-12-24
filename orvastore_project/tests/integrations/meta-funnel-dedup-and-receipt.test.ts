import { handleReceiptEmailRequest, type ReceiptEmailDbAdapter } from "../../src/lib/conversion/receipt-email-handler";
import { signReceiptEmailToken, verifyReceiptEmailToken } from "../../src/lib/conversion/receipt-email-token";
import type { ServerMetaConfig } from "../../src/lib/integrations/meta/capi-service";
import { buildMetaFunnelCustomData, buildMetaFunnelEventId } from "../../src/lib/integrations/meta/custom-data";
import { handleMetaFunnelEventRequest } from "../../src/lib/integrations/meta/funnel-event-handler";
import { sha256Hex } from "../../src/lib/integrations/meta/hashing";
import { resolveServerMetaParams } from "../../src/lib/integrations/meta/param-builder";
import { DEFAULT_COD_FORM_CONFIG } from "../../src/lib/settings/storefront-theme";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const MOCK_CONFIG: ServerMetaConfig = {
  pixelId: "1865890014396791",
  capiToken: "TEST_UNIT_TOKEN_NOT_REAL",
  hasCapiToken: true,
  capiTokenMask: "****",
  testEventCode: "TEST725",
  apiVersion: "v25.0",
  usdToDzdRate: 280,
  enabled: true,
  capiEnabled: true,
  orderDeliveredEnabled: true,
  scope: "all",
  pages: [],
  isDemoMode: false,
  tokenSource: "env",
  hasEncryptedTokenInDb: false,
  encryptionKeyConfigured: true,
  encryptionKeyStatus: "env",
  tokenDecryptionStatus: "healthy",
  tokenDecryptionError: null,
};

function makeJsonReq(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "user-agent":
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      host: "orva-store.com",
      "x-forwarded-proto": "https",
      "cf-connecting-ip": "2001:db8:abcd:0012::1",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS ${String(passed).padStart(2, "0")}: ${name}`);
  };

  await test("Shared funnel helpers emit matching vc:/ic: IDs and USD custom_data", () => {
    const vcId = buildMetaFunnelEventId("vc", "session_abc12345");
    const icId = buildMetaFunnelEventId("ic", "session_xyz67890");
    assert.equal(vcId, "vc:session_abc12345");
    assert.equal(icId, "ic:session_xyz67890");

    const autoVc = buildMetaFunnelEventId("vc");
    assert.match(autoVc, /^vc:[A-Za-z0-9_-]{8,}$/);

    const customData = buildMetaFunnelCustomData({
      contentId: "PACK1",
      contentName: "Pack 1",
      valueDzd: 5600,
      usdToDzdRate: 280,
    });
    assert.deepEqual(customData, {
      currency: "USD",
      value: 20,
      content_type: "product",
      content_ids: ["PACK1"],
      content_name: "Pack 1",
    });
  });

  await test("resolveServerMetaParams emits cookiesToSet only when valid existing cookies are absent", () => {
    const validExistingFbc = "fb.1.1700000000123.IwAR2RealClickIdValue1234567890";
    const validExistingFbp = "fb.1.1700000000123.9876543210";
    const existingRes = resolveServerMetaParams({
      host: "orva-store.com",
      cookies: { _fbc: validExistingFbc, _fbp: validExistingFbp },
      queryFbclid: "IwAR2RealClickIdValue1234567890",
    });
    assert.equal(existingRes.fbc, validExistingFbc);
    assert.equal(existingRes.fbp, validExistingFbp);
    assert.equal((existingRes.cookiesToSet ?? []).length, 0);

    const freshFbclid = "IwZXh0bgNhZW0CMTAAAR1FreshClickToken9876543210";
    const missingRes = resolveServerMetaParams({
      host: "orva-store.com",
      queryFbclid: freshFbclid,
      cookies: {},
    });
    assert.match(missingRes.fbc ?? "", /^fb\.[0-2]\./);
    assert.ok(missingRes.fbc?.includes(freshFbclid));
    assert.match(missingRes.fbp ?? "", /^fb\.[0-2]\./);
    const cookieNames = (missingRes.cookiesToSet ?? []).map((c) => c.name);
    assert.ok(cookieNames.includes("_fbc"));
    assert.ok(cookieNames.includes("_fbp"));
  });

  await test("POST /api/meta/funnel-event dispatches ViewContent with hashed visitor AM & deduplicates repeats", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
      return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace-1" }), { status: 200 });
    };

    const eventId = `vc:dedup_test_${Date.now()}`;
    const vid = "visitor_test_1234567890";
    const req1 = makeJsonReq(
      "https://orva-store.com/api/meta/funnel-event/",
      {
        eventName: "ViewContent",
        eventId,
        contentId: "PACK1",
        contentName: "Pack 1",
        valueDzd: 5600,
        eventSourceUrl: "https://orva-store.com/p/pack1/",
        visitorId: vid,
      },
      {
        cookie: `_orva_vid=${vid}; _fbp=fb.1.1700000000123.1122334455; _fbc=fb.1.1700000000123.IwAR2ValidClickIdValue123456789`,
      },
    );

    const res1 = await handleMetaFunnelEventRequest(req1, {
      fetchImpl: mockFetch,
      getConfig: async () => MOCK_CONFIG,
      skipRateLimit: true,
    });
    assert.equal(res1.status, 200);
    const json1 = (await res1.json()) as { accepted: boolean; eventId: string };
    assert.equal(json1.accepted, true);
    assert.equal(json1.eventId, eventId);
    assert.equal(calls.length, 1);

    const sentPayload = calls[0].body as {
      test_event_code?: string;
      data: Array<{
        event_name: string;
        event_id: string;
        user_data: Record<string, unknown>;
        custom_data: Record<string, unknown>;
      }>;
    };
    assert.equal(sentPayload.test_event_code, "TEST725");
    assert.equal(sentPayload.data[0].event_name, "ViewContent");
    assert.equal(sentPayload.data[0].event_id, eventId);
    assert.deepEqual(sentPayload.data[0].user_data.country, [sha256Hex("dz")]);
    assert.deepEqual(sentPayload.data[0].user_data.external_id, [sha256Hex(vid)]);
    assert.equal(sentPayload.data[0].user_data.fbp, "fb.1.1700000000123.1122334455");
    assert.equal(sentPayload.data[0].user_data.fbc, "fb.1.1700000000123.IwAR2ValidClickIdValue123456789");
    assert.equal(sentPayload.data[0].user_data.client_ip_address, "2001:db8:abcd:0012::1");
    assert.equal(sentPayload.data[0].custom_data.currency, "USD");
    assert.equal(sentPayload.data[0].custom_data.value, 20);

    // Repeat identical event_id must be deduped without a second Graph API call
    const req2 = makeJsonReq("https://orva-store.com/api/meta/funnel-event/", {
      eventName: "ViewContent",
      eventId,
      contentId: "PACK1",
      valueDzd: 5600,
    });
    const res2 = await handleMetaFunnelEventRequest(req2, {
      fetchImpl: mockFetch,
      getConfig: async () => MOCK_CONFIG,
      skipRateLimit: true,
    });
    const json2 = (await res2.json()) as { accepted: boolean; duplicate?: boolean };
    assert.equal(json2.accepted, true);
    assert.equal(json2.duplicate, true);
    assert.equal(calls.length, 1);
  });

  await test("Funnel endpoint blocks headless UA, honeypot, bad prefix, and failing IC human gate", async () => {
    let fetchCount = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    };

    const botRes = await handleMetaFunnelEventRequest(
      makeJsonReq(
        "https://orva-store.com/api/meta/funnel-event/",
        { eventName: "ViewContent", eventId: `vc:bot_${Date.now()}`, contentId: "PACK1" },
        { "user-agent": "Mozilla/5.0 HeadlessChrome/130.0.0.0 Safari/537.36" },
      ),
      { fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(((await botRes.json()) as { accepted: boolean }).accepted, false);

    const hpRes = await handleMetaFunnelEventRequest(
      makeJsonReq("https://orva-store.com/api/meta/funnel-event/", {
        eventName: "ViewContent",
        eventId: `vc:hp_${Date.now()}`,
        contentId: "PACK1",
        honeypot: "spam-bot-value",
      }),
      { fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(((await hpRes.json()) as { accepted: boolean }).accepted, false);

    const icFailRes = await handleMetaFunnelEventRequest(
      makeJsonReq("https://orva-store.com/api/meta/funnel-event/", {
        eventName: "InitiateCheckout",
        eventId: `ic:fast_${Date.now()}`,
        contentId: "PACK1",
        gateSignals: { keystrokeCount: 1, pointerOrScrollCount: 0, pageDwellMs: 300 },
      }),
      { fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(((await icFailRes.json()) as { accepted: boolean; reason: string }).reason, "min_dwell_not_met");

    const badPrefixRes = await handleMetaFunnelEventRequest(
      makeJsonReq("https://orva-store.com/api/meta/funnel-event/", {
        eventName: "ViewContent",
        eventId: `ic:wrong_${Date.now()}`,
        contentId: "PACK1",
      }),
      { fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(badPrefixRes.status, 400);

    assert.equal(fetchCount, 0);
  });

  await test("Funnel endpoint ignores literal placeholder queryFbclid='fbclid' and emits no invalid fbc", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    };

    const res = await handleMetaFunnelEventRequest(
      makeJsonReq("https://orva-store.com/api/meta/funnel-event/", {
        eventName: "InitiateCheckout",
        eventId: `ic:placeholder_${Date.now()}`,
        contentId: "PACK1",
        valueDzd: 5600,
        queryFbclid: "fbclid",
        gateSignals: { keystrokeCount: 3, pointerOrScrollCount: 2, pageDwellMs: 4000 },
      }),
      { fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    const dataArr = calls[0].data as Array<{ user_data: Record<string, unknown> }>;
    assert.equal(dataArr[0].user_data.fbc, undefined);
    assert.equal(dataArr[0].user_data.fbp, undefined, "Server must not synthesize a conflicting _fbp on first visit");
    const setCookies = res.headers.getSetCookie?.() ?? [];
    assert.equal(
      setCookies.some((c) => c.startsWith("_fbp=")),
      false,
      "Funnel endpoint must never Set-Cookie _fbp",
    );
  });

  await test("Receipt email HMAC tokens verify strictly and handler persists consent without extra Purchase events", async () => {
    const orderNum = "PACK1-900001";
    const token = signReceiptEmailToken(orderNum, 30);
    assert.ok(verifyReceiptEmailToken(token, orderNum));
    assert.equal(verifyReceiptEmailToken(token, "PACK1-900002"), null);
    assert.equal(verifyReceiptEmailToken(`${token}tamper`, orderNum), null);

    let updatedMetadata: Record<string, unknown> | null = null;
    const fakeDb: ReceiptEmailDbAdapter = {
      async findOrderByNumber(num) {
        return num === orderNum
          ? {
              id: "uuid-order-1",
              metadata: { existingKey: "keep" },
              customerPhone: "0550123456",
              customerName: "Karim Benali",
              wilayaCode: 16,
              wilayaName: "الجزائر",
              communeName: "الجزائر الوسطى",
              fbp: "fb.2.1700000000123.1122334455",
              fbc: "fb.1.1700000000123.IwAR2ValidClickIdValue123456789",
              visitorId: "visitor_optin_123456",
            }
          : null;
      },
      async updateOrderMetadata(_id, nextMeta) {
        updatedMetadata = nextMeta;
        return true;
      },
    };

    const capiCalls: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      capiCalls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    };

    // Reject missing consent
    const noConsentRes = await handleReceiptEmailRequest(
      makeJsonReq("https://orva-store.com/api/checkout/receipt-email/", {
        orderNumber: orderNum,
        token,
        email: "Buyer@Example.com",
        marketingConsent: false,
      }),
      { dbAdapter: fakeDb, fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(noConsentRes.status, 400);
    assert.equal(updatedMetadata, null);

    // Reject invalid token
    const badTokenRes = await handleReceiptEmailRequest(
      makeJsonReq("https://orva-store.com/api/checkout/receipt-email/", {
        orderNumber: orderNum,
        token: "invalid.token.value.here",
        email: "Buyer@Example.com",
        marketingConsent: true,
      }),
      { dbAdapter: fakeDb, fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(badTokenRes.status, 403);
    assert.equal(updatedMetadata, null);
    assert.equal(capiCalls.length, 0);

    // Accept valid opt-in & dispatch CustomerEmailOptIn (never Purchase)
    const okRes = await handleReceiptEmailRequest(
      makeJsonReq("https://orva-store.com/api/checkout/receipt-email/", {
        orderNumber: orderNum,
        token,
        email: "  Buyer@Example.com  ",
        marketingConsent: true,
      }),
      { dbAdapter: fakeDb, fetchImpl: mockFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as { success: boolean; emailSaved: boolean };
    assert.equal(okJson.success, true);
    assert.equal(okJson.emailSaved, true);
    assert.ok(updatedMetadata);
    assert.equal((updatedMetadata as Record<string, unknown>).existingKey, "keep");
    assert.equal((updatedMetadata as Record<string, unknown>).customerEmail, "buyer@example.com");
    assert.equal((updatedMetadata as Record<string, unknown>).emailMarketingOptIn, true);
    assert.equal((updatedMetadata as Record<string, unknown>).emailOptInSource, "confirmation_page");

    assert.equal(capiCalls.length, 1);
    const capiEvt = (capiCalls[0].data as Array<Record<string, unknown>>)[0];
    assert.equal(capiEvt.event_name, "CustomerEmailOptIn");
    assert.equal(capiEvt.event_id, `email_optin:${orderNum}`);
    const userData = capiEvt.user_data as Record<string, unknown>;
    assert.deepEqual(userData.em, [sha256Hex("buyer@example.com")]);
    assert.ok(Array.isArray(userData.ph) && userData.ph.length === 1);
    assert.ok(Array.isArray(userData.external_id));

    // CAPI network failure must NEVER fail email persistence
    const failingFetch: typeof fetch = async () => {
      throw new Error("Meta network timeout");
    };
    const resilientRes = await handleReceiptEmailRequest(
      makeJsonReq("https://orva-store.com/api/checkout/receipt-email/", {
        orderNumber: orderNum,
        token,
        email: "second@example.com",
        marketingConsent: true,
      }),
      { dbAdapter: fakeDb, fetchImpl: failingFetch, getConfig: async () => MOCK_CONFIG, skipRateLimit: true },
    );
    assert.equal(resilientRes.status, 200);
    assert.equal(((await resilientRes.json()) as { emailSaved: boolean }).emailSaved, true);
  });

  await test("COD form stays email-free by default and DynamicPackLayout fires ViewContent once", () => {
    assert.equal(DEFAULT_COD_FORM_CONFIG.showCustomerEmail, false);

    const dynamicLayoutSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/storefront/pack/dynamic-pack-layout.tsx"),
      "utf8",
    );
    assert.match(dynamicLayoutSrc, /trackMetaViewContent\(/);
    assert.match(dynamicLayoutSrc, /trackTikTokViewContent\(/);
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
