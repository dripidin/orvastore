/**
 * ORVA Store — Hostinger MySQL / MariaDB Database Client & Compatibility Layer
 *
 * SECURITY INVARIANTS:
 * 1. Connects via environment variables only (MYSQL_* / Hostinger DB_* / DATABASE_URL).
 * 2. Zero hardcoded credentials, passwords, or fallback secrets.
 * 3. Every query parameter is bound with prepared `?` placeholders; identifiers are validated against whitelists.
 * 4. Fails closed when DB configuration is missing.
 */

import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";

import { ALLOWED_TABLES, MYSQL_TABLE_META } from "./schema-meta";
import crypto from "node:crypto";

export interface MysqlConnectionConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  connectionLimit: number;
  ssl: boolean;
}

export interface DbError {
  message: string;
  code?: string;
  errno?: number;
  mysqlCode?: string;
}

export interface DbResponse<T = any> {
  data: T | null;
  error: DbError | null;
  count?: number | null;
}

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

let poolInstance: Pool | null = null;
let compatClientInstance: MysqlCompatClient | null = null;
let usingMockClient = false;

function parseDatabaseUrl(rawUrl: string | undefined): Partial<MysqlConnectionConfig> {
  const clean = (rawUrl ?? "").trim();
  if (!clean) return {};
  try {
    const parsed = new URL(clean);
    if (!parsed.protocol.startsWith("mysql")) return {};
    return {
      host: parsed.hostname || undefined,
      port: parsed.port ? Number(parsed.port) : 3306,
      database: parsed.pathname.replace(/^\/+/, "") || undefined,
      user: decodeURIComponent(parsed.username || "") || undefined,
      password: decodeURIComponent(parsed.password || "") || undefined,
    };
  } catch {
    return {};
  }
}

export function resolveMysqlConfig(): MysqlConnectionConfig | null {
  const urlCfg = parseDatabaseUrl(process.env.MYSQL_URL || process.env.DATABASE_URL);
  const host = (process.env.MYSQL_HOST || process.env.DB_HOST || urlCfg.host || "127.0.0.1").trim();
  const port = Number(process.env.MYSQL_PORT || process.env.DB_PORT || urlCfg.port || 3306);
  const database = (process.env.MYSQL_DATABASE || process.env.DB_NAME || urlCfg.database || "").trim();
  const user = (process.env.MYSQL_USER || process.env.DB_USER || urlCfg.user || "").trim();
  const password = process.env.MYSQL_PASSWORD ?? process.env.DB_PASSWORD ?? urlCfg.password ?? "";
  const connectionLimit = Math.max(1, Math.min(50, Number(process.env.MYSQL_CONNECTION_LIMIT || 10)));
  const ssl = String(process.env.MYSQL_SSL || "").toLowerCase() === "true";

  if (!database || !user || !password) {
    return null;
  }

  return {
    host: host || "127.0.0.1",
    port: Number.isFinite(port) && port > 0 ? port : 3306,
    database,
    user,
    password,
    connectionLimit,
    ssl,
  };
}

export function isDatabaseConfigured(): boolean {
  return usingMockClient || resolveMysqlConfig() !== null;
}

export function isUsingMockDatabaseClient(): boolean {
  return usingMockClient;
}

export function getMysqlPool(): Pool {
  if (poolInstance) return poolInstance;

  const cfg = resolveMysqlConfig();
  if (!cfg) {
    throw new Error(
      "[MySQL Database Error]: Database connection is not configured. Set MYSQL_HOST, MYSQL_PORT, MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD (or DB_* / DATABASE_URL).",
    );
  }

  poolInstance = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: cfg.connectionLimit,
    queueLimit: 0,
    charset: "utf8mb4",
    timezone: "Z",
    decimalNumbers: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    ...(cfg.ssl ? { ssl: { rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== "false" } } : {}),
  });

  return poolInstance;
}

export async function queryRows<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const pool = getMysqlPool();
  const [rows] = await pool.query<RowDataPacket[]>(sql, params as any[]);
  return rows as unknown as T[];
}

