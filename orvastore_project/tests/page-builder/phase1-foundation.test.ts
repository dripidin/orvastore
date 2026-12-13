/**
 * ORVA Store Page Builder v2 — Phase 1 Foundation Test Suite
 */

import {
  type BlockNode,
  ComponentRegistry,
  DEFAULT_THEME,
  defaultRegistry,
  migrateLayoutV3,
  type PageSchema,
  SCHEMA_VERSION,
  type SectionNode,
  themeToCssVars,
  validatePageSchema,
} from "../../src/lib/page-builder/index";
import { createDefaultLayoutConfig, type ProductPageLayoutConfig } from "../../src/lib/repository/layout-types";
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

console.log("\n=== ORVA Page Builder v2 — Phase 1 Foundation Tests ===\n");

runTest("Task 1a: valid minimal PageSchema passes validation", () => {
  const validPage: PageSchema = {
    schemaVersion: SCHEMA_VERSION,
    id: "page_pack1",
    slug: "pack1",
    title: "الباقة الأولى",
    templateType: "product",
    status: "draft",
    themeOverrides: {
      containerMaxWidth: 1200,
    },
    sections: [
      {
        id: "sec_1",
        type: "faq",
        label: "الأسئلة الشائعة",
        visible: true,
        locked: false,
        settings: { heading: "الأسئلة الشائعة" },
        responsive: {
          tablet: { heading: "أسئلة" },
        },
        blocks: [
          {
            id: "blk_1",
            type: "text",
            settings: { content: "مرحباً بكم" },
            bindings: {
              content: { source: "product", path: "title", fallback: "منتج أورفا" },
            },
            blocks: [
              {
                id: "blk_1_1",
                type: "text",
                settings: { content: "تفصيل داخلي" },
              },
            ],
          },
        ],
      },
    ],
    mobileSectionOrder: ["sec_1"],
  };

  const result = validatePageSchema(validPage);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.schemaVersion, 4);
    assert.equal(result.value.sections[0]?.blocks[0]?.blocks?.[0]?.id, "blk_1_1");
  }
});

runTest("Task 1b: rejects unknown schemaVersion with descriptive path error", () => {
  const bad = {
    schemaVersion: 99,
    id: "page_1",
    slug: "pack1",
    title: "Test",
    templateType: "product",
    status: "draft",
    themeOverrides: {},
    sections: [],
  };
  const result = validatePageSchema(bad);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.errors.some((e) => e.includes("schemaVersion")),
      `Expected error mentioning schemaVersion, got: ${result.errors.join("; ")}`,
    );
  }
});

runTest("Task 1c: rejects missing id with descriptive path error", () => {
  const bad = {
    schemaVersion: 4,
    slug: "pack1",
    title: "Test",
    templateType: "product",
    status: "draft",
    themeOverrides: {},
    sections: [],
  };
  const result = validatePageSchema(bad);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.errors.some((e) => e.includes("id")),
      `Expected error mentioning id, got: ${result.errors.join("; ")}`,
    );
  }
});

runTest("Task 1d: rejects duplicate section ids with path error", () => {
  const bad: PageSchema = {
    schemaVersion: 4,
    id: "page_1",
    slug: "pack1",
    title: "Test",
    templateType: "product",
    status: "draft",
    themeOverrides: {},
    sections: [
      {
        id: "dup_sec",
        type: "faq",
        label: "A",
        visible: true,
        locked: false,
        settings: {},
        responsive: {},
        blocks: [],
      },
      {
        id: "dup_sec",
        type: "faq",
        label: "B",
        visible: true,
        locked: false,
        settings: {},
        responsive: {},
        blocks: [],
      },
    ],
  };
  const result = validatePageSchema(bad);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.errors.some((e) => e.includes("sections") && e.includes("dup_sec")),
      `Expected duplicate section id error with path, got: ${result.errors.join("; ")}`,
    );
  }
});

runTest("Task 1e: rejects blocks nested deeper than 6 levels", () => {
  const makeNestedBlock = (depth: number): Record<string, unknown> => {
    const node: Record<string, unknown> = {
      id: `b_${depth}`,
      type: "text",
      settings: {},
    };
    if (depth < 7) {
      node.blocks = [makeNestedBlock(depth + 1)];
    }
    return node;
  };

  const bad = {
    schemaVersion: 4,
    id: "page_1",
    slug: "pack1",
    title: "Deep",
    templateType: "product",
    status: "draft",
    themeOverrides: {},
    sections: [
      {
        id: "sec_1",
        type: "faq",
        label: "S",
        visible: true,
        locked: false,
        settings: {},
        responsive: {},
        blocks: [makeNestedBlock(1)],
      },
    ],
  };
  const result = validatePageSchema(bad);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.errors.some((e) => e.includes("blocks") && /depth|level|6/i.test(e)),
      `Expected nesting depth error mentioning blocks, got: ${result.errors.join("; ")}`,
    );
  }
});

