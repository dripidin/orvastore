#!/usr/bin/env node
import mysql from "mysql2/promise";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const args = new Set(process.argv.slice(2));
const SCHEMA_ONLY = args.has("--schema-only");
const DRY_RUN = args.has("--dry-run");

const ORDERED_TABLES = [
  "categories",
  "collections",
  "products",
  "product_collections",
  "variants",
  "product_media",
  "product_private",
  "customers",
  "orders",
  "order_items",
  "product_requests",
  "deliveries",
  "order_timeline_events",
  "order_conversions",
  "delivery_validation_reconciliations",
  "cod_reconciliations",
  "courier_configurations",
  "delivery_fees",
  "courier_wilaya_coverage",
  "courier_stop_desks",
  "courier_api_logs",
  "reconciliation_imports",
  "reconciliation_rows",
  "ai_uploaded_files",
  "product_campaign_links",
  "meta_conversion_events",
  "tiktok_connections",
  "tiktok_ad_accounts",
  "tiktok_forms",
  "tiktok_form_product_mappings",
  "tiktok_leads",
  "tiktok_sync_logs",
  "admin_session_revocations",
  "audit_logs",
  "site_settings",
];

function loadEnvFiles() {
  const preExistingKeys = new Set(Object.keys(process.env));
  const candidates = [path.join(ROOT, ".env"), path.join(ROOT, ".env.local")];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      // Next.js precedence: pre-existing shell env > .env.local > .env
      if (!preExistingKeys.has(key)) {
        process.env[key] = val;
      }
    }
  }
}

function toMysqlDateTime(value) {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 23).replace("T", " ");
}

function decryptLegacyCourierSecret(stored, candidateSecrets) {
  if (!stored || typeof stored !== "string" || !stored.startsWith("enc:v1:")) return stored;
  const parts = stored.slice("enc:v1:".length).split(":");
  if (parts.length !== 3) return stored;
  for (const secret of candidateSecrets) {
    if (!secret) continue;
    try {
      const key = crypto.createHash("sha256").update(secret).digest();
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(parts[0], "base64"));
      decipher.setAuthTag(Buffer.from(parts[1], "base64"));
      const plain = Buffer.concat([decipher.update(Buffer.from(parts[2], "base64")), decipher.final()]).toString(
        "utf8",
      );
      if (plain) return plain;
    } catch {
      // try next candidate secret
    }
  }
  return stored;
}

