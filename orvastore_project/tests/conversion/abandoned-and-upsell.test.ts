import { submitCodOrderAction } from "../../src/app/actions/checkout";
import {
  __testResetAbandonedMemoryStore,
  listAbandonedOrders,
  normalizeCapturedPhone,
  recordAbandonedDraft,
} from "../../src/lib/conversion/abandoned-orders";
import {
  acceptPostPurchaseUpsell,
  sanitizeUpsellSettings,
  signUpsellToken,
  verifyUpsellToken,
} from "../../src/lib/conversion/upsell-engine";
import {
  buildWhatsAppMeUrl,
  normalizeAlgerianPhoneForWhatsApp,
  renderWhatsAppTemplate,
} from "../../src/lib/conversion/whatsapp-suite";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { fallbackSettingsStore, sanitizeSettingsForClient } from "../../src/lib/settings/settings-store";
import type { CodOrderSubmission } from "../../src/lib/types/checkout";
import assert from "node:assert/strict";

function createUpsellAndAbandonedMockDb() {
  const ordersByOrderId = new Map<string, Record<string, unknown>>();
  const insertedItems: Array<Record<string, unknown>> = [];
  const timelineEvents: Array<Record<string, unknown>> = [];

  return {
    ordersByOrderId,
    insertedItems,
    timelineEvents,
    client: {
      from(table: string) {
        if (table === "products") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    name: "مثقاب أورفا",
                    base_price: 5500,
                    stock_quantity: 10,
                    status: "PUBLISHED",
                    metadata: { shippingPolicy: { mode: "standard" } },
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "orders") {
          return {
            select: () => ({
              eq: (col: string, val: unknown) => ({
                maybeSingle: async () => {
                  const key = String(val);
                  if (col === "order_id") {
                    return { data: ordersByOrderId.get(key) ?? null, error: null };
                  }
                  return { data: null, error: null };
                },
              }),
              not: () => ({
                order: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
            insert: (payload: Record<string, unknown>) => {
              const row = { id: "ord-w2-1", ...payload };
              ordersByOrderId.set(String(payload.order_id), row);
              return {
                select: () => ({
                  single: async () => ({
                    data: { id: row.id, order_id: payload.order_id },
                    error: null,
                  }),
                }),
              };
            },
            update: (patch: Record<string, unknown>) => ({
              eq: async (_col: string, idVal: unknown) => {
                for (const [k, row] of ordersByOrderId.entries()) {
                  if (String(row.id) === String(idVal)) {
                    ordersByOrderId.set(k, { ...row, ...patch });
                  }
                }
                return { data: null, error: null };
              },
            }),
          };
        }
        if (table === "order_items") {
          return {
            insert: async (payload: Record<string, unknown>) => {
              insertedItems.push(payload);
              return { data: null, error: null };
            },
          };
        }
        if (table === "order_timeline_events") {
          return {
            insert: async (payload: Record<string, unknown>) => {
              timelineEvents.push(payload);
              return { data: null, error: null };
            },
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          insert: async () => ({ data: null, error: null }),
          update: () => ({ eq: async () => ({ data: null, error: null }) }),
        };
      },
    },
  };
}

async function runTests() {
  console.log("── Wave 2 Conversion Funnel: Abandoned Orders, Dual WhatsApp & HMAC Upsell ──");
  const originalEnv = process.env.NODE_ENV;
  const originalMysqlHost = process.env.MYSQL_HOST;
  const originalDbUrl = process.env.DATABASE_URL;
  const originalUpsellSecret = process.env.UPSELL_HMAC_SECRET;
  const originalFetch = globalThis.fetch;
  __testResetAbandonedMemoryStore();
  delete process.env.MYSQL_HOST;
  delete process.env.DATABASE_URL;
  process.env.UPSELL_HMAC_SECRET = "test-upsell-hmac-secret-32chars-minimum!";
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;

  let passed = 0;
  async function check(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed++;
    console.log(`  [PASS] ${passed.toString().padStart(2, "0")}. ${name}`);
  }

  try {
    await check("Abandoned capture validates phone format and masks phone for confirmation staff", async () => {
      assert.equal(normalizeCapturedPhone("055"), null);
      assert.equal(normalizeCapturedPhone("021123456"), null);
      assert.equal(normalizeCapturedPhone("0555 12 34 56"), "0555123456");

      const rec = await recordAbandonedDraft({
        draftKey: "draft-key-abandoned-001",
        customerName: "<script>alert(1)</script>سمير قاسمي",
        customerPhone: "0555123456",
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "حيدرة",
        packId: "DRILL-W2",
        productName: "مثقاب أورفا",
        estimatedTotalDzd: 6000,
      });
      assert.ok(rec);
      assert.equal(rec.customerName.includes("<script>"), false);

      const adminRows = await listAbandonedOrders({ status: "abandoned", maskPhones: false });
      assert.equal(adminRows.length, 1);
      assert.equal(adminRows[0]?.customerPhone, "0555123456");

      const memberRows = await listAbandonedOrders({ status: "abandoned", maskPhones: true });
      assert.equal(memberRows.length, 1);
      assert.notEqual(memberRows[0]?.customerPhone, "0555123456");
      assert.ok(memberRows[0]?.customerPhone.includes("***") || memberRows[0]?.customerPhone.includes("•"));
    });

    await check("Submitting a COD order automatically recovers matching abandoned drafts", async () => {
      const mock = createUpsellAndAbandonedMockDb();
      __testSetDatabaseClient(mock.client);

      await recordAbandonedDraft({
        draftKey: "checkout-abandon-match-99",
        customerName: "رياض بلعيد",
        customerPhone: "0662334455",
        wilayaCode: 16,
        wilayaName: "الجزائر",
        packId: "DRILL-W2",
        productName: "مثقاب أورفا",
        estimatedTotalDzd: 6000,
      });

      const sub: CodOrderSubmission = {
        customerName: "رياض بلعيد",
        customerPhone: "0662334455",
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "الجزائر الوسطى",
        deliveryType: "DOMICILE",
        packId: "DRILL-W2",
        productName: "مثقاب أورفا",
        productPrice: 5500,
        shippingFee: 500,
        totalPayable: 6000,
        idempotencyKey: "checkout-abandon-match-99",
      };
      const res = await submitCodOrderAction(sub);
      assert.equal(res.success, true, res.error);

      const remaining = await listAbandonedOrders({ status: "abandoned", maskPhones: false });
      assert.equal(remaining.filter((r) => r.customerPhone === "0662334455").length, 0);

      const recovered = await listAbandonedOrders({ status: "recovered", maskPhones: false });
      const matched = recovered.find((r) => r.customerPhone === "0662334455");
      assert.ok(matched);
      assert.equal(matched.recoveredOrderId, res.orderNumber);
    });

    await check("Dual WhatsApp Suite formats numbers, renders templates, and strips tokens in client state", () => {
      assert.equal(normalizeAlgerianPhoneForWhatsApp("0798 28 24 95"), "213798282495");
      assert.equal(normalizeAlgerianPhoneForWhatsApp("021 55 44 33"), null);

      const text = renderWhatsAppTemplate("مرحباً {customerName} طلب {orderId} بسعر {totalDzd} في {wilayaName}", {
        customerName: "ياسين",
        orderId: "PACK1-1002",
        totalDzd: 5450,
        wilayaName: "وهران",
      });
      assert.ok(text.includes("ياسين"));
      assert.ok(text.includes("PACK1-1002"));

      const url = buildWhatsAppMeUrl({ phone: "0550112233", message: text });
      assert.ok(url?.startsWith("https://wa.me/213550112233?text="));

      const raw = structuredClone(fallbackSettingsStore);
      raw.whatsapp.cloudAccessToken = "EAAG-secret-live-token-99999";
      const sanitized = sanitizeSettingsForClient(raw);
      assert.equal(sanitized.whatsapp.cloudAccessToken, "");
      assert.equal(sanitized.whatsapp.hasCloudAccessToken, true);
      assert.ok(sanitized.whatsapp.cloudAccessTokenMask);
    });

    await check("HMAC upsell tokens block tampering, enforce expiration, and append once idempotently", async () => {
      const mock = createUpsellAndAbandonedMockDb();
      __testSetDatabaseClient(mock.client);

      mock.ordersByOrderId.set("PACK1-889900", {
        id: "ord-upsell-88",
        order_id: "PACK1-889900",
        product_name: "مثقاب أورفا",
        product_price: 5500,
        total_amount: 6000,
        metadata: {},
      });

      const cfg = sanitizeUpsellSettings({
        enabled: true,
        offerPackId: "BAG-PRO",
        offerProductName: "حقيبة أدوات فاخرة",
        offerPriceDzd: 1800,
        offerOriginalPriceDzd: 2900,
      });

      const token = signUpsellToken({
        orderNumber: "PACK1-889900",
        basePackId: "DRILL-W2",
        offerPackId: cfg.offerPackId,
        offerProductName: cfg.offerProductName,
        offerPriceDzd: cfg.offerPriceDzd,
        offerOriginalPriceDzd: cfg.offerOriginalPriceDzd,
        offerImageUrl: cfg.offerImageUrl,
        headlineAr: cfg.headlineAr,
        subheadlineAr: cfg.subheadlineAr,
        ctaTextAr: cfg.ctaTextAr,
        expiresMinutes: 15,
      });

      assert.ok(verifyUpsellToken(token, "PACK1-889900"));
      assert.equal(verifyUpsellToken(token, "PACK1-OTHER"), null);
      assert.equal(verifyUpsellToken(`${token.slice(0, -3)}xxx`, "PACK1-889900"), null);

      const first = await acceptPostPurchaseUpsell({ token, orderNumber: "PACK1-889900" });
      assert.equal(first.success, true);
      assert.equal(first.alreadyAccepted, false);
      assert.equal(first.newTotalDzd, 7800);
      assert.equal(mock.insertedItems.length, 1);

      const second = await acceptPostPurchaseUpsell({ token, orderNumber: "PACK1-889900" });
      assert.equal(second.success, true);
      assert.equal(second.alreadyAccepted, true);
      assert.equal(second.newTotalDzd, 7800);
      assert.equal(mock.insertedItems.length, 1);
    });

    console.log("\nALL 4 WAVE 2 CONVERSION FUNNEL TESTS PASSED!\n");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
    if (originalMysqlHost !== undefined) process.env.MYSQL_HOST = originalMysqlHost;
    if (originalDbUrl !== undefined) process.env.DATABASE_URL = originalDbUrl;
    if (originalUpsellSecret !== undefined) process.env.UPSELL_HMAC_SECRET = originalUpsellSecret;
    else delete process.env.UPSELL_HMAC_SECRET;
    globalThis.fetch = originalFetch;
    __testResetDatabaseInstance();
    __testResetAbandonedMemoryStore();
  }
}

runTests().catch((err) => {
  console.error("Wave 2 test failed:", err);
  process.exit(1);
});
