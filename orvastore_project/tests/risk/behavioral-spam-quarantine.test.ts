/**
 * ORVA Store — Behavioral Spam Quarantine, Low-Delivery Wilaya Rule,
 * Direct Zero-Preamble AI Verdict, and Meta CAPI & TikTok Verified Delivery Tests
 *
 * Run: npx tsx tests/risk/behavioral-spam-quarantine.test.ts
 */

import { submitCodOrderAction } from "../../src/app/actions/checkout";
import { POST as memberAiVerdictPOST } from "../../src/app/api/confirm-desk/spams/[orderId]/ai-verdict/route";
import { GET as deliveryGET } from "../../src/app/api/delivery/route";
import { GET as exclusionExportGET } from "../../src/app/api/risk/exclusion-export/route";
import { PATCH as riskOrderPATCH } from "../../src/app/api/risk/orders/[orderId]/route";
import { POST as riskAiVerdictPOST } from "../../src/app/api/risk/orders/[orderId]/ai-verdict/route";
import { GET as riskSpamsGET } from "../../src/app/api/risk/spams/route";
import { saveSettingsAction } from "../../src/app/actions/settings";
import { generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import { signStaffSession, STAFF_COOKIE } from "../../src/lib/auth/staff-auth";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { notifyOrderLifecycleStatusChange } from "../../src/lib/integrations/order-lifecycle-signals";
import { evaluateOrderRiskForCheckout, hashClientIp } from "../../src/lib/risk/order-risk-engine";
import {
  buildDirectAiVerdictUserPayload,
  generateDirectAiRiskVerdict,
  mutateOrderRiskDisposition,
  sanitizeZeroPreambleVerdict,
} from "../../src/lib/risk/spams-service";
import { filterManagementScope } from "../../src/lib/team/staff-management-dto";
import { createConfirmationMember } from "../../src/lib/team/confirmation-team";
import type { CheckoutWilayaRiskEvaluation } from "../../src/lib/analytics/wilaya-risk-guardrails";
import { NextRequest } from "next/server";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const FALLBACK_ORDERS_PATH = path.resolve(__dirname, "..", "..", "src/data/fallback-orders.json");

type Row = Record<string, any>;

function createInMemoryDbMock() {
  const tables: Record<string, Row[]> = {
    orders: [],
    order_items: [],
    deliveries: [],
    customer_risk_profiles: [],
    meta_conversion_events: [],
    tiktok_conversion_events: [],
    site_settings: [
      {
        id: 1,
        meta_pixel_id: "1773144400655201",
        meta_capi_token: "",
        meta_capi_token_encrypted: "",
        meta_capi_api_version: "v25.0",
        meta_usd_to_dzd_rate: 245,
        telegram_alerts_enabled: true,
        telegram_bot_token: "123456:TEST_TELEGRAM_BOT_TOKEN_FOR_SUITE",
        telegram_chat_id: "-1001234567890",
        integrations: {
          meta: {
            pixel_id: "1773144400655201",
            enabled: true,
            capi_enabled: true,
          },
          tiktok_pixel: {
            pixel_id: "DC4QJAJC77U6QF2N05JG",
            enabled: true,
          },
        },
      },
    ],
    products: [],
    audit_logs: [],
    courier_api_logs: [],
    admin_revoked_tokens: [],
  };

  function makeBuilder(tableName: string) {
    const table = (tables[tableName] ??= []);
    const filters: Array<(row: Row) => boolean> = [];
    let pendingInsert: Row | null = null;
    let pendingUpdate: Row | null = null;
    let orderByCol: string | null = null;
    let orderDesc = false;
    let maxRows: number | null = null;

    const applyFilters = () => table.filter((row) => filters.every((fn) => fn(row)));

    const execute = (): { data: any; error: any } => {
      if (tableName === "products" && !pendingInsert && !pendingUpdate) {
        return { data: null, error: { code: "PGRST205", message: "unseeded mock" } };
      }
      if (pendingInsert) {
        const dup =
          (tableName === "orders" &&
            pendingInsert.idempotency_key &&
            table.some((r) => r.idempotency_key === pendingInsert!.idempotency_key)) ||
          (tableName === "meta_conversion_events" &&
            pendingInsert.event_id &&
            table.some((r) => r.event_id === pendingInsert!.event_id)) ||
          (tableName === "tiktok_conversion_events" &&
            pendingInsert.event_id &&
            table.some((r) => r.event_id === pendingInsert!.event_id));
        if (dup) {
          return { data: null, error: { code: "23505", message: "Duplicate entry" } };
        }
        const row: Row = {
          id: pendingInsert.id ?? crypto.randomUUID(),
          created_at: pendingInsert.created_at ?? new Date().toISOString(),
          updated_at: pendingInsert.updated_at ?? new Date().toISOString(),
          ...pendingInsert,
        };
        table.push(row);
        return { data: row, error: null };
      }

      if (pendingUpdate) {
        const matched = applyFilters();
        for (const r of matched) {
          Object.assign(r, pendingUpdate);
        }
        return { data: matched, error: null };
      }

      let rows = applyFilters();
      if (orderByCol) {
        const col = orderByCol;
        rows = [...rows].sort((a, b) => {
          const av = String(a[col] ?? "");
          const bv = String(b[col] ?? "");
          return orderDesc ? bv.localeCompare(av) : av.localeCompare(bv);
        });
      }
      if (maxRows !== null) {
        rows = rows.slice(0, maxRows);
      }
      return { data: rows, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (payload: Row | Row[]) => {
        pendingInsert = Array.isArray(payload) ? payload[0] : payload;
        return builder;
      },
      update: (patch: Row) => {
        pendingUpdate = patch;
        return builder;
      },
      upsert: (payload: Row) => {
        const existing = table.find((r) => r.id === payload.id);
        if (existing) Object.assign(existing, payload);
        else table.push({ ...payload });
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      lt: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? "") < String(val));
        return builder;
      },
      lte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? "") <= String(val));
        return builder;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? "") >= String(val));
        return builder;
      },
      or: (expr: string) => {
        const clauses = expr.split(",").map((c) => c.trim());
        filters.push((r) =>
          clauses.some((clause) => {
            const m = clause.match(/^([a-zA-Z0-9_]+)\.eq\.(.+)$/);
            if (!m) return false;
            return String(r[m[1]] ?? "") === m[2];
          }),
        );
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderByCol = col;
        orderDesc = opts?.ascending === false;
        return builder;
      },
      limit: (n: number) => {
        maxRows = n;
        return builder;
      },
      single: async () => {
        const res = execute();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
        if (!first) return { data: null, error: { code: "PGRST116", message: "No row" } };
        return { data: first, error: null };
      },
      maybeSingle: async () => {
        const res = execute();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
        return { data: first, error: null };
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

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}. ${name}`);
}

async function run() {
  console.log("── ORVA Behavioral Risk, Spams Quarantine & Verified Delivery Suite ──\n");
  process.env.ORVA_DEMO_MODE = "false";
  process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE = "false";
  process.env.ADMIN_JWT_SECRET = "test_admin_jwt_secret_key_for_behavioral_risk_32c";
  process.env.META_TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
  process.env.META_CAPI_TOKEN = "EAAB_TEST_TOKEN_FOR_SUITE_123456";
  process.env.TIKTOK_EVENTS_API_TOKEN = "tt_test_events_api_token_123456";
  process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_TELEGRAM_BOT_TOKEN_FOR_SUITE";
  process.env.TELEGRAM_CHAT_ID = "-1001234567890";

  const mockDb = createInMemoryDbMock();
  __testSetDatabaseClient(mockDb.client);
  await saveSettingsAction({
    metaPixel: {
      pixelId: "1773144400655201",
      capiEnabled: true,
      enabled: true,
      capiToken: "EAAB_TEST_TOKEN_FOR_SUITE_123456",
    },
    tiktokPixel: {
      pixelId: "DC4QJAJC77U6QF2N05JG",
      enabled: true,
      eventsApiToken: "tt_test_events_api_token_123456",
    },
  });

  const cleanWilayaGood: CheckoutWilayaRiskEvaluation = {
    wilayaCode: 16,
    wilayaName: "الجزائر",
    warningTriggered: false,
    deliveryRatePct: 89,
    outcomesCount: 40,
    returnedOrders: 4,
    riskScore: 0,
    riskLevel: "LOW",
    riskDecision: "ALLOW",
    riskReasons: [],
    recommendedActionAr: "تأكيد قياسي",
    telegramWarningLine: null,
  };

  const lowWilayaEval: CheckoutWilayaRiskEvaluation = {
    wilayaCode: 58,
    wilayaName: "المنيعة",
    warningTriggered: true,
    deliveryRatePct: 56,
    outcomesCount: 16,
    returnedOrders: 7,
    riskScore: 0,
    riskLevel: "LOW",
    riskDecision: "REVIEW",
    riskReasons: ["ولاية منخفضة التسليم (58): نسبة التسليم 56%"],
    recommendedActionAr: "تأكيد هاتفي صارم قبل الشحن",
    telegramWarningLine: "⚠️ نسبة التسليم في الولاية: <b>56%</b>",
  };

  await test("Low-delivery wilaya ALONE stays in Orders Management with (!) alert & concise Telegram line", async () => {
    const assessment = await evaluateOrderRiskForCheckout({
      customerName: "حكيم بن عمار",
      customerPhone: "0662147852",
      wilayaCode: 58,
      packId: "PACK2",
      clientIp: "41.100.12.5",
      behavioralSignals: {
        deviceId: "dev_human_clean_01",
        formFillDurationMs: 18500,
        pageDwellMs: 32000,
        keystrokeCount: 24,
        pointerOrScrollCount: 9,
        namePasted: false,
        phonePasted: false,
        phoneChangeCount: 0,
      },
      wilayaRisk: lowWilayaEval,
    });

    assert.equal(assessment.isSpam, false);
    assert.equal(assessment.wilayaWarning, true);
    assert.equal(assessment.wilayaDeliveryRate, 56);
    assert.equal(assessment.decision, "ALLOW");
    assert.equal(assessment.telegramWarningLine, "⚠️ نسبة التسليم في الولاية: <b>56%</b>");
  });

  await test("Low-delivery wilaya COMBINED with return history escalates directly into Spams", async () => {
    mockDb.tables.customer_risk_profiles.push({
      id: crypto.randomUUID(),
      phone_normalized: "0668441199",
      trust_status: "NEUTRAL",
      delivered_count: 0,
      returned_count: 1,
      spam_count: 0,
    });

    const assessment = await evaluateOrderRiskForCheckout({
      customerName: "أمين روتور",
      customerPhone: "0668441199",
      wilayaCode: 58,
      packId: "PACK1",
      clientIp: "41.100.12.9",
      behavioralSignals: {
        deviceId: "dev_combo_ret",
        formFillDurationMs: 9000,
        keystrokeCount: 15,
      },
      wilayaRisk: lowWilayaEval,
    });

    assert.equal(assessment.isSpam, true);
    assert.ok(assessment.score >= 45, `Expected score >= 45, got ${assessment.score}`);
    assert.equal(assessment.decision, "SPAM");
  });

  await test("Ultra-fast bot submit (<2.5s & 0 keystrokes) triggers Shadow Quarantine & blocks Telegram/Meta/TikTok", async () => {
    const telegramPayloads: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.includes("api.telegram.org")) {
        telegramPayloads.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
      }
      if (urlStr.includes("graph.facebook.com")) {
        return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace_test_1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 0 }), { status: 200 });
    }) as typeof fetch;

    try {
      const botResult = await submitCodOrderAction({
        customerName: "test",
        customerPhone: "0555555555",
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "باب الزوار",
        deliveryType: "DOMICILE",
        packId: "PACK1",
        productName: "باك 4 في 1",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        idempotencyKey: "idemp_bot_shadow_quarantine_01",
        attributionSource: "facebook",
        fbclid: "AbCdEf123456_BotClick",
        behavioralSignals: {
          deviceId: "dev_bot_quarantine_01",
          formFillDurationMs: 1100,
          pageDwellMs: 1600,
          keystrokeCount: 0,
          pointerOrScrollCount: 0,
          namePasted: true,
          phonePasted: true,
          phoneChangeCount: 0,
        },
      });

      assert.equal(botResult.success, true, `Bot order submit failed: ${botResult.error ?? ""}`);
      assert.ok(botResult.orderNumber);
      assert.ok(botResult.redirectUrl?.includes("&q=1"), "Spam redirectUrl MUST include &q=1 to suppress browser pixels");
      assert.equal(telegramPayloads.length, 0, "Quarantined spam MUST NOT send Telegram alert");

      const savedRow = mockDb.tables.orders.find((o) => o.order_id === botResult.orderNumber);
      assert.ok(savedRow);
      assert.equal(savedRow.is_spam, true);

      const metaLeadsForBot = mockDb.tables.meta_conversion_events.filter(
        (e) => e.order_id === botResult.orderNumber && e.event_name === "Lead",
      );
      assert.equal(metaLeadsForBot.length, 0, "Quarantined spam MUST NOT enqueue Meta CAPI Lead");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await test("Clean customer order sends Lead CAPI, Telegram alert, appears in /api/delivery?scope=active while Spam stays hidden", async () => {
    const telegramPayloads: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.includes("api.telegram.org")) {
        telegramPayloads.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ ok: true, result: { message_id: 2 } }), { status: 200 });
      }
      if (urlStr.includes("graph.facebook.com")) {
        return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace_test_2" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 0 }), { status: 200 });
    }) as typeof fetch;

    let cleanOrderNum = "";
    try {
      const cleanResult = await submitCodOrderAction({
        customerName: "رياض منصوري",
        customerPhone: "0551234567",
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "حيدرة",
        deliveryType: "DOMICILE",
        packId: "PACK2",
        productName: "باك 5 في 1",
        productPrice: 12950,
        shippingFee: 500,
        totalPayable: 13450,
        idempotencyKey: "idemp_clean_order_012345",
        attributionSource: "tiktok",
        ttclid: "tt_click_xyz_999",
        ttp: "tt_cookie_abc_111",
        behavioralSignals: {
          deviceId: "dev_clean_human_99",
          formFillDurationMs: 14500,
          pageDwellMs: 26000,
          keystrokeCount: 22,
          pointerOrScrollCount: 10,
          namePasted: false,
          phonePasted: false,
          phoneChangeCount: 0,
        },
      });

      assert.equal(cleanResult.success, true);
      cleanOrderNum = cleanResult.orderNumber!;
      assert.ok(!cleanResult.redirectUrl?.includes("&q=1"), "Clean order must allow pixel firing");
      assert.equal(telegramPayloads.length, 1, "Clean order MUST trigger Telegram alert");

      const leadRow = mockDb.tables.meta_conversion_events.find(
        (e) => e.order_id === cleanOrderNum && e.event_name === "Lead",
      );
      assert.ok(leadRow, "Clean order MUST enqueue Meta CAPI Lead");
    } finally {
      globalThis.fetch = originalFetch;
    }

    const adminToken = generateSessionToken("admin_test_sid_01");
    const activeReq = new NextRequest("http://localhost:3000/api/delivery?action=get_all_orders", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
    });
    const activeRes = await deliveryGET(activeReq);
    const activeJson = await activeRes.json();
    assert.equal(activeRes.status, 200);
    assert.ok(activeJson.data.some((o: any) => o.orderId === cleanOrderNum));
    assert.ok(
      activeJson.data.every((o: any) => o.is_spam === false),
      "Default /api/delivery?action=get_all_orders MUST hide quarantined Spams from Orders Management",
    );

    const spamsReq = new NextRequest("http://localhost:3000/api/risk/spams", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
    });
    const spamsRes = await riskSpamsGET(spamsReq);
    const spamsJson = await spamsRes.json();
    assert.equal(spamsRes.status, 200);
    assert.equal(spamsJson.data.length, 1);
    assert.equal(spamsJson.data[0].isSpam ?? true, true);
  });

  await test("Admin rescues order from Spams -> moves to Orders & dispatches deferred Meta CAPI Lead + zero-preamble AI verdict + CSV export", async () => {
    const quarantinedOrder = mockDb.tables.orders.find((o) => o.is_spam === true)!;
    assert.ok(quarantinedOrder);

    const verdictResPre = sanitizeZeroPreambleVerdict(
      "مرحباً! بناءً على البيانات المتاحة، إليك التحليل: القرار: سبام مؤكد (95/100) — السبب: اسم تجريبي — التوصية: حظر",
      "fallback",
    );
    assert.ok(verdictResPre.startsWith("القرار:"), `Verdict must strip preamble cleanly: ${verdictResPre}`);

    const adminToken = generateSessionToken("admin_test_sid_01");
    const csrfHeaders = {
      Host: "localhost:3000",
      Origin: "http://localhost:3000",
      Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
    };
    const aiReq = new NextRequest(
      `http://localhost:3000/api/risk/orders/${encodeURIComponent(quarantinedOrder.order_id)}/ai-verdict`,
      {
        method: "POST",
        headers: csrfHeaders,
      },
    );
    const aiRes = await riskAiVerdictPOST(aiReq, {
      params: Promise.resolve({ orderId: quarantinedOrder.order_id }),
    });
    const aiJson = await aiRes.json();
    assert.equal(aiRes.status, 200);
    assert.ok(aiJson.data.verdict.startsWith("القرار:"), "AI endpoint MUST return direct verdict with zero preamble");

    // Check SHA-256 exclusion CSV while quarantined
    const csvReq = new NextRequest("http://localhost:3000/api/risk/exclusion-export", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
    });
    const csvRes = await exclusionExportGET(csvReq);
    const csvText = await csvRes.text();
    assert.equal(csvRes.status, 200);
    assert.ok(csvText.startsWith("phone,phone_e164_plus,external_id,reason"));
    assert.ok(!csvText.includes("0555555555"), "Exclusion CSV MUST NOT expose plaintext phone numbers");

    // Rescue order back to Orders Management (triggers deferred Meta CAPI Lead)
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace_rescued" }), { status: 200 })) as typeof fetch;

    try {
      const moveReq = new NextRequest(
        `http://localhost:3000/api/risk/orders/${encodeURIComponent(quarantinedOrder.order_id)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...csrfHeaders,
          },
          body: JSON.stringify({ action: "MOVE_TO_ORDERS" }),
        },
      );
      const moveRes = await riskOrderPATCH(moveReq, {
        params: Promise.resolve({ orderId: quarantinedOrder.order_id }),
      });
      const moveJson = await moveRes.json();
      assert.equal(moveRes.status, 200);
      assert.equal(moveJson.data.isSpam, false);
      assert.equal(moveJson.data.leadSignalDispatched, true);

      // Now move back to Spams manually (bidirectional test)
      const backReq = new NextRequest(
        `http://localhost:3000/api/risk/orders/${encodeURIComponent(quarantinedOrder.order_id)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...csrfHeaders,
          },
          body: JSON.stringify({ action: "MOVE_TO_SPAMS", reason: "تأكيد سبام يدوي" }),
        },
      );
      const backRes = await riskOrderPATCH(backReq, {
        params: Promise.resolve({ orderId: quarantinedOrder.order_id }),
      });
      const backJson = await backRes.json();
      assert.equal(backRes.status, 200);
      assert.equal(backJson.data.isSpam, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await test("Actual Delivery (DELIVERED) promotes customer to TRUSTED_BUYER (-35 bonus) & sends Meta CAPI + TikTok OrderDelivered", async () => {
    const cleanOrder = mockDb.tables.orders.find((o) => o.is_spam === false)!;
    assert.ok(cleanOrder);

    const capturedRequests: Array<{ url: string; body: any }> = [];
    const mockFetch: typeof fetch = async (url, init) => {
      capturedRequests.push({
        url: String(url),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (String(url).includes("graph.facebook.com")) {
        return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace_deliv_1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 0, message: "OK" }), { status: 200 });
    };

    await notifyOrderLifecycleStatusChange(
      {
        orderId: cleanOrder.order_id,
        previousStatus: "CONFIRMED",
        nextStatus: "DELIVERED",
        orderSnapshot: cleanOrder,
      },
      {
        meta: { fetchImpl: mockFetch },
        tiktok: { fetchImpl: mockFetch, accessTokenOverride: "tt_test_events_api_token_123456" },
      },
    );

    const profile = mockDb.tables.customer_risk_profiles.find(
      (p) => p.phone_normalized === cleanOrder.customer_phone,
    );
    assert.ok(profile, "Customer profile should be created/updated on delivery");
    assert.equal(profile.trust_status, "TRUSTED_BUYER");
    assert.equal(profile.delivered_count, 1);

    const metaDelivered = mockDb.tables.meta_conversion_events.find(
      (e) => e.order_id === cleanOrder.order_id && e.event_name === "OrderDelivered",
    );
    assert.ok(metaDelivered, "Meta CAPI OrderDelivered event must be enqueued");
    assert.equal(metaDelivered.event_id, `delivered:${cleanOrder.order_id}`);
    assert.equal(metaDelivered.custom_data.is_fake_order, false);
    assert.equal(metaDelivered.custom_data.customer_verified, true);
    assert.equal(metaDelivered.custom_data.delivery_status, "delivered");

    const tiktokDeliveredReq = capturedRequests.find(
      (r) => r.url.includes("business-api.tiktok.com") && r.body?.data?.[0]?.event === "OrderDelivered",
    );
    assert.ok(tiktokDeliveredReq, "TikTok Events API OrderDelivered request must be dispatched");
    assert.equal(tiktokDeliveredReq.body.data[0].user.ttclid, "tt_click_xyz_999");
    assert.equal(tiktokDeliveredReq.body.data[0].properties.customer_verified, true);
    assert.equal(tiktokDeliveredReq.body.data[0].properties.is_fake_order, false);

    // Trust bonus verification: repeat legitimate customer from low-delivery wilaya retains trust protection
    const trustedNextOrder = await evaluateOrderRiskForCheckout({
      customerName: "رياض منصوري",
      customerPhone: cleanOrder.customer_phone,
      wilayaCode: 58,
      packId: "PACK1",
      clientIp: "41.100.12.22",
      behavioralSignals: {
        deviceId: "dev_clean_human_99",
        formFillDurationMs: 12000,
        keystrokeCount: 16,
      },
      wilayaRisk: { ...lowWilayaEval },
    });
    assert.equal(trustedNextOrder.isSpam, false);
    assert.equal(trustedNextOrder.score, 0);
  });

  await test("Member AI rejects a non-spam order, and fake archive stays out of order scopes until unarchive", async () => {
    const cleanOrder = mockDb.tables.orders.find((o) => o.is_spam === false);
    const spamOrder = mockDb.tables.orders.find((o) => o.is_spam === true);
    assert.ok(cleanOrder?.order_id);
    assert.ok(spamOrder?.order_id);

    const modelCalls: string[] = [];
    const blocked = await generateDirectAiRiskVerdict({
      orderId: cleanOrder.order_id,
      demoMode: false,
      requireSpam: true,
      omitAdClickIds: true,
      fetchImpl: (async (url: string | URL | Request) => {
        modelCalls.push(String(url));
        throw new Error("model must not be called");
      }) as typeof fetch,
    });
    assert.equal(blocked.notSpam, true);
    assert.equal(modelCalls.length, 0);

    const member = await createConfirmationMember({
      name: "عضو فحص",
      username: `spamui_${Date.now().toString(36)}`,
      password: "secret-pass",
    });
    const staffReq = new NextRequest(
      `http://localhost:3000/api/confirm-desk/spams/${encodeURIComponent(cleanOrder.order_id)}/ai-verdict`,
      {
        method: "POST",
        headers: {
          Host: "localhost:3000",
          Origin: "http://localhost:3000",
          Cookie: `${STAFF_COOKIE}=${signStaffSession(member.id)}`,
        },
      },
    );
    const staffRes = await memberAiVerdictPOST(staffReq, {
      params: Promise.resolve({ orderId: cleanOrder.order_id }),
    });
    const staffJson = await staffRes.json();
    assert.equal(staffRes.status, 403);
    assert.equal(staffJson.error.code, "NOT_SPAM");

    const redacted = buildDirectAiVerdictUserPayload(
      {
        orderId: "ORV-SPAM",
        createdAt: new Date().toISOString(),
        customerName: "تجربة",
        phone: "0550000000",
        wilaya: "16",
        commune: "",
        productName: "منتج",
        totalDzd: 1000,
        status: "pending",
        riskScore: 80,
        riskLevel: "CRITICAL",
        riskDecision: "BLOCK",
        riskReasons: ["تكرار"],
        wilayaWarning: false,
        wilayaDeliveryRate: null,
        aiRiskVerdict: null,
        aiJudgment: null,
        aiReport: null,
        fakeOrderArchived: false,
        deviceId: "dev",
        behavioralSignals: {
          deviceId: "dev_keep",
          ttclid: "ttclid-secret",
          ttp: "ttp-secret",
          fbclid: "fbclid-secret",
          campaignId: "camp-secret",
        } as never,
        attributionSource: null,
      },
      { omitAdClickIds: true },
    );
    const redactedJson = JSON.stringify(redacted);
    assert.equal(redactedJson.includes("ttclid-secret"), false);
    assert.equal(redactedJson.includes("ttp-secret"), false);
    assert.equal(redactedJson.includes("fbclid-secret"), false);
    assert.equal(redactedJson.includes("camp-secret"), false);
    assert.equal(redactedJson.includes("dev_keep"), true);

    const archived = await mutateOrderRiskDisposition({
      orderId: spamOrder.order_id,
      action: "ARCHIVE_FAKE_ORDER",
      actor: "test",
    });
    assert.equal(archived.found, true);
    assert.equal(archived.rejectedCode, undefined);
    assert.equal(archived.isSpam, true);
    assert.equal(archived.fakeOrderArchived, true);
    assert.equal(spamOrder.is_spam, true);
    assert.equal(Boolean(spamOrder.metadata?.conversionArchived), false);
    assert.equal(spamOrder.metadata?.fakeOrderArchived, true);
    assert.equal(spamOrder.metadata?.risk?.fakeOrderArchived, true);

    const adminToken = generateSessionToken("admin_test_sid_01");
    for (const scope of ["active", "all", "converted"]) {
      const res = await deliveryGET(
        new NextRequest(`http://localhost:3000/api/delivery?action=get_all_orders&scope=${scope}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
        }),
      );
      const json = await res.json();
      assert.equal(res.status, 200);
      assert.equal(
        json.data.some((order: { orderId?: string }) => order.orderId === spamOrder.order_id),
        false,
        `archived fake order must stay out of scope=${scope}`,
      );
    }

    const activeSpams = await riskSpamsGET(
      new NextRequest("http://localhost:3000/api/risk/spams?section=active", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      }),
    );
    const activeSpamsJson = await activeSpams.json();
    assert.equal(
      activeSpamsJson.data.some((item: { orderId: string }) => item.orderId === spamOrder.order_id),
      false,
    );
    const archivedSpams = await riskSpamsGET(
      new NextRequest("http://localhost:3000/api/risk/spams?section=archived", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      }),
    );
    const archivedSpamsJson = await archivedSpams.json();
    assert.equal(
      archivedSpamsJson.data.some((item: { orderId: string }) => item.orderId === spamOrder.order_id),
      true,
    );

    const hiddenFromOrders = filterManagementScope(
      [
        { orderId: spamOrder.order_id, is_spam: true, metadata: spamOrder.metadata },
        { orderId: cleanOrder.order_id, is_spam: false, conversionArchived: false },
      ],
      "all",
    );
    assert.deepEqual(
      hiddenFromOrders.map((row) => row.orderId),
      [cleanOrder.order_id],
    );

    const restored = await mutateOrderRiskDisposition({
      orderId: spamOrder.order_id,
      action: "UNARCHIVE",
      actor: "test",
    });
    assert.equal(restored.isSpam, true);
    assert.equal(restored.fakeOrderArchived, false);
    assert.equal(spamOrder.metadata?.fakeOrderArchived, false);
    assert.equal(spamOrder.is_spam, true);

    const backToActive = await riskSpamsGET(
      new NextRequest("http://localhost:3000/api/risk/spams?section=active", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      }),
    );
    const backJson = await backToActive.json();
    assert.equal(
      backJson.data.some((item: { orderId: string }) => item.orderId === spamOrder.order_id),
      true,
    );
    const stillArchived = await riskSpamsGET(
      new NextRequest("http://localhost:3000/api/risk/spams?section=archived", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      }),
    );
    const stillArchivedJson = await stillArchived.json();
    assert.equal(
      stillArchivedJson.data.some((item: { orderId: string }) => item.orderId === spamOrder.order_id),
      false,
    );
    const ordersAfter = await deliveryGET(
      new NextRequest("http://localhost:3000/api/delivery?action=get_all_orders", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      }),
    );
    const ordersAfterJson = await ordersAfter.json();
    assert.equal(
      ordersAfterJson.data.some((order: { orderId?: string }) => order.orderId === spamOrder.order_id),
      false,
    );
  });

  // Ensure fallback-orders.json stays clean `[]\n`
  fs.writeFileSync(FALLBACK_ORDERS_PATH, "[]\n", "utf8");
  __testResetDatabaseInstance();
  console.log(`\nALL ${passed} BEHAVIORAL RISK, SPAMS & VERIFIED DELIVERY TESTS PASSED.`);
}

run().catch((err) => {
  console.error("\n[FAILED]", err);
  process.exit(1);
});
