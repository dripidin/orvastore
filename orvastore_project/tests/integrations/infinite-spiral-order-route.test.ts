import { getOrderDetailHref } from "@/lib/navigation/order-detail-navigation";
import { mapOrvaOrderToOrderRow } from "@/lib/orders/order-row-mapper";
import { normalizeOrvaOrder } from "@/lib/orva-api";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function testMapOrvaOrderToOrderRow() {
  const normalized = normalizeOrvaOrder({
    id: "ORVA-1001",
    customer: "أمين بن علي",
    phone: "0550123456",
    wilaya: "16 - الجزائر",
    commune: "باب الزوار",
    delivery_type: "home",
    status: "confirmed",
    productName: "منتج تجريبي",
    priceNum: 5500,
    shippingFee: 600,
    remarks: [
      {
        event: "ORDER_CONVERSION",
        switch_status: "switched",
        conversion_sequence: 1,
        reason: "تحويل مسار تجريبي",
      },
    ],
  });

  assert.ok(normalized, "normalizeOrvaOrder should parse raw payload");
  const row = mapOrvaOrderToOrderRow(normalized);
  assert.equal(row.id, "ORVA-1001");
  assert.equal(row.customer, "أمين بن علي");
  assert.equal(row.isSwitched, true);
  assert.equal(row.conversionCount, 1);
  assert.match(row.total, /6[\s,]?100/);
}

function testHiddenRoutesExcludedFromNavigation() {
  const adminSidebar = readRepoFile("src/navigation/sidebar/sidebar-items.ts");
  const confirmDeskNav = readRepoFile("src/app/confirm-desk/_data/nav.ts");

  assert.equal(adminSidebar.includes("[orderId]"), false, "Admin sidebar must not expose dynamic order detail path");
  assert.equal(
    confirmDeskNav.includes("[orderId]"),
    false,
    "Confirm desk nav must not expose dynamic order detail path",
  );
}

function testOrderDetailHrefTrailingSlash() {
  assert.equal(getOrderDetailHref("PACK-1/A", "admin"), "/dashboard/orders/PACK-1%2FA/");
  assert.equal(getOrderDetailHref("ORVA 22", "member"), "/confirm-desk/orders/ORVA%2022/");
}

function testIntegrationWiring() {
  const spiralCard = readRepoFile("src/app/(main)/dashboard/ecommerce/_components/new-orders-spiral-card.tsx");
  const drawer = readRepoFile("src/app/(main)/dashboard/ecommerce/_components/order-details-drawer.tsx");
  const spiral = readRepoFile("src/components/reactbits/infinite-spiral.tsx");

  assert.ok(spiralCard.includes("source.slice(0, 20)"), "Spiral card must pull latest 20 orders");
  assert.ok(
    drawer.includes("المزيد من تفاصيل الطلبية"),
    "OrderDetailsDrawer must include المزيد من تفاصيل الطلبية button",
  );
  assert.ok(spiral.includes('rawOpacity > 0.08 ? "auto" : "none"'), "Back & front visible cards must stay clickable");
  assert.ok(spiral.includes("infinite-spiral__specular-rim"), "Spiral cards must include specular rim highlight");
}

testMapOrvaOrderToOrderRow();
testHiddenRoutesExcludedFromNavigation();
testOrderDetailHrefTrailingSlash();
testIntegrationWiring();

console.log("PASSED ALL 4 TESTS: infinite-spiral-order-route");
