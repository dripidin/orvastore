import { NextRequest } from "next/server";

import { GET as getAdminSettings, POST as postAdminSettings } from "../../src/app/api/admin-settings/route";
import { verifyAdminSessionOrLocalDevDemo } from "../../src/lib/auth/admin-auth";
import assert from "node:assert/strict";

async function runTests() {
  console.log("── Admin Demo Session Guard & Settings Save Verification ──");

  const prevNodeEnv = process.env.NODE_ENV;
  const envRecord = process.env as Record<string, string | undefined>;

  try {
    // 1. In production, demo header MUST NEVER bypass admin auth
    envRecord.NODE_ENV = "production";
    const prodSpoofReq = new NextRequest("http://localhost:3000/api/admin-settings/", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        "x-orva-demo-session": "1",
        "content-type": "application/json",
      },
      body: JSON.stringify({ store: { brandName: "Spoof" } }),
    });
    assert.equal(await verifyAdminSessionOrLocalDevDemo(prodSpoofReq), false);
    const prodRes = await postAdminSettings(prodSpoofReq);
    assert.equal(prodRes.status, 401);
    console.log("  [PASS] 01. Production rejects x-orva-demo-session with 401");

    // 2. In test mode, demo header MUST NEVER bypass admin auth
    envRecord.NODE_ENV = "test";
    const testSpoofReq = new NextRequest("http://localhost:3000/api/admin-settings/", {
      method: "GET",
      headers: {
        host: "localhost:3000",
        "x-orva-demo-session": "1",
      },
    });
    assert.equal(await verifyAdminSessionOrLocalDevDemo(testSpoofReq), false);
    const testRes = await getAdminSettings(testSpoofReq);
    assert.equal(testRes.status, 401);
    console.log("  [PASS] 02. Test environment rejects x-orva-demo-session with 401");

    // 3. In development on external host, demo header MUST be rejected
    envRecord.NODE_ENV = "development";
    const externalHostReq = new NextRequest("https://evil.example.com/api/admin-settings/", {
      method: "POST",
      headers: {
        host: "evil.example.com",
        "x-orva-demo-session": "1",
        "content-type": "application/json",
      },
      body: JSON.stringify({ store: { brandName: "Spoof" } }),
    });
    assert.equal(await verifyAdminSessionOrLocalDevDemo(externalHostReq), false);
    const extRes = await postAdminSettings(externalHostReq);
    assert.equal(extRes.status, 401);
    console.log("  [PASS] 03. Development rejects non-localhost hosts even with demo header");

    // 4. In development on localhost WITH x-orva-demo-session: 1, settings GET & POST succeed
    const localGetReq = new NextRequest("http://localhost:3000/api/admin-settings/", {
      method: "GET",
      headers: {
        host: "localhost:3000",
        "x-orva-demo-session": "1",
      },
    });
    assert.equal(await verifyAdminSessionOrLocalDevDemo(localGetReq), true);
    const getOk = await getAdminSettings(localGetReq);
    assert.equal(getOk.status, 200);

    const localPostReq = new NextRequest("http://localhost:3000/api/admin-settings/", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "x-orva-demo-session": "1",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        store: { brandName: "ORVA Store Demo Save Test" },
      }),
    });
    const postOk = await postAdminSettings(localPostReq);
    assert.equal(postOk.status, 200);
    const postJson = (await postOk.json()) as { success?: boolean; settings?: { store?: { brandName?: string } } };
    assert.equal(postJson.success, true);
    assert.equal(postJson.settings?.store?.brandName, "ORVA Store Demo Save Test");
    console.log("  [PASS] 04. Localhost dev demo GET & POST /api/admin-settings save succeeds cleanly");
  } finally {
    envRecord.NODE_ENV = prevNodeEnv;
  }

  console.log("\nALL 4 ADMIN DEMO SESSION GUARD TESTS PASSED!\n");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
