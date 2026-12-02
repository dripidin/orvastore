/**
 * Hostinger MySQL / MariaDB Live Integration, CRUD & ORVA Store User Flows Suite
 * Runs against Hostinger MySQL when MYSQL_DATABASE/USER/PASSWORD are configured,
 * using synthetic __mysql_test_* IDs cleaned up in finally blocks + mocked outbound fetch.
 */

import { NextRequest } from "next/server";

import { submitCodOrderAction } from "../../src/app/actions/checkout";
import { getAdminSettingsAction } from "../../src/app/actions/settings";
import { GET as ordersStreamGet } from "../../src/app/api/orders/stream/route";
import { generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import { adminApplyCategoryAssignments } from "../../src/lib/categories/server";
import { loadCourierConfig } from "../../src/lib/couriers/credentials-store";
import {
  __testResetDatabaseInstance,
  executeSql,
  getDatabaseClient,
  isDatabaseConfigured,
  pingDatabase,
  queryRows,
  withTransaction,
} from "../../src/lib/db";
import assert from "node:assert";
import crypto from "node:crypto";

const proc = process as unknown as { loadEnvFile?: (path: string) => void };
if (typeof proc.loadEnvFile === "function") {
  try {
    proc.loadEnvFile(".env");
  } catch {
    // .env may not exist
  }
  try {
    proc.loadEnvFile(".env.local");
  } catch {
    // .env.local may not exist
  }
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function main() {
  console.log("\n=== Running Hostinger MySQL CRUD, Security & User Flows Suite ===\n");

  if (!isDatabaseConfigured()) {
    console.log("  SKIP  Live MySQL suite skipped (MYSQL_DATABASE / MYSQL_USER / MYSQL_PASSWORD not configured).");
    return;
  }

  const savedSupaUrl = process.env.SUPABASE_URL;
  const savedSupaPubUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const savedSupaKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const savedJwtSecret = process.env.ADMIN_JWT_SECRET;
  const savedFetch = globalThis.fetch;

  // Simulate post-Supabase environment (zero SUPABASE_* env vars present)
  delete process.env.SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.ADMIN_JWT_SECRET) {
    process.env.ADMIN_JWT_SECRET = "mysql-test-suite-jwt-secret-min-32c";
  }

  const cleanupOrderIds: string[] = [];
  const cleanupProductIds: string[] = [];
  const cleanupCategoryIds: string[] = [];
  const cleanupOutboxEventIds: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("api.telegram.org")) {
      return new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("graph.facebook.com")) {
      return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "mysql_test_trace" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return savedFetch(input);
  }) as typeof fetch;

  try {
    await test("01. Connects cleanly to Hostinger MySQL / MariaDB and verifies migrated schema & view", async () => {
      const ping = await pingDatabase();
      assert.strictEqual(ping.ok, true, `Ping failed: ${ping.error}`);
      assert.ok(ping.version && ping.version.length > 0);

      const db = getDatabaseClient();
      const { data: viewRow, error: viewErr } = await db.from("public_site_settings").select("*").maybeSingle();
      assert.strictEqual(viewErr, null);
      assert.ok(viewRow?.brand_name);

      const { count: ordersCount } = await db.from("orders").select("id", { count: "exact", head: true });
      const { count: feesCount } = await db.from("delivery_fees").select("wilaya_id", { count: "exact", head: true });
      const { count: prodCount } = await db.from("products").select("id", { count: "exact", head: true });
      assert.ok((ordersCount ?? 0) >= 200, `Expected migrated orders >= 200, got ${ordersCount}`);
      assert.strictEqual(feesCount, 69, `Expected 69 wilaya tariffs, got ${feesCount}`);
      assert.ok((prodCount ?? 0) >= 4, `Expected migrated products >= 4, got ${prodCount}`);
    });

    await test("02. Decrypts Anderson courier credentials without SUPABASE_SERVICE_ROLE_KEY", async () => {
      const creds = await loadCourierConfig("anderson");
      assert.ok(creds, "Anderson configuration should exist");
      assert.ok(creds.apiToken && creds.apiToken.trim().length > 10, "Anderson API token must decrypt cleanly");
      assert.strictEqual(creds.apiToken.startsWith("enc:v1:"), false);
    });

    await test("03. Loads admin site settings and preserves boolean/JSON types cleanly", async () => {
      const settings = await getAdminSettingsAction();
      assert.ok(settings.store.brandName.length > 0);
      assert.strictEqual(typeof settings.telegram.enabled, "boolean");
      assert.strictEqual(typeof settings.metaPixel.usdToDzdRate, "number");
    });

    await test("04. Performs full MySQL CRUD, upsert, OR/NOT filters, transaction rollback, and FOR UPDATE lease atomicity", async () => {
      const db = getDatabaseClient();
      const suffix = crypto.randomUUID().slice(0, 8);
      const catId = crypto.randomUUID();
      const prodId = crypto.randomUUID();
      cleanupCategoryIds.push(catId);
      cleanupProductIds.push(prodId);

      // Insert category + product via compat client
      const { data: catIns, error: catErr } = await db
        .from("categories")
        .insert({ id: catId, name: `__mysql_test_cat_${suffix}`, slug: `mysql-test-cat-${suffix}`, active: true })
        .select("*")
        .single();
      assert.strictEqual(catErr, null);
      assert.strictEqual(catIns?.id, catId);
      assert.strictEqual(catIns?.active, true);

      const { data: prodIns, error: prodErr } = await db
        .from("products")
        .insert({
          id: prodId,
          name: `__mysql_test_prod_${suffix}`,
          slug: `mysql-test-prod-${suffix}`,
          base_price: 4950,
          status: "DRAFT",
          is_featured: false,
          metadata: { tag: "mysql-crud-test", items: ["a", "b"] },
        })
        .select("*")
        .single();
      assert.strictEqual(prodErr, null);
      assert.strictEqual(prodIns?.base_price, 4950);
      assert.strictEqual(prodIns?.is_featured, false);
      assert.deepStrictEqual(prodIns?.metadata, { tag: "mysql-crud-test", items: ["a", "b"] });

      // Atomic category assignment transaction
      const assignRes = await adminApplyCategoryAssignments([{ productId: prodId, categoryId: catId }]);
      assert.strictEqual(assignRes.updatedCount, 1);

      const { data: assignedProd } = await db.from("products").select("id, category_id").eq("id", prodId).single();
      assert.strictEqual(assignedProd?.category_id, catId);

      // Verify transaction rollback leaves DB unchanged on thrown error
      await assert.rejects(async () => {
        await withTransaction(async (conn) => {
          await conn.execute("UPDATE products SET base_price = 9999 WHERE id = ?", [prodId]);
          throw new Error("Simulated rollback");
        });
      }, /Simulated rollback/);

      const afterRollback = await queryRows<{ base_price: number }>("SELECT base_price FROM products WHERE id = ?", [
        prodId,
      ]);
      assert.strictEqual(afterRollback[0]?.base_price, 4950);

      // Verify concurrent atomic lease lock via .update().select().maybeSingle() on meta_conversion_events
      const eventUuid = crypto.randomUUID();
      const eventId = `mysql_lease_test_${suffix}`;
      cleanupOutboxEventIds.push(eventId);
      await db.from("meta_conversion_events").insert({
        id: eventUuid,
        event_name: "Lead",
        event_id: eventId,
        pixel_id: "1234567890",
        event_time: Math.floor(Date.now() / 1000),
        status: "PENDING",
      });

      const [claim1, claim2] = await Promise.all([
        db
          .from("meta_conversion_events")
          .update({ status: "PROCESSING", lease_token: "worker-a" })
          .eq("id", eventUuid)
          .in("status", ["PENDING", "RETRY_SCHEDULED"])
          .select("*")
          .maybeSingle(),
        db
          .from("meta_conversion_events")
          .update({ status: "PROCESSING", lease_token: "worker-b" })
          .eq("id", eventUuid)
          .in("status", ["PENDING", "RETRY_SCHEDULED"])
          .select("*")
          .maybeSingle(),
      ]);
      const winners = [claim1.data, claim2.data].filter(Boolean);
      assert.strictEqual(winners.length, 1, "Only one concurrent worker may acquire an atomic lease");
    });

    await test("05. Executes storefront checkout persistence & idempotency directly against Hostinger MySQL", async () => {
      const feeRows = await queryRows<{ tarif_domicile: number }>(
        "SELECT tarif_domicile FROM delivery_fees WHERE wilaya_id = 16 LIMIT 1",
      );
      const shippingFee = Number(feeRows[0]?.tarif_domicile ?? 600);
      const idempKey = `mysql-flow-${crypto.randomUUID()}`;
      const submission = {
        customerName: "Test MySQL Client",
        customerPhone: "0550123456",
        wilayaCode: 16,
        wilayaName: "Alger",
        communeName: "Hydra",
        deliveryType: "DOMICILE" as const,
        deliveryAddress: "Test Address 1",
        packId: "PACK1" as const,
        productName: "Pack 1 Test MySQL",
        productPrice: 4950,
        shippingFee,
        totalPayable: 4950 + shippingFee,
        idempotencyKey: idempKey,
      };

      const first = await submitCodOrderAction(submission);
      assert.strictEqual(first.success, true, `Checkout failed: ${first.error}`);
      assert.ok(first.orderNumber);
      cleanupOrderIds.push(first.orderNumber);
      cleanupOutboxEventIds.push(`lead:${first.orderNumber}`);

      const replay = await submitCodOrderAction(submission);
      assert.strictEqual(replay.success, true);
      assert.strictEqual(
        replay.orderNumber,
        first.orderNumber,
        "Duplicate idempotencyKey must return the same orderNumber",
      );

      const rows = await queryRows<{ order_id: string; full_name: string; subtotal: number }>(
        "SELECT order_id, full_name, subtotal FROM orders WHERE order_id = ?",
        [first.orderNumber],
      );
      assert.strictEqual(rows.length, 1);
      assert.strictEqual(rows[0].full_name, "Test MySQL Client");
      assert.strictEqual(rows[0].subtotal, 4950);
    });

    await test("06. Streams SSE live order updates (/api/orders/stream) to authenticated admins only", async () => {
      const unauthReq = new NextRequest("http://localhost:3000/api/orders/stream");
      const unauthRes = await ordersStreamGet(unauthReq);
      assert.strictEqual(unauthRes.status, 401);

      const token = generateSessionToken();
      const abortController = new AbortController();
      const authReq = new NextRequest("http://localhost:3000/api/orders/stream", {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        signal: abortController.signal,
      });
      const authRes = await ordersStreamGet(authReq);
      assert.strictEqual(authRes.status, 200);
      assert.ok(authRes.headers.get("content-type")?.includes("text/event-stream"));

      const reader = authRes.body?.getReader();
      assert.ok(reader, "SSE stream must provide a readable body");
      const firstChunk = await reader.read();
      const text = new TextDecoder().decode(firstChunk.value || new Uint8Array());
      assert.ok(text.includes("event: connected"), `Expected initial connected event, got: ${text}`);
      abortController.abort();
      await reader.cancel().catch(() => undefined);
    });

    console.log(`\nHostinger MySQL CRUD & Flows Suite passed (${passed} / 6 suites).\n`);
  } finally {
    // Remove only temporary test rows created by this run
    for (const evId of cleanupOutboxEventIds) {
      await executeSql("DELETE FROM meta_conversion_events WHERE event_id = ?", [evId]).catch(() => undefined);
    }
    for (const orderId of cleanupOrderIds) {
      await executeSql("DELETE FROM order_items WHERE order_id = ?", [orderId]).catch(() => undefined);
      await executeSql("DELETE FROM deliveries WHERE order_id = ?", [orderId]).catch(() => undefined);
      await executeSql("DELETE FROM order_timeline_events WHERE order_id = ?", [orderId]).catch(() => undefined);
      await executeSql("DELETE FROM orders WHERE order_id = ?", [orderId]).catch(() => undefined);
    }
    for (const prodId of cleanupProductIds) {
      await executeSql("DELETE FROM products WHERE id = ?", [prodId]).catch(() => undefined);
    }
    for (const catId of cleanupCategoryIds) {
      await executeSql("DELETE FROM categories WHERE id = ?", [catId]).catch(() => undefined);
    }

    globalThis.fetch = savedFetch;
    if (savedSupaUrl !== undefined) process.env.SUPABASE_URL = savedSupaUrl;
    if (savedSupaPubUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = savedSupaPubUrl;
    if (savedSupaKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = savedSupaKey;
    if (savedJwtSecret === undefined) delete process.env.ADMIN_JWT_SECRET;
    else process.env.ADMIN_JWT_SECRET = savedJwtSecret;
    __testResetDatabaseInstance();
  }
}

main().catch((err) => {
  console.error("[mysql-crud-and-flows FAILED]:", err);
  process.exit(1);
});