runTest("Task 2: ComponentRegistry register, duplicate guard, showIf guard, filter & createNode", () => {
  const reg = new ComponentRegistry();

  reg.register({
    type: "text",
    kind: "block",
    name: "نص مخصص",
    icon: "Type",
    category: "Content",
    defaultSettings: {
      content: "نص افتراضي",
      "style.borderEnabled": false,
    },
    schema: [
      { key: "content", label: "المحتوى", type: "richtext", default: "نص افتراضي", bindable: true },
      { key: "style.borderEnabled", label: "تفعيل الإطار", type: "toggle", default: false },
      {
        key: "style.borderWidth",
        label: "سمك الإطار",
        type: "range",
        min: 1,
        max: 8,
        unit: "px",
        showIf: { key: "style.borderEnabled", equals: true },
      },
    ],
  });

  reg.register({
    type: "hero",
    kind: "section",
    name: "قسم رئيسي",
    icon: "Image",
    category: "Layout",
    defaultSettings: { heading: "مرحباً" },
    schema: [{ key: "heading", label: "العنوان", type: "text", default: "مرحباً" }],
  });

  assert.equal(reg.get("text")?.name, "نص مخصص");
  assert.equal(reg.list({ category: "Content" }).length, 1);
  assert.equal(reg.list({ kind: "section" }).length, 1);

  assert.throws(
    () =>
      reg.register({
        type: "text",
        kind: "block",
        name: "Duplicate",
        icon: "Type",
        category: "Content",
        defaultSettings: {},
        schema: [],
      }),
    /duplicate/i,
  );

  assert.throws(
    () =>
      reg.register({
        type: "broken_showif",
        kind: "block",
        name: "Broken",
        icon: "Alert",
        category: "Content",
        defaultSettings: {},
        schema: [
          {
            key: "sub",
            label: "Sub",
            type: "text",
            showIf: { key: "non_existent_key", equals: true },
          },
        ],
      }),
    /showIf/i,
  );

  const b1 = reg.createNode("text", { content: "مخصص" }) as BlockNode;
  const b2 = reg.createNode("text") as BlockNode;
  assert.equal(b1.type, "text");
  assert.equal(b1.settings.content, "مخصص");
  assert.equal(b1.settings["style.borderEnabled"], false);
  assert.notEqual(b1.id, b2.id);

  const sec = reg.createNode("hero") as SectionNode;
  assert.equal(sec.type, "hero");
  assert.equal(sec.visible, true);
  assert.equal(sec.locked, false);
  assert.ok(Array.isArray(sec.blocks));
});

runTest(
  "Task 3: defaultRegistry text & faq POCs, default-off rounded stroke, editable badge, and themeToCssVars",
  () => {
    const textDef = defaultRegistry.get("text");
    assert.ok(textDef, "text block should be registered in defaultRegistry");
    assert.equal(textDef.kind, "block");
    assert.equal(textDef.defaultSettings["style.borderEnabled"], false);
    assert.equal(textDef.defaultSettings["style.radius"], undefined);
    assert.ok(textDef.schema.some((f) => f.key === "content" && f.type === "richtext" && f.bindable === true));
    assert.ok(textDef.schema.some((f) => f.key === "style.borderEnabled" && f.type === "toggle"));
    assert.ok(textDef.schema.some((f) => f.key === "badge.text" && f.showIf?.key === "badge.enabled"));

    const faqDef = defaultRegistry.get("faq");
    assert.ok(faqDef, "faq section should be registered in defaultRegistry");
    assert.equal(faqDef.kind, "section");
    assert.equal(faqDef.maxBlocks, 20);
    assert.deepEqual(faqDef.acceptsBlocks, ["faq_item"]);
    assert.ok(defaultRegistry.get("faq_item"), "faq_item block should be registered");

    const vars = themeToCssVars(DEFAULT_THEME);
    assert.ok(vars["--theme-color-primary"]);
    assert.ok(vars["--theme-font-heading"]);
    assert.ok(vars["--theme-font-body"]);
    assert.ok(vars["--theme-radius-md"]);
    for (const [k, v] of Object.entries(vars)) {
      assert.equal(typeof v, "string", `CSS var ${k} must be a string`);
      assert.notEqual(v, "undefined", `CSS var ${k} must not contain undefined`);
      assert.ok(v.length > 0, `CSS var ${k} must be non-empty`);
    }
  },
);

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object") {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}

