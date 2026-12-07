import { NextRequest } from "next/server";

import { GET as getDelivery } from "../../src/app/api/delivery/route";
import { generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { applyOrEquals, MysqlCompatClient, parseOrExpression, sanitizeOrIdentifier } from "../../src/lib/db/mysql";
import assert from "node:assert/strict";

async function runTests() {
  console.log("\n=== Security Task 2: MySQL .or() Injection & GET /api/delivery Lock-Down ===\n");

  const savedNodeEnv = process.env.NODE_ENV;
  const savedJwtSecret = process.env.ADMIN_JWT_SECRET;
  const savedFetch = globalThis.fetch;
  const savedRedexToken = process.env.REDEX_API_TOKEN;
  const savedEcotrackToken = process.env.ECOTRACK_API_TOKEN;

  process.env.ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || "task2-security-test-jwt-secret-min-32c!!";
  process.env.REDEX_API_TOKEN = process.env.REDEX_API_TOKEN || "test-redex-token-for-label-pdf";
  process.env.ECOTRACK_API_TOKEN = process.env.ECOTRACK_API_TOKEN || "test-ecotrack-token-for-label-pdf";

  const mockDb = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
      upsert: async () => ({ data: null, error: null }),
    }),
  };
  __testSetDatabaseClient(mockDb);

  let passed = 0;
  async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  }

  try {
    await test("1. parseOrExpression & MysqlTableQueryBuilder.or('') fail closed (never 1=1)", () => {
      assert.throws(() => parseOrExpression("orders", ""), /Empty \.or\(\) filter expression is forbidden/);
      assert.throws(() => parseOrExpression("orders", "   "), /Empty \.or\(\) filter expression is forbidden/);

      const client = new MysqlCompatClient(() => ({}) as any);
      assert.throws(() => client.from("orders").or(""), /Empty \.or\(\) filter expression is forbidden/);
      assert.throws(() => client.from("orders").or(" , "), /Empty \.or\(\) filter expression is forbidden/);
    });

    await test("2a. .orEquals binds injected comma payload as single ? parameters without splitting", async () => {
      const captured: Array<{ sql: string; params: unknown[] }> = [];
      const mockPool = {
        query: async (sql: string, params: unknown[] = []) => {
          captured.push({ sql, params });
          return [[], []];
        },
        execute: async () => [{ affectedRows: 0 }, []],
      };

      const client = new MysqlCompatClient(() => mockPool as any);
      const injected = "ORV-1,id.not.is.null";
      await client
        .from("orders")
        .select("*")
        .orEquals([
          ["order_id", injected],
          ["order_number", injected],
        ]);

      assert.equal(captured.length, 1);
      assert.equal(captured[0].sql, "SELECT * FROM `orders` WHERE (`order_id` = ? OR `order_number` = ?)");
      assert.deepEqual(captured[0].params, [injected, injected]);
    });

    await test("2b. .orEquals fails closed on empty/null-only pairs", () => {
      const client = new MysqlCompatClient(() => ({}) as any);
      assert.throws(
        () =>
          client
            .from("orders")
            .select("*")
            .orEquals([
              ["order_id", ""],
              ["order_number", null],
              ["tracking_number", undefined],
            ]),
        /Empty \.orEquals\(\) predicate is forbidden/,
      );
    });

    await test("2c. applyOrEquals rejects comma injection on legacy mock builders and accepts valid IDs", () => {
      assert.equal(sanitizeOrIdentifier("ORV-10951"), "ORV-10951");
      assert.equal(sanitizeOrIdentifier("ORV-1,id.not.is.null"), null);
      assert.equal(sanitizeOrIdentifier("abc; DROP TABLE orders"), null);
      assert.equal(sanitizeOrIdentifier("  "), null);

      const legacyCalls: string[] = [];
      const legacyMockBuilder = {
        or(expr: string) {
          legacyCalls.push(expr);
          return this;
        },
      };

      assert.throws(
        () =>
          applyOrEquals(legacyMockBuilder, [
            ["order_id", "ORV-1,id.not.is.null"],
            ["order_number", "ORV-1,id.not.is.null"],
          ]),
        /Unsafe \.or\(\) fallback value/,
      );
      assert.equal(legacyCalls.length, 0);

      applyOrEquals(legacyMockBuilder, [
        ["order_id", "ORV-10951"],
        ["order_number", "ORV-10951"],
        ["tracking_number", null],
      ]);
      assert.deepEqual(legacyCalls, ["order_id.eq.ORV-10951,order_number.eq.ORV-10951"]);
    });

    await test("3. Unauthenticated GET /api/delivery returns 401 across ALL previously exposed actions", async () => {
      const exposedActions = [
        "track&tracking=ORV-1",
        "get_tracking&tracking=ORV-1",
        "get_products",
        "test_connection",
        "get_communes&wilaya_id=16",
        "get_fees",
        "get_desks",
        "get_wilayas",
      ];

      for (const query of exposedActions) {
        const req = new NextRequest(`http://localhost:3000/api/delivery?action=${query}`);
        const res = await getDelivery(req);
        assert.equal(res.status, 401, `Expected 401 for unauthenticated action=${query}, got ${res.status}`);
      }
    });

    await test("4. Production GET /api/delivery?action=track&courier=mock returns 400 even with valid admin token", async () => {
      const adminToken = generateSessionToken();
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      try {
        const req = new NextRequest("https://orva-store.com/api/delivery?action=track&tracking=ORV-1&courier=mock", {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
            host: "orva-store.com",
            origin: "https://orva-store.com",
          },
        });
        const res = await getDelivery(req);
        assert.equal(res.status, 400, `Expected 400 for mock courier in production, got ${res.status}`);
      } finally {
        (process.env as Record<string, string | undefined>).NODE_ENV = savedNodeEnv;
      }
    });

    await test("5. GET /api/delivery?action=label_pdf sets private no-store Cache-Control and sanitized Content-Disposition", async () => {
      const adminToken = generateSessionToken();
      globalThis.fetch = (async () =>
        new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]), {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        })) as typeof fetch;

      const reqEvil = new NextRequest(
        `http://localhost:3000/api/delivery?action=label_pdf&tracking=${encodeURIComponent('../"evil;')}`,
        {
          headers: {
            authorization: `Bearer ${adminToken}`,
          },
        },
      );
      const resEvil = await getDelivery(reqEvil);
      assert.equal(resEvil.status, 200);
      assert.equal(resEvil.headers.get("Cache-Control"), "private, no-store, max-age=0");
      assert.equal(resEvil.headers.get("Content-Disposition"), 'inline; filename="label-evil.pdf"');

      const reqEmptyAfterStrip = new NextRequest(
        `http://localhost:3000/api/delivery?action=label_pdf&tracking=${encodeURIComponent("../;")}`,
        {
          headers: {
            authorization: `Bearer ${adminToken}`,
          },
        },
      );
      const resFallback = await getDelivery(reqEmptyAfterStrip);
      assert.equal(resFallback.status, 200);
      assert.equal(resFallback.headers.get("Cache-Control"), "private, no-store, max-age=0");
      assert.equal(resFallback.headers.get("Content-Disposition"), 'inline; filename="label-shipping.pdf"');
    });

    console.log(`\n=== PASSED ${passed} / 7 security test cases ===\n`);
  } finally {
    globalThis.fetch = savedFetch;
    (process.env as Record<string, string | undefined>).NODE_ENV = savedNodeEnv;
    process.env.ADMIN_JWT_SECRET = savedJwtSecret;
    if (savedRedexToken === undefined) delete process.env.REDEX_API_TOKEN;
    else process.env.REDEX_API_TOKEN = savedRedexToken;
    if (savedEcotrackToken === undefined) delete process.env.ECOTRACK_API_TOKEN;
    else process.env.ECOTRACK_API_TOKEN = savedEcotrackToken;
    __testResetDatabaseInstance();
  }
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
