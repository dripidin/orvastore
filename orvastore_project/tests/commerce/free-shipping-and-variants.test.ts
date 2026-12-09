import { submitCodOrderAction } from "../../src/app/actions/checkout";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import {
  formatShippingBadgeAr,
  resolveAuthoritativeDeliveryFee,
  resolveCatalogSelection,
  sanitizeCustomFields,
  sanitizeOptionGroups,
  sanitizeShippingPolicy,
  sanitizeVariantOffers,
} from "../../src/lib/delivery/shipping-policy";
import {
  DEFAULT_COD_FORM_CONFIG,
  DEFAULT_SPREE_THEME_CONFIG,
  sanitizeCodFormConfig,
  sanitizeSpreeThemeConfig,
  sanitizeThemeTemplateId,
} from "../../src/lib/settings/storefront-theme";
import type { CodOrderSubmission } from "../../src/lib/types/checkout";
import assert from "node:assert/strict";

function createProductCatalogMockDb(productRow: Record<string, unknown> | null) {
  const insertedOrders: Array<Record<string, unknown>> = [];
  const insertedItems: Array<Record<string, unknown>> = [];
  return {
    insertedOrders,
    insertedItems,
    client: {
      from(table: string) {
        if (table === "products") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: productRow,
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "orders") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
              not: () => ({
                order: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
            insert: (payload: Record<string, unknown>) => {
              insertedOrders.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: { id: "ord-uuid-1", order_id: payload.order_id },
                    error: null,
                  }),
                }),
              };
            },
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
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          insert: async () => ({ data: null, error: null }),
          update: () => ({
            eq: async () => ({ data: null, error: null }),
          }),
        };
      },
    },
  };
}

