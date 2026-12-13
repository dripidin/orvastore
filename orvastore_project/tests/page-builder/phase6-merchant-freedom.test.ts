/**
 * ORVA Store Page Builder v2 — Phase 6 Merchant Freedom Tests
 *
 * Verifies:
 * 1. Declarative visibility conditions (`evaluateDisplayCondition`)
 * 2. Non-destructive sizing, transitions, and section dividers (`style-css.ts`)
 * 3. Drop-in E-Commerce micro-blocks (`free_shipping_notice`, `price_display`) + savings math
 * 4. Product gallery dots & slider schema controls (`gallery`)
 */

import {
  type BlockNode,
  computeNodeStyleCss,
  computePriceSummary,
  type DataContextValue,
  defaultRegistry,
  evaluateDisplayCondition,
  type PageSchema,
  resolveSectionDividers,
  resolveTransitionClassName,
  SCHEMA_VERSION,
  validatePageSchema,
} from "../../src/lib/page-builder/index";
import assert from "node:assert/strict";

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    throw err;
  }
}

console.log("\n=== ORVA Page Builder v2 — Phase 6 Merchant Freedom Tests ===\n");

runTest("1. evaluateDisplayCondition handles free_shipping_only, has_discount, in_stock_only, and device rules", () => {
  const discountedFreeCtx: DataContextValue = {
    product: {
      id: "p_discount_free",
      title: "منتج بعرض مجاني",
      sellingPrice: 3900,
      originalPrice: 5200,
      stockQuantity: 12,
      showOutOfStock: false,
      shippingPolicy: { mode: "free_all" },
    },
    collection: null,
    post: null,
    settings: {},
    useMockFallback: false,
  };

  const paidFullPriceOutCtx: DataContextValue = {
    product: {
      id: "p_paid_oos",
      title: "منتج غير مخفض",
      sellingPrice: 4500,
      originalPrice: null,
      stockQuantity: 0,
      showOutOfStock: true,
      shippingPolicy: { mode: "standard" },
    },
    collection: null,
    post: null,
    settings: {},
    useMockFallback: false,
  };

  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "always" }, "desktop", paidFullPriceOutCtx).visible,
    true,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "free_shipping_only" }, "desktop", discountedFreeCtx).visible,
    true,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "free_shipping_only" }, "desktop", paidFullPriceOutCtx).visible,
    false,
  );

  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "has_discount" }, "desktop", discountedFreeCtx).visible,
    true,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "has_discount" }, "desktop", paidFullPriceOutCtx).visible,
    false,
  );

  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "in_stock_only" }, "desktop", discountedFreeCtx).visible,
    true,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "in_stock_only" }, "desktop", paidFullPriceOutCtx).visible,
    false,
  );

  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "desktop_only" }, "desktop", discountedFreeCtx).visible,
    true,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "desktop_only" }, "mobile", discountedFreeCtx).visible,
    false,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "mobile_only" }, "mobile", discountedFreeCtx).visible,
    true,
  );
  assert.equal(
    evaluateDisplayCondition({ "visibility.condition": "mobile_only" }, "desktop", discountedFreeCtx).visible,
    false,
  );
});

runTest(
  "2. computeNodeStyleCss preserves native defaults while emitting opt-in sizing, transitions, and dividers",
  () => {
    const baselineCss = computeNodeStyleCss({});
    assert.equal(baselineCss.borderWidth, undefined);
    assert.equal(baselineCss.width, undefined);
    assert.equal(baselineCss.maxWidth, undefined);
    assert.equal(baselineCss.minHeight, undefined);
    assert.equal(baselineCss.transitionDuration, undefined);
    assert.equal(resolveTransitionClassName({}), "");

    const customCss = computeNodeStyleCss({
      "style.widthMode": "custom",
      "style.widthPx": 320,
      "style.maxWidthPx": 640,
      "style.minHeightPx": 140,
      "style.transitionPreset": "hover_lift",
      "style.transitionDurationMs": 350,
    });
    assert.equal(customCss.width, "320px");
    assert.equal(customCss.maxWidth, "640px");
    assert.equal(customCss.minHeight, "140px");
    assert.equal(customCss.transitionDuration, "350ms");
    assert.ok(resolveTransitionClassName({ "style.transitionPreset": "hover_lift" }).includes("hover:-translate-y-1"));

    const fullWidthCss = computeNodeStyleCss({ "style.widthMode": "full", "style.widthPx": 220 });
    assert.equal(fullWidthCss.width, "100%");

    const dividers = resolveSectionDividers({
      "divider.topShape": "wave",
      "divider.topHeightPx": 48,
      "divider.topColor": "#fffbeb",
      "divider.topFlip": true,
      "divider.bottomShape": "none",
    });
    assert.equal(dividers.top?.shape, "wave");
    assert.equal(dividers.top?.heightPx, 48);
    assert.equal(dividers.top?.color, "#fffbeb");
    assert.equal(dividers.top?.flip, true);
    assert.equal(dividers.bottom, null);
  },
);

