/**
 * ORVA Store — Meta Pixel, CAPI Durable Outbox, Security & Lifecycle Suite
 *
 * Runs against isolated in-memory PostgreSQL (@electric-sql/pglite) with mocked fetch:
 * 1. SQL migration idempotency, mirror parity & strict service_role-only RLS on meta_conversion_events
 * 2. E.164 213 phone normalization, fn/ln split, ct/st/dz hashing, fbc timestamp, PII URL stripping & USD conversion
 * 3. Storefront Lead enqueue + PII-free /checkout/confirmation redirectUrl + client Pixel Lead/sessionStorage dedup
 * 4. Purchase enqueued ONLY on pending -> CONFIRMED/PUSHED, idempotent on double-confirm/replay, 0 Lead on reroute
 * 5. Outbox 3-outcome handling (200 SENT, 400 PERMANENT_FAILED, 500/timeout RETRY_SCHEDULED, >7d expiry, cron & retry API)
 * 6. AES-256-GCM capiToken encryption at rest & GET /api/admin-settings zero plaintext leakage + live test/delete
 * 7. TikTok Lead Gen strict isolation (0 Meta CAPI Lead or Purchase events)
 *
 * Run: npx tsx tests/integrations/meta-capi-outbox.test.ts
 */

import { NextRequest } from "next/server";

import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";

import { rerouteOrderAction } from "../../src/app/actions/reroute";
import { getAdminSettingsAction, saveSettingsAction } from "../../src/app/actions/settings";
import { GET as adminSettingsGET, POST as adminSettingsPOST } from "../../src/app/api/admin-settings/route";
import { GET as cronReconcileGET } from "../../src/app/api/cron/reconcile-couriers/route";
import { POST as confirmDeskReconActionsPOST } from "../../src/app/api/confirm-desk/reconciliation/actions/route";
import { POST as deliveryPOST } from "../../src/app/api/delivery/route";
import { GET as metaCapiGET, POST as metaCapiPOST } from "../../src/app/api/integrations/meta-capi/route";
import { buildCleanLandingUrl, readFbpFromCookie } from "../../src/lib/analytics/attribution-tracker";
import {
  buildMetaPixelHeadScript,
  convertDzdToUsd as clientConvertDzdToUsd,
  sanitizeMetaPixelId,
  trackMetaLead,
} from "../../src/lib/analytics/meta-pixel";
import {
  __testResetLocalRevocationCache,
  generateSessionToken,
  SESSION_COOKIE_NAME,
} from "../../src/lib/auth/admin-auth";
import { signStaffSession, STAFF_COOKIE } from "../../src/lib/auth/staff-auth";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import {
  claimAndFlushMetaCapiOutbox,
  DEFAULT_META_API_VERSION,
  decryptMetaToken,
  encryptMetaToken,
  getServerMetaConfig,
  isMaskedMetaToken,
  maskMetaToken,
  onOrderCreatedMetaCapi,
  onOrderDeliveredMetaCapi,
  onOrderStatusChangedMetaCapi,
  resolvePurchaseEventTimeSeconds,
  retryMetaOutboxEvent,
} from "../../src/lib/integrations/meta/capi-service";
import { mutateOrderRiskDisposition } from "../../src/lib/risk/spams-service";
import { notifyOrderLifecycleStatusChange } from "../../src/lib/integrations/order-lifecycle-signals";
import {
  buildMetaFbc,
  buildMetaUserData,
  convertDzdToUsd,
  normalizeCityForMeta,
  normalizeCountryForMeta,
  normalizePhoneForMetaE164,
  normalizeWilayaForMeta,
  sanitizeEventSourceUrl,
  sha256Hex,
  splitNameForMeta,
} from "../../src/lib/integrations/meta/hashing";
import { processNormalizedTikTokLead } from "../../src/lib/integrations/tiktok/leads";
import {
  __testResetConfirmationTeamMemory,
  createConfirmationMember,
  pushStaffOrderToCourier,
  recordConfirmationOutcome,
  syncStaffOrderTracking,
} from "../../src/lib/team/confirmation-team";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCHEMA_SQL_PATH = path.join(REPO_ROOT, "src/lib/supabase/schema.sql");
const BASELINE_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "src/lib/supabase/migrations/20261111_000001_consolidated_clean_rebuild.sql",
);
const FEES_MIGRATION_PATH = path.join(REPO_ROOT, "src/lib/supabase/migrations/20261111_000002_delivery_fees.sql");
const ATTR_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "src/lib/supabase/migrations/20261117_000005_order_attribution_and_profitability.sql",
);
const TIKTOK_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "src/lib/supabase/migrations/20261119_000001_tiktok_lead_generation.sql",
);
const META_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "src/lib/supabase/migrations/20261203_000001_meta_capi_outbox_and_telemetry.sql",
);
const META_MIGRATION_MIRROR_PATH = path.join(
  REPO_ROOT,
  "migrations/20261203_000001_meta_capi_outbox_and_telemetry.sql",
);
const ORDERS_FBC_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "src/lib/supabase/migrations/20261215_000001_orders_fbc_column.sql",
);
const ORDERS_FBC_MIGRATION_MIRROR_PATH = path.join(
  REPO_ROOT,
  "migrations/20261215_000001_orders_fbc_column.sql",
);
const MYSQL_FBC_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "migrations/mysql/004_orders_fbc_column.sql",
);

const TEST_PIXEL_ID = "123456789012345";
const TEST_CAPI_TOKEN = "EAAB_SYNTHETIC_META_CAPI_SECRET_TOKEN_XYZ9";
const TEST_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
const TEST_CRON_SECRET = "cron_meta_capi_test_secret_min_32_chars_ok";

const JSONB_COLUMNS = new Set([
  "user_data",
  "custom_data",
  "metadata",
  "remarks",
  "risk_reasons",
  "tracking_checkpoints",
  "desk_info",
  "courier_remarks",
  "integrations",
  "delivery_settings",
  "localization",
  "reassurance_pillars",
  "homepage_content",
  "social_links",
  "details",
  "raw_response",
  "scopes",
  "raw_metadata",
  "fields_schema",
  "raw_field_data",
  "store_identifiers",
  "rate_limit_snapshot",
  "config",
  "accounting_snapshot",
  "comparison_vs_previous",
  "diff",
  "raw_row",
]);

function quoteIdent(id: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(id)) {
    throw new Error(`Invalid SQL identifier: ${id}`);
  }
  return `"${id}"`;
}

function serializeParam(col: string, val: unknown): unknown {
  if (val === undefined) return null;
  if (val !== null && JSONB_COLUMNS.has(col) && typeof val === "object") {
    return JSON.stringify(val);
  }
  return val;
}

type FilterOp = "=" | "!=" | "IN" | "<" | "<=" | ">" | ">=" | "IS" | "OR";

interface QueryFilter {
  col: string;
  op: FilterOp;
  val: unknown;
}