async function runTests() {
  console.log("── Wave 1 Commerce Core: Free Delivery, Variants & Theme Customizer Suite ──");

  const originalNodeEnv = process.env.NODE_ENV;
  const originalFetch = globalThis.fetch;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;

  let passed = 0;
  async function check(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed++;
    console.log(`  [PASS] ${passed.toString().padStart(2, "0")}. ${name}`);
  }

  try {
    await check("sanitizeShippingPolicy and formatShippingBadgeAr handle all modes cleanly", () => {
      const std = sanitizeShippingPolicy({ mode: "invalid_mode" });
      assert.equal(std.mode, "standard");
      assert.equal(formatShippingBadgeAr(std), null);

      const desk = sanitizeShippingPolicy({ mode: "free_stopdesk", badgeTextAr: "مكتب مجاني" });
      assert.equal(desk.mode, "free_stopdesk");
      assert.equal(formatShippingBadgeAr(desk), "مكتب مجاني");

      const aboveQty = sanitizeShippingPolicy({ mode: "free_above_qty", minQuantity: 3 });
      assert.equal(aboveQty.minQuantity, 3);
      assert.equal(formatShippingBadgeAr(aboveQty), "توصيل مجاني من 3 قطع+");
    });

    await check(
      "resolveAuthoritativeDeliveryFee enforces free_all, free_stopdesk, qty, amount, and variant override",
      () => {
        const freeAll = resolveAuthoritativeDeliveryFee({
          wilayaCode: 16,
          deliveryType: "DOMICILE",
          subtotalDzd: 4000,
          shippingPolicy: { mode: "free_all" },
        });
        assert.equal(freeAll.shippingFeeDzd, 0);
        assert.equal(freeAll.isFreeShipping, true);

        const deskDomicile = resolveAuthoritativeDeliveryFee({
          wilayaCode: 16,
          deliveryType: "DOMICILE",
          subtotalDzd: 4000,
          shippingPolicy: { mode: "free_stopdesk" },
        });
        assert.equal(deskDomicile.shippingFeeDzd, 500);
        assert.equal(deskDomicile.isFreeShipping, false);

        const deskStop = resolveAuthoritativeDeliveryFee({
          wilayaCode: 16,
          deliveryType: "STOP_DESK",
          subtotalDzd: 4000,
          shippingPolicy: { mode: "free_stopdesk" },
        });
        assert.equal(deskStop.shippingFeeDzd, 0);
        assert.equal(deskStop.isFreeShipping, true);

        const qty2 = resolveAuthoritativeDeliveryFee({
          wilayaCode: 16,
          deliveryType: "DOMICILE",
          quantity: 2,
          subtotalDzd: 9000,
          shippingPolicy: { mode: "free_above_qty", minQuantity: 2 },
        });
        assert.equal(qty2.shippingFeeDzd, 0);
        assert.equal(qty2.isFreeShipping, true);

        const variantOverride = resolveAuthoritativeDeliveryFee({
          wilayaCode: 16,
          deliveryType: "DOMICILE",
          quantity: 1,
          subtotalDzd: 8000,
          shippingPolicy: { mode: "standard" },
          variantFreeShippingOverride: true,
        });
        assert.equal(variantOverride.shippingFeeDzd, 0);
        assert.equal(variantOverride.isFreeShipping, true);
      },
    );

    await check("resolveCatalogSelection validates variant offer price, quantity, and unavailable variants", () => {
      const variants = sanitizeVariantOffers([
        { id: "v1", label: "قطعة واحدة", quantity: 1, priceDzd: 4500, isAvailable: true },
        { id: "v2", label: "قطعتان عرض", quantity: 2, priceDzd: 8200, freeShippingOverride: true, isAvailable: true },
        { id: "v3", label: "نفد", quantity: 1, priceDzd: 4000, stock: 0, isAvailable: true },
      ]);
      assert.equal(variants.length, 3);

      const validV2 = resolveCatalogSelection({
        basePriceDzd: 4500,
        variants,
        submittedPriceDzd: 8200,
        quantity: 2,
        variantId: "v2",
      });
      assert.equal(validV2.valid, true);
      assert.equal(validV2.matchedVariant?.freeShippingOverride, true);

      const tamperedPrice = resolveCatalogSelection({
        basePriceDzd: 4500,
        variants,
        submittedPriceDzd: 1000,
        quantity: 2,
        variantId: "v2",
      });
      assert.equal(tamperedPrice.valid, false);

      const oos = resolveCatalogSelection({
        basePriceDzd: 4500,
        variants,
        submittedPriceDzd: 4000,
        variantId: "v3",
      });
      assert.equal(oos.valid, false);
    });

    await check(
      "submitCodOrderAction rejects tampered shippingFee: 0 when product shippingPolicy is standard",
      async () => {
        const mock = createProductCatalogMockDb({
          name: "منتج قياسي",
          base_price: 5000,
          stock_quantity: 20,
          status: "PUBLISHED",
          metadata: {
            shippingPolicy: { mode: "standard" },
          },
        });
        __testSetDatabaseClient(mock.client);

        const payload: CodOrderSubmission = {
          customerName: "سفيان بن علي",
          customerPhone: "0555123456",
          wilayaCode: 16,
          wilayaName: "الجزائر",
          communeName: "حيدرة",
          deliveryType: "DOMICILE",
          packId: "DRILL-STD",
          productName: "منتج قياسي",
          productPrice: 5000,
          shippingFee: 0,
          totalPayable: 5000,
          idempotencyKey: "test-tamper-free-ship-0001",
        };
        const res = await submitCodOrderAction(payload);
        assert.equal(res.success, false);
        assert.ok(res.validationErrors?.shippingFee, "Server must reject client-forged shippingFee: 0");
        assert.equal(mock.insertedOrders.length, 0);
      },
    );

    await check(
      "submitCodOrderAction accepts shippingFee: 0 and saves variant snapshot when free_stopdesk / variant offer qualifies",
      async () => {
        const mock = createProductCatalogMockDb({
          name: "مثقاب أورفا برو",
          base_price: 6000,
          stock_quantity: 20,
          status: "PUBLISHED",
          metadata: {
            shippingPolicy: { mode: "free_stopdesk", badgeTextAr: "توصيل مجاني للمكتب" },
            variants: [
              {
                id: "bundle-2x",
                label: "قطعتان + توصيل منزلي مجاني",
                quantity: 2,
                priceDzd: 11200,
                freeShippingOverride: true,
                isAvailable: true,
              },
            ],
          },
        });
        __testSetDatabaseClient(mock.client);

        const deskRes = await submitCodOrderAction({
          customerName: "أمين قادري",
          customerPhone: "0661223344",
          wilayaCode: 16,
          wilayaName: "الجزائر",
          communeName: "الجزائر الوسطى",
          deliveryType: "STOP_DESK",
          packId: "DRILL-PRO",
          productName: "مثقاب أورفا برو",
          productPrice: 6000,
          shippingFee: 0,
          totalPayable: 6000,
          idempotencyKey: "test-valid-free-stopdesk-0002",
        });
        assert.equal(deskRes.success, true, deskRes.error);
        assert.equal(mock.insertedOrders[0]?.delivery_fee, 0);

        const bundleRes = await submitCodOrderAction({
          customerName: "نور الدين حماني",
          customerPhone: "0771998877",
          wilayaCode: 31,
          wilayaName: "وهران",
          communeName: "السانيا",
          deliveryType: "DOMICILE",
          packId: "DRILL-PRO",
          productName: "مثقاب أورفا برو",
          quantity: 2,
          variantId: "bundle-2x",
          variantLabel: "قطعتان + توصيل منزلي مجاني",
          productPrice: 11200,
          shippingFee: 0,
          totalPayable: 11200,
          idempotencyKey: "test-valid-bundle-free-0003",
        });
        assert.equal(bundleRes.success, true, bundleRes.error);
        assert.equal(mock.insertedOrders[1]?.quantity, 2);
        assert.equal(mock.insertedItems[1]?.variant_label_snapshot, "قطعتان + توصيل منزلي مجاني");
        assert.equal(mock.insertedItems[1]?.quantity, 2);
      },
    );

    await check(
      "sanitizeSpreeThemeConfig, sanitizeCodFormConfig, optionGroups & customFields strip markup cleanly",
      () => {
        assert.equal(sanitizeThemeTemplateId("storefront_spree"), "storefront_spree");
        assert.equal(sanitizeThemeTemplateId("unknown_theme"), "orva_classic");

        const spree = sanitizeSpreeThemeConfig({
          ...DEFAULT_SPREE_THEME_CONFIG,
          heroHeadingAr: "<script>alert(1)</script>واجهة سبري الحديثة",
          gridColumnsDesktop: 3,
        });
        assert.equal(spree.gridColumnsDesktop, 3);
        assert.equal(spree.heroHeadingAr.includes("<"), false);

        const form = sanitizeCodFormConfig({
          ...DEFAULT_COD_FORM_CONFIG,
          cardStyle: "elevated",
          submitButtonTextAr: "اطلب الآن > مجاناً",
          requireDeliveryAddress: true,
        });
        assert.equal(form.cardStyle, "elevated");
        assert.equal(form.requireDeliveryAddress, true);
        assert.equal(form.submitButtonTextAr.includes(">"), false);

        const groups = sanitizeOptionGroups([{ name: "اللون", values: ["أسود", "أصفر", "أسود"] }]);
        assert.equal(groups.length, 1);
        assert.deepEqual(groups[0].values, ["أسود", "أصفر"]);

        const specs = sanitizeCustomFields([{ label: "الجهد", value: "20V", type: "text" }]);
        assert.equal(specs.length, 1);
        assert.equal(specs[0].value, "20V");
      },
    );

    console.log(`\nALL ${passed} WAVE 1 COMMERCE CORE TESTS PASSED!`);
  } finally {
    __testResetDatabaseInstance();
    globalThis.fetch = originalFetch;
    if (originalNodeEnv !== undefined) {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    } else {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    }
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
