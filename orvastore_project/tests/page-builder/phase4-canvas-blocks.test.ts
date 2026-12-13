/**
 * ORVA Store Page Builder v2 — Phase 4 Style Compiler, Badges & CMS/E-Commerce Blocks Tests
 */

import {
  addSection,
  computeNodeStyleCss,
  createPageBuilderStore,
  defaultRegistry,
  migrateLayoutV3,
  moveSectionByDelta,
  resolveNodeBadge,
  type SectionNode,
  validatePageSchema,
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

console.log("\n=== ORVA Page Builder v2 — Phase 4 Canvas & CMS Blocks Tests ===\n");

runTest("1. computeNodeStyleCss keeps border off by default and emits border CSS only when enabled", () => {
  const defaultCss = computeNodeStyleCss({
    "style.borderEnabled": false,
    "style.borderWidth": 3,
    "style.borderColor": "#ff0000",
  });
  assert.equal(defaultCss.borderWidth, undefined);
  assert.equal(defaultCss.borderStyle, undefined);
  assert.equal(defaultCss.borderColor, undefined);

  const activeCss = computeNodeStyleCss({
    "style.borderEnabled": true,
    "style.borderWidth": 2,
    "style.borderStyle": "dashed",
    "style.borderColor": "#d97706",
    "style.radius": 18,
    "style.backgroundColor": "#fffbeb",
    "style.textColor": "#0f172a",
  });
  assert.equal(activeCss.borderWidth, "2px");
  assert.equal(activeCss.borderStyle, "dashed");
  assert.equal(activeCss.borderColor, "#d97706");
  assert.equal(activeCss.borderRadius, "18px");
  assert.equal(activeCss.backgroundColor, "#fffbeb");
  assert.equal(activeCss.color, "#0f172a");
});

runTest("2. resolveNodeBadge returns editable badge config with pill/rounded/square shapes", () => {
  const hiddenBadge = resolveNodeBadge({ "badge.enabled": false, "badge.text": "عرض" });
  assert.equal(hiddenBadge.enabled, false);

  const pillBadge = resolveNodeBadge({
    "badge.enabled": true,
    "badge.text": "الأكثر مبيعاً",
    "badge.shape": "pill",
    "badge.backgroundColor": "#fef3c7",
    "badge.textColor": "#92400e",
    "badge.borderColor": "#fde68a",
  });
  assert.equal(pillBadge.enabled, true);
  assert.equal(pillBadge.text, "الأكثر مبيعاً");
  assert.equal(pillBadge.style.borderRadius, "9999px");

  const squareBadge = resolveNodeBadge({
    "badge.enabled": true,
    "badge.text": "جديد",
    "badge.shape": "square",
  });
  assert.equal(squareBadge.style.borderRadius, "4px");
});

runTest("3. Core CMS and E-Commerce section definitions are registered with border + badge customization", () => {
  const requiredTypes = [
    "header_nav",
    "hero_banner",
    "product_grid",
    "feature_columns",
    "rich_text_image",
    "testimonials",
    "footer",
  ];
  for (const type of requiredTypes) {
    const def = defaultRegistry.get(type);
    assert.ok(def, `Missing core section definition '${type}'`);
    assert.equal(def.kind, "section");
    assert.equal(def.defaultSettings["style.borderEnabled"], false);
    assert.ok(def.schema.some((f) => f.key === "style.borderEnabled"));
    assert.ok(def.schema.some((f) => f.key === "badge.text"));
  }
});

runTest("4. addSection and moveSectionByDelta update PageSchema & store history cleanly", () => {
  const initialDoc = migrateLayoutV3(createDefaultLayoutConfig("prod_p4"));
  const heroSection = defaultRegistry.createNode("hero_banner") as SectionNode;

  let doc = addSection(initialDoc, heroSection, 0);
  assert.equal(doc.sections[0]?.type, "hero_banner");

  doc = moveSectionByDelta(doc, heroSection.id, 1);
  assert.equal(doc.sections[1]?.id, heroSection.id);

  const valid = validatePageSchema(doc);
  assert.equal(valid.ok, true, valid.ok ? "" : valid.errors.join("; "));

  const store = createPageBuilderStore(initialDoc);
  store.getState().addSection(defaultRegistry.createNode("hero_banner") as SectionNode, 0);
  assert.equal(store.getState().present.sections[0]?.type, "hero_banner");

  store.getState().undo();
  assert.equal(store.getState().present.sections[0]?.type, initialDoc.sections[0]?.type);

  store.getState().destroy();
});

console.log("\nAll Phase 4 Canvas & CMS Blocks tests passed.\n");
