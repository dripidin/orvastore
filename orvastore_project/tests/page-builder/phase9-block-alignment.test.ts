/**
 * ORVA Store Page Builder v2 — Phase 9 Universal Block & Section Alignment Tests
 *
 * Verifies:
 * 1. Every block & section definition in `defaultRegistry` exposes responsive `style.align`
 *    with `auto`, `right`, `center`, and `left` options.
 * 2. `resolveNodeAlignment` and `resolveRtlFlexJustify` map `style.align` and legacy `align`
 *    (`start` | `center` | `end`) consistently for RTL storefront rendering.
 * 3. `computeNodeStyleCss` emits `textAlign` and horizontal auto-margins when width-constrained,
 *    while preserving untouched `auto` defaults and explicit `style.margin` overrides.
 * 4. Per-breakpoint responsive alignment (`desktop` vs `mobile`) resolves cleanly and validates.
 */

import {
  type BlockNode,
  computeNodeStyleCss,
  defaultRegistry,
  migrateLayoutV3,
  type PageSchema,
  resolveEffectiveSettings,
  resolveNodeAlignment,
  resolveRtlFlexJustify,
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

console.log("\n=== ORVA Page Builder v2 — Phase 9 Block & Section Alignment Tests ===\n");

runTest("1. All registered blocks and sections include responsive style.align (auto/right/center/left)", () => {
  const defs = defaultRegistry.list();
  assert.ok(defs.length >= 15);
  for (const def of defs) {
    const field = def.schema.find((f) => f.key === "style.align");
    assert.ok(field, `Missing style.align field on definition '${def.type}'`);
    assert.equal(field.type, "select");
    assert.equal(field.responsive, true, `style.align on '${def.type}' should be responsive`);
    const optionValues = (field.options ?? []).map((o) => o.value);
    assert.deepEqual(optionValues, ["auto", "right", "center", "left"]);
  }
});

runTest("2. resolveNodeAlignment & resolveRtlFlexJustify handle style.align and legacy align", () => {
  assert.equal(resolveNodeAlignment({}), null);
  assert.equal(resolveNodeAlignment({ "style.align": "auto" }), null);
  assert.equal(resolveNodeAlignment({ "style.align": "right" }), "right");
  assert.equal(resolveNodeAlignment({ "style.align": "center" }), "center");
  assert.equal(resolveNodeAlignment({ "style.align": "left" }), "left");
  assert.equal(resolveNodeAlignment({ "style.align": "start" }), "right");
  assert.equal(resolveNodeAlignment({ "style.align": "end" }), "left");

  // Backward compatibility with pre-Phase-9 `align` setting
  assert.equal(resolveNodeAlignment({ align: "center" }), "center");
  assert.equal(resolveNodeAlignment({ align: "end" }), "left");
  assert.equal(resolveNodeAlignment({ align: "start" }), null);

  // Explicit style.align overrides legacy align
  assert.equal(resolveNodeAlignment({ "style.align": "left", align: "center" }), "left");

  assert.equal(resolveRtlFlexJustify(null), undefined);
  assert.equal(resolveRtlFlexJustify("right"), "flex-start");
  assert.equal(resolveRtlFlexJustify("center"), "center");
  assert.equal(resolveRtlFlexJustify("left"), "flex-end");
});

runTest(
  "3. computeNodeStyleCss emits textAlign & constrained box margins without clobbering auto or explicit margins",
  () => {
    const autoCss = computeNodeStyleCss({ "style.align": "auto", "style.widthMode": "custom", "style.widthPx": 320 });
    assert.equal(autoCss.textAlign, undefined);
    assert.equal(autoCss.marginLeft, undefined);
    assert.equal(autoCss.marginRight, undefined);

    const fullWidthCenterCss = computeNodeStyleCss({ "style.align": "center", "style.widthMode": "full" });
    assert.equal(fullWidthCenterCss.textAlign, "center");
    assert.equal(fullWidthCenterCss.marginLeft, undefined);

    const constrainedCenterCss = computeNodeStyleCss({
      "style.align": "center",
      "style.widthMode": "custom",
      "style.widthPx": 400,
    });
    assert.equal(constrainedCenterCss.textAlign, "center");
    assert.equal(constrainedCenterCss.marginLeft, "auto");
    assert.equal(constrainedCenterCss.marginRight, "auto");

    const constrainedLeftCss = computeNodeStyleCss({
      "style.align": "left",
      "style.maxWidthPx": 480,
    });
    assert.equal(constrainedLeftCss.textAlign, "left");
    assert.equal(constrainedLeftCss.marginLeft, "0px");
    assert.equal(constrainedLeftCss.marginRight, "auto");

    const constrainedRightCss = computeNodeStyleCss({
      "style.align": "right",
      "style.maxWidthPx": 480,
    });
    assert.equal(constrainedRightCss.textAlign, "right");
    assert.equal(constrainedRightCss.marginLeft, "auto");
    assert.equal(constrainedRightCss.marginRight, "0px");

    // Explicit positive horizontal margin stays untouched
    const manualMarginCss = computeNodeStyleCss({
      "style.align": "center",
      "style.maxWidthPx": 480,
      "style.margin": { left: 24 },
    });
    assert.equal(manualMarginCss.textAlign, "center");
    assert.equal(manualMarginCss.marginLeft, "24px");
    assert.equal(manualMarginCss.marginRight, undefined);
  },
);

runTest("4. Per-breakpoint alignment overrides resolve on sections and block alignment persists cleanly", () => {
  const cfg = createDefaultLayoutConfig("pack1");
  const doc: PageSchema = migrateLayoutV3(cfg);

  const textBlock: BlockNode = {
    ...(defaultRegistry.createNode("text") as BlockNode),
    id: "blk_align_resp",
    settings: {
      content: "نص متجاوب",
      "style.align": "right",
    },
  };

  const nextDoc: PageSchema = {
    ...doc,
    sections: doc.sections.map((sec) =>
      sec.type === "title"
        ? {
            ...sec,
            settings: { ...sec.settings, "style.align": "left" },
            responsive: { tablet: { "style.align": "center" }, mobile: { "style.align": "right" } },
            blocks: [textBlock],
          }
        : sec,
    ),
  };

  const checked = validatePageSchema(nextDoc);
  assert.equal(checked.ok, true, checked.ok ? undefined : checked.errors.join("; "));

  const titleSec = nextDoc.sections.find((s) => s.type === "title");
  assert.ok(titleSec);
  assert.equal(resolveNodeAlignment(resolveEffectiveSettings(titleSec, "desktop")), "left");
  assert.equal(resolveNodeAlignment(resolveEffectiveSettings(titleSec, "tablet")), "center");
  assert.equal(resolveNodeAlignment(resolveEffectiveSettings(titleSec, "mobile")), "right");
  assert.equal(resolveNodeAlignment(resolveEffectiveSettings(titleSec.blocks[0], "desktop")), "right");
  assert.equal(resolveNodeAlignment(resolveEffectiveSettings(titleSec.blocks[0], "mobile")), "right");
});
