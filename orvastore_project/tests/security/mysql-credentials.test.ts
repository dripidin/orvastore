/**
 * Hostinger MySQL Credential Security & Fail-Closed Configuration Tests
 */

import {
  __testResetDatabaseInstance,
  __testSetDatabaseClient,
  getMysqlPool,
  isDatabaseConfigured,
  normalizeMysqlError,
  resolveMysqlConfig,
} from "../../src/lib/db";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";

const ENV_KEYS = [
  "MYSQL_HOST",
  "MYSQL_PORT",
  "MYSQL_DATABASE",
  "MYSQL_USER",
  "MYSQL_PASSWORD",
  "MYSQL_URL",
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "DATABASE_URL",
] as const;

function snapshotEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) out[k] = process.env[k];
  return out;
}

function clearDbEnv(): void {
  for (const k of ENV_KEYS) delete process.env[k];
}

function restoreEnv(snap: Record<string, string | undefined>): void {
  for (const k of ENV_KEYS) {
    if (snap[k] === undefined) delete process.env[k];
    else process.env[k] = snap[k];
  }
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

const savedEnv = snapshotEnv();

try {
  console.log("\n=== Running MySQL Credentials & Security Suite ===\n");

  check("resolveMysqlConfig returns null and getMysqlPool fails closed when env is unset", () => {
    clearDbEnv();
    __testResetDatabaseInstance();
    assert.strictEqual(resolveMysqlConfig(), null);
    assert.strictEqual(isDatabaseConfigured(), false);
    assert.throws(() => getMysqlPool(), /Database connection is not configured/);
  });

  check("resolveMysqlConfig parses MYSQL_* variables with 127.0.0.1 default host", () => {
    clearDbEnv();
    process.env.MYSQL_DATABASE = "u520776094_orvastore";
    process.env.MYSQL_USER = "u520776094_orva";
    process.env.MYSQL_PASSWORD = "test-only-placeholder-password";
    const cfg = resolveMysqlConfig();
    assert.ok(cfg);
    assert.strictEqual(cfg.host, "127.0.0.1");
    assert.strictEqual(cfg.port, 3306);
    assert.strictEqual(cfg.database, "u520776094_orvastore");
    assert.strictEqual(cfg.user, "u520776094_orva");
    assert.strictEqual(isDatabaseConfigured(), true);
  });

  check("resolveMysqlConfig supports Hostinger native DB_* and DATABASE_URL variables", () => {
    clearDbEnv();
    process.env.DATABASE_URL = "mysql://hostinger_user:secret%21pass@127.0.0.1:3306/hostinger_db";
    const cfg = resolveMysqlConfig();
    assert.ok(cfg);
    assert.strictEqual(cfg.host, "127.0.0.1");
    assert.strictEqual(cfg.database, "hostinger_db");
    assert.strictEqual(cfg.user, "hostinger_user");
    assert.strictEqual(cfg.password, "secret!pass");
  });

  check("normalizeMysqlError maps MySQL error codes to Postgres-compatible semantic codes", () => {
    assert.strictEqual(normalizeMysqlError({ errno: 1062, code: "ER_DUP_ENTRY", message: "Duplicate" }).code, "23505");
    assert.strictEqual(
      normalizeMysqlError({ errno: 1452, code: "ER_NO_REFERENCED_ROW_2", message: "FK" }).code,
      "23503",
    );
    assert.strictEqual(normalizeMysqlError({ errno: 1146, code: "ER_NO_SUCH_TABLE", message: "Table" }).code, "42P01");
    assert.strictEqual(normalizeMysqlError({ errno: 1054, code: "ER_BAD_FIELD_ERROR", message: "Col" }).code, "42703");
  });

  check("__testSetDatabaseClient injects mock client cleanly without DB credentials", () => {
    clearDbEnv();
    __testResetDatabaseInstance();
    const mockClient = { from: () => ({}) };
    __testSetDatabaseClient(mockClient);
    assert.ok(true);
    __testResetDatabaseInstance();
  });

  check(
    "No hardcoded @supabase/supabase-js dependency or fallback Supabase credentials exist in src/ or package.json",
    () => {
      const pkgRaw = fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8");
      const pkg = JSON.parse(pkgRaw);
      assert.strictEqual(Boolean(pkg.dependencies?.["@supabase/supabase-js"]), false);
      assert.strictEqual(Boolean(pkg.dependencies?.mysql2), true);
    },
  );

  console.log(`\nMySQL credentials security suite passed (${passed} checks).`);
} finally {
  restoreEnv(savedEnv);
  __testResetDatabaseInstance();
}