function createPgliteSupabaseAdapter(pg: PGlite) {
  function createBuilder(table: string) {
    const safeTable = `public.${quoteIdent(table)}`;
    let action: "select" | "insert" | "upsert" | "update" | "delete" = "select";
    let selectCols = "*";
    let payload: unknown = null;
    let onConflictCol: string | null = null;
    let returning = false;
    let mode: "many" | "single" | "maybeSingle" = "many";
    const filters: QueryFilter[] = [];
    const orders: Array<{ col: string; asc: boolean }> = [];
    let limitCount: number | null = null;

    const execute = async (): Promise<{ data: unknown; error: { code?: string; message: string } | null }> => {
      try {
        const params: unknown[] = [];
        const addParam = (col: string, v: unknown) => {
          params.push(serializeParam(col, v));
          return `$${params.length}`;
        };

        const buildWhere = () => {
          if (filters.length === 0) return "";
          const clauses = filters.map((f) => {
            if (f.op === "IN") {
              const arr = Array.isArray(f.val) ? f.val : [];
              if (arr.length === 0) return "1 = 0";
              const ph = arr.map((v) => addParam(f.col, v)).join(", ");
              return `${quoteIdent(f.col)} IN (${ph})`;
            }
            if (f.op === "IS") {
              if (f.val === null) return `${quoteIdent(f.col)} IS NULL`;
              if (f.val === true) return `${quoteIdent(f.col)} IS TRUE`;
              return `${quoteIdent(f.col)} IS FALSE`;
            }
            if (f.op === "OR") {
              const parts = String(f.val)
                .split(",")
                .map((p) => p.trim())
                .filter(Boolean);
              const sub: string[] = [];
              for (const part of parts) {
                const eqMatch = part.match(/^([a-zA-Z0-9_]+)\.eq\.(.+)$/);
                const isMatch = part.match(/^([a-zA-Z0-9_]+)\.is\.(.+)$/);
                if (eqMatch) {
                  const [, col, v] = eqMatch;
                  if (v === "true") sub.push(`${quoteIdent(col)} = true`);
                  else if (v === "false") sub.push(`${quoteIdent(col)} = false`);
                  else sub.push(`${quoteIdent(col)}::text = ${addParam(col, v)}`);
                } else if (isMatch) {
                  const [, col, v] = isMatch;
                  if (v === "null") sub.push(`${quoteIdent(col)} IS NULL`);
                }
              }
              return sub.length > 0 ? `(${sub.join(" OR ")})` : "1 = 1";
            }
            if (f.val === null && f.op === "=") return `${quoteIdent(f.col)} IS NULL`;
            if (f.val === null && f.op === "!=") return `${quoteIdent(f.col)} IS NOT NULL`;
            const pgOp = f.op === "!=" ? "<>" : f.op;
            return `${quoteIdent(f.col)} ${pgOp} ${addParam(f.col, f.val)}`;
          });
          return ` WHERE ${clauses.join(" AND ")}`;
        };

        let sql = "";
        if (action === "select") {
          const cols =
            selectCols === "*"
              ? "*"
              : selectCols
                  .split(",")
                  .map((c) => c.trim())
                  .filter(Boolean)
                  .map(quoteIdent)
                  .join(", ");
          sql = `SELECT ${cols || "*"} FROM ${safeTable}${buildWhere()}`;
          if (orders.length > 0) {
            sql += ` ORDER BY ${orders.map((o) => `${quoteIdent(o.col)} ${o.asc ? "ASC" : "DESC"}`).join(", ")}`;
          }
          if (limitCount !== null) {
            sql += ` LIMIT ${limitCount}`;
          }
        } else if (action === "insert" || action === "upsert") {
          const rows = (Array.isArray(payload) ? payload : [payload]) as Array<Record<string, unknown>>;
          if (rows.length === 0) {
            return { data: mode === "many" ? [] : null, error: null };
          }
          const cols = Object.keys(rows[0]).filter((c) => rows[0][c] !== undefined);
          const colList = cols.map(quoteIdent).join(", ");
          const tuples = rows.map((r) => `(${cols.map((c) => addParam(c, r[c])).join(", ")})`);
          sql = `INSERT INTO ${safeTable} (${colList}) VALUES ${tuples.join(", ")}`;
          if (action === "upsert" && onConflictCol) {
            const conflictList = onConflictCol.split(",").map((c) => c.trim());
            const conflictColsSql = conflictList.map(quoteIdent).join(", ");
            const updateColsSql = cols
              .filter((c) => !conflictList.includes(c))
              .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`)
              .join(", ");
            sql += updateColsSql
              ? ` ON CONFLICT (${conflictColsSql}) DO UPDATE SET ${updateColsSql}`
              : ` ON CONFLICT (${conflictColsSql}) DO NOTHING`;
          }
          if (returning) sql += " RETURNING *";
        } else if (action === "update") {
          const patch = payload as Record<string, unknown>;
          const cols = Object.keys(patch).filter((c) => patch[c] !== undefined);
          const sets = cols.map((c) => `${quoteIdent(c)} = ${addParam(c, patch[c])}`).join(", ");
          sql = `UPDATE ${safeTable} SET ${sets}${buildWhere()}`;
          if (returning) sql += " RETURNING *";
        } else if (action === "delete") {
          sql = `DELETE FROM ${safeTable}${buildWhere()}`;
          if (returning) sql += " RETURNING *";
        }

        const res = await pg.query(sql, params);
        const rows = (res.rows ?? []) as Array<Record<string, unknown>>;
        if (mode === "single") {
          if (rows.length === 0) {
            return { data: null, error: { code: "PGRST116", message: "Row not found" } };
          }
          return { data: rows[0], error: null };
        }
        if (mode === "maybeSingle") {
          return { data: rows[0] ?? null, error: null };
        }
        return { data: rows, error: null };
      } catch (err: unknown) {
        const pgErr = err as { code?: string; message?: string };
        return {
          data: null,
          error: {
            code: pgErr.code ?? "PG_ERROR",
            message: pgErr.message ?? String(err),
          },
        };
      }
    };

    const builder: Record<string, unknown> = {
      select(cols = "*") {
        if (action === "insert" || action === "upsert" || action === "update" || action === "delete") {
          returning = true;
        } else {
          action = "select";
          selectCols = cols;
        }
        return builder;
      },
      insert(data: unknown) {
        action = "insert";
        payload = data;
        return builder;
      },
      upsert(data: unknown, opts?: { onConflict?: string }) {
        action = "upsert";
        payload = data;
        onConflictCol = opts?.onConflict ?? null;
        return builder;
      },
      update(data: unknown) {
        action = "update";
        payload = data;
        return builder;
      },
      delete() {
        action = "delete";
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push({ col, op: "=", val });
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push({ col, op: "!=", val });
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push({ col, op: "IN", val: vals });
        return builder;
      },
      lt(col: string, val: unknown) {
        filters.push({ col, op: "<", val });
        return builder;
      },
      lte(col: string, val: unknown) {
        filters.push({ col, op: "<=", val });
        return builder;
      },
      gt(col: string, val: unknown) {
        filters.push({ col, op: ">", val });
        return builder;
      },
      gte(col: string, val: unknown) {
        filters.push({ col, op: ">=", val });
        return builder;
      },
      is(col: string, val: unknown) {
        filters.push({ col, op: "IS", val });
        return builder;
      },
      or(expr: string) {
        filters.push({ col: "", op: "OR", val: expr });
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orders.push({ col, asc: opts?.ascending !== false });
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      single() {
        mode = "single";
        return execute();
      },
      maybeSingle() {
        mode = "maybeSingle";
        return execute();
      },
      // biome-ignore lint/suspicious/noThenProperty: Postgrest query builder intentionally implements PromiseLike thenable
      then(resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    from(table: string) {
      return createBuilder(table);
    },
  };
}

interface CapturedGraphCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function makeAdminRequest(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): NextRequest {
  const headers = new Headers();
  headers.set("host", "orva-store.com");
  headers.set("origin", "https://orva-store.com");
  if (options.token) {
    headers.set("authorization", `Bearer ${options.token}`);
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${options.token}`);
  }
  let rawBody: string | undefined;
  if (options.body !== undefined) {
    rawBody = JSON.stringify(options.body);
    headers.set("content-type", "application/json");
  }
  return new NextRequest(`https://orva-store.com${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: rawBody,
  });
}

async function createIsolatedDb(): Promise<PGlite> {
  const pg = new PGlite({ extensions: { pgcrypto, uuid_ossp } });
  await pg.waitReady;
  await pg.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
    END $$;
  `);
  return pg;
}

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error("        ", err instanceof Error ? err.stack || err.message : err);
  }
}

async function main() {
  console.log("\n================================================================================");
  console.log("   ORVA STORE — META CAPI DURABLE OUTBOX, RLS & LIFECYCLE INTEGRATION SUITE");
  console.log("================================================================================\n");

  const savedEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as Record<string, unknown>).window;

  process.env.ADMIN_JWT_SECRET = "meta_capi_suite_admin_jwt_secret_32_chars";
  process.env.META_TOKEN_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
  process.env.META_CAPI_API_VERSION = DEFAULT_META_API_VERSION;
  process.env.META_USD_TO_DZD_RATE = "245";
  process.env.NEXT_PUBLIC_META_USD_TO_DZD_RATE = "245";
  process.env.CRON_SECRET = TEST_CRON_SECRET;
  process.env.APP_URL = "https://orva-store.com";
  process.env.NEXT_PUBLIC_APP_URL = "https://orva-store.com";
  process.env.ORVA_DISABLE_IN_MEMORY_DEDUP = "1";
  delete process.env.ORVA_DEMO_MODE;
  delete process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  delete process.env.META_TEST_EVENT_CODE;

  const pg = await createIsolatedDb();

  let mockGraphStatus = 200;
  let mockGraphBody: Record<string, unknown> = { events_received: 1, fbtrace_id: "fbtrace_default_ok" };
  let mockGraphReject: Error | null = null;
  const graphCalls: CapturedGraphCall[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = resolveRequestUrl(input);
    if (url.startsWith("https://graph.facebook.com/")) {
      const headersRecord: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        headersRecord[k.toLowerCase()] = v;
      });
      const parsedBody = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      graphCalls.push({ url, headers: headersRecord, body: parsedBody });

      if (mockGraphReject) {
        throw mockGraphReject;
      }
      return new Response(JSON.stringify(mockGraphBody), {
        status: mockGraphStatus,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/v1/get/tracking/info")) {
      return new Response(
        JSON.stringify({
          status: "livred",
          activity: [{ date: "2026-12-14", time: "12:00", status: "livred" }],
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    // ── 1. Migration Idempotency, Parity & Strict RLS on meta_conversion_events ──
    await runTest(
      "01. Migration applies cleanly twice (idempotent), mirrors match, and RLS blocks anon/authenticated",
      async () => {
        const primarySql = fs.readFileSync(META_MIGRATION_PATH, "utf8");
        const mirrorSql = fs.readFileSync(META_MIGRATION_MIRROR_PATH, "utf8");
        assert.equal(primarySql, mirrorSql, "Mirror SQL in migrations/ must match src/lib/supabase/migrations/");

        const fbcMigrationSql = fs.readFileSync(ORDERS_FBC_MIGRATION_PATH, "utf8");
        const fbcMirrorSql = fs.readFileSync(ORDERS_FBC_MIGRATION_MIRROR_PATH, "utf8");
        assert.equal(fbcMigrationSql, fbcMirrorSql, "orders.fbc mirror SQL must match src/lib/supabase/migrations/");
        const mysqlFbcSql = fs.readFileSync(MYSQL_FBC_MIGRATION_PATH, "utf8");
        assert.ok(mysqlFbcSql.includes("ADD COLUMN IF NOT EXISTS fbc TEXT NULL"), "MySQL migration adds orders.fbc");

        await pg.exec(fs.readFileSync(BASELINE_MIGRATION_PATH, "utf8"));
        await pg.exec(fs.readFileSync(FEES_MIGRATION_PATH, "utf8"));
        await pg.exec(fs.readFileSync(ATTR_MIGRATION_PATH, "utf8"));
        await pg.exec(fs.readFileSync(TIKTOK_MIGRATION_PATH, "utf8"));
        await pg.exec(primarySql);
        await pg.exec(primarySql);
        await pg.exec(fbcMigrationSql);
        await pg.exec(fbcMigrationSql);

        // Verify fresh schema.sql also executes cleanly in an independent DB
        const freshDb = await createIsolatedDb();
        await freshDb.exec(fs.readFileSync(SCHEMA_SQL_PATH, "utf8"));
        await freshDb.exec(primarySql);
        await freshDb.exec(fbcMigrationSql);
        await freshDb.close();

        const rlsRes = await pg.query<{
          relrowsecurity: boolean;
          relforcerowsecurity: boolean;
          anon_sel: boolean;
          anon_ins: boolean;
          auth_sel: boolean;
          svc_sel: boolean;
        }>(`
        SELECT
          c.relrowsecurity,
          c.relforcerowsecurity,
          has_table_privilege('anon', 'public.meta_conversion_events', 'SELECT') AS anon_sel,
          has_table_privilege('anon', 'public.meta_conversion_events', 'INSERT') AS anon_ins,
          has_table_privilege('authenticated', 'public.meta_conversion_events', 'SELECT') AS auth_sel,
          has_table_privilege('service_role', 'public.meta_conversion_events', 'SELECT') AS svc_sel
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'meta_conversion_events'
      `);
        assert.equal(rlsRes.rows[0]?.relrowsecurity, true);
        assert.equal(rlsRes.rows[0]?.relforcerowsecurity, true);
        assert.equal(rlsRes.rows[0]?.anon_sel, false);
        assert.equal(rlsRes.rows[0]?.anon_ins, false);
        assert.equal(rlsRes.rows[0]?.auth_sel, false);
        assert.equal(rlsRes.rows[0]?.svc_sel, true);

        // Verify runtime SQL denial for anon & authenticated
        for (const role of ["anon", "authenticated"] as const) {
          let denied = false;
          await pg.exec("BEGIN");
          try {
            await pg.exec(`SET LOCAL ROLE ${role}`);
            await pg.query("SELECT id FROM public.meta_conversion_events LIMIT 1");
          } catch {
            denied = true;
          } finally {
            await pg.exec("ROLLBACK");
          }
          assert.equal(denied, true, `Role ${role} must be blocked from querying meta_conversion_events`);
        }

        // Seed site_settings row id=1 and delivery_fees
        await pg.query(`INSERT INTO public.site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
        await pg.query(
          `INSERT INTO public.delivery_fees (wilaya_id, service_type, tarif_domicile, tarif_stopdesk)
         VALUES (16, 'ecotrack', 500, 400)
         ON CONFLICT (wilaya_id, service_type) DO UPDATE
         SET tarif_domicile = EXCLUDED.tarif_domicile, tarif_stopdesk = EXCLUDED.tarif_stopdesk`,
        );
      },
    );

    __testSetDatabaseClient(createPgliteSupabaseAdapter(pg) as never);
    __testResetLocalRevocationCache();

    // ── 2. Hashing, E.164 Phone Normalization, URL Sanitization, USD & Client Pixel ──
    await runTest(
      "02. Hashing normalizes 213 phone, splits fn/ln, strips PII URLs, converts USD & dedups client Lead",
      () => {
        const variants = ["0550123456", "+213 550 12 34 56", "002130550123456", "213550123456", "٠٥٥٠١٢٣٤٥٦"];
        for (const phone of variants) {
          assert.equal(normalizePhoneForMetaE164(phone), "213550123456", `Failed phone normalization for ${phone}`);
        }

        assert.deepEqual(splitNameForMeta("  Karim   Ben Ali "), { fn: "karim", ln: "ben ali" });
        assert.equal(normalizeCityForMeta("Bab Ezzouar"), "babezzouar");
        assert.equal(normalizeWilayaForMeta("16 - Alger"), "alger");
        assert.equal(normalizeCountryForMeta(undefined), "dz");

        const createdAt = "2026-12-01T10:00:00.000Z";
        const clickTsMs = 1733170000123;
        const expectedFbc = `fb.1.${clickTsMs}.IwAR_test_click`;
        assert.equal(buildMetaFbc("IwAR_test_click", clickTsMs), expectedFbc);
        // Invalid/missing timestamp or malformed fb.* fbc MUST be rejected without fabricating a timestamp
        assert.equal(buildMetaFbc("IwAR_test_click"), undefined);
        assert.equal(buildMetaFbc("fb.1.1700000000.IwAR_seconds", clickTsMs), undefined);
        assert.equal(buildMetaFbc("fb.9.1733170000123.IwAR_bad_sub", clickTsMs), undefined);

        // Missing genuine fbc MUST be omitted rather than fabricated from createdAt (checkout time)
        const userDataWithoutFbc = buildMetaUserData({
          phone: "+213 550 12 34 56",
          fullName: "Karim Ben Ali",
          city: "Bab Ezzouar",
          wilaya: "16 - Alger",
          externalId: "PACK1-123456",
          fbp: "fb.1.1700000000000.987654321",
          fbclid: "IwAR_test_click",
          createdAt,
          clientIpAddress: "41.100.1.5",
          clientUserAgent: "Mozilla/5.0 TestAgent",
        });
        assert.equal(userDataWithoutFbc.fbc, undefined, "Missing fbc must be omitted, not fabricated from createdAt");
        assert.equal(userDataWithoutFbc.fbp, "fb.1.1700000000000.987654321");

        const userData = buildMetaUserData({
          phone: "+213 550 12 34 56",
          fullName: "Karim Ben Ali",
          city: "Bab Ezzouar",
          wilaya: "16 - Alger",
          externalId: "PACK1-123456",
          fbp: "fb.1.1700000000000.987654321",
          fbc: expectedFbc,
          fbclid: "IwAR_test_click",
          createdAt,
          clientIpAddress: "41.100.1.5",
          clientUserAgent: "Mozilla/5.0 TestAgent",
        });
        assert.deepEqual(userData.ph, [sha256Hex("213550123456")]);
        assert.deepEqual(userData.fn, [sha256Hex("karim")]);
        assert.deepEqual(userData.ln, [sha256Hex("ben ali")]);
        assert.deepEqual(userData.ct, [sha256Hex("babezzouar")]);
        assert.deepEqual(userData.st, [sha256Hex("alger")]);
        assert.deepEqual(userData.country, [sha256Hex("dz")]);
        assert.equal(userData.fbc, expectedFbc);
        assert.equal(userData.fbp, "fb.1.1700000000000.987654321");

        // Invalid & mismatching fbc values must be rejected in buildMetaUserData
        assert.equal(
          buildMetaUserData({ fbc: "fb.1.1700000000.IwAR_seconds", fbclid: "IwAR_seconds" }).fbc,
          undefined,
        );
        assert.equal(
          buildMetaUserData({ fbc: "fb.1.1733170000123.IwAR_click_A", fbclid: "IwAR_click_B" }).fbc,
          undefined,
        );

        // Regression: Meta Ads >320-char mixed-case fbclid & _fbc must NEVER be truncated or lowercased
        const longFbclid = `PAZXh0bgNhZW0BMABhZGlk.${"MixedCaseToken_0123456789-XYZ_".repeat(11)}END`;
        assert.ok(longFbclid.length > 320);
        const longFbc = `fb.1.1733170000000.${longFbclid}`;
        assert.equal(buildMetaFbc(longFbclid, createdAt), `fb.1.${Date.parse(createdAt)}.${longFbclid}`);
        const longUserData = buildMetaUserData({
          phone: "0550123456",
          fullName: "Karim Ben Ali",
          externalId: "PACK1-999999",
          fbc: longFbc,
          fbclid: longFbclid,
          createdAt,
        });
        assert.equal(longUserData.fbc, longFbc);
        // Recovery if stored fbc had old truncation while full fbclid is preserved
        const truncatedFbc = longFbc.slice(0, 255);
        const recoveredUserData = buildMetaUserData({
          phone: "0550123456",
          fullName: "Karim Ben Ali",
          externalId: "PACK1-999998",
          fbc: truncatedFbc,
          fbclid: longFbclid,
          createdAt,
        });
        assert.equal(recoveredUserData.fbc, longFbc);
        const udSerialized = JSON.stringify(userData);
        assert.equal(udSerialized.includes("0550123456"), false);
        assert.equal(udSerialized.includes("Karim"), false);

        const cleanedUrl = sanitizeEventSourceUrl(
          "https://orva-store.com/pack1/?utm_campaign=winter&phone=0550123456&name=Karim&wilaya=Alger#top",
        );
        assert.equal(cleanedUrl, "https://orva-store.com/pack1/?utm_campaign=winter");
        assert.equal(sanitizeEventSourceUrl("javascript:alert(1)"), "https://orva-store.com/");

        assert.equal(convertDzdToUsd(4950, 245), 20.2);
        assert.equal(clientConvertDzdToUsd(4950, 245), 20.2);
        assert.equal(convertDzdToUsd(5000, 250), 20);

        // Client helpers: Pixel ID sanitization, script guards, attribution helpers & Lead dedup
        assert.equal(sanitizeMetaPixelId("123456789012345"), "123456789012345");
        assert.equal(sanitizeMetaPixelId("abc';alert(1)"), "");
        const headScript = buildMetaPixelHeadScript({
          pixelId: TEST_PIXEL_ID,
          enabled: true,
          scope: "all",
          pages: [],
        });
        assert.ok(headScript.includes("dashboard|auth"));
        assert.ok(headScript.includes("orva_demo_session_active"));
        assert.equal(readFbpFromCookie("_ga=1; _fbp=fb.1.1700000000.abc_123; theme=dark"), "fb.1.1700000000.abc_123");
        assert.equal(
          buildCleanLandingUrl("https://orva-store.com/pack1/?phone=0550123456#x"),
          "https://orva-store.com/pack1/",
        );

        // Simulated window + sessionStorage dedup for trackMetaLead
        const fbqCalls: Array<unknown[]> = [];
        const ssMap = new Map<string, string>();
        (globalThis as Record<string, unknown>).window = {
          location: { pathname: "/checkout/confirmation/", hostname: "orva-store.com" },
          fbq: (...args: unknown[]) => fbqCalls.push(args),
          sessionStorage: {
            getItem: (k: string) => ssMap.get(k) ?? null,
            setItem: (k: string, v: string) => ssMap.set(k, v),
          },
        };
        trackMetaLead({
          orderNumber: "PACK1-DEDUP1",
          contentId: "PACK1",
          contentName: "Pack 1",
          subtotalDzd: 4950,
          rate: 245,
        });
        trackMetaLead({
          orderNumber: "PACK1-DEDUP1",
          contentId: "PACK1",
          contentName: "Pack 1",
          subtotalDzd: 4950,
          rate: 245,
        });
        assert.equal(fbqCalls.length, 1, "trackMetaLead must fire only once per orderNumber via sessionStorage dedup");
        assert.equal(fbqCalls[0]?.[0], "track");
        assert.equal(fbqCalls[0]?.[1], "Lead");
        assert.deepEqual(fbqCalls[0]?.[2], {
          currency: "USD",
          value: 20.2,
          content_ids: ["PACK1"],
          content_name: "Pack 1",
          content_type: "product",
        });
        assert.deepEqual(fbqCalls[0]?.[3], { eventID: "lead:PACK1-DEDUP1" });
        if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window;
        else (globalThis as Record<string, unknown>).window = originalWindow;
      },
    );

    // ── 3. Encryption at Rest, Env Fallback Over Empty Seed & /api/admin-settings ──
    await runTest(
      "03. AES-256-GCM encryption + env fallback over empty seed + GET /api/admin-settings hides plaintext token",
      async () => {
        // Verify env fallback works even when site_settings.meta_pixel_id is default ''
        process.env.META_PIXEL_ID = TEST_PIXEL_ID;
        process.env.META_CAPI_TOKEN = TEST_CAPI_TOKEN;
        const envCfg = await getServerMetaConfig();
        assert.equal(envCfg.pixelId, TEST_PIXEL_ID);
        assert.equal(envCfg.capiToken, TEST_CAPI_TOKEN);
        assert.equal(envCfg.apiVersion, "v25.0");
        assert.equal(envCfg.usdToDzdRate, 245);
        delete process.env.META_PIXEL_ID;
        delete process.env.META_CAPI_TOKEN;

        // Save settings via action -> encrypts token into meta_capi_token_encrypted & leaves plaintext empty
        await saveSettingsAction({
          metaPixel: {
            pixelId: TEST_PIXEL_ID,
            capiToken: TEST_CAPI_TOKEN,
            testEventCode: "TEST_EV_42",
            apiVersion: "v25.0",
            usdToDzdRate: 245,
            enabled: true,
            capiEnabled: true,
            scope: "all",
            pages: [],
          },
        });

        const dbSettings = (
          await pg.query<{ meta_capi_token_encrypted: string; meta_capi_token: string; meta_capi_api_version: string }>(
            "SELECT meta_capi_token_encrypted, meta_capi_token, meta_capi_api_version FROM public.site_settings WHERE id = 1",
          )
        ).rows[0];
        assert.ok(dbSettings.meta_capi_token_encrypted.startsWith("v1:"));
        assert.equal(decryptMetaToken(dbSettings.meta_capi_token_encrypted), TEST_CAPI_TOKEN);
        assert.equal(dbSettings.meta_capi_token, "");
        assert.equal(dbSettings.meta_capi_api_version, "v25.0");

        const actionSettings = await getAdminSettingsAction();
        assert.equal(actionSettings.metaPixel.capiToken, "");
        assert.equal(actionSettings.metaPixel.hasCapiToken, true);
        assert.equal(actionSettings.metaPixel.capiTokenMask, maskMetaToken(TEST_CAPI_TOKEN));

        // Preserves encrypted token when saving masked or empty value
        assert.equal(isMaskedMetaToken(actionSettings.metaPixel.capiTokenMask), true);
        await saveSettingsAction({
          metaPixel: {
            pixelId: TEST_PIXEL_ID,
            capiToken: actionSettings.metaPixel.capiTokenMask,
          },
        });
        const afterMaskedSave = await getServerMetaConfig();
        assert.equal(afterMaskedSave.capiToken, TEST_CAPI_TOKEN);

        // GET /api/admin-settings never leaks plaintext token
        const adminToken = generateSessionToken("sid_meta_capi_admin_01");
        const getRes = await adminSettingsGET(makeAdminRequest("/api/admin-settings/", { token: adminToken }));
        assert.equal(getRes.status, 200);
        const rawJson = await getRes.text();
        assert.equal(
          rawJson.includes(TEST_CAPI_TOKEN),
          false,
          "GET /api/admin-settings must NEVER expose plaintext capiToken",
        );
        const parsed = JSON.parse(rawJson) as {
          settings: { metaPixel: { capiToken: string; hasCapiToken: boolean; capiTokenMask: string } };
        };
        assert.equal(parsed.settings.metaPixel.capiToken, "");
        assert.equal(parsed.settings.metaPixel.hasCapiToken, true);
        assert.equal(parsed.settings.metaPixel.capiTokenMask, maskMetaToken(TEST_CAPI_TOKEN));

        // POST /api/admin-settings test action calls Graph API v25.0 with Bearer header
        graphCalls.length = 0;
        const testRes = await adminSettingsPOST(
          makeAdminRequest("/api/admin-settings/", {
            method: "POST",
            token: adminToken,
            body: { action: "test", integration: "metaPixel" },
          }),
        );
        assert.equal(testRes.status, 200);
        const testJson = (await testRes.json()) as {
          testResult: { success: boolean; eventsReceived: number; fbtraceId: string; apiVersion: string };
        };
        assert.equal(testJson.testResult.success, true);
        assert.equal(testJson.testResult.eventsReceived, 1);
        assert.equal(testJson.testResult.apiVersion, "v25.0");
        assert.equal(graphCalls.length, 1);
        assert.equal(graphCalls[0].headers.authorization, `Bearer ${TEST_CAPI_TOKEN}`);
        assert.equal(graphCalls[0].url.includes("access_token"), false);
        assert.equal(graphCalls[0].url.includes("v19.0"), false);

        // Delete & restore token
        const delRes = await adminSettingsPOST(
          makeAdminRequest("/api/admin-settings/", {
            method: "POST",
            token: adminToken,
            body: { action: "delete", integration: "metaPixel", field: "capiToken" },
          }),
        );
        assert.equal(delRes.status, 200);
        assert.equal((await getServerMetaConfig()).hasCapiToken, false);

        // Re-save encrypted token for subsequent lifecycle tests
        const envelope = encryptMetaToken(TEST_CAPI_TOKEN);
        await pg.query(
          `UPDATE public.site_settings SET meta_capi_token_encrypted = $1, meta_pixel_id = $2 WHERE id = 1`,
          [envelope, TEST_PIXEL_ID],
        );
      },
    );

    // ── 4. Storefront Checkout Enqueues Lead + PII-Free Confirmation URL ──
    let storefrontOrderNumber = "";
    await runTest(
      "04. Storefront submitCodOrderAction persists telemetry, returns PII-free URL, and enqueues USD Lead",
      async () => {
        graphCalls.length = 0;
        const { submitCodOrderAction } = await import("../../src/app/actions/checkout");
        const res = await submitCodOrderAction({
          customerName: "Yacine Mansouri",
          customerPhone: "0550123456",
          wilayaCode: 16,
          wilayaName: "Alger",
          communeName: "Hydra",
          deliveryAddress: "12 Rue Didouche",
          deliveryType: "DOMICILE",
          packId: "PACK1",
          productName: "باك كومبريسار و المفاتيح 4 في 1",
          productPrice: 4950,
          shippingFee: 500,
          totalPayable: 5450,
          idempotencyKey: `meta-lead-test-${Date.now()}`,
          fbclid: "IwAR_checkout_fbclid_01",
          fbp: "fb.1.1700000001234.555666777",
          sourceUrl: "https://orva-store.com/pack1/?phone=0550123456&utm_campaign=pack1_ads",
          attributionSource: "facebook_ads",
        });

        assert.equal(res.success, true, `submitCodOrderAction failed: ${res.error}`);
        assert.ok(res.orderNumber);
        assert.ok(res.redirectUrl);
        storefrontOrderNumber = res.orderNumber;

        // Verify PII-free redirect URL
        const redirectParsed = new URL(res.redirectUrl, "https://orva-store.com");
        assert.equal(redirectParsed.pathname, "/checkout/confirmation");
        assert.equal(redirectParsed.searchParams.get("orderNumber"), storefrontOrderNumber);
        assert.equal(redirectParsed.searchParams.get("subtotal"), "4950");
        assert.equal(redirectParsed.searchParams.get("total"), "5450");
        for (const piiKey of ["name", "phone", "wilaya", "commune"]) {
          assert.equal(redirectParsed.searchParams.has(piiKey), false, `redirectUrl must omit PII param ${piiKey}`);
        }

        // Verify persisted telemetry on orders
        const orderRow = (
          await pg.query<{ fbp: string; event_source_url: string; subtotal: string }>(
            "SELECT fbp, event_source_url, subtotal FROM public.orders WHERE order_id = $1",
            [storefrontOrderNumber],
          )
        ).rows[0];
        assert.equal(orderRow.fbp, "fb.1.1700000001234.555666777");
        assert.equal(orderRow.event_source_url, "https://orva-store.com/pack1/");
        assert.equal(Number(orderRow.subtotal), 4950);

        // Verify Lead row in meta_conversion_events
        const outboxRows = (
          await pg.query<{
            event_name: string;
            event_id: string;
            status: string;
            custom_data: { currency: string; value: number };
            user_data: Record<string, unknown>;
          }>(
            "SELECT event_name, event_id, status, custom_data, user_data FROM public.meta_conversion_events WHERE order_id = $1",
            [storefrontOrderNumber],
          )
        ).rows;
        assert.equal(outboxRows.length, 1);
        assert.equal(outboxRows[0].event_name, "Lead");
        assert.equal(outboxRows[0].event_id, `lead:${storefrontOrderNumber}`);
        assert.equal(outboxRows[0].status, "SENT");
        assert.equal(outboxRows[0].custom_data.currency, "USD");
        assert.equal(outboxRows[0].custom_data.value, 20.2);
        assert.equal(JSON.stringify(outboxRows[0].user_data).includes("0550123456"), false);
        assert.equal(JSON.stringify(outboxRows[0].user_data).includes("Yacine"), false);

        // Verify Graph API call used v25.0 + Bearer header (no access_token in URL)
        assert.equal(graphCalls.length, 1);
        assert.equal(graphCalls[0].url, `https://graph.facebook.com/v25.0/${TEST_PIXEL_ID}/events`);
        assert.equal(graphCalls[0].headers.authorization, `Bearer ${TEST_CAPI_TOKEN}`);
      },
    );

    // ── 5. Purchase ONLY on pending -> CONFIRMED/PUSHED + Double-Confirm Idempotency + Reroute Exclusion ──
    await runTest(
      "05. Purchase fires ONLY on pending->CONFIRMED/PUSHED, deduplicates replays, and reroute skips Lead",
      async () => {
        graphCalls.length = 0;
        const adminToken = generateSessionToken("sid_meta_capi_delivery_02");

        // Non-confirm transitions (pending -> cancelled via route & pending -> PREPARING) must NOT fire Purchase
        const cancelRes = await deliveryPOST(
          makeAdminRequest("/api/delivery/?action=update_status", {
            method: "POST",
            token: adminToken,
            body: { action: "update_status", orderId: storefrontOrderNumber, status: "cancelled" },
          }),
        );
        assert.equal(cancelRes.status, 200);
        const prepSkip = await onOrderStatusChangedMetaCapi({
          orderId: storefrontOrderNumber,
          previousStatus: "pending",
          nextStatus: "PREPARING",
        });
        assert.equal(prepSkip.enqueued, false);
        assert.equal(prepSkip.skipped, true);
        const prepCount = (
          await pg.query<{ cnt: string }>(
            "SELECT count(*) AS cnt FROM public.meta_conversion_events WHERE event_name = 'Purchase' AND order_id = $1",
            [storefrontOrderNumber],
          )
        ).rows[0].cnt;
        assert.equal(Number(prepCount), 0);

        // Reset to pending then confirm via delivery route -> triggers Purchase
        await pg.query("UPDATE public.orders SET status = 'pending' WHERE order_id = $1", [storefrontOrderNumber]);
        const confRes = await deliveryPOST(
          makeAdminRequest("/api/delivery/?action=update_status", {
            method: "POST",
            token: adminToken,
            body: { action: "update_status", orderId: storefrontOrderNumber, status: "CONFIRMED" },
          }),
        );
        assert.equal(confRes.status, 200);

        const purchaseRows = (
          await pg.query<{
            event_id: string;
            status: string;
            custom_data: { currency: string; value: number };
          }>(
            "SELECT event_id, status, custom_data FROM public.meta_conversion_events WHERE event_name = 'Purchase' AND order_id = $1",
            [storefrontOrderNumber],
          )
        ).rows;
        assert.equal(purchaseRows.length, 1);
        assert.equal(purchaseRows[0].event_id, `purchase:${storefrontOrderNumber}`);
        assert.equal(purchaseRows[0].status, "SENT");
        assert.equal(purchaseRows[0].custom_data.currency, "USD");
        assert.equal(purchaseRows[0].custom_data.value, 20.2);

        // Double-confirm / webhook replay / CONFIRMED -> PUSHED must remain idempotent
        const replaySkip = await onOrderStatusChangedMetaCapi({
          orderId: storefrontOrderNumber,
          previousStatus: "CONFIRMED",
          nextStatus: "PUSHED",
        });
        assert.equal(replaySkip.enqueued, false);
        assert.equal(replaySkip.skipped, true);

        const dupAttempt = await onOrderStatusChangedMetaCapi({
          orderId: storefrontOrderNumber,
          previousStatus: "pending",
          nextStatus: "CONFIRMED",
        });
        assert.equal(dupAttempt.duplicate, true);

        // pending -> PUSHED on a fresh order enqueues Purchase
        const pushedOrder = "PACK2-PUSHED-01";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status)
         VALUES ($1, $1, 'Nabil Cherif', 'Nabil Cherif', '0661234567', '0661234567', 16, 'Alger', 'Kouba', 'PACK2', 'Pack 2', 12950, 500, 13450, 13450, 'pending')`,
          [pushedOrder],
        );
        const pushRes = await onOrderStatusChangedMetaCapi({
          orderId: pushedOrder,
          previousStatus: "pending",
          nextStatus: "PUSHED",
        });
        assert.equal(pushRes.enqueued, true);
        assert.equal(pushRes.eventId, `purchase:${pushedOrder}`);
        assert.equal(pushRes.status, "SENT");

        // Reroute child order must NOT enqueue Lead
        const leadCountBefore = Number(
          (
            await pg.query<{ cnt: string }>(
              "SELECT count(*) AS cnt FROM public.meta_conversion_events WHERE event_name = 'Lead'",
            )
          ).rows[0].cnt,
        );
        await pg.query("UPDATE public.orders SET status = 'RETURNED' WHERE order_id = $1", [pushedOrder]);
        const rerouteRes = await rerouteOrderAction({
          orderId: pushedOrder,
          newCustomerName: "Amine Reroute",
          newCustomerPhone: "0770998877",
          newWilayaCode: 16,
          newWilayaName: "Alger",
          newCommuneName: "Hydra",
          newDeliveryType: "DOMICILE",
          newDeliveryAddress: "Rue 2",
          reason: "Customer redirect",
          operator: "Admin",
          shippedOverrideConfirmed: true,
        });
        assert.equal(rerouteRes.success, true);
        const leadCountAfter = Number(
          (
            await pg.query<{ cnt: string }>(
              "SELECT count(*) AS cnt FROM public.meta_conversion_events WHERE event_name = 'Lead'",
            )
          ).rows[0].cnt,
        );
        assert.equal(leadCountAfter, leadCountBefore, "Reroute child order must NEVER fire Lead");
      },
    );

    // ── 6. Outbox 3-Outcome Handling, >7d Expiry, Merged Cron Flush & Admin Inspector API ──
    await runTest(
      "06. Outbox handles 500->retry->SENT, 400 PERMANENT_FAILED, timeout, >7d expiry, cron & meta-capi API",
      async () => {
        const adminToken = generateSessionToken("sid_meta_capi_inspector_03");

        // 6a. HTTP 500 -> RETRY_SCHEDULED, then Cron flush -> SENT
        mockGraphStatus = 500;
        mockGraphBody = { error: { message: "Temporary Graph outage", fbtrace_id: "fb_err_500" } };
        const retryLead = await onOrderCreatedMetaCapi({
          orderNumber: "ORV-OUTBOX-500",
          customerName: "Salim Kaci",
          customerPhone: "0551998877",
          wilayaName: "Alger",
          communeName: "Hydra",
          packId: "PACK1",
          productName: "Pack 1",
          subtotal: 4950,
        });
        assert.equal(retryLead.status, "RETRY_SCHEDULED");

        // Make row immediately due and flush via merged cron endpoint
        await pg.query(
          "UPDATE public.meta_conversion_events SET next_attempt_at = now() - interval '1 minute' WHERE event_id = 'lead:ORV-OUTBOX-500'",
        );
        mockGraphStatus = 200;
        mockGraphBody = { events_received: 1, fbtrace_id: "fb_cron_recovered" };
        const querySecretRejected = await cronReconcileGET(
          new NextRequest(`https://orva-store.com/api/cron/reconcile-couriers/?secret=${TEST_CRON_SECRET}`),
        );
        assert.equal(querySecretRejected.status, 401);

        const cronRes = await cronReconcileGET(
          new NextRequest("https://orva-store.com/api/cron/reconcile-couriers/", {
            headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
          }),
        );
        assert.equal(cronRes.status, 200);
        const cronJson = (await cronRes.json()) as {
          success: boolean;
          metaCapiFlush: { claimed: number; sent: number };
        };
        assert.equal(cronJson.success, true);
        assert.ok(cronJson.metaCapiFlush.sent >= 1);

        const recoveredRow = (
          await pg.query<{ status: string; attempt_count: number; meta_fbtrace_id: string }>(
            "SELECT status, attempt_count, meta_fbtrace_id FROM public.meta_conversion_events WHERE event_id = 'lead:ORV-OUTBOX-500'",
          )
        ).rows[0];
        assert.equal(recoveredRow.status, "SENT");
        assert.equal(recoveredRow.attempt_count, 2);
        assert.equal(recoveredRow.meta_fbtrace_id, "fb_cron_recovered");

        // 6b. HTTP 400 -> PERMANENT_FAILED
        mockGraphStatus = 400;
        mockGraphBody = { error: { message: "Invalid parameter", fbtrace_id: "fb_400_perm" } };
        const permFail = await onOrderCreatedMetaCapi({
          orderNumber: "ORV-OUTBOX-400",
          customerName: "Bad Payload",
          customerPhone: "0552001122",
          subtotal: 4950,
        });
        assert.equal(permFail.status, "PERMANENT_FAILED");

        // 6c. Network timeout / exception -> RETRY_SCHEDULED, then admin POST /api/integrations/meta-capi retry -> SENT
        mockGraphReject = new Error("ETIMEDOUT connecting to graph.facebook.com");
        const timeoutRes = await onOrderCreatedMetaCapi({
          orderNumber: "ORV-OUTBOX-TIMEOUT",
          customerName: "Timeout Buyer",
          customerPhone: "0553001122",
          subtotal: 4950,
        });
        assert.equal(timeoutRes.status, "RETRY_SCHEDULED");
        assert.ok(timeoutRes.outboxId);
        mockGraphReject = null;

        // Unauthenticated GET /api/integrations/meta-capi -> 401
        const unauthInspector = await metaCapiGET(makeAdminRequest("/api/integrations/meta-capi/"));
        assert.equal(unauthInspector.status, 401);

        // Authenticated GET /api/integrations/meta-capi -> 200 without raw secrets or phone PII
        const inspectorRes = await metaCapiGET(makeAdminRequest("/api/integrations/meta-capi/", { token: adminToken }));
        assert.equal(inspectorRes.status, 200);
        const inspectorRaw = await inspectorRes.text();
        assert.equal(inspectorRaw.includes(TEST_CAPI_TOKEN), false);
        assert.equal(inspectorRaw.includes("0553001122"), false);

        // Admin manual retry recovers timeout row to SENT
        mockGraphStatus = 200;
        mockGraphBody = { events_received: 1, fbtrace_id: "fb_manual_retry_ok" };
        const retryApiRes = await metaCapiPOST(
          makeAdminRequest("/api/integrations/meta-capi/", {
            method: "POST",
            token: adminToken,
            body: { action: "retry", id: timeoutRes.outboxId },
          }),
        );
        assert.equal(retryApiRes.status, 200);
        const retryApiJson = (await retryApiRes.json()) as { success: boolean; event: { status: string } };
        assert.equal(retryApiJson.success, true);
        assert.equal(retryApiJson.event.status, "SENT");

        // 6d. Event older than 7 days (> 6.8d) expires as PERMANENT_FAILED without calling Meta
        const eightDaysAgoSec = Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60;
        await pg.query(
          `INSERT INTO public.meta_conversion_events (event_name, event_id, pixel_id, event_time, status, next_attempt_at)
         VALUES ('Lead', 'lead:ORV-EXPIRED-8D', $1, $2, 'PENDING', now() - interval '1 minute')`,
          [TEST_PIXEL_ID, eightDaysAgoSec],
        );
        const callsBeforeExpire = graphCalls.length;
        const expireFlush = await claimAndFlushMetaCapiOutbox({ limit: 10 });
        assert.equal(expireFlush.permanentFailed, 1);
        assert.equal(graphCalls.length, callsBeforeExpire, "Expired >7d event must not call Graph API");
        const expiredRow = (
          await pg.query<{ status: string }>(
            "SELECT status FROM public.meta_conversion_events WHERE event_id = 'lead:ORV-EXPIRED-8D'",
          )
        ).rows[0];
        assert.equal(expiredRow.status, "PERMANENT_FAILED");
      },
    );

    // ── 7. TikTok Lead Generation Strict Isolation (0 Meta CAPI Events) ──
    await runTest("07. TikTok Lead Gen import & order confirmation trigger ZERO Meta CAPI events", async () => {
      const prodUuid = (await pg.query<{ id: string }>("SELECT id FROM public.products WHERE slug = 'pack1' LIMIT 1"))
        .rows[0].id;

      await pg.query(
        `INSERT INTO public.tiktok_connections (store_id, app_id, access_token_encrypted, status)
         VALUES ('orvastore', 'tt_app_meta_isolation', 'v1:a:b:c', 'connected')
         ON CONFLICT (store_id) DO NOTHING`,
      );
      const connId = (
        await pg.query<{ id: string }>("SELECT id FROM public.tiktok_connections WHERE store_id = 'orvastore'")
      ).rows[0].id;
      await pg.query(
        `INSERT INTO public.tiktok_ad_accounts (store_id, connection_id, advertiser_id, advertiser_name, is_selected)
         VALUES ('orvastore', $1, 'adv_meta_iso', 'Meta Isolation Adv', true)
         ON CONFLICT (advertiser_id) DO NOTHING`,
        [connId],
      );
      await pg.query(
        `INSERT INTO public.tiktok_forms (store_id, advertiser_id, form_id, form_name, status, sync_enabled)
         VALUES ('orvastore', 'adv_meta_iso', 'form_meta_iso', 'TikTok Isolation Form', 'ACTIVE', true)
         ON CONFLICT (form_id) DO NOTHING`,
      );
      await pg.query(
        `INSERT INTO public.tiktok_form_product_mappings (store_id, form_id, product_id, pack_id, product_name, product_price, default_wilaya_code, default_delivery_type, auto_create_order)
         VALUES ('orvastore', 'form_meta_iso', $1, 'PACK1', 'ORVA Pack 1', 4950, 16, 'DOMICILE', true)
         ON CONFLICT (form_id) DO NOTHING`,
        [prodUuid],
      );

      const metaRowsBefore = Number(
        (await pg.query<{ cnt: string }>("SELECT count(*) AS cnt FROM public.meta_conversion_events")).rows[0].cnt,
      );
      const graphCallsBefore = graphCalls.length;

      const ttResult = await processNormalizedTikTokLead({
        storeId: "orvastore",
        lead: {
          externalLeadId: "tt_lead_meta_isolation_01",
          formId: "form_meta_iso",
          advertiserId: "adv_meta_iso",
          fields: {
            full_name: "Farid TikTok",
            phone_number: "0559887766",
            wilaya: "16",
            commune: "Hydra",
          },
        },
      });
      assert.equal(ttResult.syncStatus, "order_created");
      assert.ok(ttResult.orderId);

      // Confirming a TikTok Lead Gen order must ALSO skip Meta CAPI Purchase
      const ttConfirm = await onOrderStatusChangedMetaCapi({
        orderId: ttResult.orderId,
        previousStatus: "pending",
        nextStatus: "CONFIRMED",
      });
      assert.equal(ttConfirm.enqueued, false);
      assert.equal(ttConfirm.skipped, true);
      assert.equal(ttConfirm.reason, "tiktok_lead_gen_excluded");

      // Direct call with tiktok_lead_gen importSource must skip Lead too
      const ttDirect = await onOrderCreatedMetaCapi({
        orderNumber: ttResult.orderId,
        customerName: "Farid TikTok",
        customerPhone: "0559887766",
        subtotal: 4950,
        importSource: "tiktok_lead_gen",
      });
      assert.equal(ttDirect.enqueued, false);
      assert.equal(ttDirect.reason, "tiktok_lead_gen_excluded");

      const metaRowsAfter = Number(
        (await pg.query<{ cnt: string }>("SELECT count(*) AS cnt FROM public.meta_conversion_events")).rows[0].cnt,
      );
      assert.equal(metaRowsAfter, metaRowsBefore, "TikTok Lead Gen must create ZERO Meta CAPI outbox events");
      assert.equal(graphCalls.length, graphCallsBefore, "TikTok Lead Gen must make ZERO Meta Graph API requests");
    });

    // ── 8. Token Decryption Failures, Observability & Inspector Diagnostics ──
    await runTest(
      "08. Token decryption failures are logged safely, distinguished from missing config, and surfaced in Inspector API",
      async () => {
        const savedNodeEnv = process.env.NODE_ENV;
        const savedMetaKey = process.env.META_TOKEN_ENCRYPTION_KEY;
        const adminToken = generateSessionToken("sid_meta_capi_decrypt_diag_08");

        const capturedErrors: string[] = [];
        const origConsoleError = console.error;
        console.error = (...args: unknown[]) => {
          capturedErrors.push(args.map((a) => String(a)).join(" "));
        };

        try {
          (process.env as Record<string, string | undefined>).NODE_ENV = "production";

          // 8a. Missing encryption key in production
          delete process.env.META_TOKEN_ENCRYPTION_KEY;
          delete process.env.TIKTOK_TOKEN_ENCRYPTION_KEY;
          const missingCfg = await getServerMetaConfig();
          assert.equal(missingCfg.hasEncryptedTokenInDb, true);
          assert.equal(missingCfg.hasCapiToken, false);
          assert.equal(missingCfg.encryptionKeyConfigured, false);
          assert.equal(missingCfg.encryptionKeyStatus, "missing");
          assert.equal(missingCfg.tokenDecryptionStatus, "missing_encryption_key");
          assert.ok(missingCfg.tokenDecryptionError);
          assert.equal(capturedErrors.some((line) => line.includes("meta_capi_token_decrypt_failed")), true);
          assert.equal(capturedErrors.join("\n").includes(TEST_CAPI_TOKEN), false, "Logs must never leak token");

          const deferredLead = await onOrderCreatedMetaCapi({
            orderNumber: "ORV-DECRYPT-MISSING-KEY",
            customerName: "Salim Key",
            customerPhone: "0550998811",
            subtotal: 4950,
          });
          assert.equal(deferredLead.enqueued, true);
          assert.equal(deferredLead.status, "PENDING");
          assert.equal(deferredLead.reason, "missing_encryption_key");
          assert.ok(deferredLead.error);

          const flushSkipped = await claimAndFlushMetaCapiOutbox({ limit: 5 });
          assert.equal(flushSkipped.skippedReason, "missing_encryption_key");

          // 8b. Invalid encryption key format / entropy
          process.env.META_TOKEN_ENCRYPTION_KEY = "not-a-valid-hex-key";
          const invalidCfg = await getServerMetaConfig();
          assert.equal(invalidCfg.encryptionKeyConfigured, false);
          assert.equal(invalidCfg.encryptionKeyStatus, "invalid");
          assert.equal(invalidCfg.tokenDecryptionStatus, "invalid_encryption_key");

          // 8c. High-entropy valid 32-byte key that does not match the stored envelope -> decrypt_failed + Inspector exposure
          process.env.META_TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
          const wrongCfg = await getServerMetaConfig();
          assert.equal(wrongCfg.encryptionKeyConfigured, true);
          assert.equal(wrongCfg.encryptionKeyStatus, "env");
          assert.equal(wrongCfg.tokenDecryptionStatus, "decrypt_failed");

          const inspectorRes = await metaCapiGET(makeAdminRequest("/api/integrations/meta-capi/", { token: adminToken }));
          assert.equal(inspectorRes.status, 200);
          const inspectorJson = (await inspectorRes.json()) as {
            configSummary: {
              tokenSource: string;
              tokenDecryptionHealth: string;
              tokenDecryptionError: string | null;
              encryptionKeyConfigured: boolean;
              hasTestEventCode: boolean;
              testEventCode: string;
            };
            outboxHealth: { available: boolean; byStatus: Record<string, number> };
            cronHealth: { cronSecretConfigured: boolean; endpoint: string };
          };
          assert.equal(inspectorJson.configSummary.tokenDecryptionHealth, "decrypt_failed");
          assert.ok(inspectorJson.configSummary.tokenDecryptionError);
          assert.equal(inspectorJson.configSummary.hasTestEventCode, true);
          assert.equal(inspectorJson.configSummary.testEventCode, "TEST_EV_42");
          assert.equal(inspectorJson.outboxHealth.available, true);
          assert.ok((inspectorJson.outboxHealth.byStatus.SENT ?? 0) >= 1);
          assert.equal(inspectorJson.cronHealth.cronSecretConfigured, true);
        } finally {
          console.error = origConsoleError;
          (process.env as Record<string, string | undefined>).NODE_ENV = savedNodeEnv;
          process.env.META_TOKEN_ENCRYPTION_KEY = savedMetaKey;
        }
      },
    );

    // ── 9. Confirmation Desk Lifecycle Transitions & Duplicate Purchase Prevention ──
    await runTest(
      "09. Confirmation Desk CONFIRMED, SHIPPED, DELIVERED & reconciliation trigger CAPI cleanly without duplicates",
      async () => {
        __testResetConfirmationTeamMemory();
        mockGraphStatus = 200;
        mockGraphBody = { events_received: 1, fbtrace_id: "fb_confirm_desk_ok" };
        graphCalls.length = 0;

        await pg.exec(`
          ALTER TABLE public.orders
            ADD COLUMN IF NOT EXISTS courier_id TEXT,
            ADD COLUMN IF NOT EXISTS courier_name TEXT,
            ADD COLUMN IF NOT EXISTS courier_status TEXT,
            ADD COLUMN IF NOT EXISTS courier_status_ar TEXT,
            ADD COLUMN IF NOT EXISTS courier_last_synced_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS tracking_code TEXT;
        `);

        const member = await createConfirmationMember({
          name: "Nadia Confirm",
          username: "nadia_capi_test",
          password: "StaffPassword#2026",
        });

        // 9a. recordConfirmationOutcome("confirmed") -> CONFIRMED triggers Purchase; subsequent pushStaffOrderToCourier -> SHIPPED must NOT duplicate
        const ordConf = "ORV-DESK-CONF-01";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status)
           VALUES ($1, $1, 'Mourad Hakim', 'Mourad Hakim', '0551445566', '0551445566', 16, 'Alger', 'Bab Ezzouar', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'PENDING')`,
          [ordConf],
        );

        await recordConfirmationOutcome({
          orderId: ordConf,
          memberId: member.id,
          outcome: "confirmed",
          at: new Date().toISOString(),
        });

        const confPurchaseRows = (
          await pg.query<{ event_id: string; status: string }>(
            "SELECT event_id, status FROM public.meta_conversion_events WHERE event_name = 'Purchase' AND order_id = $1",
            [ordConf],
          )
        ).rows;
        assert.equal(confPurchaseRows.length, 1);
        assert.equal(confPurchaseRows[0].event_id, `purchase:${ordConf}`);
        assert.equal(confPurchaseRows[0].status, "SENT");
        const callsAfterConfirm = graphCalls.length;

        // Now push same confirmed order to mock courier -> transitions CONFIRMED -> SHIPPED, must NOT duplicate Purchase
        await pushStaffOrderToCourier({
          memberId: member.id,
          operatorLabel: "Staff:nadia_capi_test",
          orderId: ordConf,
          courierId: "mock",
        });
        assert.equal(
          graphCalls.length,
          callsAfterConfirm,
          "pushStaffOrderToCourier after CONFIRMED must not dispatch duplicate Purchase",
        );

        // 9b. Direct PENDING -> pushStaffOrderToCourier (SHIPPED) triggers Purchase; syncStaffOrderTracking (DELIVERED) triggers OrderDelivered without duplicating Purchase
        const ordShip = "ORV-DESK-DIRECT-02";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status)
           VALUES ($1, $1, 'Riad Belkacem', 'Riad Belkacem', '0662334455', '0662334455', 16, 'Alger', 'Kouba', 'PACK2', 'Pack 2', 12950, 500, 13450, 13450, 'PENDING')`,
          [ordShip],
        );

        await pushStaffOrderToCourier({
          memberId: member.id,
          operatorLabel: "Staff:nadia_capi_test",
          orderId: ordShip,
          courierId: "mock",
        });
        const directShipPurchase = (
          await pg.query<{ event_id: string; status: string }>(
            "SELECT event_id, status FROM public.meta_conversion_events WHERE event_name = 'Purchase' AND order_id = $1",
            [ordShip],
          )
        ).rows;
        assert.equal(directShipPurchase.length, 1);
        assert.equal(directShipPurchase[0].status, "SENT");

        // Switch courier on row to redex so syncStaffOrderTracking queries mocked EcoTrack tracking -> 'livree' -> DELIVERED
        process.env.REDEX_API_TOKEN = "mock-redex-token-for-test";
        await pg.query("UPDATE public.orders SET courier_id = 'redex' WHERE order_id = $1", [ordShip]);
        await syncStaffOrderTracking({
          memberId: member.id,
          orderId: ordShip,
        });

        const delivEvents = (
          await pg.query<{ event_name: string; event_id: string; status: string }>(
            "SELECT event_name, event_id, status FROM public.meta_conversion_events WHERE order_id = $1 ORDER BY event_name",
            [ordShip],
          )
        ).rows;
        assert.equal(delivEvents.filter((e) => e.event_name === "Purchase").length, 1, "No duplicate Purchase");
        assert.equal(delivEvents.filter((e) => e.event_name === "OrderDelivered").length, 1);
        assert.equal(delivEvents.find((e) => e.event_name === "OrderDelivered")?.status, "SENT");

        // 9c. Confirm Desk Reconciliation API manual_override_status -> CONFIRMED triggers Purchase while stripping ad fields from response
        const ordRecon = "ORV-DESK-RECON-03";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, fbclid, status)
           VALUES ($1, $1, 'Walid Ziane', 'Walid Ziane', '0770112233', '0770112233', 16, 'Alger', 'Hydra', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'IwAR_staff_hidden_click', 'PENDING')`,
          [ordRecon],
        );

        const staffCookie = signStaffSession(member.id);
        const reconReq = new NextRequest("https://orva-store.com/api/confirm-desk/reconciliation/actions/", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "orva-store.com",
            origin: "https://orva-store.com",
            cookie: `${STAFF_COOKIE}=${staffCookie}`,
          },
          body: JSON.stringify({
            action: "manual_override_status",
            manualStatus: "CONFIRMED",
            items: [{ storeOrderId: ordRecon, storeOrderStatus: "pending" }],
          }),
        });
        const reconRes = await confirmDeskReconActionsPOST(reconReq);
        assert.equal(reconRes.status, 200);
        const reconText = await reconRes.text();
        assert.equal(reconText.includes("IwAR_staff_hidden_click"), false, "Staff response must never leak ad click ID");

        const reconPurchase = (
          await pg.query<{ status: string }>(
            "SELECT status FROM public.meta_conversion_events WHERE event_name = 'Purchase' AND order_id = $1",
            [ordRecon],
          )
        ).rows;
        assert.equal(reconPurchase.length, 1);
        assert.equal(reconPurchase[0].status, "SENT");

        // 9d. recordConfirmationOutcome("rejected") -> CANCELLED triggers lifecycle safely with ZERO Purchase / OrderDelivered events
        const ordCancel = "ORV-DESK-CANCEL-04";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status)
           VALUES ($1, $1, 'Nabil Reject', 'Nabil Reject', '0559112233', '0559112233', 16, 'Alger', 'Hydra', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'PENDING')`,
          [ordCancel],
        );
        const callsBeforeCancel = graphCalls.length;
        await recordConfirmationOutcome({
          orderId: ordCancel,
          memberId: member.id,
          outcome: "rejected",
          at: new Date().toISOString(),
        });
        assert.equal(graphCalls.length, callsBeforeCancel, "CANCELLED must not call Meta Graph API");
        const cancelEvents = (
          await pg.query<{ cnt: string }>(
            "SELECT count(*) AS cnt FROM public.meta_conversion_events WHERE order_id = $1",
            [ordCancel],
          )
        ).rows[0].cnt;
        assert.equal(Number(cancelEvents), 0, "CANCELLED must emit ZERO Purchase or OrderDelivered events");
      },
    );

    // ── 10. Purchase & OrderDelivered Actual Occurrence Timestamps & Stale Rejection ──
    await runTest(
      "10. Purchase/OrderDelivered preserve actual occurrence timestamps and mark out-of-window events stale without fabricating now",
      async () => {
        const fixedNowSec = Math.floor(Date.now() / 1000);

        const tenDaysAgoSec = fixedNowSec - 10 * 24 * 60 * 60;
        const tenDaysAgo = new Date(tenDaysAgoSec * 1000).toISOString();
        const delayedRes = resolvePurchaseEventTimeSeconds(tenDaysAgo, fixedNowSec);
        assert.equal(delayedRes.stale, true, "Event >6.8d old must be flagged stale");
        assert.equal(delayedRes.adjusted, false, "Old timestamp must NOT be replaced with now");
        assert.equal(delayedRes.reason, "stale_outside_meta_window");
        assert.equal(delayedRes.eventTime, tenDaysAgoSec, "Original historical timestamp must be preserved verbatim");

        const invalidRes = resolvePurchaseEventTimeSeconds("not-a-valid-date", fixedNowSec);
        assert.equal(invalidRes.stale, true);
        assert.equal(invalidRes.reason, "invalid_event_time");

        const futureRes = resolvePurchaseEventTimeSeconds((fixedNowSec + 3600) * 1000, fixedNowSec);
        assert.equal(futureRes.stale, false);
        assert.equal(futureRes.adjusted, true);
        assert.equal(futureRes.reason, "clamped_future_timestamp");
        assert.equal(futureRes.eventTime, fixedNowSec);

        const recentRes = resolvePurchaseEventTimeSeconds((fixedNowSec - 3600) * 1000, fixedNowSec);
        assert.equal(recentRes.stale, false);
        assert.equal(recentRes.adjusted, false);
        assert.equal(recentRes.eventTime, fixedNowSec - 3600);

        // End-to-end: 10-day-old pending order confirmed TODAY -> confirmation occurred today -> SENT with today's confirmation timestamp
        mockGraphStatus = 200;
        mockGraphBody = { events_received: 1, fbtrace_id: "fb_delayed_confirm_today_ok" };
        graphCalls.length = 0;

        const delayedOrderId = "ORV-DELAYED-10D";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, created_at)
           VALUES ($1, $1, 'Hichem Late', 'Hichem Late', '0554112233', '0554112233', 16, 'Alger', 'Cheraga', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'pending', now() - interval '10 days')`,
          [delayedOrderId],
        );

        const delayedConfirm = await onOrderStatusChangedMetaCapi({
          orderId: delayedOrderId,
          previousStatus: "pending",
          nextStatus: "CONFIRMED",
        });
        assert.equal(delayedConfirm.enqueued, true);
        assert.equal(delayedConfirm.status, "SENT");
        assert.equal(graphCalls.length, 1);

        const sentPayloadEvent = ((graphCalls[0].body.data as Array<Record<string, unknown>>) ?? [])[0];
        const sentEventTime = Number(sentPayloadEvent?.event_time ?? 0);
        const nowCheckSec = Math.floor(Date.now() / 1000);
        assert.ok(
          sentEventTime >= nowCheckSec - 30 && sentEventTime <= nowCheckSec + 5,
          `Live confirmation Purchase event_time (${sentEventTime}) must reflect today's confirmation, not createdAt`,
        );

        // 12-day-old order delivered TODAY -> delivery & Purchase backfill reflect today's conversion timestamp (SENT)
        const delayedDelivId = "ORV-DELAYED-DELIV-12D";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, created_at)
           VALUES ($1, $1, 'Kamel Twelve', 'Kamel Twelve', '0667889900', '0667889900', 16, 'Alger', 'Draria', 'PACK2', 'Pack 2', 12950, 500, 13450, 13450, 'SHIPPED', now() - interval '12 days')`,
          [delayedDelivId],
        );

        const delivRes = await onOrderDeliveredMetaCapi({ orderId: delayedDelivId });
        assert.equal(delivRes.status, "SENT");
        const delivBackfillRows = (
          await pg.query<{ event_name: string; status: string; event_time: string }>(
            "SELECT event_name, status, event_time FROM public.meta_conversion_events WHERE order_id = $1 ORDER BY event_name",
            [delayedDelivId],
          )
        ).rows;
        assert.equal(delivBackfillRows.length, 2);
        for (const r of delivBackfillRows) {
          assert.equal(r.status, "SENT");
          assert.ok(Number(r.event_time) >= nowCheckSec - 30);
        }
      },
    );

    // ── 11. Checkout Dispatch Error/Skip Observability & Zero False Purchase ──
    await runTest(
      "11. Checkout logs skipped/retry/permanent-failed CAPI outcomes clearly and never fires false Purchase",
      async () => {
        const { submitCodOrderAction } = await import("../../src/app/actions/checkout");
        const warnLogs: string[] = [];
        const errLogs: string[] = [];
        const origWarn = console.warn;
        const origErr = console.error;
        console.warn = (...args: unknown[]) => warnLogs.push(args.map((a) => String(a)).join(" "));
        console.error = (...args: unknown[]) => errLogs.push(args.map((a) => String(a)).join(" "));

        try {
          // 11a. HTTP 400 permanent failure during checkout Lead dispatch
          mockGraphStatus = 400;
          mockGraphBody = { error: { message: "Invalid access token format", fbtrace_id: "fb_chk_400" } };
          const chk400 = await submitCodOrderAction({
            customerName: "Amir Checkout Fail",
            customerPhone: "0556123456",
            wilayaCode: 16,
            wilayaName: "Alger",
            communeName: "Hydra",
            deliveryAddress: "Rue 1",
            deliveryType: "DOMICILE",
            packId: "PACK1",
            productName: "Pack 1",
            productPrice: 4950,
            shippingFee: 500,
            totalPayable: 5450,
            idempotencyKey: `chk-perm-fail-${Date.now()}`,
          });
          assert.equal(chk400.success, true);
          assert.equal(
            errLogs.some((l) => l.includes("[Meta CAPI Checkout Lead Permanent Failure]") && l.includes(chk400.orderNumber!)),
            true,
          );

          // Ensure ZERO Purchase events were created by checkout
          const falsePurchases = (
            await pg.query<{ cnt: string }>(
              "SELECT count(*) AS cnt FROM public.meta_conversion_events WHERE event_name = 'Purchase' AND order_id = $1",
              [chk400.orderNumber],
            )
          ).rows[0].cnt;
          assert.equal(Number(falsePurchases), 0, "Checkout submit must NEVER fire Purchase");

          // 11b. HTTP 500 retry-scheduled outcome during checkout Lead dispatch
          mockGraphStatus = 500;
          mockGraphBody = { error: { message: "Graph temporary 500", fbtrace_id: "fb_chk_500" } };
          const chk500 = await submitCodOrderAction({
            customerName: "Bilal Checkout Retry",
            customerPhone: "0668123456",
            wilayaCode: 16,
            wilayaName: "Alger",
            communeName: "Hydra",
            deliveryAddress: "Rue 2",
            deliveryType: "DOMICILE",
            packId: "PACK1",
            productName: "Pack 1",
            productPrice: 4950,
            shippingFee: 500,
            totalPayable: 5450,
            idempotencyKey: `chk-retry-${Date.now()}`,
          });
          assert.equal(chk500.success, true);
          assert.equal(
            warnLogs.some((l) => l.includes("[Meta CAPI Checkout Lead Deferred/Retry]") && l.includes(chk500.orderNumber!)),
            true,
          );
        } finally {
          console.warn = origWarn;
          console.error = origErr;
          mockGraphStatus = 200;
          mockGraphBody = { events_received: 1, fbtrace_id: "fbtrace_default_ok" };
        }
      },
    );

    // ── 12. Delayed Status Transitions, Stale Event Marking & Delayed Outbox Retries ──
    await runTest(
      "12. Delayed status transitions use true occurrence timestamps, mark >7d stale safely, and block delayed outbox retries past 7d",
      async () => {
        mockGraphStatus = 200;
        mockGraphBody = { events_received: 1, fbtrace_id: "fb_delayed_truth_ok" };
        graphCalls.length = 0;

        await pg.exec(`ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_verified_at TIMESTAMPTZ;`);

        const nowSec = Math.floor(Date.now() / 1000);
        const twoDaysAgoSec = nowSec - 2 * 24 * 60 * 60;
        const twoDaysAgoIso = new Date(twoDaysAgoSec * 1000).toISOString();
        const nineDaysAgoSec = nowSec - 9 * 24 * 60 * 60;
        const nineDaysAgoIso = new Date(nineDaysAgoSec * 1000).toISOString();

        // 12a. Delayed CONFIRMED transition (occurred 2 days ago, within window) sends exact -2d confirmation timestamp
        const ordConf2d = "ORV-TRANS-CONF-2D";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, created_at)
           VALUES ($1, $1, 'Yacine TwoDays', 'Yacine TwoDays', '0550102030', '0550102030', 16, 'Alger', 'Hydra', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'PENDING', now() - interval '4 days')`,
          [ordConf2d],
        );
        await notifyOrderLifecycleStatusChange({
          orderId: ordConf2d,
          previousStatus: "PENDING",
          nextStatus: "CONFIRMED",
          occurredAt: twoDaysAgoIso,
        });
        const conf2dPayload = ((graphCalls[graphCalls.length - 1].body.data as Array<Record<string, unknown>>) ?? [])[0];
        assert.equal(Number(conf2dPayload?.event_time), twoDaysAgoSec, "CONFIRMED must send exact historical confirmation time");

        // 12b. SHIPPED transition uses qualifying purchase confirmation timestamp (confirmed_at), not ship time
        const ordShipConfirmed = "ORV-TRANS-SHIP-QUAL-2D";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, created_at)
           VALUES ($1, $1, 'Samira ShipQual', 'Samira ShipQual', '0661203040', '0661203040', 16, 'Alger', 'Kouba', 'PACK2', 'Pack 2', 12950, 500, 13450, 13450, 'PENDING', now() - interval '4 days')`,
          [ordShipConfirmed],
        );
        await onOrderStatusChangedMetaCapi({
          orderId: ordShipConfirmed,
          previousStatus: "PENDING",
          nextStatus: "SHIPPED",
          occurredAt: new Date(nowSec * 1000).toISOString(),
          orderSnapshot: { confirmed_at: twoDaysAgoIso },
        });
        const shipPayload = ((graphCalls[graphCalls.length - 1].body.data as Array<Record<string, unknown>>) ?? [])[0];
        assert.equal(
          Number(shipPayload?.event_time),
          twoDaysAgoSec,
          "SHIPPED must use qualifying purchase confirmation timestamp when available",
        );

        // 12c. DELIVERED uses actual delivery_verified_at timestamp for OrderDelivered (within window: -36h)
        const thirtySixHoursAgoSec = nowSec - 36 * 60 * 60;
        const thirtySixHoursAgoIso = new Date(thirtySixHoursAgoSec * 1000).toISOString();
        const ordDeliv36h = "ORV-TRANS-DELIV-36H";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, delivery_verified_at)
           VALUES ($1, $1, 'Nora Delivered', 'Nora Delivered', '0772304050', '0772304050', 16, 'Alger', 'Cheraga', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'DELIVERED', $2)`,
          [ordDeliv36h, thirtySixHoursAgoIso],
        );
        await notifyOrderLifecycleStatusChange({
          orderId: ordDeliv36h,
          previousStatus: "SHIPPED",
          nextStatus: "DELIVERED",
        });
        const delivOrderDeliveredCall = graphCalls.find((call) => {
          const ev = ((call.body.data as Array<Record<string, unknown>>) ?? [])[0];
          return ev?.event_id === `delivered:${ordDeliv36h}`;
        });
        assert.ok(delivOrderDeliveredCall, "OrderDelivered must dispatch when within 7d");
        const delivEv = ((delivOrderDeliveredCall!.body.data as Array<Record<string, unknown>>) ?? [])[0];
        assert.equal(Number(delivEv?.event_time), thirtySixHoursAgoSec, "OrderDelivered must preserve delivery_verified_at");

        // 12d. Delayed transition >7d ago (9 days ago) must be marked stale (SKIPPED), preserve -9d event_time, make ZERO Graph calls, and reject manual retry
        const ordStale9d = "ORV-STALE-CONF-9D";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, created_at)
           VALUES ($1, $1, 'Tariq NineDays', 'Tariq NineDays', '0558405060', '0558405060', 16, 'Alger', 'Hydra', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'PENDING', now() - interval '12 days')`,
          [ordStale9d],
        );
        const callsBeforeStale = graphCalls.length;
        const stalePurchaseRes = await onOrderStatusChangedMetaCapi({
          orderId: ordStale9d,
          previousStatus: "PENDING",
          nextStatus: "CONFIRMED",
          occurredAt: nineDaysAgoIso,
        });
        assert.equal(stalePurchaseRes.skipped, true);
        assert.equal(stalePurchaseRes.stale, true);
        assert.equal(stalePurchaseRes.status, "SKIPPED");
        assert.equal(stalePurchaseRes.reason, "stale_outside_meta_window");
        assert.equal(graphCalls.length, callsBeforeStale, "Stale >7d event must make ZERO Meta Graph calls");

        const staleDbRow = (
          await pg.query<{ id: string; status: string; event_time: string; error_message: string }>(
            "SELECT id, status, event_time, error_message FROM public.meta_conversion_events WHERE event_id = $1",
            [`purchase:${ordStale9d}`],
          )
        ).rows[0];
        assert.equal(staleDbRow.status, "SKIPPED");
        assert.equal(Number(staleDbRow.event_time), nineDaysAgoSec, "Stale row must preserve true -9d timestamp");
        assert.ok(staleDbRow.error_message.includes("stale_outside_meta_window"));

        const manualRetryStale = await retryMetaOutboxEvent(staleDbRow.id);
        assert.equal(manualRetryStale.success, false, "Manual retry must refuse stale SKIPPED event");
        assert.equal(graphCalls.length, callsBeforeStale);

        // Stale delayed OrderDelivered (9d old delivery_verified_at) also marks SKIPPED cleanly with 0 Graph calls
        const ordStaleDeliv9d = "ORV-STALE-DELIV-9D";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, status, delivery_verified_at)
           VALUES ($1, $1, 'Lina NineDaysDeliv', 'Lina NineDaysDeliv', '0669405060', '0669405060', 16, 'Alger', 'Hydra', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, 'SHIPPED', $2)`,
          [ordStaleDeliv9d, nineDaysAgoIso],
        );
        const staleDelivRes = await onOrderDeliveredMetaCapi({
          orderId: ordStaleDeliv9d,
          occurredAt: nineDaysAgoIso,
        });
        assert.equal(staleDelivRes.status, "SKIPPED");
        assert.equal(staleDelivRes.stale, true);
        assert.equal(graphCalls.length, callsBeforeStale);

        // 12e. Delayed outbox retry (RETRY_SCHEDULED row that stayed queued until 7.5d after original event_time) expires as PERMANENT_FAILED with 0 Graph calls and unmutated event_time
        const sevenHalfDaysAgoSec = nowSec - Math.floor(7.5 * 24 * 60 * 60);
        await pg.query(
          `INSERT INTO public.meta_conversion_events (event_name, event_id, pixel_id, event_time, status, attempt_count, next_attempt_at)
           VALUES ('Purchase', 'purchase:ORV-DELAYED-RETRY-7D5', $1, $2, 'RETRY_SCHEDULED', 3, now() - interval '1 minute')`,
          [TEST_PIXEL_ID, sevenHalfDaysAgoSec],
        );
        const callsBeforeDelayedRetryFlush = graphCalls.length;
        const flushRetryExpired = await claimAndFlushMetaCapiOutbox({ limit: 10 });
        assert.ok(flushRetryExpired.permanentFailed >= 1);

        const newCallsDuringFlush = graphCalls.slice(callsBeforeDelayedRetryFlush);
        const sentExpiredOrStale = newCallsDuringFlush.some((call) => {
          const ev = ((call.body.data as Array<Record<string, unknown>>) ?? [])[0];
          const eid = String(ev?.event_id ?? "");
          return (
            eid === "purchase:ORV-DELAYED-RETRY-7D5" ||
            eid.includes("ORV-STALE-CONF-9D") ||
            eid.includes("ORV-STALE-DELIV-9D")
          );
        });
        assert.equal(sentExpiredOrStale, false, "Expired RETRY_SCHEDULED and stale SKIPPED rows must never call Meta Graph API");

        const expiredRetryRow = (
          await pg.query<{ status: string; attempt_count: number; event_time: string }>(
            "SELECT status, attempt_count, event_time FROM public.meta_conversion_events WHERE event_id = 'purchase:ORV-DELAYED-RETRY-7D5'",
          )
        ).rows[0];
        assert.equal(expiredRetryRow.status, "PERMANENT_FAILED");
        assert.equal(expiredRetryRow.attempt_count, 4);
        assert.equal(Number(expiredRetryRow.event_time), sevenHalfDaysAgoSec, "Delayed outbox retry must never mutate event_time");
      },
    );

    // ── 13. Phase 2 End-to-End fbc/fbp Persistence, Spam Rescue, Purchase & OrderDelivered Attribution ──
    await runTest(
      "13. Persists orders.fbc, survives spam rescue & delayed Purchase/OrderDelivered unhashed, and omits missing/invalid fbc",
      async () => {
        const { submitCodOrderAction } = await import("../../src/app/actions/checkout");
        mockGraphStatus = 200;
        mockGraphBody = { events_received: 1, fbtrace_id: "fb_phase2_e2e_ok" };
        graphCalls.length = 0;

        await pg.exec(`ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS is_spam BOOLEAN NOT NULL DEFAULT false;`);

        // 13a. Storefront order with genuine 13-digit ms _fbc + _fbp persists orders.fbc & dispatches Lead unhashed
        const realLongFbclid = `IwAR_Phase2_Verbatim_${"AbC123_XyZ-".repeat(32)}End`;
        const realFbc = `fb.1.1733170000456.${realLongFbclid}`;
        const realFbp = "fb.1.1733170000111.7788990011";

        const orderRes = await submitCodOrderAction({
          customerName: "Farah Attribution",
          customerPhone: "0553998877",
          wilayaCode: 16,
          wilayaName: "Alger",
          communeName: "Hydra",
          deliveryAddress: "Rue 10",
          deliveryType: "DOMICILE",
          packId: "PACK1",
          productName: "Pack 1",
          productPrice: 4950,
          shippingFee: 500,
          totalPayable: 5450,
          idempotencyKey: `phase2-fbc-e2e-${Date.now()}`,
          fbclid: realLongFbclid,
          fbc: realFbc,
          fbp: realFbp,
          sourceUrl: "https://orva-store.com/pack1/?utm_campaign=p2_test",
          attributionSource: "facebook_ads",
        });
        assert.equal(orderRes.success, true, `submitCodOrderAction failed: ${orderRes.error}`);
        const ordNum = orderRes.orderNumber!;

        const dbOrd = (
          await pg.query<{ fbc: string; fbp: string; fbclid: string }>(
            "SELECT fbc, fbp, fbclid FROM public.orders WHERE order_id = $1",
            [ordNum],
          )
        ).rows[0];
        assert.equal(dbOrd.fbc, realFbc, "orders.fbc column must persist full verbatim fbc");
        assert.equal(dbOrd.fbp, realFbp);
        assert.equal(dbOrd.fbclid, realLongFbclid);

        // Delayed confirmation (3 days after order) & OrderDelivered must retrieve exact unhashed fbc & fbp
        await pg.query("UPDATE public.orders SET created_at = now() - interval '3 days' WHERE order_id = $1", [ordNum]);
        const twoDaysAgoIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

        await notifyOrderLifecycleStatusChange({
          orderId: ordNum,
          previousStatus: "pending",
          nextStatus: "CONFIRMED",
          occurredAt: twoDaysAgoIso,
        });
        await notifyOrderLifecycleStatusChange({
          orderId: ordNum,
          previousStatus: "CONFIRMED",
          nextStatus: "DELIVERED",
          occurredAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
        });

        const lifecycleEvents = (
          await pg.query<{ event_name: string; status: string; user_data: Record<string, unknown> }>(
            "SELECT event_name, status, user_data FROM public.meta_conversion_events WHERE order_id = $1 ORDER BY event_name",
            [ordNum],
          )
        ).rows;
        assert.equal(lifecycleEvents.length, 3, "Lead, OrderDelivered, Purchase must all exist exactly once");
        for (const ev of lifecycleEvents) {
          assert.equal(ev.status, "SENT");
          assert.equal(ev.user_data.fbc, realFbc, `${ev.event_name} user_data.fbc must be raw unhashed realFbc`);
          assert.equal(ev.user_data.fbp, realFbp, `${ev.event_name} user_data.fbp must be raw unhashed realFbp`);
          assert.notEqual(ev.user_data.fbc, sha256Hex(realFbc));
          assert.notEqual(ev.user_data.fbp, sha256Hex(realFbp));
        }

        // 13b. Spam rescue recovers fbc, fbp & telemetry from metadata.metaTelemetry when top-level columns are null (legacy fallback parity)
        const spamOrdNum = "ORV-P2-SPAM-RESCUE-01";
        await pg.query(
          `INSERT INTO public.orders (order_id, order_number, customer_name, full_name, customer_phone, phone, wilaya_code, wilaya_name, commune_name, pack_id, product_name, subtotal, delivery_fee, total, total_payable, is_spam, status, metadata)
           VALUES ($1, $1, 'Salim Spam', 'Salim Spam', '0661998877', '0661998877', 16, 'Alger', 'Hydra', 'PACK1', 'Pack 1', 4950, 500, 5450, 5450, true, 'pending', $2)`,
          [
            spamOrdNum,
            JSON.stringify({
              metaTelemetry: {
                fbc: "fb.1.1733170009001.IwAR_SpamRescueClick",
                fbp: "fb.1.1733170009000.11223344",
                fbclid: "IwAR_SpamRescueClick",
                clientIp: "41.100.2.9",
                clientUserAgent: "Mozilla/5.0 RescueAgent",
                eventSourceUrl: "https://orva-store.com/pack1/",
              },
            }),
          ],
        );

        const rescueRes = await mutateOrderRiskDisposition({
          orderId: spamOrdNum,
          action: "MOVE_TO_ORDERS",
          actor: "Admin:Test",
          reason: "Verified human customer",
        });
        assert.equal(rescueRes.found, true);
        assert.equal(rescueRes.leadSignalDispatched, true);

        const rescuedLead = (
          await pg.query<{ user_data: Record<string, unknown>; status: string }>(
            "SELECT status, user_data FROM public.meta_conversion_events WHERE event_id = $1",
            [`lead:${spamOrdNum}`],
          )
        ).rows[0];
        assert.equal(rescuedLead.status, "SENT");
        assert.equal(rescuedLead.user_data.fbc, "fb.1.1733170009001.IwAR_SpamRescueClick");
        assert.equal(rescuedLead.user_data.fbp, "fb.1.1733170009000.11223344");
        assert.equal(rescuedLead.user_data.client_ip_address, "41.100.2.9");

        // 13c. Order submitted with invalid/10-digit fbc or missing fbc omits user_data.fbc completely
        const noFbcRes = await submitCodOrderAction({
          customerName: "Meriem Organic",
          customerPhone: "0771223344",
          wilayaCode: 16,
          wilayaName: "Alger",
          communeName: "Hydra",
          deliveryAddress: "Rue 12",
          deliveryType: "DOMICILE",
          packId: "PACK1",
          productName: "Pack 1",
          productPrice: 4950,
          shippingFee: 500,
          totalPayable: 5450,
          idempotencyKey: `phase2-invalid-fbc-${Date.now()}`,
          fbclid: "IwAR_ClickOnlyNoCookie",
          fbc: "fb.1.1700000000.IwAR_ClickOnlyNoCookie", // invalid 10-digit seconds fbc
          fbp: "fb.1.1733170000999.44556677",
        });
        assert.equal(noFbcRes.success, true);
        const noFbcLead = (
          await pg.query<{ user_data: Record<string, unknown> }>(
            "SELECT user_data FROM public.meta_conversion_events WHERE event_id = $1",
            [`lead:${noFbcRes.orderNumber}`],
          )
        ).rows[0];
        assert.equal(noFbcLead.user_data.fbc, undefined, "Invalid/missing fbc must be omitted rather than fabricated");
        assert.equal(noFbcLead.user_data.fbp, "fb.1.1733170000999.44556677");
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = originalWindow;
    __testResetDatabaseInstance();
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    await pg.close();
  }

  console.log(`\nMeta CAPI Outbox & Security Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Meta CAPI Outbox suite crashed:", err);
  process.exit(1);
});
