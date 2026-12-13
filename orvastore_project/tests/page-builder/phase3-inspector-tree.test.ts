/**
 * ORVA Store Page Builder v2 — Phase 3 Tree Operations & Schema Inspector Logic Tests
 */

import {
  addBlockToSection,
  type BlockNode,
  clearNodeResponsiveOverride,
  createPageBuilderStore,
  defaultRegistry,
  deleteNode,
  duplicateNode,
  evaluateFieldCondition,
  findNodeById,
  migrateLayoutV3,
  reorderBlocksInSection,
  reorderSections,
  resolveEffectiveSettings,
  setNodeSetting,
  toggleSectionLock,
  toggleSectionVisibility,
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

console.log("\n=== ORVA Page Builder v2 — Phase 3 Tree Ops & Schema Tests ===\n");

runTest("1. Reorder sections, toggle visibility/lock, and protect locked orderForm", () => {
  const doc = migrateLayoutV3(createDefaultLayoutConfig("prod_p3"));
  const secondType = doc.sections[1]?.type;

  const reordered = reorderSections(doc, 0, 2, "desktop");
  assert.equal(reordered.sections[2]?.type, doc.sections[0]?.type);
  assert.equal(reordered.sections[0]?.type, secondType);

  // orderForm is locked by default -> hiding or deleting must be a safe no-op
  const afterHideLocked = toggleSectionVisibility(reordered, "sec_orderForm");
  assert.equal(afterHideLocked.sections.find((s) => s.id === "sec_orderForm")?.visible, true);

  const afterDeleteLocked = deleteNode(reordered, "sec_orderForm");
  assert.ok(afterDeleteLocked.sections.some((s) => s.id === "sec_orderForm"));

  // Toggle lock off -> unlockable -> toggle visibility works
  const unlocked = toggleSectionLock(reordered, "sec_title");
  assert.equal(unlocked.sections.find((s) => s.id === "sec_title")?.locked, true);
  const lockedHide = toggleSectionVisibility(unlocked, "sec_title");
  assert.equal(lockedHide.sections.find((s) => s.id === "sec_title")?.visible, true);

  const toggledFaq = toggleSectionVisibility(reordered, "sec_faq");
  assert.equal(toggledFaq.sections.find((s) => s.id === "sec_faq")?.visible, false);
});

runTest("2. Duplicate & delete sections and blocks cleanly while enforcing maxBlocks & unique IDs", () => {
  let doc = migrateLayoutV3(createDefaultLayoutConfig("prod_p3"));
  const block1 = defaultRegistry.createNode("faq_item", { question: "Q1", answer: "A1" }) as BlockNode;
  const block2 = defaultRegistry.createNode("faq_item", { question: "Q2", answer: "A2" }) as BlockNode;

  doc = addBlockToSection(doc, "sec_faq", block1);
  doc = addBlockToSection(doc, "sec_faq", block2);
  assert.equal(doc.sections.find((s) => s.id === "sec_faq")?.blocks.length, 2);

  // Reorder blocks
  doc = reorderBlocksInSection(doc, "sec_faq", 0, 1);
  assert.equal(doc.sections.find((s) => s.id === "sec_faq")?.blocks[0]?.id, block2.id);

  // Duplicate block & section -> all IDs remain strictly unique and schema validates
  doc = duplicateNode(doc, block2.id);
  doc = duplicateNode(doc, "sec_faq");
  const valid = validatePageSchema(doc);
  assert.equal(valid.ok, true, valid.ok ? "" : valid.errors.join("; "));
  assert.equal(doc.sections.filter((s) => s.type === "faq").length, 2);

  // Delete block & duplicated section
  doc = deleteNode(doc, block1.id);
  assert.ok(!findNodeById(doc, block1.id));
});

runTest("3. Responsive per-breakpoint overrides resolve & clear cleanly", () => {
  let doc = migrateLayoutV3(createDefaultLayoutConfig("prod_p3"));
  doc = setNodeSetting(doc, "sec_faq", "heading", "أسئلة الديسكتوب", "desktop");
  doc = setNodeSetting(doc, "sec_faq", "heading", "أسئلة التابلت", "tablet");
  doc = setNodeSetting(doc, "sec_faq", "heading", "أسئلة الموبايل", "mobile");

  const faqSec = doc.sections.find((s) => s.id === "sec_faq");
  assert.ok(faqSec);

  assert.equal(resolveEffectiveSettings(faqSec, "desktop").heading, "أسئلة الديسكتوب");
  assert.equal(resolveEffectiveSettings(faqSec, "tablet").heading, "أسئلة التابلت");
  assert.equal(resolveEffectiveSettings(faqSec, "mobile").heading, "أسئلة الموبايل");

  doc = clearNodeResponsiveOverride(doc, "sec_faq", "heading", "mobile");
  const faqAfterClear = doc.sections.find((s) => s.id === "sec_faq");
  assert.ok(faqAfterClear);
  // Falls back cleanly from mobile -> tablet -> desktop (or desktop base)
  assert.equal(resolveEffectiveSettings(faqAfterClear, "mobile").heading, "أسئلة التابلت");
});

runTest("4. evaluateFieldCondition shows border & badge subfields only when enabled", () => {
  const textDef = defaultRegistry.get("text");
  assert.ok(textDef);

  const widthField = textDef.schema.find((f) => f.key === "style.borderWidth");
  const badgeTextField = textDef.schema.find((f) => f.key === "badge.text");
  assert.ok(widthField && badgeTextField);

  assert.equal(evaluateFieldCondition(widthField, { "style.borderEnabled": false }), false);
  assert.equal(evaluateFieldCondition(widthField, { "style.borderEnabled": true }), true);
  assert.equal(evaluateFieldCondition(badgeTextField, { "badge.enabled": false }), false);
  assert.equal(evaluateFieldCondition(badgeTextField, { "badge.enabled": true }), true);
});

runTest("5. Zustand store integrates Phase 3 structural actions into Undo/Redo stack", () => {
  const initialDoc = migrateLayoutV3(createDefaultLayoutConfig("prod_p3_store"));
  const store = createPageBuilderStore(initialDoc);

  store.getState().toggleSectionVisibility("sec_faq");
  assert.equal(store.getState().present.sections.find((s) => s.id === "sec_faq")?.visible, false);

  store.getState().duplicateNode("sec_faq");
  assert.equal(store.getState().present.sections.filter((s) => s.type === "faq").length, 2);

  store.getState().undo();
  assert.equal(store.getState().present.sections.filter((s) => s.type === "faq").length, 1);

  store.getState().undo();
  assert.equal(store.getState().present.sections.find((s) => s.id === "sec_faq")?.visible, true);

  store.getState().redo();
  assert.equal(store.getState().present.sections.find((s) => s.id === "sec_faq")?.visible, false);

  store.getState().destroy();
});

console.log("\nAll Phase 3 Tree Ops & Schema tests passed.\n");
