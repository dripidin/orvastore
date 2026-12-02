import assert from "node:assert/strict";
import { NextRequest } from "next/server";

import { POST as postDelivery } from "../../src/app/api/delivery/route";
import { GET as getDeliveryCoverage } from "../../src/app/api/delivery-coverage/route";
import { generateSessionToken } from "../../src/lib/auth/admin-auth";
import { saveAllFallbackOrders } from "../../src/lib/orders-store";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { createRestCompatMockDb } from "../db/rest-compat-mock";

async function runStopDeskFallbackAndSecrecySuite() {
  const originalFetch = globalThis.fetch;
  process.env.ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || "test-admin-jwt-secret-min-32-chars-long!!";
  __testSetDatabaseClient(createRestCompatMockDb());
  process.env.REDEX_API_TOKEN = process.env.REDEX_API_TOKEN || "test-redex-token-123";

  const capturedCreateUrls: string[] = [];
  let failFirstStopDeskWith422 = false;

  globalThis.fetch = async (input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (urlStr.includes("/api/v1/get/communes")) {
      return new Response(
        JSON.stringify([
          { nom: "Adrar", wilaya_id: 1, code_postal: "01000", has_stop_desk: 1, is_active: 1 },
          { nom: "Reggane", wilaya_id: 1, code_postal: "01005", has_stop_desk: 0, is_active: 1 },
          { nom: "Blida", wilaya_id: 9, code_postal: "09000", has_stop_desk: 1, is_active: 1 },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (urlStr.includes("/api/v1/create/order")) {
      capturedCreateUrls.push(urlStr);
      const parsed = new URL(urlStr);
      if (failFirstStopDeskWith422 && parsed.searchParams.get("stop_desk") === "1") {
        failFirstStopDeskWith422 = false;
        return new Response(
          JSON.stringify({
            success: false,
            error: 422,
            message: "This commune does not support stop desk",
          }),
          { status: 422, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          tracking: `EC-STOPFALL-${capturedCreateUrls.length}`,
          message: "OK",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };

  try {
    const token = generateSessionToken("admin");

    // Seed fallback store orders for deterministic isolated assertions
    saveAllFallbackOrders([
      {
        id: "ORD-ADRAR-DESK",
        orderNumber: "ORD-ADRAR-DESK",
        customerName: "Amine Adrar",
        customerPhone: "0550112233",
        customerPhone2: null,
        wilayaCode: 1,
        wilayaName: "01 - أدرار",
        communeName: "أدرار",
        deliveryType: "STOP_DESK",
        deliveryAddress: "Bureau Stop-Desk",
        packId: "PACK1",
        productName: "Pack 1",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "CONFIRMED",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
      },
      {
        id: "ORD-REGGANE-DESK",
        orderNumber: "ORD-REGGANE-DESK",
        customerName: "Karim Reggane",
        customerPhone: "0550445566",
        customerPhone2: null,
        wilayaCode: 1,
        wilayaName: "01 - أدرار",
        communeName: "رقان",
        deliveryType: "STOP_DESK",
        deliveryAddress: "Bureau Stop-Desk",
        packId: "PACK1",
        productName: "Pack 1",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "CONFIRMED",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
      },
      {
        id: "ORD-BLIDA-RETRY",
        orderNumber: "ORD-BLIDA-RETRY",
        customerName: "Yacine Blida",
        customerPhone: "0550778899",
        customerPhone2: null,
        wilayaCode: 9,
        wilayaName: "09 - البليدة",
        communeName: "البليدة",
        deliveryType: "STOP_DESK",
        deliveryAddress: "Bureau Stop-Desk",
        packId: "PACK1",
        productName: "Pack 1",
        productPrice: 4950,
        shippingFee: 400,
        totalPayable: 5350,
        status: "CONFIRMED",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
      },
    ]);

    const pushOrder = async (payload: Record<string, unknown>) => {
      const req = new NextRequest("http://localhost:3000/api/delivery?action=create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const res = await postDelivery(req);
      return { status: res.status, json: await res.json() };
    };

    // Case 1: Commune WITH Stop-Desk (أدرار -> Adrar, has_stop_desk=1) stays stop_desk=1
    const resAdrar = await pushOrder({
      orderId: "ORD-ADRAR-DESK",
      wilayaCode: 1,
      wilaya: "01 - أدرار",
      commune: "أدرار",
      deliveryType: "desk",
      codAmountDzd: 5450,
      fullName: "Amine Adrar",
      phone: "0550112233",
      productName: "Pack 1",
    });
    assert.equal(resAdrar.status, 200);
    assert.equal(resAdrar.json.success, true);
    assert.equal(resAdrar.json.dispatchedMode, "STOP_DESK");
    const adrarParams = new URL(capturedCreateUrls[0]).searchParams;
    assert.equal(adrarParams.get("commune"), "Adrar");
    assert.equal(adrarParams.get("stop_desk"), "1");
    assert.equal(adrarParams.get("montant"), "5450");

    // Case 2: Commune WITHOUT Stop-Desk (رقان -> Reggane, has_stop_desk=0) keeps 5450 Stop-Desk COD fee, dispatches stop_desk=0
    const resReggane = await pushOrder({
      orderId: "ORD-REGGANE-DESK",
      wilayaCode: 1,
      wilaya: "01 - أدرار",
      commune: "رقان",
      deliveryType: "desk",
      codAmountDzd: 5450,
      fullName: "Karim Reggane",
      phone: "0550445566",
      productName: "Pack 1",
    });
    assert.equal(resReggane.status, 200);
    assert.equal(resReggane.json.success, true);
    assert.equal(resReggane.json.dispatchedMode, "DOMICILE");
    assert.equal(resReggane.json.stopDeskFallbackToHome, true);
    const regganeParams = new URL(capturedCreateUrls[1]).searchParams;
    assert.equal(regganeParams.get("commune"), "Reggane");
    assert.equal(regganeParams.get("stop_desk"), "0");
    assert.equal(regganeParams.get("code_postal"), null);
    assert.equal(regganeParams.get("montant"), "5450");
    assert.notEqual(regganeParams.get("adresse"), "Bureau Stop-Desk");

    // Case 3: Carrier returns 422 rejecting stop_desk=1 -> retries once automatically with stop_desk=0
    failFirstStopDeskWith422 = true;
    const resRetry = await pushOrder({
      orderId: "ORD-BLIDA-RETRY",
      wilayaCode: 9,
      wilaya: "09 - البليدة",
      commune: "البليدة",
      deliveryType: "desk",
      codAmountDzd: 5350,
      fullName: "Yacine Blida",
      phone: "0550778899",
      productName: "Pack 1",
    });
    assert.equal(resRetry.status, 200);
    assert.equal(resRetry.json.success, true);
    assert.equal(resRetry.json.dispatchedMode, "DOMICILE");
    assert.equal(capturedCreateUrls.length, 4);
    assert.equal(new URL(capturedCreateUrls[3]).searchParams.get("stop_desk"), "0");

    // Case 4: Public /api/delivery-coverage withholds all courier partner branding for trade secrecy
    const covReq = new NextRequest("http://localhost:3000/api/delivery-coverage");
    const covRes = await getDeliveryCoverage(covReq);
    const covJson = await covRes.json();
    assert.equal(covJson.success, true);
    assert.equal(covJson.activeCouriers, undefined);
    assert.ok(Array.isArray(covJson.wilayas) && covJson.wilayas.length === 69);
    for (const w of covJson.wilayas) {
      assert.equal(w.primaryCourier, undefined);
      assert.equal(w.availableCouriers, undefined);
    }

    console.log("  [PASS] Stop-desk commune fallback, 422 retry safety, and trade-secrecy endpoint verified.");
  } finally {
    __testResetDatabaseInstance();
    globalThis.fetch = originalFetch;
    saveAllFallbackOrders([]);
  }
}

runStopDeskFallbackAndSecrecySuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
