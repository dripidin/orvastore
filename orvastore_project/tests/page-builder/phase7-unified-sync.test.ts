/**
 * ORVA Store Page Builder v2 — Phase 7 Unified Sync Bridge Tests
 *
 * Verifies:
 * 1. `mergeLegacyConfigIntoSchema` preserves custom AST sections, micro-blocks,
 *    gallery dots, dividers, responsive overrides, and themeOverrides intact.
 * 2. `syncSchemaToLegacyConfig` derives section order, visibility, sectionStyles,
 *    galleryStudioBackground, title toggles, faqItems, templateStyle, and desktopLayoutMode.
 * 3. `writeSchemaPageStyle` updates templateStyle, desktopLayoutMode, and promoCountdownTextAr
 *    with full Undo/Redo support inside `createPageBuilderStore`.
 */

import {
  type BlockNode,
  createPageBuilderStore,
  defaultRegistry,
  mergeLegacyConfigIntoSchema,
  migrateLayoutV3,
  readSchemaDesktopLayoutMode,
  readSchemaPromoCountdown,
  readSchemaTemplateStyle,
  type SectionNode,
  syncSchemaToLegacyConfig,
  writeSchemaPageStyle,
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

console.log("\n=== ORVA Page Builder v2 — Phase 7 Unified Sync Bridge Tests ===\n");

runTest(
  "1. mergeLegacyConfigIntoSchema preserves custom AST sections, micro-blocks, dividers, gallery dots, responsive overrides, and themeOverrides",
  () => {
    const baseCfg = createDefaultLayoutConfig("prod_1");
    const doc = migrateLayoutV3(baseCfg);

    const heroSection = defaultRegistry.createNode("hero_banner") as SectionNode;
    doc.sections.push(heroSection);

    const titleSection = doc.sections.find((s) => s.id === "sec_title");
    assert.ok(titleSection);
    const freeBlock = defaultRegistry.createNode("free_shipping_notice") as BlockNode;
    const priceBlock = defaultRegistry.createNode("price_display") as BlockNode;
    titleSection.blocks.push(freeBlock, priceBlock);
    titleSection.settings["divider.bottomShape"] = "wave";
    titleSection.responsive.mobile = { "style.radius": 24 };

    const gallerySection = doc.sections.find((s) => s.id === "sec_gallery");
    assert.ok(gallerySection);
    gallerySection.settings["gallery.dotStyle"] = "pills";

    doc.themeOverrides = { colors: { primary: "#059669" } };

    const merged = mergeLegacyConfigIntoSchema(doc, {
      ...baseCfg,
      templateStyle: "storefront_classic",
      desktopLayoutMode: "stacked",
      promoCountdownTextAr: "ينتهي قريباً",
      galleryStudioBackground: "pure_white",
      showDescription: false,
      showTitleTrustStrip: false,
      sectionStyles: { title: { backgroundColor: "#fffbeb" } },
    });

    assert.equal(readSchemaTemplateStyle(merged), "storefront_classic");
    assert.equal(readSchemaDesktopLayoutMode(merged), "stacked");
    assert.equal(readSchemaPromoCountdown(merged), "ينتهي قريباً");

    const keptHero = merged.sections.find((s) => s.id === heroSection.id);
    assert.ok(keptHero, "Custom hero_banner section must survive legacy merge");

    const mergedTitle = merged.sections.find((s) => s.id === "sec_title");
    assert.ok(mergedTitle);
    assert.ok(mergedTitle.blocks.some((b) => b.id === freeBlock.id && b.type === "free_shipping_notice"));
    assert.ok(mergedTitle.blocks.some((b) => b.id === priceBlock.id && b.type === "price_display"));
    assert.equal(mergedTitle.settings["divider.bottomShape"], "wave");
    assert.equal(mergedTitle.settings["style.backgroundColor"], "#fffbeb");
    assert.equal(mergedTitle.responsive.mobile?.["style.radius"], 24);
    assert.equal(mergedTitle.settings.showTrustStrip, false);

    const mergedGallery = merged.sections.find((s) => s.id === "sec_gallery");
    assert.ok(mergedGallery);
    assert.equal(mergedGallery.settings["gallery.dotStyle"], "pills");
    assert.equal(mergedGallery.settings.studioBackground, "pure_white");

    const mergedDesc = merged.sections.find((s) => s.id === "sec_description");
    assert.ok(mergedDesc);
    assert.equal(mergedDesc.visible, false);

    assert.equal(merged.themeOverrides.colors?.primary, "#059669");
  },
);

runTest(
  "2. syncSchemaToLegacyConfig keeps order, visibility, styles, faqItems, gallery background, and templateStyle aligned",
  () => {
    const prevConfig = createDefaultLayoutConfig("prod_2");
    prevConfig.faqItems = [{ id: "faq_1", question: "سؤال قديم", answer: "إجابة قديمة" }];
    const doc = migrateLayoutV3(prevConfig);

    const faqIdx = doc.sections.findIndex((s) => s.id === "sec_faq");
    const reviewsIdx = doc.sections.findIndex((s) => s.id === "sec_reviews");
    assert.ok(faqIdx !== -1 && reviewsIdx !== -1);
    const [faqSec] = doc.sections.splice(faqIdx, 1);
    doc.sections.splice(Math.max(0, reviewsIdx - (faqIdx < reviewsIdx ? 1 : 0)), 0, faqSec);

    const benefitsSec = doc.sections.find((s) => s.id === "sec_benefits");
    assert.ok(benefitsSec);
    benefitsSec.visible = false;

    const gallerySec = doc.sections.find((s) => s.id === "sec_gallery");
    assert.ok(gallerySec);
    gallerySec.settings.studioBackground = "pure_white";

    const titleSec = doc.sections.find((s) => s.id === "sec_title");
    assert.ok(titleSec);
    titleSec.settings["style.backgroundColor"] = "#fef3c7";
    titleSec.settings["style.radius"] = 18;
    titleSec.settings["style.padding"] = { top: 12, bottom: 16 };

    assert.ok(faqSec.blocks[0]);
    faqSec.blocks[0].settings.question = "هل يوجد ضمان فعلي؟";
    faqSec.blocks[0].settings.answer = "نعم، ضمان الاستبدال الفوري.";

    doc.settings = {
      ...(doc.settings ?? {}),
      templateStyle: "storefront_classic",
      desktopLayoutMode: "stacked",
    };

    const synced = syncSchemaToLegacyConfig(doc, prevConfig);

    assert.ok(
      synced.desktopSectionOrder.indexOf("faq") < synced.desktopSectionOrder.indexOf("reviews"),
      "faq should appear before reviews in desktopSectionOrder",
    );
    assert.equal(synced.showBenefits, false);
    assert.equal(synced.galleryStudioBackground, "pure_white");
    assert.equal(synced.templateStyle, "storefront_classic");
    assert.equal(synced.desktopLayoutMode, "stacked");
    assert.equal(synced.sectionStyles?.title?.backgroundColor, "#fef3c7");
    assert.equal(synced.sectionStyles?.title?.borderRadius, 18);
    assert.equal(synced.sectionStyles?.title?.paddingTop, 12);
    assert.equal(synced.sectionStyles?.title?.paddingBottom, 16);
    assert.equal(synced.faqItems?.[0]?.question, "هل يوجد ضمان فعلي؟");
    assert.equal(synced.faqItems?.[0]?.answer, "نعم، ضمان الاستبدال الفوري.");
  },
);

runTest(
  "3. writeSchemaPageStyle updates templateStyle, desktopLayoutMode, and countdown cleanly with Undo/Redo support",
  () => {
    const initialDoc = migrateLayoutV3(createDefaultLayoutConfig("prod_3"));
    const store = createPageBuilderStore(initialDoc);

    store.getState().updateDocument((doc) =>
      writeSchemaPageStyle(doc, {
        templateStyle: "storefront_classic",
        desktopLayoutMode: "stacked",
        promoCountdownTextAr: "عرض 24 ساعة فقط",
      }),
    );

    const updated = store.getState().present;
    assert.equal(readSchemaTemplateStyle(updated), "storefront_classic");
    assert.equal(readSchemaDesktopLayoutMode(updated), "stacked");
    assert.equal(readSchemaPromoCountdown(updated), "عرض 24 ساعة فقط");
    assert.equal(store.getState().canUndo(), true);

    store.getState().undo();
    const undone = store.getState().present;
    assert.equal(readSchemaTemplateStyle(undone), "cod_landing");
    assert.equal(readSchemaDesktopLayoutMode(undone), "split");
    assert.equal(readSchemaPromoCountdown(undone), "");

    store.getState().redo();
    const redone = store.getState().present;
    assert.equal(readSchemaTemplateStyle(redone), "storefront_classic");
    assert.equal(readSchemaPromoCountdown(redone), "عرض 24 ساعة فقط");
  },
);
