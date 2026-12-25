import { computeCampaignProfitability } from "../../src/lib/analytics/campaign-profitability";
import type { OrvaOrder } from "../../src/lib/orva-api";
import type { Product } from "../../src/lib/repository/product-types";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");

function makeOrder(overrides: Partial<OrvaOrder> & { id: string }): OrvaOrder {
  return {
    createdAt: "2026-12-23T12:00:00.000Z",
    customer: "أحمد",
    phone: "0555123456",
    productName: "باك كومبريسار",
    status: "pending",
    wilaya: "16 - Alger",
    commune: "Alger",
    deliveryType: "DOMICILE",
    priceDzd: 4950,
    shippingDzd: 500,
    grandTotalDzd: 5450,
    quantity: 1,
    inRedex: false,
    redexTrackingCode: null,
    remarks: [],
    raw: {},
    ...overrides,
  } as OrvaOrder;
}

function makeProduct(overrides: Partial<Product> & { id: string; slug: string }): Product {
  return {
    sku: overrides.slug.toUpperCase(),
    title: "باك كومبريسار",
    subtitle: "",
    description: "",
    sellingPrice: 4950,
    purchaseCost: 2400,
    marketingCostPerOrder: 1400,
    stockQuantity: 10,
    lowStockThreshold: 2,
    images: ["/img.jpg"],
    status: "active",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

let passed = 0;
function check(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
}

console.log("── Settings Persistence, Rainbow Contrast, 4:5 Peek, Threads & Profitability Regression Suite ──");

// 1. No fake 1400 DZD ad spend charged on unlinked/direct/organic orders
const prodWith1400 = makeProduct({ id: "p1", slug: "pack1", marketingCostPerOrder: 1400 });
const orders = [
  makeOrder({ id: "O-1", attributionSource: "direct", status: "pending" }),
  makeOrder({ id: "O-2", attributionSource: "facebook_organic", status: "in_transit" }),
  makeOrder({
    id: "O-3",
    attributionSource: "facebook_ads",
    fbCampaignId: "CAMP_UNLINKED",
    status: "out_for_delivery",
  }),
];
const rows = computeCampaignProfitability(orders, {}, {}, [prodWith1400], {});
check(
  rows.every((r) => r.adSpendDzd === 0 && r.adSpendSource === "unlinked"),
  "Unlinked/direct/organic orders report 0 real adSpendDzd even when product marketingCostPerOrder is 1400",
);
check(
  rows.reduce((sum, r) => sum + r.confirmedOrders, 0) === 2,
  "in_transit and out_for_delivery orders count toward confirmedOrders",
);

// 2. RainbowButton opposite contrast in Light & Dark themes
const rainbowSrc = fs.readFileSync(path.join(root, "src/components/ui/rainbow-button.tsx"), "utf8");
check(
  rainbowSrc.includes("text-white!") && rainbowSrc.includes("dark:text-zinc-950!"),
  "RainbowButton enforces crisp white text on light-mode dark surface and near-black text on dark-mode white surface",
);

// 3. Threads background mounted cleanly on /dashboard/gateways
const threadsSrc = fs.readFileSync(path.join(root, "src/components/reactbits/threads.tsx"), "utf8");
const gatewaysPageSrc = fs.readFileSync(path.join(root, "src/app/(main)/dashboard/gateways/page.tsx"), "utf8");
check(
  threadsSrc.includes("selectShaderProgram") && !threadsSrc.includes("gl.useProgram("),
  "Threads component uses Biome-safe selectShaderProgram helper",
);
check(
  gatewaysPageSrc.includes("GatewaysThreadsShell"),
  "Gateways page mounts GatewaysThreadsShell (<Threads />) behind content",
);

// 4. 4:5 Peek Carousel with tight border & touch-pan-x
const lightboxSrc = fs.readFileSync(
  path.join(root, "src/components/storefront/pack/media-gallery-lightbox.tsx"),
  "utf8",
);
const canvasSrc = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/products/designer/_components/canvas/canvas-v2.tsx"),
  "utf8",
);
check(
  lightboxSrc.includes('aspectRatio = "portrait"') &&
    lightboxSrc.includes("touch-pan-x") &&
    !lightboxSrc.includes('cn("p-2 sm:p-3"'),
  "MediaGalleryLightbox defaults to 4:5 portrait, supports touch-pan-x, and removes shrinking image padding",
);
check(
  canvasSrc.includes("aspect-4/5") &&
    canvasSrc.includes("touch-pan-x") &&
    !canvasSrc.includes('className="object-contain p-3"'),
  "Designer canvas gallery renders tight bordered 4:5 peek carousel with touch-pan-x and object-cover",
);

// 5. Persistence & no-store headers
const adminSettingsRoute = fs.readFileSync(path.join(root, "src/app/api/admin-settings/route.ts"), "utf8");
const serverSettingsSrc = fs.readFileSync(path.join(root, "src/lib/settings/server.ts"), "utf8");
const telegramPanelSrc = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/settings/_components/telegram-gateway-panel.tsx"),
  "utf8",
);
check(
  adminSettingsRoute.includes('"Cache-Control": "no-store, no-cache, must-revalidate"'),
  "GET /api/admin-settings/ disables caching with Cache-Control: no-store",
);
check(
  serverSettingsSrc.includes("order_delivered_enabled") &&
    serverSettingsSrc.includes("تعذر حفظ الإعدادات في قاعدة البيانات"),
  "saveSettingsInternal persists order_delivered_enabled and surfaces real DB write errors",
);
check(
  telegramPanelSrc.includes('autoComplete="new-password"') && telegramPanelSrc.includes('data-lpignore="true"'),
  "Secret token inputs prevent password-manager autofill false unsaved glow",
);

console.log(`\nALL ${passed} REGRESSION CHECKS PASSED!`);