export async function executeSql(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const pool = getMysqlPool();
  const [result] = await pool.execute<ResultSetHeader>(sql, params as any[]);
  return result;
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const pool = getMysqlPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore secondary rollback failure so original error surfaces
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function pingDatabase(): Promise<{ ok: boolean; version?: string; latencyMs: number; error?: string }> {
  const started = Date.now();
  try {
    const rows = await queryRows<{ version: string }>("SELECT VERSION() AS version");
    return {
      ok: true,
      version: rows[0]?.version || "mysql",
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: normalizeMysqlError(err).message,
    };
  }
}

export function normalizeMysqlError(err: unknown): DbError {
  const anyErr = err as { code?: string; errno?: number; sqlState?: string; message?: string } | null;
  const rawMessage = String(anyErr?.message ?? (err || "Unknown database error"));
  const errno = typeof anyErr?.errno === "number" ? anyErr.errno : undefined;
  const mysqlCode = anyErr?.code;

  let normalizedCode = mysqlCode;
  if (errno === 1062 || mysqlCode === "ER_DUP_ENTRY") {
    normalizedCode = "23505";
  } else if (
    errno === 1451 ||
    errno === 1452 ||
    mysqlCode === "ER_NO_REFERENCED_ROW_2" ||
    mysqlCode === "ER_ROW_IS_REFERENCED_2"
  ) {
    normalizedCode = "23503";
  } else if (errno === 1146 || mysqlCode === "ER_NO_SUCH_TABLE") {
    normalizedCode = "42P01";
  } else if (errno === 1054 || mysqlCode === "ER_BAD_FIELD_ERROR") {
    normalizedCode = "42703";
  }

  return {
    message: rawMessage,
    code: normalizedCode,
    errno,
    mysqlCode,
  };
}

function assertTable(table: string): string {
  if (!ALLOWED_TABLES.has(table) || !IDENT_RE.test(table)) {
    throw new Error(`[MySQL Query Error]: Unsupported or invalid table name "${table}".`);
  }
  return table;
}

function assertIdent(col: string): string {
  const clean = col.trim();
  if (!IDENT_RE.test(clean)) {
    throw new Error(`[MySQL Query Error]: Invalid column identifier "${col}".`);
  }
  return clean;
}

function quoteIdent(col: string): string {
  return `\`${assertIdent(col)}\``;
}

function toMysqlDateTime(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 23).replace("T", " ");
}

