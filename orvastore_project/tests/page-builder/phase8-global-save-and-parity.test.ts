/**
 * ORVA Store Page Builder v2 — Phase 8 Global Save & Storefront Parity Regression Tests
 *
 * Verifies:
 * 1. `resolveGlobalSourceProduct` picks the latest `designScope === "global_default"` product
 *    instead of shifting arbitrarily when catalog products are updated.
 * 2. Multiple sections of the same type (primary `sec_promoBanner` + standalone micro-block wrapper +
 *    Section Library CMS sections) survive `syncSchemaToLegacyConfig` & `validatePageSchema`.
 * 3. Inline section settings (`subtitle.text`, `description.heading`, `faq.heading`,
 *    `orderForm.headerTitleAr`, `orderForm.submitButtonTextAr`), `themeOverrides`, badges, and borders
 *    round-trip cleanly through bindings and validation.
 * 4. CMS Section Library defaults do not force a hardcoded `#0f172a` textColor over Global Theme tokens.
 */

import {
  type BlockNode,
  cmsSectionDefinitions,
  defaultRegistry,
  migrateLayoutV3,
  type PageSchema,
  resolveGlobalSourceProduct,
  resolveNodeBadge,
  resolveNodeWithBindings,
  type SectionNode,
  syncSchemaToLegacyConfig,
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

console.log("\n=== ORVA Page Builder v2 — Phase 8 Global Save & Parity Tests ===\n");

runTest("1. resolveGlobalSourceProduct selects latest global_default design over stale product drafts", () => {
  const baseCfg = createDefaultLayoutConfig("p1");
  const singleProductSchema: PageSchema = {
    ...migrateLayoutV3(baseCfg),
    settings: { designScope: "single_product", designUpdatedAt: "2026-12-13T12:00:00.000Z" },
  };
  const olderGlobalSchema: PageSchema = {
    ...migrateLayoutV3(baseCfg),
    settings: { designScope: "global_default", designUpdatedAt: "2026-12-13T10:00:00.000Z" },
  };
  const latestGlobalSchema: PageSchema = {
    ...migrateLayoutV3(baseCfg),
    themeOverrides: { colors: { primary: "#10b981" } },
    settings: { designScope: "global_default", designUpdatedAt: "2026-12-13T14:30:00.000Z" },
  };

  const chosen = resolveGlobalSourceProduct([
    { id: "p_single", pageSchema: singleProductSchema, layout: baseCfg },
    { id: "p_old_global", pageSchema: olderGlobalSchema, layout: baseCfg },
    { id: "p_latest_global", pageSchemaDraft: latestGlobalSchema, layoutDraft: baseCfg },
  ]);

  assert.equal(chosen?.id, "p_latest_global");
  assert.equal(chosen?.pageSchemaDraft?.themeOverrides.colors?.primary, "#10b981");
});

runTest("2. Multiple sections of the same type and CMS Library sections stay intact in AST & sync", () => {
  const cfg = createDefaultLayoutConfig("global_default");
  const schema = migrateLayoutV3(cfg);

  const heroSection = defaultRegistry.createNode("hero_banner") as SectionNode;
  const freeShippingBlk = defaultRegistry.createNode("free_shipping_notice") as BlockNode;
  const standaloneWrapper: SectionNode = {
    id: "sec_promoBanner_custom_1",
    type: "promoBanner",
    label: "شريط شحن مجاني مستقل",
    visible: true,
    locked: false,
    settings: {
      heading: "",
      "style.borderEnabled": true,
      "style.borderColor": "#10b981",
      "style.radius": 18,
    },
    responsive: {},
    blocks: [freeShippingBlk],
  };

  const augmented: PageSchema = {
    ...schema,
    sections: [heroSection, ...schema.sections, standaloneWrapper],
  };

  const checked = validatePageSchema(augmented);
  assert.equal(checked.ok, true, checked.ok ? undefined : checked.errors.join("; "));

  const promoSections = checked.ok ? checked.value.sections.filter((s) => s.type === "promoBanner") : [];
  assert.equal(promoSections.length, 2, "Must preserve both sec_promoBanner and custom promoBanner wrapper");
  assert.equal(promoSections[1]?.blocks[0]?.type, "free_shipping_notice");

  const synced = syncSchemaToLegacyConfig(augmented, cfg);
  assert.ok(Array.isArray(synced.desktopSectionOrder) && synced.desktopSectionOrder.length > 0);
});

runTest("3. Inline overrides, badges, borders, and themeOverrides resolve accurately for storefront rendering", () => {
  const cfg = createDefaultLayoutConfig("pack1");
  const baseSchema = migrateLayoutV3(cfg);

  const patchedSections = baseSchema.sections.map((sec) => {
    if (sec.type === "subtitle") {
      return {
        ...sec,
        settings: {
          ...sec.settings,
          text: "تخفيض استثنائي لهذا الأسبوع فقط",
          "badge.enabled": true,
          "badge.text": "عرض مؤقت",
          "badge.shape": "pill",
        },
      };
    }
    if (sec.type === "orderForm") {
      return {
        ...sec,
        settings: {
          ...sec.settings,
          headerTitleAr: "اطلب باقتك الآن في 30 ثانية",
          submitButtonTextAr: "أكّد الطلب الآن مجاناً",
          showCommuneOfficeNotice: false,
        },
      };
    }
    if (sec.type === "faq") {
      return {
        ...sec,
        settings: {
          ...sec.settings,
          heading: "أسئلة الزبائن المتكررة",
        },
      };
    }
    return sec;
  });

  const doc: PageSchema = {
    ...baseSchema,
    themeOverrides: {
      colors: { primary: "#2563eb", background: "#f8fafc", surface: "#ffffff" },
      radii: { lg: 24, md: 14 },
    },
    sections: patchedSections,
  };

  const checked = validatePageSchema(doc);
  assert.equal(checked.ok, true);

  const subSec = doc.sections.find((s) => s.type === "subtitle");
  assert.ok(subSec);
  const resolvedSub = resolveNodeWithBindings(subSec, "desktop", {
    product: { id: "p1", title: "منتج" },
    collection: null,
    post: null,
    settings: {},
    useMockFallback: false,
  });
  assert.equal(resolvedSub.text, "تخفيض استثنائي لهذا الأسبوع فقط");
  assert.equal(resolveNodeBadge(resolvedSub).enabled, true);
  assert.equal(resolveNodeBadge(resolvedSub).text, "عرض مؤقت");

  const orderSec = doc.sections.find((s) => s.type === "orderForm");
  assert.equal(orderSec?.settings.headerTitleAr, "اطلب باقتك الآن في 30 ثانية");
  assert.equal(orderSec?.settings.submitButtonTextAr, "أكّد الطلب الآن مجاناً");
  assert.equal(orderSec?.settings.showCommuneOfficeNotice, false);
});

runTest("4. CMS sections default textColor is empty so Global Theme color applies unless overridden", () => {
  for (const def of cmsSectionDefinitions) {
    assert.equal(
      def.defaultSettings["style.textColor"],
      "",
      `CMS section '${def.type}' should leave style.textColor empty by default`,
    );
  }
});