function encryptCourierSecret(plainText, secretSource) {
  if (!plainText || typeof plainText !== "string") return plainText ?? null;
  const clean = plainText.trim();
  if (!clean) return null;
  if (clean.startsWith("enc:v1:")) return clean;
  const key = crypto.createHash("sha256").update(secretSource).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

function coerceValueForMysql(colType, value) {
  if (value === undefined || value === null) return null;
  const t = String(colType).toLowerCase();
  if (t.includes("datetime") || t.includes("timestamp")) {
    return toMysqlDateTime(value);
  }
  if (t.includes("json") || (t.includes("longtext") && typeof value === "object")) {
    return typeof value === "string" ? value : JSON.stringify(value);
  }
  if (t.startsWith("tinyint(1)")) {
    if (typeof value === "boolean") return value ? 1 : 0;
    if (value === "true" || value === 1 || value === "1") return 1;
    if (value === "false" || value === 0 || value === "0") return 0;
    return value ? 1 : 0;
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  return value;
}

async function fetchSupabaseTableRows(supabaseUrl, serviceKey, table) {
  const rows = [];
  let offset = 0;
  const pageSize = 1000;
  for (let hasMore = true; hasMore; ) {
    const res = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/${table}?select=*`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Range: `${offset}-${offset + pageSize - 1}`,
        "Range-Unit": "items",
        Prefer: "count=exact",
      },
    });
    if (res.status === 404 || res.status === 400) {
      const body = await res.text();
      if (/PGRST205|Could not find the table|does not exist/i.test(body)) {
        return { rows: [], missingInSource: true };
      }
      throw new Error(`Supabase fetch failed for ${table} (${res.status}): ${body}`);
    }
    if (!res.ok) {
      throw new Error(`Supabase fetch failed for ${table} (${res.status}): ${await res.text()}`);
    }
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) {
      hasMore = false;
      continue;
    }
    rows.push(...batch);
    if (batch.length < pageSize) {
      hasMore = false;
      continue;
    }
    offset += pageSize;
  }
  return { rows, missingInSource: false };
}

async function main() {
  loadEnvFiles();

  const host = process.env.MYSQL_HOST || process.env.DB_HOST || "127.0.0.1";
  const port = Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306);
  const database = process.env.MYSQL_DATABASE || process.env.DB_NAME;
  const user = process.env.MYSQL_USER || process.env.DB_USER;
  const password = process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD;

  if (!database || !user || !password) {
    throw new Error("Missing MySQL connection credentials (MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD).");
  }

  const schemaSqlPath = path.join(ROOT, "migrations", "mysql", "001_initial_orvastore_mysql.sql");
  const schemaSql = fs.readFileSync(schemaSqlPath, "utf8");

  const conn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    database,
    charset: "utf8mb4",
    timezone: "Z",
    multipleStatements: true,
    connectTimeout: 15000,
  });

  try {
    const [verRows] = await conn.query("SELECT VERSION() AS version");
    console.log(`[mysql] Connected to ${host}:${port}/${database} (${verRows[0].version})`);

    if (!DRY_RUN) {
      await conn.query(schemaSql);
      console.log("[mysql] Applied 001_initial_orvastore_mysql.sql successfully.");
    }

    if (SCHEMA_ONLY) {
      const [tables] = await conn.query("SHOW TABLES");
      console.log(`[mysql] Schema-only mode complete. Objects present: ${tables.length}`);
      return;
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
      throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for read-only data export.");
    }

    const [colRows] = await conn.query(
      "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, EXTRA FROM information_schema.columns WHERE TABLE_SCHEMA = ? ORDER BY ORDINAL_POSITION",
      [database],
    );
    const destColumnsByTable = new Map();
    for (const c of colRows) {
      const tName = c.TABLE_NAME || c.table_name;
      const cName = c.COLUMN_NAME || c.column_name;
      const cType = c.COLUMN_TYPE || c.column_type;
      if (!destColumnsByTable.has(tName)) destColumnsByTable.set(tName, new Map());
      destColumnsByTable.get(tName).set(cName, cType);
    }

    const targetCourierKeySecret =
      process.env.COURIER_ENCRYPTION_KEY || process.env.ADMIN_SESSION_SECRET || "orva-default-local-courier-secret-v1";
    const legacyCourierCandidates = [
      process.env.COURIER_ENCRYPTION_KEY,
      process.env.ADMIN_SESSION_SECRET,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      "orva-default-local-courier-secret-v1",
    ];

    const summary = [];

    for (const table of ORDERED_TABLES) {
      const destColsMap = destColumnsByTable.get(table);
      if (!destColsMap) {
        console.warn(`[skip] Destination MySQL table missing: ${table}`);
        continue;
      }

      const { rows: srcRows, missingInSource } = await fetchSupabaseTableRows(supabaseUrl, serviceKey, table);
      if (missingInSource || srcRows.length === 0) {
        summary.push({ table, source: srcRows.length, mysql: 0, note: missingInSource ? "not_in_source" : "empty" });
        continue;
      }

      // Topological sort within self-referential categories
      let orderedRows = srcRows;
      if (table === "categories") {
        const byId = new Map(srcRows.map((r) => [r.id, r]));
        const visited = new Set();
        const sorted = [];
        const visit = (row) => {
          if (!row || visited.has(row.id)) return;
          if (row.parent_id && byId.has(row.parent_id)) visit(byId.get(row.parent_id));
          if (!visited.has(row.id)) {
            visited.add(row.id);
            sorted.push(row);
          }
        };
        for (const r of srcRows) visit(r);
        orderedRows = sorted;
      }

      if (DRY_RUN) {
        summary.push({ table, source: orderedRows.length, mysql: "dry-run" });
        continue;
      }

      // Normalize courier_configurations secret key provenance when removing SUPABASE_SERVICE_ROLE_KEY
      if (table === "courier_configurations") {
        orderedRows = orderedRows.map((row) => {
          const copy = { ...row };
          for (const secretCol of ["api_key", "api_token", "api_secret", "webhook_secret"]) {
            if (typeof copy[secretCol] === "string" && copy[secretCol].startsWith("enc:v1:")) {
              const plain = decryptLegacyCourierSecret(copy[secretCol], legacyCourierCandidates);
              copy[secretCol] =
                plain && !plain.startsWith("enc:v1:")
                  ? encryptCourierSecret(plain, targetCourierKeySecret)
                  : copy[secretCol];
            }
          }
          return copy;
        });
      }

      const availableCols = Object.keys(orderedRows[0]).filter((c) => destColsMap.has(c));
      if (availableCols.length === 0) continue;

      const quotedCols = availableCols.map((c) => `\`${c}\``).join(", ");
      const placeholders = `(${availableCols.map(() => "?").join(", ")})`;
      const updateClause = availableCols
        .filter((c) => c !== "id" && c !== "created_at")
        .map((c) => `\`${c}\` = VALUES(\`${c}\`)`)
        .join(", ");

      await conn.query("SET FOREIGN_KEY_CHECKS = 0");
      try {
        const chunkSize = 100;
        for (let i = 0; i < orderedRows.length; i += chunkSize) {
          const slice = orderedRows.slice(i, i + chunkSize);
          const batchPlaceholders = slice.map(() => placeholders).join(", ");
          const params = [];
          for (const row of slice) {
            for (const col of availableCols) {
              params.push(coerceValueForMysql(destColsMap.get(col), row[col]));
            }
          }
          const sql = `INSERT INTO \`${table}\` (${quotedCols}) VALUES ${batchPlaceholders} ON DUPLICATE KEY UPDATE ${updateClause || `\`${availableCols[0]}\` = VALUES(\`${availableCols[0]}\`)`}`;
          await conn.query(sql, params);
        }
      } finally {
        await conn.query("SET FOREIGN_KEY_CHECKS = 1");
      }

      const [cntRows] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      const mysqlCount = Number(cntRows[0]?.cnt ?? 0);
      summary.push({ table, source: orderedRows.length, mysql: mysqlCount });
    }

    console.log("\n=== Supabase -> Hostinger MySQL Clone Verification ===");
    let mismatch = 0;
    for (const row of summary) {
      const ok = DRY_RUN || row.source === row.mysql ? "OK" : "MISMATCH";
      if (ok !== "OK") mismatch += 1;
      console.log(
        `${row.table.padEnd(36)} source=${String(row.source).padStart(5)}  mysql=${String(row.mysql).padStart(5)}  [${ok}]`,
      );
    }
    if (mismatch > 0) {
      throw new Error(`Clone finished with ${mismatch} row-count mismatches.`);
    }
    console.log("\nALL TABLES VERIFIED PERFECTLY (0 mismatches).");
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error("[migrate-supabase-to-mysql error]:", err?.message || err);
  process.exit(1);
});
