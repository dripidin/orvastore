import { NextRequest } from "next/server";

import { POST as postAbandonedOrder } from "../../src/app/api/abandoned-orders/route";
import { GET as getDelivery } from "../../src/app/api/delivery/route";
import { GET as getProductCategories } from "../../src/app/api/product-categories/route";
import { GET as getRiskExclusionExport } from "../../src/app/api/risk/exclusion-export/route";
import { POST as postRiskAiVerdict } from "../../src/app/api/risk/orders/[orderId]/ai-verdict/route";
import { PATCH as patchRiskOrder } from "../../src/app/api/risk/orders/[orderId]/route";
import { POST as postRiskLegacy } from "../../src/app/api/risk/route";
import { GET as getRiskSpamsCount } from "../../src/app/api/risk/spams/count/route";
import { GET as getRiskSpams } from "../../src/app/api/risk/spams/route";
import { POST as postStoreProducts } from "../../src/app/api/store-products/route";
import { generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import { __testResetAbandonedMemoryStore } from "../../src/lib/conversion/abandoned-orders";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { requireAdminOrLocalDevDemo } from "../../src/lib/security/demo-guard";
import { applySecurityHeaders, buildSecurityHeaders } from "../../src/lib/security/headers";
import { safePublicErrorMessage } from "../../src/lib/security/html-csv-sanitize";
import { middleware, config as middlewareConfig } from "../../src/middleware";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const envRecord = process.env as Record<string, string | undefined>;

function resetAbandonedRateLimitMap() {
  const g = globalThis as { __orvaAbandonedRateMap?: Map<string, number[]> };
  g.__orvaAbandonedRateMap?.clear();
}

function makeBrokenSupabaseClient(secretDbMessage: string) {
  const errorResult = { data: null, error: { message: secretDbMessage } };
  const queryBuilder = {
    select: () => queryBuilder,
    eq: () => queryBuilder,
    order: () => ({
      order: async () => errorResult,
      limit: async () => errorResult,
    }),
    limit: async () => errorResult,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return {
    from: () => queryBuilder,
  };
}

async function runTests() {
  console.log("── ORVA Store Security & Code Quality Hardening Audit ──");

  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowDemo = process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE;
  const prevOrvaDemo = process.env.ORVA_DEMO_MODE;
  const prevAdminSecret = process.env.ADMIN_JWT_SECRET;

  envRecord.ADMIN_JWT_SECRET = envRecord.ADMIN_JWT_SECRET ?? "orva-hardening-test-secret-32chars!!";

  try {
    // ── 1. Eliminate unauthenticated ?demo=1 & body.demo bypass on all 6 api/risk/** routes ──
    envRecord.NODE_ENV = "development";
    envRecord.NEXT_PUBLIC_ALLOW_DEMO_MODE = "true";
    envRecord.ORVA_DEMO_MODE = "true";

    const remoteDemoGetReq = new NextRequest("https://staging.orva-store.com/api/risk/spams?demo=1", {
      method: "GET",
      headers: { host: "staging.orva-store.com", "x-orva-demo-session": "1" },
    });
    assert.equal(await requireAdminOrLocalDevDemo(remoteDemoGetReq), false);

    const localQueryOnlyReq = new NextRequest("http://localhost:3000/api/risk/spams?demo=1", {
      method: "GET",
      headers: { host: "localhost:3000" },
    });
    assert.equal(await requireAdminOrLocalDevDemo(localQueryOnlyReq), false);

    const spamsRes = await getRiskSpams(localQueryOnlyReq);
    assert.equal(spamsRes.status, 401, "GET /api/risk/spams?demo=1 without auth must return 401");

    const countRes = await getRiskSpamsCount(
      new NextRequest("http://localhost:3000/api/risk/spams/count?demo=1", {
        method: "GET",
        headers: { host: "localhost:3000" },
      }),
    );
    assert.equal(countRes.status, 401, "GET /api/risk/spams/count?demo=1 without auth must return 401");

    const exportRes = await getRiskExclusionExport(
      new NextRequest("http://localhost:3000/api/risk/exclusion-export?demo=1", {
        method: "GET",
        headers: { host: "localhost:3000" },
      }),
    );
    assert.equal(exportRes.status, 401, "GET /api/risk/exclusion-export?demo=1 without auth must return 401");

    const legacyRiskRes = await postRiskLegacy(
      new NextRequest("http://localhost:3000/api/risk?demo=1", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ orderId: "ORVA-10951", action: "MOVE_TO_SPAMS", demo: true }),
      }),
    );
    assert.equal(legacyRiskRes.status, 401, "POST /api/risk with ?demo=1 / body.demo must return 401");

    const patchOrderRes = await patchRiskOrder(
      new NextRequest("http://localhost:3000/api/risk/orders/ORVA-10951?demo=1", {
        method: "PATCH",
        headers: { host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ action: "MOVE_TO_SPAMS", demo: true }),
      }),
      { params: Promise.resolve({ orderId: "ORVA-10951" }) },
    );
    assert.equal(
      patchOrderRes.status,
      401,
      "PATCH /api/risk/orders/[orderId] with ?demo=1 / body.demo must return 401",
    );

    const aiVerdictRes = await postRiskAiVerdict(
      new NextRequest("http://localhost:3000/api/risk/orders/ORVA-10951/ai-verdict?demo=1", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ demo: true }),
      }),
      { params: Promise.resolve({ orderId: "ORVA-10951" }) },
    );
    assert.equal(
      aiVerdictRes.status,
      401,
      "POST /api/risk/orders/[orderId]/ai-verdict with ?demo=1 / body.demo must return 401",
    );

    // Localhost dev WITH x-orva-demo-session: 1 succeeds in development, fails in production
    const localHeaderDemoReq = new NextRequest("http://localhost:3000/api/risk/spams", {
      method: "GET",
      headers: { host: "localhost:3000", "x-orva-demo-session": "1" },
    });
    assert.equal(await requireAdminOrLocalDevDemo(localHeaderDemoReq), true);
    const localDemoSpamsRes = await getRiskSpams(localHeaderDemoReq);
    assert.equal(localDemoSpamsRes.status, 200);

    envRecord.NODE_ENV = "production";
    assert.equal(await requireAdminOrLocalDevDemo(localHeaderDemoReq), false);
    const prodBlockedRes = await getRiskSpams(localHeaderDemoReq);
    assert.equal(prodBlockedRes.status, 401);
    console.log("  [PASS] 01. All 6 api/risk/** routes reject ?demo=1 & body.demo and enforce demo-guard");

    // ── 2. /api/delivery auth guards on test_connection & get_products + is_spam mapping ──
    envRecord.NODE_ENV = "test";
    const unauthTestConn = await getDelivery(
      new NextRequest("http://localhost:3000/api/delivery?action=test_connection", {
        headers: { host: "localhost:3000" },
      }),
    );
    assert.equal(unauthTestConn.status, 401, "Unauthenticated test_connection must return 401");

    const unauthGetProducts = await getDelivery(
      new NextRequest("http://localhost:3000/api/delivery?action=get_products", {
        headers: { host: "localhost:3000" },
      }),
    );
    assert.equal(unauthGetProducts.status, 401, "Unauthenticated get_products must return 401");

    const adminToken = generateSessionToken("hardening-audit-sid");
    __testSetDatabaseClient({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
          order: async () => ({ data: null, error: { message: "offline" } }),
        }),
      }),
    });
    const ordersRes = await getDelivery(
      new NextRequest("http://localhost:3000/api/delivery?action=get_all_orders", {
        headers: {
          host: "localhost:3000",
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
      }),
    );
    assert.equal(ordersRes.status, 200);
    const ordersJson = (await ordersRes.json()) as { data?: Array<{ is_spam?: unknown }> };
    assert.ok(Array.isArray(ordersJson.data) && ordersJson.data.length > 0);
    assert.ok(
      ordersJson.data.every((o) => o.is_spam === false),
      "Every active order returned by get_all_orders must have boolean is_spam === false",
    );
    console.log("  [PASS] 02. /api/delivery enforces auth on test_connection/get_products & maps is_spam cleanly");

    // ── 3. /api/abandoned-orders validation, sourceUrl sanitization & trusted-IP rate limiting ──
    resetAbandonedRateLimitMap();
    __testResetAbandonedMemoryStore();

    for (const badUrl of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "//evil.example.com/x"]) {
      const badRes = await postAbandonedOrder(
        new NextRequest("https://orva-store.com/api/abandoned-orders", {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": "198.51.100.10" },
          body: JSON.stringify({
            draftKey: "draft_key_valid_001",
            customerPhone: "0550112233",
            sourceUrl: badUrl,
          }),
        }),
      );
      assert.equal(badRes.status, 400, `Expected 400 for unsafe sourceUrl: ${badUrl}`);
    }

    const tooLongDraft = await postAbandonedOrder(
      new NextRequest("https://orva-store.com/api/abandoned-orders", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.10" },
        body: JSON.stringify({
          draftKey: "d".repeat(121),
          customerPhone: "0550112233",
        }),
      }),
    );
    assert.equal(tooLongDraft.status, 400, "draftKey > 120 chars must be rejected with 400");

    // Valid relative and https sourceUrl succeed
    const okRelativeRes = await postAbandonedOrder(
      new NextRequest("https://orva-store.com/api/abandoned-orders", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.11" },
        body: JSON.stringify({
          draftKey: "draft_valid_relative_01",
          customerPhone: "0550112233",
          sourceUrl: "/pack1/?utm_source=meta",
        }),
      }),
    );
    assert.equal(okRelativeRes.status, 200);

    // Rate limiting cannot be bypassed by spoofing leftmost x-forwarded-for hops when rightmost hop is constant
    resetAbandonedRateLimitMap();
    for (let i = 0; i < 30; i += 1) {
      const r = await postAbandonedOrder(
        new NextRequest("https://orva-store.com/api/abandoned-orders", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": `203.0.113.${(i % 200) + 1}, 198.51.100.77`,
          },
          body: JSON.stringify({
            draftKey: `draft_rate_limit_${i.toString().padStart(3, "0")}`,
            customerPhone: "0550112233",
            sourceUrl: "https://orva-store.com/pack1",
          }),
        }),
      );
      assert.equal(r.status, 200);
    }
    const throttledRes = await postAbandonedOrder(
      new NextRequest("https://orva-store.com/api/abandoned-orders", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.250, 198.51.100.77",
        },
        body: JSON.stringify({
          draftKey: "draft_rate_limit_031",
          customerPhone: "0550112233",
        }),
      }),
    );
    assert.equal(throttledRes.status, 429, "Leftmost XFF spoofing must not bypass trusted-IP rate limiter");
    console.log("  [PASS] 03. /api/abandoned-orders validates sourceUrl, bounds & trusted-IP rate limiting");

    // ── 4. Middleware HTTP security headers across storefront, dashboard, auth, checkout & API ──
    const matcherPattern = middlewareConfig.matcher[0];
    assert.ok(!matcherPattern.includes("api/|dashboard/|auth/|checkout/"), "Matcher must include app & API routes");

    envRecord.NODE_ENV = "production";
    const pathsToVerify = [
      "https://orva-store.com/",
      "https://orva-store.com/shop/",
      "https://orva-store.com/dashboard/ecommerce/",
      "https://orva-store.com/auth/login/",
      "https://orva-store.com/checkout/confirmation/",
      "https://orva-store.com/api/store-products/",
      "https://orva-store.com/api/orders/stream/",
    ];
    for (const url of pathsToVerify) {
      const req = new NextRequest(url, {
        method: "GET",
        headers: { accept: "text/markdown, text/html", "x-forwarded-proto": "https" },
      });
      const res = middleware(req);
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff", `Missing nosniff on ${url}`);
      assert.equal(res.headers.get("X-Frame-Options"), "SAMEORIGIN", `Missing X-Frame-Options on ${url}`);
      assert.equal(
        res.headers.get("Referrer-Policy"),
        "strict-origin-when-cross-origin",
        `Missing Referrer-Policy on ${url}`,
      );
      assert.equal(
        res.headers.get("Permissions-Policy"),
        "camera=(), microphone=(), geolocation=()",
        `Missing Permissions-Policy on ${url}`,
      );
      assert.equal(
        res.headers.get("Strict-Transport-Security"),
        "max-age=31536000; includeSubDomains",
        `Missing HSTS on production HTTPS ${url}`,
      );
      if (url.includes("/api/") || url.includes("/dashboard/")) {
        assert.ok(
          !(res.headers.get("Content-Type") || "").includes("text/markdown"),
          `Markdown negotiation must never hijack ${url}`,
        );
      }
    }

    // Non-HTTPS or non-production must not emit HSTS
    const httpHeaders = buildSecurityHeaders(new NextRequest("http://localhost:3000/"));
    assert.equal(httpHeaders["Strict-Transport-Security"], undefined);
    const wrapped = applySecurityHeaders(
      middleware(new NextRequest("http://localhost:3000/dashboard/orders/")),
      new NextRequest("http://localhost:3000/dashboard/orders/"),
    );
    assert.equal(wrapped.headers.get("X-Frame-Options"), "SAMEORIGIN");
    console.log("  [PASS] 04. Middleware applies security headers across storefront, dashboard, auth, checkout & API");

    // ── 5. Production error sanitization (zero raw DB/stack message leakage) ──
    envRecord.NODE_ENV = "production";
    const secretLeak = "ER_ACCESS_DENIED_ERROR: mysql://root:supersecret@10.20.30.40:3306/orva_prod";
    assert.equal(safePublicErrorMessage(new Error(secretLeak), "Safe fallback"), "Safe fallback");

    // Verify route catch blocks mask internal DB exceptions in production
    __testSetDatabaseClient(makeBrokenSupabaseClient(secretLeak));
    const catRes = await getProductCategories(
      new NextRequest("https://orva-store.com/api/product-categories", {
        method: "GET",
        headers: { host: "orva-store.com", Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      }),
    );
    const catBody = await catRes.text();
    assert.ok(!catBody.includes("supersecret") && !catBody.includes("10.20.30.40"), "Categories API leaked DB error");

    const prodPostRes = await postStoreProducts(
      new NextRequest("https://orva-store.com/api/store-products", {
        method: "POST",
        headers: {
          host: "orva-store.com",
          origin: "https://orva-store.com",
          "content-type": "application/json",
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: "{not-valid-json",
      }),
    );
    const prodPostBody = await prodPostRes.text();
    assert.equal(prodPostRes.status, 400);
    assert.ok(!prodPostBody.includes("SyntaxError") && !prodPostBody.includes("JSON"));
    console.log("  [PASS] 05. Hardened API routes mask internal errors in production");

    // ── 6. HeaderQuickDock 404 regression guard ──
    const quickDockPath = path.resolve(
      process.cwd(),
      "src/app/(main)/dashboard/_components/header/header-quick-dock.tsx",
    );
    const quickDockSource = fs.readFileSync(quickDockPath, "utf8");
    assert.ok(
      quickDockSource.includes('orvaFetch("/api/admin-settings/"'),
      "HeaderQuickDock must call /api/admin-settings/",
    );
    assert.ok(
      !quickDockSource.includes('orvaFetch("/api/settings"'),
      "HeaderQuickDock must not call non-existent /api/settings",
    );
    console.log("  [PASS] 06. HeaderQuickDock points to /api/admin-settings/ cleanly");
  } finally {
    envRecord.NODE_ENV = prevNodeEnv;
    resetAbandonedRateLimitMap();
    __testResetAbandonedMemoryStore();
    __testResetDatabaseInstance();
    if (prevAllowDemo === undefined) delete envRecord.NEXT_PUBLIC_ALLOW_DEMO_MODE;
    else envRecord.NEXT_PUBLIC_ALLOW_DEMO_MODE = prevAllowDemo;
    if (prevOrvaDemo === undefined) delete envRecord.ORVA_DEMO_MODE;
    else envRecord.ORVA_DEMO_MODE = prevOrvaDemo;
    if (prevAdminSecret === undefined) delete envRecord.ADMIN_JWT_SECRET;
    else envRecord.ADMIN_JWT_SECRET = prevAdminSecret;
  }

  console.log("\nALL 6 SECURITY HARDENING AUDIT TESTS PASSED!\n");
}

runTests().catch((err) => {
  console.error("\n[FAILED]", err);
  process.exit(1);
});