runTest(
  "Task 4: lossless v3 -> v4 migrator preserves sections, styles, faq cap, landing blocks, and never mutates input",
  () => {
    const base = createDefaultLayoutConfig("prod_orva_1");
    base.showFaq = false;
    base.sectionStyles = {
      title: {
        backgroundColor: "#ffffff",
        textColor: "#111827",
        borderRadius: 16,
        paddingTop: 12,
        marginBottom: 8,
      },
    };
    base.faqItems = Array.from({ length: 25 }, (_, idx) => ({
      id: `faq_${idx + 1}`,
      question: `سؤال ${idx + 1}`,
      answer: `إجابة ${idx + 1}`,
    }));
    base.landingBlocks = [
      {
        id: "lb_1",
        type: "text",
        titleAr: "عنوان البلوك",
        bodyAr: "نص العرض",
        badgeAr: "الأكثر طلباً",
      },
    ];
    (base as unknown as Record<string, unknown>).customLegacyFlag = "keep-me";

    const frozen = deepFreeze(base);
    const migratedA = migrateLayoutV3(frozen);
    const migratedB = migrateLayoutV3(frozen);
    const migratedCustomId = migrateLayoutV3(frozen, { pageId: "custom_page_id" });

    // (a) Passes validatePageSchema
    const valid = validatePageSchema(migratedA);
    assert.equal(valid.ok, true, valid.ok ? "" : valid.errors.join("; "));

    // (b) 12 sections in desktopSectionOrder
    assert.equal(migratedA.sections.length, 12);
    assert.deepEqual(
      migratedA.sections.map((s) => s.type),
      frozen.desktopSectionOrder,
    );
    assert.equal(migratedA.mobileSectionOrder?.length, 12);

    // (c) showFaq:false -> faq visible:false; undefined optional show* -> visible:true
    const faqSec = migratedA.sections.find((s) => s.type === "faq");
    assert.equal(faqSec?.visible, false);

    const legacyMissingOptional = { ...createDefaultLayoutConfig("prod_2") } as ProductPageLayoutConfig;
    delete legacyMissingOptional.showSpecs;
    const migratedMissingOpt = migrateLayoutV3(legacyMissingOptional);
    assert.equal(migratedMissingOpt.sections.find((s) => s.type === "specs")?.visible, true);

    // (d) orderForm is always visible & locked
    const orderFormSec = migratedA.sections.find((s) => s.type === "orderForm");
    assert.equal(orderFormSec?.visible, true);
    assert.equal(orderFormSec?.locked, true);

    // (e) 25 faqItems -> capped at 20 child blocks
    assert.equal(faqSec?.blocks.length, 20);
    assert.equal(faqSec?.blocks[0]?.settings.question, "سؤال 1");

    // Style override mapping (borderRadius -> style.radius, padding/margin/bg/text)
    const titleSec = migratedA.sections.find((s) => s.type === "title");
    assert.equal(titleSec?.settings["style.radius"], 16);
    assert.equal(titleSec?.settings["style.backgroundColor"], "#ffffff");
    assert.equal(titleSec?.settings["style.textColor"], "#111827");

    // Landing block mapping with landing_ prefix and badge preserved
    const promoSec = migratedA.sections.find((s) => s.type === "promoBanner");
    assert.equal(promoSec?.blocks.length, 1);
    assert.equal(promoSec?.blocks[0]?.type, "landing_text");
    assert.equal(promoSec?.blocks[0]?.settings.badgeAr, "الأكثر طلباً");

    // Legacy extra metadata preserved without mutation
    const legacyBag = migratedA.settings?.legacy as Record<string, unknown> | undefined;
    assert.equal(legacyBag?.customLegacyFlag, "keep-me");
    assert.equal(legacyBag?.templateStyle, "cod_landing");

    // (f) Deterministic across calls & custom pageId overrides id only
    assert.equal(JSON.stringify(migratedA), JSON.stringify(migratedB));
    assert.equal(migratedCustomId.id, "custom_page_id");
    assert.equal(JSON.stringify({ ...migratedA, id: "x" }), JSON.stringify({ ...migratedCustomId, id: "x" }));
  },
);

console.log("\nAll Phase 1 Foundation tests passed.\n");
