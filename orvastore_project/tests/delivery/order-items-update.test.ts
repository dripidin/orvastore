import assert from "node:assert/strict";
import { NextRequest } from "next/server";

import { POST as postDelivery } from "../../src/app/api/delivery/route";
import { generateSessionToken } from "../../src/lib/auth/admin-auth";
import {
  normalizeOrderItemsPayload,
  recalculateOrderTotalsWithItems,
  shortenLongToken,
} from "../../src/lib/order-items";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "../../src/lib/orders-store";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { createRestCompatMockDb } from "../db/rest-compat-mock";

async function runOrderItemsCustomizationSuite() {
  // 1. Pure helpers
  const summary = normalizeOrderItemsPayload([
    { productId: "p1", productName: "باك 1", quantity: 1, unitPrice: 4950 },
    { productId: "p2", productName: "باك 2", quantity: 2, unitPrice: 12000 },
  ]);
  assert.equal(summary.totalQuantity, 3);
  assert.equal(summary.subtotalDzd, 28950);
  assert.equal(summary.productName, "باك 1 + باك 2 (×2)");

  const totals = recalculateOrderTotalsWithItems({
    subtotalDzd: summary.subtotalDzd,
    shippingFeeDzd: 500,
    discountDzd: 450,
  });
  assert.equal(totals.originalTotalDzd, 29450);
  assert.equal(totals.finalTotalDzd, 29000);

  const shortened = shortenLongToken("IwZXh0bgNhZW0CMTAAAR1234567890abcdefghijklmnop", 10, 6);
  assert.equal(shortened, "IwZXh0bgNh...klmnop");

  // 2. Endpoint action=update_order_items (via fallback store without mutating live DB)
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("/rest/v1/revoked_sessions") || url.includes("/rest/v1/admin_sessions")) {
      return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify(null), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  __testSetDatabaseClient(createRestCompatMockDb());
  process.env.ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || "test-admin-jwt-secret-min-32-chars-long!!";
  const token = generateSessionToken("admin");

  try {
    saveAllFallbackOrders([
      {
        id: "ORD-EDIT-1",
        orderNumber: "ORD-EDIT-1",
        customerName: "Nabil Test",
        customerPhone: "0550001122",
        customerPhone2: null,
        wilayaCode: 16,
        wilayaName: "16 - الجزائر",
        communeName: "الجزائر الوسطى",
        deliveryType: "DOMICILE",
        deliveryAddress: "",
        packId: "PACK1",
        productName: "باك 1",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "CONFIRMED",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
      },
      {
        id: "ORD-LOCKED-1",
        orderNumber: "ORD-LOCKED-1",
        customerName: "Locked Customer",
        customerPhone: "0550998877",
        customerPhone2: null,
        wilayaCode: 16,
        wilayaName: "16 - الجزائر",
        communeName: "باب الوادي",
        deliveryType: "DOMICILE",
        deliveryAddress: "",
        packId: "PACK1",
        productName: "باك 1",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "PUSHED" as any,
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
        redexTrackingId: "EC-LOCK-999",
      },
    ]);

    // Add & replace items on editable order
    const updateReq = new NextRequest("http://localhost:3000/api/delivery?action=update_order_items", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        orderId: "ORD-EDIT-1",
        items: [
          { productId: "custom-a", productName: "ماكينة لحام CROWN", quantity: 1, unitPrice: 15950 },
          { productId: "custom-b", productName: "طقم مفاتيح", quantity: 2, unitPrice: 2000 },
        ],
      }),
    });
    const updateRes = await postDelivery(updateReq);
    const updateJson = await updateRes.json();
    assert.equal(updateRes.status, 200);
    assert.equal(updateJson.success, true);
    assert.equal(updateJson.subtotalDzd, 19950);
    assert.equal(updateJson.finalTotalDzd, 20450);

    const updatedRecord = getStoredFallbackOrders().find((o) => o.orderNumber === "ORD-EDIT-1");
    assert.equal(updatedRecord?.totalPayable, 20450);
    assert.equal(updatedRecord?.productPrice, 19950);

    // Reject empty items list
    const emptyReq = new NextRequest("http://localhost:3000/api/delivery?action=update_order_items", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: "ORD-EDIT-1", items: [] }),
    });
    const emptyRes = await postDelivery(emptyReq);
    assert.equal(emptyRes.status, 400);

    // Reject already dispatched order with 409
    const lockedReq = new NextRequest("http://localhost:3000/api/delivery?action=update_order_items", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        orderId: "ORD-LOCKED-1",
        items: [{ productName: "منتج آخر", quantity: 1, unitPrice: 3000 }],
      }),
    });
    const lockedRes = await postDelivery(lockedReq);
    assert.equal(lockedRes.status, 409);

    console.log("  [PASS] Order items customization (add/replace/remove & recalculation) verified.");
  } finally {
    __testResetDatabaseInstance();
    globalThis.fetch = originalFetch;
    saveAllFallbackOrders([]);
  }
}

runOrderItemsCustomizationSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