runTest("3. ecommerce micro-blocks register cleanly, pass AST validation, and compute live discount savings", () => {
  const freeShippingDef = defaultRegistry.get("free_shipping_notice");
  const priceDef = defaultRegistry.get("price_display");
  assert.ok(freeShippingDef && freeShippingDef.kind === "block");
  assert.ok(priceDef && priceDef.kind === "block");

  const freeBlock = defaultRegistry.createNode("free_shipping_notice") as BlockNode;
  const priceBlock = defaultRegistry.createNode("price_display") as BlockNode;
  assert.equal(freeBlock.settings["style.borderEnabled"], false);
  assert.equal(priceBlock.settings["style.borderEnabled"], false);

  const summary = computePriceSummary(
    { priceBeforeLabel: "قبل:", currencySymbol: "د.ج", showPriceBefore: true, showSavingsBadge: true },
    {
      product: { id: "p_sale", sellingPrice: 3000, originalPrice: 4000 },
      collection: null,
      post: null,
      settings: {},
      useMockFallback: false,
    },
  );
  assert.equal(summary.sellingPrice, 3000);
  assert.equal(summary.originalPrice, 4000);
  assert.equal(summary.hasDiscount, true);
  assert.equal(summary.savingsPercent, 25);

  const titleDef = defaultRegistry.get("title");
  assert.ok(titleDef?.acceptsBlocks?.includes("free_shipping_notice"));
  assert.ok(titleDef?.acceptsBlocks?.includes("price_display"));

  const doc: PageSchema = {
    schemaVersion: SCHEMA_VERSION,
    id: "page_phase6_test",
    slug: "test-product",
    title: "Test Product",
    templateType: "product",
    status: "draft",
    themeOverrides: {},
    sections: [
      {
        id: "sec_title",
        type: "title",
        label: "عنوان المنتج",
        visible: true,
        locked: false,
        settings: {},
        responsive: {},
        blocks: [freeBlock, priceBlock],
      },
    ],
  };
  const validation = validatePageSchema(doc);
  assert.equal(validation.ok, true, validation.ok ? undefined : validation.errors.join("; "));
});

runTest("4. gallery section definition includes customizable dot pagination and thumbnail controls", () => {
  const galleryDef = defaultRegistry.get("gallery");
  assert.ok(galleryDef);
  assert.equal(galleryDef.defaultSettings["gallery.dotsEnabled"], true);
  assert.equal(galleryDef.defaultSettings["gallery.dotStyle"], "dots");
  assert.equal(galleryDef.defaultSettings["gallery.dotPosition"], "overlay_bottom");
  assert.equal(galleryDef.defaultSettings["gallery.showThumbnails"], true);

  const keys = new Set(galleryDef.schema.map((f) => f.key));
  for (const requiredKey of [
    "gallery.dotsEnabled",
    "gallery.dotStyle",
    "gallery.dotPosition",
    "gallery.dotActiveColor",
    "gallery.dotInactiveColor",
    "gallery.showThumbnails",
    "divider.topShape",
    "divider.bottomShape",
    "style.widthMode",
    "style.transitionPreset",
    "visibility.condition",
  ]) {
    assert.ok(keys.has(requiredKey), `Missing gallery schema key: ${requiredKey}`);
  }
});
