/**
 * ORVA Store Page Builder v2 — Phase 2 Store, History & Theme Tests
 */

import {
  createPageBuilderStore,
  DEFAULT_THEME,
  migrateLayoutV3,
  resolveTheme,
  SCHEMA_VERSION,
  themeToCssVars,
} from "../../src/lib/page-builder/index";
import { createDefaultLayoutConfig } from "../../src/lib/repository/layout-types";
import assert from "node:assert/strict";

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    throw err;
  }
}

async function main() {
  console.log("\n=== ORVA Page Builder v2 — Phase 2 Store & Theme Tests ===\n");

  const initialDoc = migrateLayoutV3(createDefaultLayoutConfig("prod_phase2"));

  await runTest("1. Store initialization, selection, and viewport switching", () => {
    const store = createPageBuilderStore(initialDoc);
    const state = store.getState();

    assert.equal(state.present.schemaVersion, SCHEMA_VERSION);
    assert.equal(state.selectedId, null);
    assert.equal(state.viewport, "desktop");
    assert.equal(state.canUndo(), false);
    assert.equal(state.canRedo(), false);
    assert.equal(state.isDirty(), false);

    state.selectNode("sec_faq");
    state.hoverNode("sec_title");
    state.setViewport("mobile");

    assert.equal(store.getState().selectedId, "sec_faq");
    assert.equal(store.getState().hoveredId, "sec_title");
    assert.equal(store.getState().viewport, "mobile");

    store.getState().destroy();
  });

  await runTest("2. Immediate updateDocument + undo/redo stack & dirty state", () => {
    const store = createPageBuilderStore(initialDoc);

    store.getState().updateDocument((doc) => ({
      ...doc,
      title: "عنوان معدل 1",
    }));
    store.getState().updateDocument((doc) => ({
      ...doc,
      title: "عنوان معدل 2",
    }));

    assert.equal(store.getState().present.title, "عنوان معدل 2");
    assert.equal(store.getState().past.length, 2);
    assert.equal(store.getState().canUndo(), true);
    assert.equal(store.getState().isDirty(), true);

    store.getState().undo();
    assert.equal(store.getState().present.title, "عنوان معدل 1");
    assert.equal(store.getState().canRedo(), true);

    store.getState().undo();
    assert.equal(store.getState().present.title, initialDoc.title);
    assert.equal(store.getState().isDirty(), false);

    store.getState().redo();
    assert.equal(store.getState().present.title, "عنوان معدل 1");

    store.getState().destroy();
  });

  await runTest("3. Debounced updates batch rapid slider edits into a single undo step", async () => {
    const store = createPageBuilderStore(initialDoc);

    for (const radius of [4, 8, 12, 16, 20]) {
      store.getState().updateThemeOverrides({ radii: { md: radius } }, { debounceMs: 40, groupKey: "theme:radii.md" });
    }

    assert.equal(store.getState().present.themeOverrides.radii?.md, 20);
    // Immediate undo while debounce timer is still pending flushes pre-drag snapshot cleanly
    store.getState().undo();
    assert.equal(store.getState().present.themeOverrides.radii?.md, undefined);
    assert.equal(store.getState().canUndo(), false);

    store.getState().redo();
    assert.equal(store.getState().present.themeOverrides.radii?.md, 20);

    // Next batch with groupKey settling naturally
    store
      .getState()
      .updateThemeOverrides({ colors: { primary: "#111111" } }, { debounceMs: 25, groupKey: "theme:colors.primary" });
    store
      .getState()
      .updateThemeOverrides({ colors: { primary: "#222222" } }, { debounceMs: 25, groupKey: "theme:colors.primary" });
    await new Promise((r) => setTimeout(r, 45));

    assert.equal(store.getState().past.length, 2);
    assert.equal(store.getState().present.themeOverrides.colors?.primary, "#222222");

    store.getState().destroy();
  });

  await runTest("4. Theme resolution & CSS variables update cleanly from themeOverrides", () => {
    const store = createPageBuilderStore(initialDoc);
    store.getState().updateThemeOverrides({
      colors: { primary: "#e11d48" },
      radii: { md: 18 },
      typography: { fontBody: "Cairo, sans-serif" },
    });

    const merged = resolveTheme(store.getState().present.themeOverrides);
    const vars = themeToCssVars(merged);

    assert.equal(vars["--theme-color-primary"], "#e11d48");
    assert.equal(vars["--theme-radius-md"], "18px");
    assert.equal(vars["--theme-font-body"], "Cairo, sans-serif");
    assert.equal(vars["--theme-color-background"], DEFAULT_THEME.colors.background);

    store.getState().destroy();
  });

  await runTest("5. markSaved and markPublished update status, timestamps, and dirty flags", () => {
    const store = createPageBuilderStore(initialDoc);
    store.getState().updateDocument((doc) => ({ ...doc, title: "مسودة جديدة" }));
    assert.equal(store.getState().saveStatus, "unsaved");

    store.getState().markSaved(store.getState().present);
    assert.equal(store.getState().saveStatus, "saved");
    assert.equal(store.getState().isDirty(), false);
    assert.equal(store.getState().present.status, "draft");

    store.getState().markPublished(store.getState().present);
    assert.equal(store.getState().present.status, "published");
    assert.equal(store.getState().saveStatus, "saved");
    assert.equal(store.getState().isDirty(), false);

    store.getState().destroy();
  });

  console.log("\nAll Phase 2 Store & Theme tests passed.\n");
}

void main();
