/**
 * ORVA Store Page Builder v2 — Phase 5 Dynamic Data Binding & Polish Tests
 */

import {
  type BlockNode,
  createPageBuilderStore,
  type DataContextValue,
  defaultRegistry,
  interpolateTemplateString,
  MOCK_PREVIEW_COLLECTION,
  MOCK_PREVIEW_POST,
  MOCK_PREVIEW_PRODUCT,
  migrateLayoutV3,
  resolveBindingExpression,
  resolveNodeWithBindings,
  setNodeBinding,
} from "../../src/lib/page-builder/index";
import { createDefaultLayoutConfig } from "../../src/lib/repository/layout-types";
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

console.log("\n=== ORVA Page Builder v2 — Phase 5 Dynamic Binding & Polish Tests ===\n");

runTest("1. resolveBindingExpression resolves product, collection, post, and mock fallbacks", () => {
  const liveCtx: DataContextValue = {
    product: {
      id: "p_live",
      title: "جاكيت جلد كلاسيكي",
      sellingPrice: 8900,
      originalPrice: 11000,
      description: "جلد طبيعي فاخر",
    },
    collection: {
      id: "col_winter",
      name: "تشكيلة الشتاء",
      products: [],
    },
    post: {
      id: "post_1",
      title: "دليل المقاسات",
      excerpt: "كيف تختار المقاس المناسب بسهولة",
    },
    settings: { storeName: "ORVA" },
    useMockFallback: true,
  };

  assert.equal(resolveBindingExpression({ source: "product", path: "title" }, liveCtx), "جاكيت جلد كلاسيكي");
  assert.equal(resolveBindingExpression({ source: "product", path: "price" }, liveCtx), 8900);
  assert.equal(resolveBindingExpression({ source: "product", path: "compareAtPrice" }, liveCtx), 11000);
  assert.equal(resolveBindingExpression({ source: "collection", path: "name" }, liveCtx), "تشكيلة الشتاء");
  assert.equal(
    resolveBindingExpression({ source: "post", path: "excerpt" }, liveCtx),
    "كيف تختار المقاس المناسب بسهولة",
  );

  const emptyWithMock: DataContextValue = {
    product: null,
    collection: null,
    post: null,
    settings: {},
    useMockFallback: true,
  };
  assert.equal(
    resolveBindingExpression({ source: "product", path: "title" }, emptyWithMock),
    MOCK_PREVIEW_PRODUCT.title,
  );
  assert.equal(
    resolveBindingExpression({ source: "collection", path: "name" }, emptyWithMock),
    MOCK_PREVIEW_COLLECTION.name,
  );
  assert.equal(resolveBindingExpression({ source: "post", path: "excerpt" }, emptyWithMock), MOCK_PREVIEW_POST.excerpt);
});

runTest("2. interpolateTemplateString and resolveNodeWithBindings hydrate mustache & structured bindings", () => {
  const ctx: DataContextValue = {
    product: { id: "p_1", title: "ساعة ذكية", sellingPrice: 4200 },
    collection: null,
    post: null,
    settings: {},
    useMockFallback: true,
  };

  const rendered = interpolateTemplateString("احصل على {{ product.title }} بسعر {{ product.price }} د.ج", ctx);
  assert.equal(rendered, "احصل على ساعة ذكية بسعر 4200 د.ج");

  const textBlock: BlockNode = defaultRegistry.createNode("text", { content: "نص احتياطي" }) as BlockNode;
  textBlock.bindings = {
    content: { source: "product", path: "title", fallback: "منتج افتراضي" },
  };
  const resolved = resolveNodeWithBindings(textBlock, "desktop", ctx);
  assert.equal(resolved.content, "ساعة ذكية");
});

runTest("3. setNodeBinding updates block bindings with Undo/Redo support", () => {
  const doc = migrateLayoutV3(createDefaultLayoutConfig("prod_p5"));
  const textBlock = defaultRegistry.createNode("text") as BlockNode;
  doc.sections[0]?.blocks.push(textBlock);

  const bound = setNodeBinding(doc, textBlock.id, "content", { source: "product", path: "title" });
  const foundBound = bound.sections[0]?.blocks.find((b) => b.id === textBlock.id);
  assert.equal(foundBound?.bindings?.content?.path, "title");

  const store = createPageBuilderStore(doc);
  store.getState().setNodeBinding(textBlock.id, "content", { source: "product", path: "price" });
  assert.equal(store.getState().present.sections[0]?.blocks[0]?.bindings?.content?.path, "price");

  store.getState().undo();
  assert.equal(store.getState().present.sections[0]?.blocks[0]?.bindings?.content, undefined);

  store.getState().redo();
  assert.equal(store.getState().present.sections[0]?.blocks[0]?.bindings?.content?.path, "price");

  store.getState().destroy();
});

console.log("\nAll Phase 5 Dynamic Binding & Polish tests passed.\n");
