import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");

function collectTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsx(full));
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

let passed = 0;
function check(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
}

console.log("── Dashboard Accessibility, Layout & Stitch Alignment Audit Tests ──");

const rootLayout = fs.readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
check(
  rootLayout.includes('lang="ar"') && rootLayout.includes('dir="rtl"'),
  "Root layout sets lang=ar and dir=rtl for zero SSR LTR->RTL flash",
);

const dashLayout = fs.readFileSync(path.join(root, "src/app/(main)/dashboard/layout.tsx"), "utf8");
check(
  dashLayout.includes('href="#main-content"') &&
    dashLayout.includes("<main") &&
    dashLayout.includes('id="main-content"'),
  "Dashboard layout exposes skip-to-content link and primary <main id=main-content> landmark",
);

const designerShell = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/products/designer/_components/designer-shell.tsx"),
  "utf8",
);
check(
  !designerShell.includes("<main") && designerShell.includes("100dvh"),
  "DesignerShell avoids nested <main> landmark and uses 100dvh",
);

const canvasContainer = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/products/designer/_components/canvas/canvas-container.tsx"),
  "utf8",
);
const canvasV2 = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/products/designer/_components/canvas/canvas-v2.tsx"),
  "utf8",
);
check(
  !canvasContainer.includes("100vh") && !canvasV2.includes("100vh"),
  "Designer canvas surfaces use 100dvh instead of 100vh",
);

const dashboardFiles = collectTsx(path.join(root, "src/app/(main)/dashboard"));
const nativeDialogs = dashboardFiles.filter((file) =>
  /\b(window\.)?(confirm|alert)\(/.test(fs.readFileSync(file, "utf8")),
);
check(nativeDialogs.length === 0, `Zero native confirm()/alert() calls in dashboard (found ${nativeDialogs.length})`);

const srcAsChild = collectTsx(path.join(root, "src")).filter((file) =>
  /\basChild\b/.test(fs.readFileSync(file, "utf8")),
);
check(srcAsChild.length === 0, `Zero @base-ui incompatible asChild usages in src (found ${srcAsChild.length})`);

const dashboardVh = dashboardFiles.filter((file) => /\b100vh\b/.test(fs.readFileSync(file, "utf8")));
check(dashboardVh.length === 0, `Zero 100vh occurrences in dashboard (found ${dashboardVh.length})`);

for (const route of ["ecommerce", "spams", "categories", "requests", "customers-delivery"]) {
  const pageSrc = fs.readFileSync(path.join(root, `src/app/(main)/dashboard/${route}/page.tsx`), "utf8");
  check(
    !pageSrc.includes('"use client"') && pageSrc.includes("export const metadata"),
    `Dashboard route /dashboard/${route} is a Server Component exporting metadata`,
  );
}

const globalsCss = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
check(
  globalsCss.includes('[data-unsaved="true"] {') &&
    globalsCss.includes('[data-unsaved="true"]::before') &&
    globalsCss.includes('[data-unsaved="true"]::after') &&
    globalsCss.includes("#ff7300 29%, #00e5ff 50%, #ff8811 71%") &&
    globalsCss.includes("overflow-x: clip"),
  "Canonical 3-point unsaved-changes glow applies globally to any [data-unsaved=true] surface without clipping popovers",
);

const wiredUnsavedFiles = [
  "src/app/(main)/dashboard/products/designer/_components/designer-shell.tsx",
  "src/app/(main)/dashboard/products/designer/_components/top-toolbar.tsx",
  "src/app/(main)/dashboard/ecommerce/_components/customer-name-edit-dialog.tsx",
  "src/app/(main)/dashboard/ecommerce/_components/order-details-drawer.tsx",
  "src/app/(main)/dashboard/ecommerce/_components/profitability-costs-bar.tsx",
  "src/app/(main)/dashboard/categories/_components/category-editor-sheet.tsx",
  "src/app/(main)/dashboard/media/page.tsx",
  "src/app/(main)/dashboard/products/page.tsx",
  "src/app/(main)/dashboard/products/_components/product-meta-ad-link-dialog.tsx",
  "src/app/(main)/dashboard/settings/_components/multi-courier-manager-card.tsx",
  "src/app/(main)/dashboard/settings/tiktok-leads-integration-card.tsx",
];
const missingUnsaved = wiredUnsavedFiles.filter((rel) => {
  const src = fs.readFileSync(path.join(root, rel), "utf8");
  return !src.includes("data-unsaved=") && !src.includes("unsaved={");
});
check(
  missingUnsaved.length === 0,
  `All ${wiredUnsavedFiles.length} dashboard editable surfaces wire the global unsaved glow (missing: ${missingUnsaved.join(", ") || "none"})`,
);

console.log(`\nALL ${passed} AUDIT CHECKS PASSED!`);