function serializeValue(table: string, col: string, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  const meta = MYSQL_TABLE_META[table];
  if (!meta) return value;

  if (meta.dateCols.has(col)) {
    return toMysqlDateTime(value);
  }
  if (meta.jsonCols.has(col)) {
    return typeof value === "string" ? value : JSON.stringify(value);
  }
  if (meta.boolCols.has(col)) {
    if (typeof value === "boolean") return value ? 1 : 0;
    if (value === "true" || value === 1 || value === "1") return 1;
    if (value === "false" || value === 0 || value === "0") return 0;
    return value ? 1 : 0;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (value instanceof Date) {
    return toMysqlDateTime(value);
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return value;
}

function deserializeRow(table: string, row: Record<string, any>): Record<string, any> {
  const meta = MYSQL_TABLE_META[table];
  if (!meta || !row || typeof row !== "object") return row;

  const out: Record<string, any> = { ...row };
  for (const [col, val] of Object.entries(out)) {
    if (val === null || val === undefined) continue;
    if (meta.boolCols.has(col)) {
      out[col] = Boolean(Number(val));
    } else if (meta.dateCols.has(col)) {
      if (val instanceof Date) {
        out[col] = val.toISOString();
      } else if (typeof val === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(val)) {
        const d = new Date(`${val.replace(" ", "T")}Z`);
        out[col] = Number.isNaN(d.getTime()) ? val : d.toISOString();
      }
    } else if (meta.jsonCols.has(col) && typeof val === "string") {
      try {
        out[col] = JSON.parse(val);
      } catch {
        // Leave string untouched if unparseable
      }
    }
  }
  return out;
}

function syncOrderDualColumns(payload: Record<string, any>, isInsert: boolean): Record<string, any> {
  const out: Record<string, any> = { ...payload };
  if (out.customer_name && !out.full_name) out.full_name = out.customer_name;
  else if (out.full_name && !out.customer_name) out.customer_name = out.full_name;

  if (out.customer_phone && !out.phone) out.phone = out.customer_phone;
  else if (out.phone && !out.customer_phone) out.customer_phone = out.phone;

  const wilaya = out.wilaya_name || out.wilaya || out.delivery_wilaya;
  if (wilaya) {
    if (!out.wilaya_name) out.wilaya_name = wilaya;
    if (!out.wilaya) out.wilaya = wilaya;
    if (!out.delivery_wilaya) out.delivery_wilaya = wilaya;
  }

  const commune = out.commune_name || out.commune || out.delivery_commune;
  if (commune) {
    if (!out.commune_name) out.commune_name = commune;
    if (!out.commune) out.commune = commune;
    if (!out.delivery_commune) out.delivery_commune = commune;
  }

  const deliveryMethod = out.delivery_method || out.delivery_type;
  if (deliveryMethod) {
    if (!out.delivery_method) out.delivery_method = deliveryMethod;
    if (!out.delivery_type) out.delivery_type = deliveryMethod;
  }

  const productTitle = out.product_name || out.product_title;
  if (productTitle) {
    if (!out.product_name) out.product_name = productTitle;
    if (!out.product_title) out.product_title = productTitle;
  }

  if (out.total_payable !== undefined && out.total_payable !== null && out.total === undefined) {
    out.total = out.total_payable;
  } else if (out.total !== undefined && out.total !== null && out.total_payable === undefined) {
    out.total_payable = out.total;
  }

  if (isInsert) {
    if (!out.order_number && out.order_id) out.order_number = out.order_id;
    if (!out.order_id && out.order_number) out.order_id = out.order_number;
  }
  return out;
}

type WhereClause = { sql: string; params: unknown[] };

function parseOrToken(valRaw: string): unknown {
  const trimmed = valRaw.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  return trimmed;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && input[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      if (depth > 0) depth--;
      current += ch;
    } else if (ch === "," && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseListLiteral(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  const s = String(raw || "").trim();
  const inner = s.startsWith("(") && s.endsWith(")") ? s.slice(1, -1) : s;
  if (!inner.trim()) return [];
  return splitTopLevelCommas(inner).map((item) => parseOrToken(item));
}

export function sanitizeOrIdentifier(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 128) return null;
  if (/[,()'"\s;]/.test(trimmed)) return null;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return trimmed;
}

export function applyOrEquals<
  T extends {
    orEquals?: (pairs: Array<[string, string | number | null | undefined]>) => T;
    or?: (expr: string) => T;
  },
>(builder: T, pairs: Array<[string, string | number | null | undefined]>): T {
  if (typeof builder.orEquals === "function") {
    return builder.orEquals(pairs);
  }
  if (typeof builder.or === "function") {
    const clauses: string[] = [];
    for (const [col, val] of pairs) {
      const cleanCol = assertIdent(col);
      if (val === null || val === undefined) continue;
      if (typeof val === "string" && val.trim() === "") continue;
      const cleanVal = sanitizeOrIdentifier(String(val));
      if (!cleanVal) {
        throw new Error(`[MySQL Query Error]: Unsafe .or() fallback value for column "${cleanCol}"`);
      }
      clauses.push(`${cleanCol}.eq.${cleanVal}`);
    }
    if (clauses.length === 0) {
      throw new Error("[MySQL Query Error]: Empty .orEquals() predicate is forbidden");
    }
    return builder.or(clauses.join(","));
  }
  throw new Error("[MySQL Query Error]: Query builder does not support .orEquals() or .or()");
}

export function parseOrExpression(table: string, expr: string): WhereClause {
  const clauses = splitTopLevelCommas(expr);
  if (clauses.length === 0) {
    throw new Error("[MySQL Query Error]: Empty .or() filter expression is forbidden");
  }

  const parts: string[] = [];
  const params: unknown[] = [];

  for (const clause of clauses) {
    const dot1 = clause.indexOf(".");
    if (dot1 < 1) throw new Error(`[MySQL Query Error]: Invalid .or() clause "${clause}"`);
    const col = assertIdent(clause.slice(0, dot1));
    const qCol = `\`${col}\``;
    const rest = clause.slice(dot1 + 1);

    if (rest === "is.null") {
      parts.push(`${qCol} IS NULL`);
      continue;
    }
    if (rest === "not.is.null") {
      parts.push(`${qCol} IS NOT NULL`);
      continue;
    }
    if (rest === "is.true" || rest === "is.false") {
      parts.push(`${qCol} = ?`);
      params.push(rest === "is.true" ? 1 : 0);
      continue;
    }

    const negated = rest.startsWith("not.");
    const opRest = negated ? rest.slice(4) : rest;
    const dot2 = opRest.indexOf(".");
    if (dot2 < 1) throw new Error(`[MySQL Query Error]: Invalid .or() operator "${clause}"`);
    const op = opRest.slice(0, dot2);
    const valStr = opRest.slice(dot2 + 1);

    let subSql = "";
    if (op === "eq") {
      subSql = `${qCol} = ?`;
      params.push(serializeValue(table, col, parseOrToken(valStr)));
    } else if (op === "neq") {
      subSql = `(${qCol} IS NULL OR ${qCol} <> ?)`;
      params.push(serializeValue(table, col, parseOrToken(valStr)));
    } else if (op === "gt" || op === "gte" || op === "lt" || op === "lte") {
      const sym = op === "gt" ? ">" : op === "gte" ? ">=" : op === "lt" ? "<" : "<=";
      subSql = `${qCol} ${sym} ?`;
      params.push(serializeValue(table, col, parseOrToken(valStr)));
    } else if (op === "like") {
      subSql = `${qCol} LIKE ?`;
      params.push(String(parseOrToken(valStr)));
    } else if (op === "ilike") {
      subSql = `LOWER(${qCol}) LIKE LOWER(?)`;
      params.push(String(parseOrToken(valStr)));
    } else if (op === "in") {
      const items = parseListLiteral(valStr);
      if (items.length === 0) {
        subSql = "1=0";
      } else {
        subSql = `${qCol} IN (${items.map(() => "?").join(", ")})`;
        for (const it of items) params.push(serializeValue(table, col, it));
      }
    } else {
      throw new Error(`[MySQL Query Error]: Unsupported .or() operator "${op}" in "${clause}"`);
    }

    parts.push(negated ? `NOT (${subSql})` : subSql);
  }

  return {
    sql: `(${parts.join(" OR ")})`,
    params,
  };
}

class MysqlTableQueryBuilder implements PromiseLike<DbResponse<any>> {
  private readonly table: string;
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private selectCols = "*";
  private wantReturning = false;
  private wantCountExact = false;
  private headOnly = false;
  private rowMode: "many" | "single" | "maybeSingle" = "many";

  private payloadRows: Record<string, any>[] = [];
  private updatePatch: Record<string, any> | null = null;
  private onConflictCols: string[] = [];
  private ignoreDuplicates = false;

  private readonly whereClauses: WhereClause[] = [];
  private readonly orderClauses: Array<{ col: string; asc: boolean }> = [];
  private limitCount: number | null = null;
  private rangeOffset: number | null = null;
  private emptyInShortCircuit = false;

  constructor(
    private readonly getPool: () => Pool,
    tableName: string,
  ) {
    this.table = assertTable(tableName);
  }

  select(columns = "*", options?: { count?: "exact" | "planned" | "estimated"; head?: boolean }): this {
    if (this.op === "insert" || this.op === "upsert" || this.op === "update" || this.op === "delete") {
      this.wantReturning = true;
    } else {
      this.op = "select";
    }
    this.selectCols = columns?.trim() ? columns.trim() : "*";
    if (options?.count === "exact") this.wantCountExact = true;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(rows: Record<string, any> | Record<string, any>[]): this {
    this.op = "insert";
    this.payloadRows = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  upsert(
    rows: Record<string, any> | Record<string, any>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean },
  ): this {
    this.op = "upsert";
    this.payloadRows = Array.isArray(rows) ? rows : [rows];
    this.onConflictCols = (options?.onConflict ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(assertIdent);
    this.ignoreDuplicates = Boolean(options?.ignoreDuplicates);
    return this;
  }

  update(patch: Record<string, any>): this {
    this.op = "update";
    this.updatePatch = { ...patch };
    return this;
  }

  delete(): this {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: unknown): this {
    const c = assertIdent(col);
    if (val === null || val === undefined) {
      this.whereClauses.push({ sql: `\`${c}\` IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `\`${c}\` = ?`, params: [serializeValue(this.table, c, val)] });
    }
    return this;
  }

  neq(col: string, val: unknown): this {
    const c = assertIdent(col);
    if (val === null || val === undefined) {
      this.whereClauses.push({ sql: `\`${c}\` IS NOT NULL`, params: [] });
    } else {
      this.whereClauses.push({
        sql: `(\`${c}\` IS NULL OR \`${c}\` <> ?)`,
        params: [serializeValue(this.table, c, val)],
      });
    }
    return this;
  }

  gt(col: string, val: unknown): this {
    const c = assertIdent(col);
    this.whereClauses.push({ sql: `\`${c}\` > ?`, params: [serializeValue(this.table, c, val)] });
    return this;
  }

  gte(col: string, val: unknown): this {
    const c = assertIdent(col);
    this.whereClauses.push({ sql: `\`${c}\` >= ?`, params: [serializeValue(this.table, c, val)] });
    return this;
  }

  lt(col: string, val: unknown): this {
    const c = assertIdent(col);
    this.whereClauses.push({ sql: `\`${c}\` < ?`, params: [serializeValue(this.table, c, val)] });
    return this;
  }

  lte(col: string, val: unknown): this {
    const c = assertIdent(col);
    this.whereClauses.push({ sql: `\`${c}\` <= ?`, params: [serializeValue(this.table, c, val)] });
    return this;
  }

  like(col: string, pattern: string): this {
    const c = assertIdent(col);
    this.whereClauses.push({ sql: `\`${c}\` LIKE ?`, params: [pattern] });
    return this;
  }

  ilike(col: string, pattern: string): this {
    const c = assertIdent(col);
    this.whereClauses.push({ sql: `LOWER(\`${c}\`) LIKE LOWER(?)`, params: [pattern] });
    return this;
  }

  is(col: string, val: null | boolean): this {
    const c = assertIdent(col);
    if (val === null) {
      this.whereClauses.push({ sql: `\`${c}\` IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `\`${c}\` = ?`, params: [val ? 1 : 0] });
    }
    return this;
  }

  in(col: string, values: unknown[]): this {
    const c = assertIdent(col);
    if (!Array.isArray(values) || values.length === 0) {
      this.emptyInShortCircuit = true;
      this.whereClauses.push({ sql: "1=0", params: [] });
      return this;
    }
    const placeholders = values.map(() => "?").join(", ");
    this.whereClauses.push({
      sql: `\`${c}\` IN (${placeholders})`,
      params: values.map((v) => serializeValue(this.table, c, v)),
    });
    return this;
  }

  not(col: string, op: string, val: unknown): this {
    const c = assertIdent(col);
    const cleanOp = op.trim().toLowerCase();
    if (cleanOp === "is" && val === null) {
      this.whereClauses.push({ sql: `\`${c}\` IS NOT NULL`, params: [] });
    } else if (cleanOp === "is" && typeof val === "boolean") {
      this.whereClauses.push({ sql: `(\`${c}\` IS NULL OR \`${c}\` <> ?)`, params: [val ? 1 : 0] });
    } else if (cleanOp === "eq") {
      this.whereClauses.push({
        sql: `(\`${c}\` IS NULL OR \`${c}\` <> ?)`,
        params: [serializeValue(this.table, c, val)],
      });
    } else if (cleanOp === "in") {
      const list = parseListLiteral(val);
      if (list.length === 0) return this;
      const placeholders = list.map(() => "?").join(", ");
      this.whereClauses.push({
        sql: `(\`${c}\` IS NULL OR \`${c}\` NOT IN (${placeholders}))`,
        params: list.map((item) => serializeValue(this.table, c, item)),
      });
    } else {
      throw new Error(`[MySQL Query Error]: Unsupported .not() operator "${op}"`);
    }
    return this;
  }

  or(expr: string): this {
    this.whereClauses.push(parseOrExpression(this.table, expr));
    return this;
  }

  orEquals(pairs: Array<[string, string | number | null | undefined]>): this {
    const parts: string[] = [];
    const params: unknown[] = [];

    for (const [col, val] of pairs) {
      const cleanCol = assertIdent(col);
      if (val === null || val === undefined) continue;
      if (typeof val === "string" && val.trim() === "") continue;
      parts.push(`\`${cleanCol}\` = ?`);
      params.push(serializeValue(this.table, cleanCol, val));
    }

    if (parts.length === 0) {
      throw new Error("[MySQL Query Error]: Empty .orEquals() predicate is forbidden");
    }

    this.whereClauses.push({
      sql: `(${parts.join(" OR ")})`,
      params,
    });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }): this {
    this.orderClauses.push({
      col: assertIdent(col),
      asc: opts?.ascending !== false,
    });
    return this;
  }

  limit(n: number): this {
    if (Number.isFinite(n) && n >= 0) {
      this.limitCount = Math.floor(n);
    }
    return this;
  }

  range(from: number, to: number): this {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.rangeOffset = start;
    this.limitCount = end - start + 1;
    return this;
  }

  single(): this {
    this.rowMode = "single";
    return this;
  }

  maybeSingle(): this {
    this.rowMode = "maybeSingle";
    return this;
  }

  // biome-ignore lint/suspicious/noThenProperty: Implements PromiseLike<DbResponse> for chainable query awaits.
  then<TResult1 = DbResponse<any>, TResult2 = never>(
    onfulfilled?: ((value: DbResponse<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled ?? undefined, onrejected ?? undefined);
  }

  private buildSelectList(): string {
    const raw = this.selectCols.trim();
    if (!raw || raw === "*") return "*";
    const cols = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((part) => {
        if (part === "*") return "*";
        return quoteIdent(part);
      });
    return cols.length > 0 ? cols.join(", ") : "*";
  }

  private buildWhereSql(): { sql: string; params: unknown[] } {
    if (this.whereClauses.length === 0) return { sql: "", params: [] };
    return {
      sql: ` WHERE ${this.whereClauses.map((w) => w.sql).join(" AND ")}`,
      params: this.whereClauses.flatMap((w) => w.params),
    };
  }

  private buildOrderLimitSql(): { sql: string; params: unknown[] } {
    let sql = "";
    const params: unknown[] = [];
    if (this.orderClauses.length > 0) {
      sql += ` ORDER BY ${this.orderClauses.map((o) => `\`${o.col}\` ${o.asc ? "ASC" : "DESC"}`).join(", ")}`;
    }
    if (this.limitCount !== null) {
      sql += " LIMIT ?";
      params.push(this.limitCount);
    }
    if (this.rangeOffset !== null) {
      if (this.limitCount === null) sql += " LIMIT 18446744073709551615";
      sql += " OFFSET ?";
      params.push(this.rangeOffset);
    }
    return { sql, params };
  }

  private formatRows(rows: Record<string, any>[]): DbResponse<any> {
    const deserialized = rows.map((r) => deserializeRow(this.table, r));
    if (this.rowMode === "single") {
      if (deserialized.length === 0) {
        return { data: null, error: { message: "No rows returned", code: "PGRST116" } };
      }
      if (deserialized.length > 1) {
        return { data: null, error: { message: "Multiple rows returned for single()", code: "PGRST116" } };
      }
      return { data: deserialized[0], error: null };
    }
    if (this.rowMode === "maybeSingle") {
      return { data: deserialized[0] ?? null, error: null };
    }
    return { data: deserialized, error: null };
  }

  private async execute(): Promise<DbResponse<any>> {
    try {
      if (this.op === "select") return await this.runSelect();
      if (this.op === "insert") return await this.runInsert(false);
      if (this.op === "upsert") return await this.runInsert(true);
      if (this.op === "update") return await this.runUpdate();
      if (this.op === "delete") return await this.runDelete();
      return { data: null, error: { message: `Unsupported operation ${this.op}` } };
    } catch (err) {
      return { data: null, error: normalizeMysqlError(err) };
    }
  }

  private async runSelect(): Promise<DbResponse<any>> {
    if (this.emptyInShortCircuit) {
      if (this.headOnly) return { data: null, count: 0, error: null };
      if (this.rowMode === "single") return { data: null, error: { message: "No rows returned", code: "PGRST116" } };
      if (this.rowMode === "maybeSingle") return { data: null, error: null };
      return { data: [], count: this.wantCountExact ? 0 : undefined, error: null };
    }

    const where = this.buildWhereSql();
    let count: number | null | undefined;
    if (this.wantCountExact) {
      const [cntRows] = await this.getPool().query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM \`${this.table}\`${where.sql}`,
        where.params as any[],
      );
      count = Number(cntRows[0]?.cnt ?? 0);
      if (this.headOnly) {
        return { data: null, count, error: null };
      }
    }

    const selectCols = this.buildSelectList();
    const tail = this.buildOrderLimitSql();
    const sql = `SELECT ${selectCols} FROM \`${this.table}\`${where.sql}${tail.sql}`;
    const [rows] = await this.getPool().query<RowDataPacket[]>(sql, [...where.params, ...tail.params] as any[]);
    const formatted = this.formatRows(rows as Record<string, any>[]);
    if (this.wantCountExact) formatted.count = count;
    return formatted;
  }

  private async runInsert(isUpsert: boolean): Promise<DbResponse<any>> {
    if (this.payloadRows.length === 0) {
      return this.formatRows([]);
    }

    const meta = MYSQL_TABLE_META[this.table];
    const normalizedRows = this.payloadRows.map((raw) => {
      let row = this.table === "orders" ? syncOrderDualColumns(raw, true) : { ...raw };
      if (meta?.uuidPk && (!row.id || row.id === "")) {
        row = { id: crypto.randomUUID(), ...row };
      }
      return row;
    });

    const allCols = Array.from(
      new Set(
        normalizedRows.flatMap((r) =>
          Object.entries(r)
            .filter(([, v]) => v !== undefined)
            .map(([k]) => assertIdent(k)),
        ),
      ),
    );

    if (allCols.length === 0) {
      throw new Error(`[MySQL Query Error]: Cannot ${isUpsert ? "upsert" : "insert"} empty row into "${this.table}".`);
    }

    const quotedCols = allCols.map((c) => `\`${c}\``).join(", ");
    const rowPlaceholders = `(${allCols.map(() => "?").join(", ")})`;
    const allPlaceholders = normalizedRows.map(() => rowPlaceholders).join(", ");
    const params: unknown[] = [];

    for (const row of normalizedRows) {
      for (const col of allCols) {
        params.push(serializeValue(this.table, col, row[col]));
      }
    }

    let sql = `INSERT${this.ignoreDuplicates ? " IGNORE" : ""} INTO \`${this.table}\` (${quotedCols}) VALUES ${allPlaceholders}`;

    if (isUpsert && !this.ignoreDuplicates) {
      const conflictSet = new Set(this.onConflictCols.length > 0 ? this.onConflictCols : meta?.pkCols || ["id"]);
      const updatableCols = allCols.filter(
        (c) => !conflictSet.has(c) && c !== "created_at" && (meta?.uuidPk ? c !== "id" : true),
      );
      if (updatableCols.length > 0) {
        sql += ` ON DUPLICATE KEY UPDATE ${updatableCols.map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(", ")}`;
      } else {
        const firstCol = allCols[0];
        sql += ` ON DUPLICATE KEY UPDATE \`${firstCol}\` = \`${firstCol}\``;
      }
    }

    await this.getPool().execute<ResultSetHeader>(sql, params as any[]);

    if (!this.wantReturning) {
      return { data: null, error: null };
    }

    const selectCols = this.buildSelectList();
    // Fetch newly inserted/upserted rows back cleanly
    const lookupCols =
      isUpsert && this.onConflictCols.length > 0
        ? this.onConflictCols
        : meta?.pkCols?.every((k) => normalizedRows.every((r) => r[k] !== undefined))
          ? [...meta.pkCols]
          : [];

    if (lookupCols.length === 1) {
      const col = lookupCols[0];
      const vals = normalizedRows.map((r) => serializeValue(this.table, col, r[col]));
      const [fetched] = await this.getPool().query<RowDataPacket[]>(
        `SELECT ${selectCols} FROM \`${this.table}\` WHERE \`${col}\` IN (${vals.map(() => "?").join(", ")})`,
        vals as any[],
      );
      return this.formatRows(fetched as Record<string, any>[]);
    }

    if (lookupCols.length > 1) {
      const tupleConds = normalizedRows
        .map(() => `(${lookupCols.map((c) => `\`${c}\` = ?`).join(" AND ")})`)
        .join(" OR ");
      const tupleParams = normalizedRows.flatMap((r) => lookupCols.map((c) => serializeValue(this.table, c, r[c])));
      const [fetched] = await this.getPool().query<RowDataPacket[]>(
        `SELECT ${selectCols} FROM \`${this.table}\` WHERE ${tupleConds}`,
        tupleParams as any[],
      );
      return this.formatRows(fetched as Record<string, any>[]);
    }

    return this.formatRows(normalizedRows);
  }

  private async runUpdate(): Promise<DbResponse<any>> {
    if (!this.updatePatch) throw new Error("[MySQL Query Error]: Missing update payload.");
    if (this.emptyInShortCircuit) {
      return this.wantReturning ? this.formatRows([]) : { data: null, error: null };
    }

    const rawPatch = this.table === "orders" ? syncOrderDualColumns(this.updatePatch, false) : { ...this.updatePatch };
    const entries = Object.entries(rawPatch).filter(([, v]) => v !== undefined);
    if (entries.length === 0) {
      return this.wantReturning ? this.runSelect() : { data: null, error: null };
    }

    const setSql = entries.map(([col]) => `\`${assertIdent(col)}\` = ?`).join(", ");
    const setParams = entries.map(([col, val]) => serializeValue(this.table, col, val));
    const where = this.buildWhereSql();

    if (!this.wantReturning) {
      await this.getPool().execute<ResultSetHeader>(`UPDATE \`${this.table}\` SET ${setSql}${where.sql}`, [
        ...setParams,
        ...where.params,
      ] as any[]);
      return { data: null, error: null };
    }

    const meta = MYSQL_TABLE_META[this.table];
    const pkCols = meta?.pkCols?.length ? [...meta.pkCols] : ["id"];
    const selectCols = this.buildSelectList();

    // Atomic FOR UPDATE + UPDATE + re-SELECT preserves Postgres UPDATE ... RETURNING lease semantics
    const updatedRows = await withTransaction(async (conn) => {
      const pkSelect = pkCols.map((c) => `\`${c}\``).join(", ");
      const limitClause = this.limitCount !== null ? ` LIMIT ${this.limitCount}` : "";
      const [locked] = await conn.query<RowDataPacket[]>(
        `SELECT ${pkSelect} FROM \`${this.table}\`${where.sql}${limitClause} FOR UPDATE`,
        where.params as any[],
      );
      if (!locked || locked.length === 0) return [] as Record<string, any>[];

      let targetWhere = "";
      let targetParams: unknown[] = [];
      if (pkCols.length === 1) {
        const pk = pkCols[0];
        const ids = locked.map((r) => serializeValue(this.table, pk, r[pk]));
        targetWhere = ` WHERE \`${pk}\` IN (${ids.map(() => "?").join(", ")})`;
        targetParams = ids;
      } else {
        targetWhere = ` WHERE ${locked.map(() => `(${pkCols.map((c) => `\`${c}\` = ?`).join(" AND ")})`).join(" OR ")}`;
        targetParams = locked.flatMap((r) => pkCols.map((c) => serializeValue(this.table, c, r[c])));
      }

      await conn.execute<ResultSetHeader>(`UPDATE \`${this.table}\` SET ${setSql}${targetWhere}`, [
        ...setParams,
        ...targetParams,
      ] as any[]);
      const [fresh] = await conn.query<RowDataPacket[]>(
        `SELECT ${selectCols} FROM \`${this.table}\`${targetWhere}`,
        targetParams as any[],
      );
      return fresh as Record<string, any>[];
    });

    return this.formatRows(updatedRows);
  }

  private async runDelete(): Promise<DbResponse<any>> {
    if (this.emptyInShortCircuit) {
      return this.wantReturning ? this.formatRows([]) : { data: null, error: null };
    }
    const where = this.buildWhereSql();

    if (!this.wantReturning) {
      await this.getPool().execute<ResultSetHeader>(`DELETE FROM \`${this.table}\`${where.sql}`, where.params as any[]);
      return { data: null, error: null };
    }

    const selectCols = this.buildSelectList();
    const deletedRows = await withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT ${selectCols} FROM \`${this.table}\`${where.sql} FOR UPDATE`,
        where.params as any[],
      );
      if (rows.length > 0) {
        await conn.execute<ResultSetHeader>(`DELETE FROM \`${this.table}\`${where.sql}`, where.params as any[]);
      }
      return rows as Record<string, any>[];
    });
    return this.formatRows(deletedRows);
  }
}

export class MysqlCompatClient {
  constructor(private readonly getPool: () => Pool = getMysqlPool) {}

  from(table: string): MysqlTableQueryBuilder {
    return new MysqlTableQueryBuilder(this.getPool, table);
  }
}

export function getDatabaseClient(): MysqlCompatClient {
  if (!compatClientInstance) {
    compatClientInstance = new MysqlCompatClient(getMysqlPool);
  }
  return compatClientInstance;
}

export const dbServer = new Proxy({} as MysqlCompatClient, {
  get(_target, prop) {
    const client = getDatabaseClient();
    const val = (client as any)[prop];
    return typeof val === "function" ? val.bind(client) : val;
  },
});

export function __testResetDatabaseInstance(): void {
  poolInstance = null;
  compatClientInstance = null;
  usingMockClient = false;
}

export function __testSetDatabaseClient(customClient: any): void {
  compatClientInstance = customClient;
  usingMockClient = Boolean(customClient);
}
