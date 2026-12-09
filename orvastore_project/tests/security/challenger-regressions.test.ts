import { NextRequest } from "next/server";

import { POST as postAbandonedOrder } from "../../src/app/api/abandoned-orders/route";
import { GET as getDelivery } from "../../src/app/api/delivery/route";
import { GET as getDeliveryCommunes } from "../../src/app/api/delivery-communes/route";
import { POST as postRiskAiVerdict } from "../../src/app/api/risk/orders/[orderId]/ai-verdict/route";
import { PATCH as patchRiskOrder } from "../../src/app/api/risk/orders/[orderId]/route";
import { POST as postStoreProductGenerateCopy } from "../../src/app/api/store-products/generate-copy/route";
import { generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import { __testResetAbandonedMemoryStore } from "../../src/lib/conversion/abandoned-orders";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import assert from "node:assert/strict";

const env = process.env as Record<string, string | undefined>;

async function runRegressions() {
  const prevNodeEnv = env.NODE_ENV;
  const prevSecret = env.ADMIN_JWT_SECRET;
  env.NODE_ENV = "production";
  env.ADMIN_JWT_SECRET = env.ADMIN_JWT_SECRET ?? "challenger-regression-secret-32c!";

  const adminToken = generateSessionToken("challenger-reg-sid");
  __testSetDatabaseClient({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      }),
    }),
  });

  try {
    const authHeaders = {
      host: "orva-store.com",
      origin: "https://orva-store.com",
      "content-type": "application/json",
      Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
    };

    // Regression 1: Malformed percent-encoding in [orderId] must return 400, not throw URIError (500)
    const patchRes = await patchRiskOrder(
      new NextRequest("https://orva-store.com/api/risk/orders/%25ZZ", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ action: "MOVE_TO_SPAMS" }),
      }),
      { params: Promise.resolve({ orderId: "%ZZ" }) },
    );
    assert.equal(patchRes.status, 400, "PATCH /api/risk/orders/[orderId] must handle malformed %ZZ cleanly with 400");

    const aiRes = await postRiskAiVerdict(
      new NextRequest("https://orva-store.com/api/risk/orders/%25E0%25A4%25A/ai-verdict", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ orderId: "%E0%A4%A" }) },
    );
    assert.equal(
      aiRes.status,
      400,
      "POST /api/risk/orders/[orderId]/ai-verdict must handle malformed %E0%A4%A cleanly with 400",
    );

    // Regression 2: /api/delivery-communes must reject injected/non-integer wilaya strings with 400
    for (const badWilaya of ["16;DROP%20TABLE", "16.5", "-16%20foo", "99%20or%2016"]) {
      const communeRes = await getDeliveryCommunes(
        new NextRequest(`https://orva-store.com/api/delivery-communes?wilaya=${badWilaya}`),
      );
      assert.equal(
        communeRes.status,
        400,
        `GET /api/delivery-communes?wilaya=${badWilaya} must return 400 instead of extracting 16`,
      );
    }

    // Regression 3: /api/abandoned-orders must reject backslash protocol-relative sourceUrl ("/\\evil.com")
    const backslashUrlRes = await postAbandonedOrder(
      new NextRequest("https://orva-store.com/api/abandoned-orders", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.88" },
        body: JSON.stringify({
          draftKey: "draft_backslash_probe_01",
          customerPhone: "0550112233",
          sourceUrl: "/\\evil.com",
        }),
      }),
    );
    assert.equal(
      backslashUrlRes.status,
      400,
      'POST /api/abandoned-orders must reject backslash-prefixed sourceUrl "/\\\\evil.com" with 400',
    );

    // Regression 4: /api/store-products/generate-copy must not leak raw Error.message in production
    const genCopyRes = await postStoreProductGenerateCopy(
      new NextRequest("https://orva-store.com/api/store-products/generate-copy", {
        method: "POST",
        headers: authHeaders,
        body: "{bad-json",
      }),
    );
    const genCopyBody = await genCopyRes.text();
    assert.ok(
      !genCopyBody.includes("JSON") && !genCopyBody.includes("Expected property name"),
      `POST /api/store-products/generate-copy leaked raw parser/internal error in production: ${genCopyBody}`,
    );

    // Regression 5: Unauthenticated GET /api/delivery?action=track must return 401
    const trackRes = await getDelivery(
      new NextRequest("https://orva-store.com/api/delivery?action=track&tracking=TRK123", {
        headers: { host: "orva-store.com" },
      }),
    );
    assert.equal(trackRes.status, 401, "Unauthenticated GET /api/delivery?action=track must return 401");
  } finally {
    env.NODE_ENV = "test";
    __testResetAbandonedMemoryStore();
    const g = globalThis as { __orvaAbandonedRateMap?: Map<string, number[]> };
    g.__orvaAbandonedRateMap?.clear();
    env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete env.ADMIN_JWT_SECRET;
    else env.ADMIN_JWT_SECRET = prevSecret;
    __testResetDatabaseInstance();
  }
}

runRegressions().catch((err) => {
  console.error("REGRESSION CHECK FAILED:", err);
  process.exit(1);
});
