import { table_autoResetPageIndex } from "@tanstack/react-table/static-functions";

import { createPageBuilderStore, type PageSchema } from "../../src/lib/page-builder";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function makeSampleSchema(heading = "عنوان أولي"): PageSchema {
  return {
    schemaVersion: 4,
    id: "page_sample",
    slug: "sample",
    title: "صفحة اختبار",
    templateType: "product",
    status: "draft",
    themeOverrides: {},
    settings: {},
    sections: [
      {
        id: "sec_hero",
        type: "hero",
        label: "البطل",
        visible: true,
        locked: false,
        settings: { heading },
        responsive: {},
        blocks: [],
      },
    ],
  };
}

test("01. TanStack v9 autoResetPageIndex resets pageIndex when omitted and preserves it when false", () => {
  let resetCalls = 0;
  let pagination = { pageIndex: 2, pageSize: 10 };

  const makeMockTable = (autoResetPageIndex?: boolean) =>
    ({
      options: {
        autoResetPageIndex,
        onPaginationChange: (updater: ((prev: typeof pagination) => typeof pagination) | typeof pagination) => {
          pagination = typeof updater === "function" ? updater(pagination) : updater;
          resetCalls += 1;
        },
      },
      atoms: {
        pagination: {
          get: () => pagination,
          set: (updater: ((prev: typeof pagination) => typeof pagination) | typeof pagination) => {
            pagination = typeof updater === "function" ? updater(pagination) : updater;
          },
        },
      },
      initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
    }) as unknown as Parameters<typeof table_autoResetPageIndex>[0];

  // With autoResetPageIndex=false (our fix), background polling/SSE data updates keep pageIndex at 2
  table_autoResetPageIndex(makeMockTable(false));
  assert.equal(pagination.pageIndex, 2);
  assert.equal(resetCalls, 0);

  // Without autoResetPageIndex (the old bug), TanStack v9 immediately resets pageIndex back to 0
  table_autoResetPageIndex(makeMockTable(undefined));
  assert.equal(pagination.pageIndex, 0);
  assert.equal(resetCalls, 1);
});

test("02. Every dashboard/confirm-desk useTable instance sets autoResetPageIndex=false and safe background sync", () => {
  const recentOrdersSrc = readRepoFile("src/app/(main)/dashboard/ecommerce/_components/recent-orders.tsx");
  const confirmGridSrc = readRepoFile("src/app/confirm-desk/_components/confirm-desk-orders-grid.tsx");
  const wmsGridSrc = readRepoFile("src/app/(main)/dashboard/products/_components/wms-warehouse-grid.tsx");
  const spamsSrc = readRepoFile("src/app/(main)/dashboard/spams/_components/spams-quarantine-shell.tsx");
  const shipmentsSrc = readRepoFile("src/app/(main)/dashboard/logistics/_components/shipments-table.tsx");
  const customersSrc = readRepoFile(
    "src/app/(main)/dashboard/customers-delivery/_components/customers-orders-table.tsx",
  );

  assert.match(recentOrdersSrc, /autoResetPageIndex:\s*false/);
  assert.match(recentOrdersSrc, /hasLoadedRef\.current/);
  assert.match(recentOrdersSrc, /lastOrdersSignatureRef\.current/);
  assert.match(confirmGridSrc, /autoResetPageIndex:\s*false/);
  assert.match(wmsGridSrc, /autoResetPageIndex:\s*false/);
  assert.match(spamsSrc, /hasLoadedRef\.current/);
  assert.match(shipmentsSrc, /prevFilterKeyRef\.current !== filterKey/);
  assert.match(customersSrc, /if \(currentPage > totalPages\)/);
});

test("03. PageBuilderStore markSaved/markPublished preserves newer in-flight edits and Undo/Redo history", () => {
  const initial = makeSampleSchema("العنوان 1");
  const store = createPageBuilderStore(initial);

  // Admin makes edit #1 and starts manual save
  store.getState().setNodeSetting("sec_hero", "heading", "العنوان 2");
  const sentBaseline = store.getState().present;

  // Admin keeps editing fast BEFORE save returns ("العنوان 3")
  store.getState().setNodeSetting("sec_hero", "heading", "العنوان 3");
  assert.equal(store.getState().past.length, 2);

  // In-flight save completes with the older snapshot ("العنوان 2")
  store.getState().markSaved(sentBaseline, sentBaseline);

  // Must NOT overwrite "العنوان 3", must keep Undo history, and stay unsaved
  assert.equal(store.getState().present.sections[0]?.settings.heading, "العنوان 3");
  assert.equal(store.getState().saveStatus, "unsaved");
  assert.equal(store.getState().canUndo(), true);

  // Save when no newer edits occurred: preserves Undo history too
  const latestSnapshot = store.getState().present;
  store.getState().markSaved(latestSnapshot, latestSnapshot);
  assert.equal(store.getState().saveStatus, "saved");
  assert.equal(store.getState().canUndo(), true);
});

test("04. Landing Page Designer disables 2s auto-save timer and warns on unload when dirty", () => {
  const designerSrc = readRepoFile("src/app/(main)/dashboard/products/designer/page.tsx");
  assert.doesNotMatch(designerSrc, /useAutoSave\(/);
  assert.match(designerSrc, /beforeunload/);
  assert.match(designerSrc, /toast\.add\(/);
});
