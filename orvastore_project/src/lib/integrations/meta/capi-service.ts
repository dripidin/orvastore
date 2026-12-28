/**
 * ORVA Store — Meta Conversions API (CAPI) Durable Outbox, Crypto & Lifecycle Service
 *
 * Security & Correctness Invariants:
 * 1. AES-256-GCM encryption for stored CAPI access tokens (`v1:<iv>:<tag>:<ciphertext>`).
 * 2. Never logs raw CAPI tokens, encryption keys, or plaintext customer PII.
 * 3. Uses modern Graph API (`v25.0` default, configurable) with `Authorization: Bearer <token>`.
 * 4. Sends currency `USD` with net `subtotal` converted from DZD (`DZD / rate`, default `245`).
 * 5. Enqueues `Purchase` (`purchase:<orderNumber>`) ONCE on real storefront order creation
 *    (or once when an admin rescues a quarantined spam order), sharing `purchase:<orderNumber>`
 *    with the browser pixel for deduplication. Status changes never emit conversion events.
 *    `OrderDelivered` stays active unless disabled in `site_settings`.
 * 6. TikTok Lead Generation orders are strictly excluded from Meta CAPI.
 *
 * SERVER-ONLY MODULE: Never import into Client Components.
 */

import {
  applyOrEquals,
  getDatabaseClient,
  isDatabaseConfigured,
  type Json,
  type MetaConversionEvent,
  type MetaOutboxStatus,
  sanitizeOrIdentifier,
} from "@/lib/db";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { fallbackSettingsStore } from "@/lib/settings/settings-store";

import {
  buildMetaDeliveredEventId,
  buildMetaOrderCustomData,
  buildMetaPurchaseEventId,
  DEFAULT_META_USD_TO_DZD_RATE,
} from "./custom-data";
import {
  buildMetaUserData,
  type MetaUserData,
  sanitizeEventSourceUrl,
  sha256Hex,
  validateMetaFbcPayload,
} from "./hashing";
import crypto from "node:crypto";

export const DEFAULT_META_API_VERSION = "v25.0";
export { DEFAULT_META_USD_TO_DZD_RATE };
export const META_CAPI_HTTP_TIMEOUT_MS = 4_000;
export const META_OUTBOX_LEASE_SECONDS = 60;
export const META_MAX_ATTEMPTS = 8;
export const META_MAX_EVENT_AGE_SECONDS = Math.floor(6.8 * 24 * 60 * 60);
export const META_CAPI_CUTOVER_ISO = "2026-12-20T13:30:00Z";
export const META_CAPI_CUTOVER_MS = Date.parse(META_CAPI_CUTOVER_ISO);

const ENCRYPTION_VERSION = 1;
const ENVELOPE_PREFIX = `v${ENCRYPTION_VERSION}`;
const AES_ALGORITHM = "aes-256-gcm";
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;
const REQUIRED_KEY_BYTES = 32;

const PIXEL_ID_REGEX = /^\d{12,20}$/;
const API_VERSION_REGEX = /^v\d{2,3}\.\d$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETRY_BACKOFF_SECONDS = [60, 300, 900, 3600, 21600, 21600, 21600];

export type MetaEncryptionErrorCode =
  | "EMPTY_TOKEN"
  | "MISSING_KEY"
  | "INVALID_KEY"
  | "MALFORMED_ENVELOPE"
  | "DECRYPT_FAILED";

export type MetaTokenDecryptionStatus =
  | "healthy"
  | "not_configured"
  | "missing_encryption_key"
  | "invalid_encryption_key"
  | "decrypt_failed";

export class MetaEncryptionConfigError extends Error {
  public readonly causeError?: unknown;
  public readonly code: MetaEncryptionErrorCode;

  constructor(message: string, causeError?: unknown, code: MetaEncryptionErrorCode = "DECRYPT_FAILED") {
    super(message);
    this.name = "MetaEncryptionConfigError";
    this.causeError = causeError;
    this.code = code;
  }
}

export interface ServerMetaConfig {
  pixelId: string;
  capiToken: string;
  hasCapiToken: boolean;
  capiTokenMask: string;
  testEventCode: string;
  apiVersion: string;
  usdToDzdRate: number;
  enabled: boolean;
  capiEnabled: boolean;
  orderDeliveredEnabled: boolean;
  scope: "all" | "selected";
  pages: string[];
  isDemoMode: boolean;
  tokenSource: "encrypted_db" | "legacy_db" | "env" | "none";
  hasEncryptedTokenInDb: boolean;
  encryptionKeyConfigured: boolean;
  encryptionKeyStatus: "env" | "dev_fallback" | "missing" | "invalid";
  tokenDecryptionStatus: MetaTokenDecryptionStatus;
  tokenDecryptionError: string | null;
}

export interface MetaOrderCreatedInput {
  orderNumber: string;
  orderId?: string;
  customerName?: string | null;
  customerPhone?: string | null;
  customerPhone2?: string | null;
  email?: string | null;
  wilayaCode?: number | null;
  wilayaName?: string | null;
  communeName?: string | null;
  postalCode?: string | null;
  packId?: string | null;
  productName?: string | null;
  subtotal?: number | null;
  totalPayable?: number | null;
  fbclid?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  visitorId?: string | null;
  clientIp?: string | null;
  clientUserAgent?: string | null;
  eventSourceUrl?: string | null;
  createdAt?: string | Date | number | null;
  importSource?: string | null;
  attributionSource?: string | null;
  idempotencyKey?: string | null;
  source?: string | null;
  isSpam?: boolean | null;
  metadata?: Record<string, unknown> | null;
}

export interface MetaOrderStatusChangedInput {
  orderId: string;
  previousStatus?: string | null;
  nextStatus: string;
  occurredAt?: string | Date | number | null;
  statusSource?: string | null;
  orderSnapshot?: Partial<MetaOrderCreatedInput> & Record<string, unknown>;
}

export interface MetaDispatchOptions {
  fetchImpl?: typeof fetch;
  immediateDispatch?: boolean;
}

export interface MetaEnqueueResult {
  enqueued: boolean;
  duplicate?: boolean;
  skipped?: boolean;
  stale?: boolean;
  reason?: string;
  error?: string;
  eventName?: string;
  eventId?: string;
  outboxId?: string;
  status?: MetaOutboxStatus;
  httpStatus?: number;
  fbtraceId?: string | null;
}

export interface ResolvedEventTiming {
  eventTime: number;
  stale: boolean;
  adjusted: boolean;
  reason?: string;
}

export interface MetaOutboxHealthSummary {
  available: boolean;
  totalSampled: number;
  byStatus: Record<MetaOutboxStatus, number>;
  dueRetryCount: number;
  expiredLeaseCount: number;
  oldestPendingAt: string | null;
  lastSentAt: string | null;
}

export interface MetaOutboxFlushOptions {
  limit?: number;
  timeBudgetMs?: number;
  fetchImpl?: typeof fetch;
}

export interface MetaOutboxFlushResult {
  claimed: number;
  sent: number;
  retried: number;
  permanentFailed: number;
  skipped: number;
  errors: Array<{ id: string; eventId: string; error: string }>;
  skippedReason?: string;
}

export interface SendTestMetaEventOverrides {
  pixelId?: string;
  capiToken?: string;
  testEventCode?: string;
  apiVersion?: string;
  eventSourceUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface SendTestMetaEventResult {
  success: boolean;
  configured: boolean;
  pixelId?: string;
  capiConfigured: boolean;
  apiVersion: string;
  testEventCode?: string;
  httpStatus?: number;
  eventsReceived?: number;
  fbtraceId?: string;
  message: string;
}

export interface MetaOutboxEventDto {
  id: string;
  eventName: string;
  eventId: string;
  orderId: string | null;
  pixelId: string;
  actionSource: string;
  eventTime: number;
  eventSourceUrl: string | null;
  matchedFields: string[];
  matchedFieldCount: number;
  customData: Json;
  testEventCode: string | null;
  status: MetaOutboxStatus;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt: string;
  httpStatus: number | null;
  metaEventsReceived: number | null;
  metaFbtraceId: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RetryMetaOutboxResult {
  success: boolean;
  alreadySent?: boolean;
  error?: string;
  event?: MetaOutboxEventDto;
}

// ── 1. AES-256-GCM Token Encryption & Masking ────────────────────────────────

function hasSufficientKeyEntropy(keyBuf: Buffer): boolean {
  if (keyBuf.length !== REQUIRED_KEY_BYTES) return false;
  return new Set<number>(keyBuf).size >= 8;
}

function decodeEncryptionKeyMaterial(raw: string): Buffer {
  let keyBuf: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    keyBuf = Buffer.from(raw, "hex");
  } else if (/^[A-Za-z0-9+/=_-]{43,48}$/.test(raw)) {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(normalized, "base64");
    if (decoded.length === REQUIRED_KEY_BYTES) {
      keyBuf = decoded;
    }
  }

  if (!keyBuf || keyBuf.length !== REQUIRED_KEY_BYTES) {
    throw new MetaEncryptionConfigError(
      "META_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 32-byte base64).",
      undefined,
      "INVALID_KEY",
    );
  }
  if (!hasSufficientKeyEntropy(keyBuf)) {
    throw new MetaEncryptionConfigError(
      "META_TOKEN_ENCRYPTION_KEY failed entropy validation (trivial or repeated-byte key rejected).",
      undefined,
      "INVALID_KEY",
    );
  }
  return keyBuf;
}

/**
 * Resolves the 32-byte AES-256-GCM key from `META_TOKEN_ENCRYPTION_KEY` (or fallback
 * `TIKTOK_TOKEN_ENCRYPTION_KEY`). Fails closed in production when missing or malformed.
 */
export function resolveMetaEncryptionKey(explicitKey?: string): Buffer {
  const raw = (
    explicitKey ??
    (process.env.META_TOKEN_ENCRYPTION_KEY || process.env.TIKTOK_TOKEN_ENCRYPTION_KEY || "")
  ).trim();

  if (raw) {
    return decodeEncryptionKeyMaterial(raw);
  }

  if (process.env.NODE_ENV !== "production") {
    const devSeed =
      process.env.ADMIN_JWT_SECRET?.trim() ||
      process.env.ADMIN_PASSWORD?.trim() ||
      "orva-meta-capi-nonprod-fallback-key";
    return crypto.createHash("sha256").update(devSeed, "utf8").digest();
  }

  throw new MetaEncryptionConfigError(
    "META_TOKEN_ENCRYPTION_KEY (or TIKTOK_TOKEN_ENCRYPTION_KEY) is required in production.",
    undefined,
    "MISSING_KEY",
  );
}

/** Inspects Meta encryption key readiness without returning or logging any key bytes. */
export function inspectMetaEncryptionKeyStatus(): {
  configured: boolean;
  status: "env" | "dev_fallback" | "missing" | "invalid";
  error: string | null;
} {
  const raw = (process.env.META_TOKEN_ENCRYPTION_KEY || process.env.TIKTOK_TOKEN_ENCRYPTION_KEY || "").trim();
  if (!raw) {
    if (process.env.NODE_ENV !== "production") {
      return { configured: true, status: "dev_fallback", error: null };
    }
    return {
      configured: false,
      status: "missing",
      error: "META_TOKEN_ENCRYPTION_KEY (or TIKTOK_TOKEN_ENCRYPTION_KEY) is missing in production.",
    };
  }
  try {
    decodeEncryptionKeyMaterial(raw);
    return { configured: true, status: "env", error: null };
  } catch (err) {
    return {
      configured: false,
      status: "invalid",
      error: err instanceof Error ? err.message : "Invalid encryption key format.",
    };
  }
}

/** Encrypts a Meta CAPI token using AES-256-GCM (`v1:<iv>:<tag>:<ciphertext>`). */
export function encryptMetaToken(plaintext: string, explicitKey?: string): string {
  const clean = typeof plaintext === "string" ? plaintext.trim() : "";
  if (!clean) {
    throw new MetaEncryptionConfigError("Cannot encrypt an empty Meta CAPI token.", undefined, "EMPTY_TOKEN");
  }

  const key = resolveMetaEncryptionKey(explicitKey);
  const iv = crypto.randomBytes(IV_BYTE_LENGTH);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH,
  });

  const ciphertext = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(":");
}

/** Decrypts and authenticates an AES-256-GCM Meta CAPI token envelope. */
export function decryptMetaToken(envelope: string, explicitKey?: string): string {
  if (!envelope || typeof envelope !== "string") {
    throw new MetaEncryptionConfigError(
      "Encrypted Meta token envelope is missing or invalid.",
      undefined,
      "MALFORMED_ENVELOPE",
    );
  }

  const parts = envelope.trim().split(":");
  if (parts.length !== 4 || parts[0] !== ENVELOPE_PREFIX) {
    throw new MetaEncryptionConfigError(
      "Unsupported or malformed Meta encrypted token envelope.",
      undefined,
      "MALFORMED_ENVELOPE",
    );
  }

  const [, ivPart, tagPart, dataPart] = parts;
  if (!ivPart || !tagPart || !dataPart) {
    throw new MetaEncryptionConfigError("Incomplete Meta encrypted token envelope.", undefined, "MALFORMED_ENVELOPE");
  }

  const key = resolveMetaEncryptionKey(explicitKey);
  const iv = Buffer.from(ivPart, "base64url");
  const authTag = Buffer.from(tagPart, "base64url");
  const ciphertext = Buffer.from(dataPart, "base64url");

  if (iv.length !== IV_BYTE_LENGTH || authTag.length !== AUTH_TAG_BYTE_LENGTH || ciphertext.length === 0) {
    throw new MetaEncryptionConfigError(
      "Invalid IV, authentication tag, or ciphertext length in token envelope.",
      undefined,
      "MALFORMED_ENVELOPE",
    );
  }

  try {
    const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_BYTE_LENGTH,
    });
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    if (!plaintext) {
      throw new Error("Empty decrypted plaintext");
    }
    return plaintext;
  } catch (err) {
    throw new MetaEncryptionConfigError(
      "Failed to decrypt or authenticate stored Meta CAPI token (key mismatch or tampering).",
      err,
      "DECRYPT_FAILED",
    );
  }
}

/** Returns a safe masked representation (e.g. `EAAB••••WXYZ`) for UI/API display. */
export function maskMetaToken(token?: string | null): string {
  const clean = typeof token === "string" ? token.trim() : "";
  if (!clean) return "";
  if (clean.length <= 8) return "•".repeat(clean.length);
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

/** Detects whether a submitted string is already a UI mask placeholder rather than a raw token. */
export function isMaskedMetaToken(token?: string | null): boolean {
  const clean = typeof token === "string" ? token.trim() : "";
  return clean.includes("••••") || /^[•]+$/.test(clean);
}

// ── 2. Config Resolution & Guards ────────────────────────────────────────────

export function sanitizeMetaPixelId(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return PIXEL_ID_REGEX.test(trimmed) ? trimmed : "";
}

export function normalizeMetaApiVersion(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed || trimmed === "v19.0") return DEFAULT_META_API_VERSION;
  return API_VERSION_REGEX.test(trimmed) ? trimmed : DEFAULT_META_API_VERSION;
}

export function normalizeUsdToDzdRate(raw?: unknown): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_META_USD_TO_DZD_RATE;
}

export function isServerDemoMode(): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return (
    process.env.ORVA_DEMO_MODE === "true" ||
    process.env.SPEAR_DEMO_MODE === "true" ||
    process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE === "true"
  );
}

interface DbQueryError {
  code?: string;
  message?: string;
}

interface DbQueryResult<T = unknown> {
  data?: T | null;
  error?: DbQueryError | null;
}

interface DbQueryBuilder {
  select: (cols?: string) => DbQueryBuilder;
  insert: (payload: Record<string, unknown>) => DbQueryBuilder;
  update: (patch: Record<string, unknown>) => DbQueryBuilder;
  eq: (col: string, val: unknown) => DbQueryBuilder;
  not: (col: string, op: string, val: unknown) => DbQueryBuilder;
  in: (col: string, vals: unknown[]) => DbQueryBuilder;
  lt: (col: string, val: unknown) => DbQueryBuilder;
  lte: (col: string, val: unknown) => DbQueryBuilder;
  or: (filter: string) => DbQueryBuilder;
  order: (col: string, opts?: { ascending?: boolean }) => DbQueryBuilder;
  limit: (n: number) => DbQueryBuilder;
  single: () => Promise<DbQueryResult<Record<string, unknown>>>;
  maybeSingle: () => Promise<DbQueryResult<Record<string, unknown>>>;
  then: PromiseLike<DbQueryResult<Record<string, unknown>[]>>["then"];
}

interface DbClient {
  from: (table: string) => DbQueryBuilder;
}

function getSafeSupabaseClient(): DbClient | null {
  try {
    if (!isDatabaseConfigured()) return null;
    return getDatabaseClient() as unknown as DbClient;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function pickNonEmptyString(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    }
  }
  return "";
}

/**
 * Resolves full server-side Meta CAPI configuration from `site_settings` + env fallbacks.
 * Server-only: callers exposing config to browsers MUST strip `capiToken`.
 */
export async function getServerMetaConfig(): Promise<ServerMetaConfig> {
  let row: Record<string, unknown> | null = null;
  const supabase = getSafeSupabaseClient();
  if (supabase) {
    try {
      const { data } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();
      if (data && typeof data === "object") {
        row = data;
      }
    } catch {
      row = null;
    }
  }

  const integrationsJson = asRecord(row?.integrations);
  const metaJson = asRecord(integrationsJson.meta);

  const pixelId =
    [
      row?.meta_pixel_id,
      metaJson.pixel_id,
      process.env.META_PIXEL_ID,
      process.env.NEXT_PUBLIC_META_PIXEL_ID,
      fallbackSettingsStore.metaPixel.pixelId,
    ]
      .map((val) => (typeof val === "string" ? sanitizeMetaPixelId(val) : ""))
      .find(Boolean) ?? "";

  let capiToken = "";
  let tokenSource: ServerMetaConfig["tokenSource"] = "none";
  const keyStatus = inspectMetaEncryptionKeyStatus();

  const encryptedEnvelope =
    typeof row?.meta_capi_token_encrypted === "string" ? row.meta_capi_token_encrypted.trim() : "";
  const hasEncryptedTokenInDb = Boolean(encryptedEnvelope);
  let tokenDecryptionStatus: MetaTokenDecryptionStatus = "not_configured";
  let tokenDecryptionError: string | null = null;

  if (encryptedEnvelope) {
    try {
      capiToken = decryptMetaToken(encryptedEnvelope);
      tokenSource = "encrypted_db";
      tokenDecryptionStatus = "healthy";
    } catch (err) {
      capiToken = "";
      if (err instanceof MetaEncryptionConfigError) {
        if (err.code === "MISSING_KEY") tokenDecryptionStatus = "missing_encryption_key";
        else if (err.code === "INVALID_KEY") tokenDecryptionStatus = "invalid_encryption_key";
        else tokenDecryptionStatus = "decrypt_failed";
      } else {
        tokenDecryptionStatus = "decrypt_failed";
      }
      tokenDecryptionError = sanitizeErrorMessage(
        err instanceof Error ? err.message : "Meta CAPI token decrypt failed",
      );
    }
  }

  if (!capiToken) {
    const legacyPlain = pickNonEmptyString(row?.meta_capi_token, metaJson.capi_token);
    if (legacyPlain && !isMaskedMetaToken(legacyPlain)) {
      capiToken = legacyPlain;
      tokenSource = "legacy_db";
      if (!hasEncryptedTokenInDb) tokenDecryptionStatus = "healthy";
    }
  }

  if (!capiToken) {
    const fallbackPlain = (fallbackSettingsStore.metaPixel.capiToken || "").trim();
    if (fallbackPlain && !isMaskedMetaToken(fallbackPlain)) {
      capiToken = fallbackPlain;
      tokenSource = "env";
      if (!hasEncryptedTokenInDb) tokenDecryptionStatus = "healthy";
    }
  }

  if (!capiToken) {
    const envToken = (process.env.META_CAPI_TOKEN || "").trim();
    if (envToken) {
      capiToken = envToken;
      tokenSource = "env";
      if (!hasEncryptedTokenInDb) tokenDecryptionStatus = "healthy";
    }
  }

  if (hasEncryptedTokenInDb && tokenDecryptionStatus !== "healthy") {
    console.error(
      "[Meta CAPI Config Error]",
      JSON.stringify({
        event: "meta_capi_token_decrypt_failed",
        tokenDecryptionStatus,
        encryptionKeyStatus: keyStatus.status,
        hasFallbackToken: Boolean(capiToken),
        fallbackTokenSource: tokenSource,
        message: tokenDecryptionError,
      }),
    );
  }

  const testEventCode = pickNonEmptyString(
    row?.meta_test_event_code,
    metaJson.test_event_code,
    fallbackSettingsStore.metaPixel.testEventCode,
    process.env.META_TEST_EVENT_CODE,
  );

  const apiVersion = normalizeMetaApiVersion(
    pickNonEmptyString(row?.meta_capi_api_version, metaJson.api_version, process.env.META_CAPI_API_VERSION),
  );

  const usdToDzdRate =
    [row?.meta_usd_to_dzd_rate, metaJson.usd_to_dzd_rate]
      .map((v) => Number(v))
      .find((n) => Number.isFinite(n) && n > 0) ?? DEFAULT_META_USD_TO_DZD_RATE;

  const parseExplicitBoolean = (val: unknown): boolean | undefined => {
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const low = val.trim().toLowerCase();
      if (low === "true") return true;
      if (low === "false") return false;
    }
    return undefined;
  };

  const dbPixelConfigured = Boolean(
    row &&
      (sanitizeMetaPixelId(typeof row.meta_pixel_id === "string" ? row.meta_pixel_id : "") ||
        sanitizeMetaPixelId(typeof metaJson.pixel_id === "string" ? metaJson.pixel_id : "")),
  );
  const dbTokenConfigured = Boolean(
    row &&
      (hasEncryptedTokenInDb ||
        Boolean(
          pickNonEmptyString(
            typeof row.meta_capi_token === "string" && !isMaskedMetaToken(row.meta_capi_token)
              ? row.meta_capi_token
              : "",
            typeof metaJson.capi_token === "string" && !isMaskedMetaToken(metaJson.capi_token)
              ? metaJson.capi_token
              : "",
          ),
        )),
  );
  const hasConfiguredDbRow = dbPixelConfigured || dbTokenConfigured;

  const explicitEnabled = parseExplicitBoolean(metaJson.enabled);
  const explicitCapiEnabled = parseExplicitBoolean(metaJson.capi_enabled);
  const explicitOrderDeliveredEnabled =
    parseExplicitBoolean(metaJson.order_delivered_enabled) ?? parseExplicitBoolean(metaJson.send_order_delivered);
  const orderDeliveredEnabled = explicitOrderDeliveredEnabled !== false;

  const isUntouchedSeedMetaPlaceholder =
    !hasConfiguredDbRow &&
    metaJson.enabled === undefined &&
    metaJson.pixel_id === "" &&
    metaJson.capi_token === "" &&
    metaJson.capi_enabled === false;

  const enabled = hasConfiguredDbRow
    ? (explicitEnabled ?? true)
    : (explicitEnabled ?? fallbackSettingsStore.metaPixel.enabled !== false);

  let capiEnabled: boolean;
  if (hasConfiguredDbRow) {
    capiEnabled = explicitCapiEnabled ?? true;
  } else if (isUntouchedSeedMetaPlaceholder) {
    capiEnabled = fallbackSettingsStore.metaPixel.capiEnabled !== false;
  } else if (explicitCapiEnabled !== undefined) {
    capiEnabled = explicitCapiEnabled;
  } else {
    capiEnabled = fallbackSettingsStore.metaPixel.capiEnabled !== false;
  }

  const scope = metaJson.scope === "selected" ? "selected" : fallbackSettingsStore.metaPixel.scope;
  const pages = Array.isArray(metaJson.pages)
    ? metaJson.pages.map((p) => String(p))
    : fallbackSettingsStore.metaPixel.pages;

  return {
    pixelId,
    capiToken,
    hasCapiToken: Boolean(capiToken),
    capiTokenMask: maskMetaToken(capiToken),
    testEventCode,
    apiVersion,
    usdToDzdRate,
    enabled,
    capiEnabled,
    orderDeliveredEnabled,
    scope,
    pages,
    isDemoMode: isServerDemoMode(),
    tokenSource,
    hasEncryptedTokenInDb,
    encryptionKeyConfigured: keyStatus.configured,
    encryptionKeyStatus: keyStatus.status,
    tokenDecryptionStatus,
    tokenDecryptionError,
  };
}

// ── 3. Internal Outbox Persistence & Dispatch Helpers ────────────────────────

function isTikTokLeadGenOrder(order: Record<string, unknown>): boolean {
  const importSource = String(order.importSource ?? order.import_source ?? "")
    .trim()
    .toLowerCase();
  if (
    importSource === "tiktok_lead_gen" ||
    importSource === "tiktok_instant_form" ||
    importSource.startsWith("tiktok")
  ) {
    return true;
  }

  const metadata = asRecord(order.metadata);
  const metaSource = String(metadata.source ?? "")
    .trim()
    .toLowerCase();
  if (metaSource === "tiktok_lead_generation" || metaSource === "tiktok_lead_gen") {
    return true;
  }

  const idempotencyKey = String(order.idempotencyKey ?? order.idempotency_key ?? "")
    .trim()
    .toLowerCase();
  if (idempotencyKey.startsWith("tiktok_lead_")) {
    return true;
  }

  const attributionSource = String(order.attributionSource ?? order.attribution_source ?? "")
    .trim()
    .toLowerCase();
  return attributionSource === "tiktok_ads" && Boolean(importSource) && importSource !== "storefront";
}

/**
 * Resolves a Meta CAPI `event_time` (Unix seconds) representing the actual conversion occurrence time.
 * Preserves historical conversion timestamps verbatim and marks events older than Meta's 6.8-day
 * acceptance window as `stale: true` instead of replacing old timestamps with `nowSec`.
 */
export function resolvePurchaseEventTimeSeconds(
  candidateTimestamp?: string | Date | number | null,
  nowSec = Math.floor(Date.now() / 1000),
): ResolvedEventTiming {
  const safeNow = Math.floor(nowSec);
  if (candidateTimestamp === null || candidateTimestamp === undefined || candidateTimestamp === "") {
    return { eventTime: 0, stale: true, adjusted: false, reason: "missing_event_time" };
  }

  let parsedSec: number | null = null;
  if (candidateTimestamp instanceof Date && Number.isFinite(candidateTimestamp.getTime())) {
    parsedSec = Math.floor(candidateTimestamp.getTime() / 1000);
  } else if (typeof candidateTimestamp === "number" && Number.isFinite(candidateTimestamp) && candidateTimestamp > 0) {
    parsedSec =
      candidateTimestamp > 1_000_000_000_000 ? Math.floor(candidateTimestamp / 1000) : Math.floor(candidateTimestamp);
  } else if (typeof candidateTimestamp === "string" && candidateTimestamp.trim()) {
    const ms = Date.parse(candidateTimestamp);
    if (Number.isFinite(ms)) parsedSec = Math.floor(ms / 1000);
  }

  if (parsedSec === null || !Number.isFinite(parsedSec) || parsedSec <= 0) {
    return { eventTime: 0, stale: true, adjusted: false, reason: "invalid_event_time" };
  }

  if (parsedSec > safeNow) {
    return { eventTime: safeNow, stale: false, adjusted: true, reason: "clamped_future_timestamp" };
  }

  const ageSec = safeNow - parsedSec;
  if (ageSec > META_MAX_EVENT_AGE_SECONDS) {
    return { eventTime: parsedSec, stale: true, adjusted: false, reason: "stale_outside_meta_window" };
  }

  return { eventTime: parsedSec, stale: false, adjusted: false };
}

function isUniqueViolationError(err: DbQueryError | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code ?? "");
  const msg = String(err.message ?? "").toLowerCase();
  return (
    code === "23505" ||
    code === "ER_DUP_ENTRY" ||
    msg.includes("duplicate key") ||
    msg.includes("duplicate entry") ||
    msg.includes("unique constraint") ||
    msg.includes("uq_meta_conversion_events_dedup")
  );
}

function isForeignKeyViolationError(err: DbQueryError | null | undefined): boolean {
  if (!err) return false;
  return (
    String(err.code ?? "") === "23503" ||
    String(err.message ?? "")
      .toLowerCase()
      .includes("foreign key")
  );
}

function computeNextRetryIso(attemptCount: number, nowMs = Date.now()): string {
  const idx = Math.min(Math.max(0, attemptCount - 1), RETRY_BACKOFF_SECONDS.length - 1);
  const baseSec = RETRY_BACKOFF_SECONDS[idx];
  const jitterSec = Math.floor(baseSec * 0.2 * Math.random());
  return new Date(nowMs + (baseSec + jitterSec) * 1000).toISOString();
}

function sanitizeErrorMessage(raw: unknown): string {
  const clean = String(raw ?? "Unknown Meta CAPI error")
    .replace(/EAA[A-Za-z0-9_-]{8,}/g, "[REDACTED_TOKEN]")
    .trim();
  return clean.slice(0, 500) || "Meta CAPI request failed";
}

interface OutboxEnqueueInput {
  eventName: "Lead" | "Purchase" | "OrderDelivered";
  eventId: string;
  orderNumber: string;
  pixelId: string;
  eventTime: number;
  eventSourceUrl: string;
  userData: MetaUserData;
  customData: Record<string, unknown>;
  testEventCode?: string;
}

async function insertOutboxEvent(
  supabase: DbClient,
  input: OutboxEnqueueInput,
  initialOverrides?: { status?: MetaOutboxStatus; errorMessage?: string | null },
): Promise<{ row: MetaConversionEvent | null; duplicate: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const initialStatus: MetaOutboxStatus = initialOverrides?.status ?? "PENDING";
  const basePayload = {
    event_name: input.eventName,
    event_id: input.eventId,
    order_id: input.orderNumber || null,
    pixel_id: input.pixelId,
    action_source: "website",
    event_time: input.eventTime,
    event_source_url: input.eventSourceUrl,
    user_data: input.userData as unknown as Json,
    custom_data: input.customData as unknown as Json,
    test_event_code: input.testEventCode ?? null,
    status: initialStatus,
    error_message: initialOverrides?.errorMessage ?? null,
    attempt_count: 0,
    max_attempts: META_MAX_ATTEMPTS,
    next_attempt_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let res = await supabase.from("meta_conversion_events").insert(basePayload).select("*").single();

  if (res.error && isForeignKeyViolationError(res.error) && basePayload.order_id !== null) {
    res = await supabase
      .from("meta_conversion_events")
      .insert({ ...basePayload, order_id: null })
      .select("*")
      .single();
  }

  if (res.error) {
    if (isUniqueViolationError(res.error)) {
      return { row: null, duplicate: true };
    }
    return { row: null, duplicate: false, error: sanitizeErrorMessage(res.error.message) };
  }

  return { row: res.data as unknown as MetaConversionEvent, duplicate: false };
}

async function claimRowForLease(supabase: DbClient, row: MetaConversionEvent): Promise<MetaConversionEvent | null> {
  const nowIso = new Date().toISOString();
  const leaseToken = crypto.randomUUID();
  const leaseExpiresAt = new Date(Date.now() + META_OUTBOX_LEASE_SECONDS * 1000).toISOString();

  let builder = supabase
    .from("meta_conversion_events")
    .update({
      status: "PROCESSING",
      lease_token: leaseToken,
      lease_expires_at: leaseExpiresAt,
      updated_at: nowIso,
    })
    .eq("id", row.id);

  if (row.status === "PROCESSING") {
    builder = builder.eq("status", "PROCESSING").lt("lease_expires_at", nowIso);
  } else {
    builder = builder.in("status", ["PENDING", "RETRY_SCHEDULED"]);
  }

  const { data, error } = await builder.select("*").maybeSingle();
  if (error || !data) return null;
  return data as unknown as MetaConversionEvent;
}

async function finalizeOutboxOutcome(
  supabase: DbClient,
  row: MetaConversionEvent,
  patch: Record<string, unknown>,
): Promise<MetaConversionEvent | null> {
  let query = supabase
    .from("meta_conversion_events")
    .update({
      ...patch,
      lease_token: null,
      lease_expires_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);

  if (row.lease_token) {
    query = query.eq("lease_token", row.lease_token);
  }

  const { data } = await query.select("*").maybeSingle();
  return (data as unknown as MetaConversionEvent | null) ?? null;
}

function extractFbtraceId(body: Record<string, unknown>, bodyError: Record<string, unknown>): string | null {
  if (typeof body.fbtrace_id === "string") return body.fbtrace_id;
  if (typeof bodyError.fbtrace_id === "string") return bodyError.fbtrace_id;
  return null;
}

async function dispatchClaimedEvent(
  supabase: DbClient,
  row: MetaConversionEvent,
  config: ServerMetaConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: MetaOutboxStatus; httpStatus?: number; fbtraceId?: string | null; error?: string }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const nextAttemptCount = Number(row.attempt_count ?? 0) + 1;
  const maxAttempts = Number(row.max_attempts ?? META_MAX_ATTEMPTS);

  const eventTimeNum = Number(row.event_time);
  if (!Number.isFinite(eventTimeNum) || eventTimeNum <= 0 || nowSec - eventTimeNum > META_MAX_EVENT_AGE_SECONDS) {
    const msg =
      !Number.isFinite(eventTimeNum) || eventTimeNum <= 0
        ? "Event has an invalid event_time and cannot be dispatched."
        : "Event exceeded Meta CAPI 6.8-day age window (7-day limit).";
    const reason = !Number.isFinite(eventTimeNum) || eventTimeNum <= 0 ? "invalid_event_time" : "event_time_expired";
    await finalizeOutboxOutcome(supabase, row, {
      status: "PERMANENT_FAILED",
      attempt_count: nextAttemptCount,
      error_message: msg,
    });
    console.error(
      "[Meta CAPI Dispatch Permanent Failure]",
      JSON.stringify({
        eventName: row.event_name,
        eventId: row.event_id,
        orderId: row.order_id,
        reason,
        attemptCount: nextAttemptCount,
        message: msg,
      }),
    );
    return { status: "PERMANENT_FAILED", error: msg };
  }

  const pixelId = sanitizeMetaPixelId(row.pixel_id || config.pixelId);
  if (!pixelId || !config.capiToken) {
    const msg = !pixelId
      ? "Invalid Meta Pixel ID."
      : config.tokenDecryptionStatus !== "healthy" && config.tokenDecryptionStatus !== "not_configured"
        ? `Meta CAPI token unavailable (${config.tokenDecryptionStatus}): ${config.tokenDecryptionError ?? "decryption failed"}`
        : "Meta CAPI token is missing.";
    await finalizeOutboxOutcome(supabase, row, {
      status: "RETRY_SCHEDULED",
      next_attempt_at: computeNextRetryIso(Math.max(1, Number(row.attempt_count ?? 0) || 1)),
      error_message: msg,
    });
    console.warn(
      "[Meta CAPI Dispatch Retry Scheduled]",
      JSON.stringify({
        eventName: row.event_name,
        eventId: row.event_id,
        orderId: row.order_id,
        reason: !pixelId ? "invalid_pixel_id" : config.tokenDecryptionStatus,
        message: msg,
      }),
    );
    return { status: "RETRY_SCHEDULED", error: msg };
  }

  const dispatchUserData: Record<string, unknown> =
    row.user_data && typeof row.user_data === "object" && !Array.isArray(row.user_data)
      ? { ...(row.user_data as Record<string, unknown>) }
      : {};
  if (dispatchUserData.fbc !== undefined) {
    const rawFbc = typeof dispatchUserData.fbc === "string" ? dispatchUserData.fbc : String(dispatchUserData.fbc ?? "");
    const fbcCheck = validateMetaFbcPayload(rawFbc);
    if (!fbcCheck.ok) {
      delete dispatchUserData.fbc;
      console.warn(
        "[Meta CAPI fbc Omitted]",
        JSON.stringify({
          eventName: row.event_name,
          eventId: row.event_id,
          orderId: row.order_id,
          reason: fbcCheck.reason,
        }),
      );
    } else {
      dispatchUserData.fbc = fbcCheck.value;
    }
  }

  const testCode = (row.test_event_code || config.testEventCode || "").trim();
  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: row.event_name,
        event_time: row.event_time,
        event_id: row.event_id,
        action_source: row.action_source || "website",
        event_source_url: sanitizeEventSourceUrl(row.event_source_url),
        user_data: dispatchUserData,
        custom_data: row.custom_data,
      },
    ],
    ...(testCode ? { test_event_code: testCode } : {}),
  };

  const endpoint = `https://graph.facebook.com/${config.apiVersion}/${pixelId}/events`;

  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.capiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(META_CAPI_HTTP_TIMEOUT_MS),
    });

    const rawBody = await res.json().catch(() => null);
    const body = asRecord(rawBody);
    const bodyError = asRecord(body.error);
    const eventsReceived = typeof body.events_received === "number" ? body.events_received : null;
    const fbtraceId = extractFbtraceId(body, bodyError);

    if (res.ok && (eventsReceived ?? 0) >= 1) {
      await finalizeOutboxOutcome(supabase, row, {
        status: "SENT",
        attempt_count: nextAttemptCount,
        http_status: res.status,
        meta_events_received: eventsReceived,
        meta_fbtrace_id: fbtraceId,
        error_message: null,
        sent_at: new Date().toISOString(),
      });
      return { status: "SENT", httpStatus: res.status, fbtraceId };
    }

    const isPermanentHttp = res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408;
    const errMsg = sanitizeErrorMessage(
      bodyError.message ?? `Meta Graph API returned HTTP ${res.status} (events_received=${eventsReceived ?? 0})`,
    );

    if (isPermanentHttp || nextAttemptCount >= maxAttempts) {
      await finalizeOutboxOutcome(supabase, row, {
        status: "PERMANENT_FAILED",
        attempt_count: nextAttemptCount,
        http_status: res.status,
        meta_events_received: eventsReceived,
        meta_fbtrace_id: fbtraceId,
        error_message: errMsg,
      });
      console.error(
        "[Meta CAPI Dispatch Permanent Failure]",
        JSON.stringify({
          eventName: row.event_name,
          eventId: row.event_id,
          orderId: row.order_id,
          httpStatus: res.status,
          fbtraceId,
          attemptCount: nextAttemptCount,
          error: errMsg,
        }),
      );
      return { status: "PERMANENT_FAILED", httpStatus: res.status, fbtraceId, error: errMsg };
    }

    await finalizeOutboxOutcome(supabase, row, {
      status: "RETRY_SCHEDULED",
      attempt_count: nextAttemptCount,
      next_attempt_at: computeNextRetryIso(nextAttemptCount),
      http_status: res.status,
      meta_events_received: eventsReceived,
      meta_fbtrace_id: fbtraceId,
      error_message: errMsg,
    });
    console.warn(
      "[Meta CAPI Dispatch Retry Scheduled]",
      JSON.stringify({
        eventName: row.event_name,
        eventId: row.event_id,
        orderId: row.order_id,
        httpStatus: res.status,
        fbtraceId,
        attemptCount: nextAttemptCount,
        error: errMsg,
      }),
    );
    return { status: "RETRY_SCHEDULED", httpStatus: res.status, fbtraceId, error: errMsg };
  } catch (err) {
    const errMsg = sanitizeErrorMessage(err instanceof Error ? err.message : "Network error or timeout");
    const finalStatus: MetaOutboxStatus = nextAttemptCount >= maxAttempts ? "PERMANENT_FAILED" : "RETRY_SCHEDULED";

    await finalizeOutboxOutcome(supabase, row, {
      status: finalStatus,
      attempt_count: nextAttemptCount,
      ...(finalStatus === "RETRY_SCHEDULED" ? { next_attempt_at: computeNextRetryIso(nextAttemptCount) } : {}),
      error_message: errMsg,
    });
    console.warn(
      "[Meta CAPI Dispatch Network Outcome]",
      JSON.stringify({
        eventName: row.event_name,
        eventId: row.event_id,
        orderId: row.order_id,
        status: finalStatus,
        attemptCount: nextAttemptCount,
        error: errMsg,
      }),
    );
    return { status: finalStatus, error: errMsg };
  }
}

async function enqueueAndMaybeDispatch(
  input: OutboxEnqueueInput,
  config: ServerMetaConfig,
  options?: MetaDispatchOptions,
): Promise<MetaEnqueueResult> {
  const supabase = getSafeSupabaseClient();
  if (!supabase) {
    console.warn(
      "[Meta CAPI Outbox Skipped]",
      JSON.stringify({ eventName: input.eventName, eventId: input.eventId, reason: "db_unavailable" }),
    );
    return {
      enqueued: false,
      skipped: true,
      reason: "db_unavailable",
      eventName: input.eventName,
      eventId: input.eventId,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const eventTimeNum = Number(input.eventTime);
  const isValidEventTime = Number.isFinite(eventTimeNum) && eventTimeNum > 0;
  const isStaleEvent = !isValidEventTime || nowSec - eventTimeNum > META_MAX_EVENT_AGE_SECONDS;
  const staleReason = !isValidEventTime ? "invalid_event_time" : "stale_outside_meta_window";
  const staleMsg = !isValidEventTime
    ? "invalid_event_time: Conversion timestamp is invalid; marked stale without fabricating event_time."
    : "stale_outside_meta_window: Conversion timestamp exceeded Meta CAPI 6.8-day age window (7-day limit); preserved actual timestamp and marked stale.";

  const inserted = await insertOutboxEvent(
    supabase,
    input,
    isStaleEvent ? { status: "SKIPPED", errorMessage: staleMsg } : undefined,
  );
  if (inserted.duplicate) {
    return {
      enqueued: false,
      duplicate: true,
      eventName: input.eventName,
      eventId: input.eventId,
    };
  }
  if (!inserted.row) {
    const reason = inserted.error ?? "outbox_insert_failed";
    console.error(
      "[Meta CAPI Outbox Insert Failed]",
      JSON.stringify({ eventName: input.eventName, eventId: input.eventId, orderNumber: input.orderNumber, reason }),
    );
    return {
      enqueued: false,
      skipped: true,
      reason,
      error: reason,
      eventName: input.eventName,
      eventId: input.eventId,
    };
  }

  if (isStaleEvent) {
    console.warn(
      "[Meta CAPI Event Stale]",
      JSON.stringify({
        eventName: input.eventName,
        eventId: input.eventId,
        orderNumber: input.orderNumber,
        outboxId: inserted.row.id,
        eventTime: input.eventTime,
        reason: staleReason,
      }),
    );
    return {
      enqueued: true,
      skipped: true,
      stale: true,
      reason: staleReason,
      error: staleMsg,
      eventName: input.eventName,
      eventId: input.eventId,
      outboxId: inserted.row.id,
      status: inserted.row.status,
    };
  }

  if (options?.immediateDispatch === false || !config.capiToken) {
    const deferredReason =
      options?.immediateDispatch === false
        ? "deferred_immediate_dispatch"
        : config.tokenDecryptionStatus !== "healthy" && config.tokenDecryptionStatus !== "not_configured"
          ? config.tokenDecryptionStatus
          : "missing_capi_token";
    if (!config.capiToken) {
      console.warn(
        "[Meta CAPI Outbox Deferred]",
        JSON.stringify({
          eventName: input.eventName,
          eventId: input.eventId,
          orderNumber: input.orderNumber,
          outboxId: inserted.row.id,
          reason: deferredReason,
          tokenDecryptionError: config.tokenDecryptionError,
        }),
      );
    }
    return {
      enqueued: true,
      reason: deferredReason,
      ...(config.tokenDecryptionError ? { error: config.tokenDecryptionError } : {}),
      eventName: input.eventName,
      eventId: input.eventId,
      outboxId: inserted.row.id,
      status: inserted.row.status,
    };
  }

  const claimed = await claimRowForLease(supabase, inserted.row);
  if (!claimed) {
    return {
      enqueued: true,
      reason: "lease_not_acquired",
      eventName: input.eventName,
      eventId: input.eventId,
      outboxId: inserted.row.id,
      status: inserted.row.status,
    };
  }

  const outcome = await dispatchClaimedEvent(supabase, claimed, config, options?.fetchImpl);
  return {
    enqueued: true,
    eventName: input.eventName,
    eventId: input.eventId,
    outboxId: claimed.id,
    status: outcome.status,
    httpStatus: outcome.httpStatus,
    fbtraceId: outcome.fbtraceId,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

// ── 4. Order Lifecycle Entrypoints (Purchase on Order Creation) ──────────────

/**
 * Enqueues and best-effort dispatches ONE Meta `Purchase` (`purchase:<orderNumber>`)
 * on real (non-spam) storefront order creation — or once when an admin rescues a quarantined
 * spam order. Uses the exact same `purchase:<orderNumber>` `event_id` as the browser pixel
 * so Meta deduplicates browser + server signals.
 *
 * Strictly enforces:
 * - Demo mode, TikTok Lead Generation, reroute child, and spam-quarantined orders excluded.
 * - `capi_enabled: false` respected.
 * - `createdAt` must be present and valid (never defaults to `now()`) and `>= 2026-12-20T13:30:00Z`.
 * - Placeholder `ORVA-CONFIRM` rejected.
 */
export async function onOrderCreatedMetaCapi(
  orderInput: MetaOrderCreatedInput,
  options?: MetaDispatchOptions,
): Promise<MetaEnqueueResult> {
  if (isServerDemoMode()) {
    return { enqueued: false, skipped: true, reason: "demo_mode" };
  }
  const rawOrderRecord = orderInput as unknown as Record<string, unknown>;
  if (orderInput.isSpam === true || rawOrderRecord.is_spam === true || rawOrderRecord.is_spam === 1) {
    return { enqueued: false, skipped: true, reason: "spam_quarantined", eventName: "Purchase" };
  }
  if (isTikTokLeadGenOrder(rawOrderRecord)) {
    return { enqueued: false, skipped: true, reason: "tiktok_lead_gen_excluded" };
  }
  const source = String(orderInput.source ?? orderInput.importSource ?? "")
    .trim()
    .toLowerCase();
  if (source === "order_reroute_action") {
    return { enqueued: false, skipped: true, reason: "reroute_child_excluded" };
  }

  const config = await getServerMetaConfig();
  if (!config.capiEnabled) {
    return { enqueued: false, skipped: true, reason: "capi_disabled" };
  }
  if (!config.pixelId) {
    return { enqueued: false, skipped: true, reason: "missing_pixel_id" };
  }

  const rawOrderNumber = orderInput.orderNumber.trim() ? orderInput.orderNumber : (orderInput.orderId ?? "");
  const orderNumber = rawOrderNumber.trim();
  if (!orderNumber || orderNumber.toUpperCase() === "ORVA-CONFIRM") {
    return { enqueued: false, skipped: true, reason: "missing_order_number" };
  }

  const eventId = buildMetaPurchaseEventId(orderNumber);

  const createdTiming = resolvePurchaseEventTimeSeconds(orderInput.createdAt);
  if (createdTiming.eventTime <= 0) {
    const reason = createdTiming.reason ?? "missing_event_time";
    console.warn("[Meta CAPI Purchase Skipped]", JSON.stringify({ eventId, orderNumber, reason }));
    return {
      enqueued: false,
      skipped: true,
      stale: true,
      reason,
      eventName: "Purchase",
      eventId,
    };
  }

  const createdMs = parseOrderCreatedAtMs({ created_at: orderInput.createdAt });
  if (createdMs === null || createdMs < META_CAPI_CUTOVER_MS) {
    console.warn("[Meta CAPI Purchase Skipped]", JSON.stringify({ eventId, orderNumber, reason: "pre_cutover_order" }));
    return {
      enqueued: false,
      skipped: true,
      reason: "pre_cutover_order",
      eventName: "Purchase",
      eventId,
    };
  }

  const customDataResult = buildMetaOrderCustomData({
    orderId: orderNumber,
    subtotalDzd: orderInput.subtotal,
    totalDzd: orderInput.totalPayable,
    usdToDzdRate: config.usdToDzdRate,
    contentId: orderInput.packId,
    contentName: orderInput.productName,
  });
  if (!customDataResult.ok) {
    console.warn(
      "[Meta CAPI Purchase Skipped]",
      JSON.stringify({ eventId, orderNumber, reason: customDataResult.reason }),
    );
    return {
      enqueued: false,
      skipped: true,
      reason: customDataResult.reason,
      eventName: "Purchase",
      eventId,
    };
  }

  const eventSourceUrl = sanitizeEventSourceUrl(orderInput.eventSourceUrl);
  const userData = buildMetaUserData({
    email: orderInput.email,
    phone: orderInput.customerPhone,
    phone2: orderInput.customerPhone2,
    fullName: orderInput.customerName,
    city: orderInput.communeName,
    wilaya: orderInput.wilayaName,
    wilayaCode: orderInput.wilayaCode,
    postalCode: orderInput.postalCode,
    country: "dz",
    externalId: orderNumber,
    visitorId: orderInput.visitorId,
    fbp: orderInput.fbp,
    fbc: orderInput.fbc,
    fbclid: orderInput.fbclid,
    createdAt: orderInput.createdAt,
    clientIpAddress: orderInput.clientIp,
    clientUserAgent: orderInput.clientUserAgent,
  });

  return enqueueAndMaybeDispatch(
    {
      eventName: "Purchase",
      eventId,
      orderNumber,
      pixelId: config.pixelId,
      eventTime: createdTiming.eventTime,
      eventSourceUrl,
      userData,
      customData: customDataResult.customData,
      testEventCode: config.testEventCode || undefined,
    },
    config,
    options,
  );
}

async function resolveOrderForStatusChange(
  orderId: string,
  snapshot?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const cleanId = sanitizeOrIdentifier(orderId);
  let dbRow: Record<string, unknown> | null = null;
  const supabase = getSafeSupabaseClient();

  if (supabase && cleanId) {
    try {
      const pairs: Array<[string, string]> = [
        ["order_id", cleanId],
        ["order_number", cleanId],
        ["tracking_code", cleanId],
        ["redex_tracking_code", cleanId],
      ];
      if (UUID_REGEX.test(cleanId)) pairs.unshift(["id", cleanId]);
      const q = applyOrEquals(supabase.from("orders").select("*"), pairs);
      const res = await (typeof q.limit === "function" ? q.limit(1).maybeSingle() : q.maybeSingle());
      if (res.data && typeof res.data === "object") {
        dbRow = res.data;
      }
    } catch {
      dbRow = null;
    }
  }

  if (!dbRow && cleanId) {
    const fb = getStoredFallbackOrders().find((o) => o.id === cleanId || o.orderNumber === cleanId);
    if (fb) dbRow = { ...fb };
  }

  const definedSnap: Record<string, unknown> = {};
  if (snapshot) {
    for (const [k, v] of Object.entries(snapshot)) {
      if (v !== undefined && v !== null) definedSnap[k] = v;
    }
  }

  return { ...(dbRow ?? {}), ...definedSnap };
}

function asNullableString(val: unknown): string | null {
  if (typeof val === "string") return val;
  if (val == null) return null;
  return String(val);
}

function extractOrderMetaTelemetry(order: Record<string, unknown>, fallbackOrderId: string) {
  const orderNumber = String(order.orderNumber ?? order.order_id ?? order.order_number ?? fallbackOrderId ?? "").trim();
  const createdAt = (order.createdAt ?? order.created_at) as string | Date | number | null | undefined;
  const metadata = asRecord(order.metadata);
  const metadataAttribution = asRecord(metadata.attribution);
  const metaTelemetry = asRecord(metadata.metaTelemetry);
  const eventSourceUrl = sanitizeEventSourceUrl(
    asNullableString(
      order.eventSourceUrl ??
        order.event_source_url ??
        metaTelemetry.eventSourceUrl ??
        metadataAttribution.eventSourceUrl,
    ),
  );
  const rawWilayaCode = order.wilaya_code ?? order.wilayaCode;
  const parsedWilayaCode = Number(rawWilayaCode);
  const userData = buildMetaUserData({
    email: asNullableString(order.email ?? order.customer_email ?? metadata.customerEmail),
    phone: asNullableString(order.customerPhone ?? order.customer_phone ?? order.phone),
    phone2: asNullableString(order.customerPhone2 ?? order.customer_phone2),
    fullName: asNullableString(order.customerName ?? order.customer_name ?? order.full_name),
    city: asNullableString(order.communeName ?? order.commune_name ?? order.commune),
    wilaya: asNullableString(order.wilayaName ?? order.wilaya_name ?? order.wilaya),
    wilayaCode:
      Number.isInteger(parsedWilayaCode) && parsedWilayaCode >= 1 && parsedWilayaCode <= 69 ? parsedWilayaCode : null,
    postalCode: asNullableString(order.postal_code ?? order.postalCode),
    country: "dz",
    externalId: orderNumber,
    visitorId: asNullableString(order.visitorId ?? metaTelemetry.visitorId),
    fbp: asNullableString(order.fbp ?? metaTelemetry.fbp ?? metadataAttribution.fbp),
    fbc: asNullableString(order.fbc ?? metaTelemetry.fbc ?? metadataAttribution.fbc),
    fbclid: asNullableString(order.fbclid ?? metaTelemetry.fbclid ?? metadataAttribution.fbclid),
    createdAt,
    clientIpAddress: asNullableString(order.clientIp ?? order.client_ip ?? metaTelemetry.clientIp),
    clientUserAgent: asNullableString(
      order.clientUserAgent ?? order.client_user_agent ?? metaTelemetry.clientUserAgent,
    ),
  });
  return { orderNumber, metadata, eventSourceUrl, userData };
}

function parseOrderCreatedAtMs(order: Record<string, unknown>): number | null {
  const raw = order.created_at ?? order.createdAt;
  if (raw instanceof Date && Number.isFinite(raw.getTime())) return raw.getTime();
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1_000_000_000_000 ? raw * 1000 : raw;
  }
  if (typeof raw === "string" && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

function isOrderCreatedAtOrAfterCutover(order: Record<string, unknown>): boolean {
  const createdMs = parseOrderCreatedAtMs(order);
  return createdMs !== null && createdMs >= META_CAPI_CUTOVER_MS;
}

/**
 * Business rule: Status transitions (CONFIRMED, PUSHED, SHIPPED, DELIVERED, RETURNED, etc.)
 * NEVER emit Meta conversion events (`Purchase` is emitted once at real order creation or spam rescue).
 * Retained as a no-op stub so existing callers remain type-safe without emitting events.
 */
export async function onOrderStatusChangedMetaCapi(
  input: MetaOrderStatusChangedInput,
  _options?: MetaDispatchOptions,
): Promise<MetaEnqueueResult> {
  const orderNumber = String(
    input.orderSnapshot?.orderNumber ?? input.orderSnapshot?.order_id ?? input.orderId ?? "",
  ).trim();
  return {
    enqueued: false,
    skipped: true,
    reason: "status_changes_disabled_by_business_rule",
    eventName: "Purchase",
    ...(orderNumber ? { eventId: `purchase:${orderNumber}` } : {}),
  };
}

/**
 * Enqueues and best-effort dispatches a verified actual delivery signal (`OrderDelivered`,
 * `delivered:<orderNumber>`) to Meta CAPI from ANY status source (including courier sync) when:
 * 1. `capi_enabled` is not false and `integrations.meta.order_delivered_enabled` is not false (default ON).
 * 2. The order was created on or after `2026-12-20T13:30:00Z`.
 * 3. The order has a stored `client_user_agent`.
 * 4. Delivery timestamp is present, valid, and within the last 7 days (never defaults to `now()`).
 * Includes `payment_method: "COD"`, `payment_status` from `orders.payment_status` (default `"UNPAID"`),
 * and `value`/`currency` using the `site_settings` exchange rate. Never also emits `Purchase`.
 */
export async function onOrderDeliveredMetaCapi(
  input: {
    orderId: string;
    occurredAt?: string | Date | number | null;
    statusSource?: string | null;
    orderSnapshot?: Record<string, unknown>;
  },
  options?: MetaDispatchOptions,
): Promise<MetaEnqueueResult> {
  if (isServerDemoMode()) {
    return { enqueued: false, skipped: true, reason: "demo_mode" };
  }

  const config = await getServerMetaConfig();
  if (!config.capiEnabled) {
    return { enqueued: false, skipped: true, reason: "capi_disabled" };
  }
  if (!config.orderDeliveredEnabled) {
    return { enqueued: false, skipped: true, reason: "order_delivered_disabled", eventName: "OrderDelivered" };
  }
  if (!config.pixelId) {
    return { enqueued: false, skipped: true, reason: "missing_pixel_id" };
  }

  const order = await resolveOrderForStatusChange(input.orderId, input.orderSnapshot);
  if (isTikTokLeadGenOrder(order)) {
    return { enqueued: false, skipped: true, reason: "tiktok_lead_gen_excluded" };
  }

  const { orderNumber, metadata, eventSourceUrl, userData } = extractOrderMetaTelemetry(order, input.orderId);
  if (!orderNumber) {
    return { enqueued: false, skipped: true, reason: "missing_order_number" };
  }

  const eventId = buildMetaDeliveredEventId(orderNumber);

  if (!isOrderCreatedAtOrAfterCutover(order)) {
    console.warn(
      "[Meta CAPI OrderDelivered Skipped]",
      JSON.stringify({ eventId, orderNumber, reason: "pre_cutover_order" }),
    );
    return { enqueued: false, skipped: true, reason: "pre_cutover_order", eventName: "OrderDelivered", eventId };
  }

  if (!userData.client_user_agent) {
    console.warn(
      "[Meta CAPI OrderDelivered Skipped]",
      JSON.stringify({ eventId, orderNumber, reason: "missing_client_user_agent" }),
    );
    return {
      enqueued: false,
      skipped: true,
      reason: "missing_client_user_agent",
      eventName: "OrderDelivered",
      eventId,
    };
  }

  const rawSubtotal = order.subtotal ?? order.productPrice ?? order.product_price ?? null;
  const rawTotal = order.total ?? order.total_payable ?? order.totalPayable ?? order.total_price ?? null;
  const packId = order.packId ?? order.pack_id ?? metadata.packId;
  const productName = order.productName ?? order.product_name ?? order.product_title;

  const rawPaymentStatus = String(order.payment_status ?? order.paymentStatus ?? "UNPAID")
    .trim()
    .toUpperCase();
  const paymentStatus = rawPaymentStatus || "UNPAID";

  const customDataResult = buildMetaOrderCustomData({
    orderId: orderNumber,
    subtotalDzd: rawSubtotal,
    totalDzd: rawTotal,
    usdToDzdRate: config.usdToDzdRate,
    contentId: packId ? String(packId) : null,
    contentName: productName ? String(productName) : null,
    extra: {
      payment_status: paymentStatus,
      is_fake_order: false,
      customer_verified: true,
      delivery_status: "delivered",
    },
  });
  if (!customDataResult.ok) {
    console.warn(
      "[Meta CAPI OrderDelivered Skipped]",
      JSON.stringify({ eventId, orderNumber, reason: customDataResult.reason }),
    );
    return {
      enqueued: false,
      skipped: true,
      reason: customDataResult.reason,
      eventName: "OrderDelivered",
      eventId,
    };
  }

  const deliveryOccurredCandidate =
    input.occurredAt ??
    order.delivery_verified_at ??
    order.deliveryVerifiedAt ??
    order.delivered_at ??
    order.deliveredAt ??
    null;
  const deliveredTiming = resolvePurchaseEventTimeSeconds(
    deliveryOccurredCandidate as string | Date | number | null | undefined,
  );
  if (deliveredTiming.eventTime <= 0) {
    const reason = deliveredTiming.reason ?? "missing_event_time";
    console.warn("[Meta CAPI OrderDelivered Skipped]", JSON.stringify({ eventId, orderNumber, reason }));
    return {
      enqueued: false,
      skipped: true,
      stale: true,
      reason,
      eventName: "OrderDelivered",
      eventId,
    };
  }

  if (deliveredTiming.adjusted) {
    console.info(
      "[Meta CAPI OrderDelivered Timing Clamped]",
      JSON.stringify({
        eventId,
        orderNumber,
        reason: deliveredTiming.reason,
        resolvedEventTime: deliveredTiming.eventTime,
      }),
    );
  }

  return enqueueAndMaybeDispatch(
    {
      eventName: "OrderDelivered",
      eventId,
      orderNumber,
      pixelId: config.pixelId,
      eventTime: deliveredTiming.eventTime,
      eventSourceUrl,
      userData,
      customData: customDataResult.customData,
      testEventCode: config.testEventCode || undefined,
    },
    config,
    options,
  );
}

// ── 5. Outbox Cron Flush, Live Test Event & Admin Inspector ──────────────────

/**
 * Claims eligible `PENDING`, due `RETRY_SCHEDULED`, and expired-lease `PROCESSING` outbox rows
 * using 60s lease tokens and dispatches them within the given `limit` and `timeBudgetMs`.
 */
export async function claimAndFlushMetaCapiOutbox(options?: MetaOutboxFlushOptions): Promise<MetaOutboxFlushResult> {
  const result: MetaOutboxFlushResult = {
    claimed: 0,
    sent: 0,
    retried: 0,
    permanentFailed: 0,
    skipped: 0,
    errors: [],
  };

  if (isServerDemoMode()) {
    return { ...result, skippedReason: "demo_mode" };
  }

  const config = await getServerMetaConfig();
  if (!config.capiEnabled) {
    return { ...result, skippedReason: "capi_disabled" };
  }
  if (!config.capiToken) {
    const skippedReason =
      config.tokenDecryptionStatus !== "healthy" && config.tokenDecryptionStatus !== "not_configured"
        ? config.tokenDecryptionStatus
        : "missing_capi_token";
    console.warn(
      "[Meta CAPI Cron Flush Skipped]",
      JSON.stringify({ skippedReason, tokenDecryptionError: config.tokenDecryptionError }),
    );
    return { ...result, skippedReason };
  }

  const supabase = getSafeSupabaseClient();
  if (!supabase) {
    return { ...result, skippedReason: "db_unavailable" };
  }

  const limit = Math.max(1, Math.min(100, options?.limit ?? 25));
  const timeBudgetMs = Math.max(500, options?.timeBudgetMs ?? 12_000);
  const startedAt = Date.now();
  const nowIso = new Date().toISOString();

  const { data: dueRows } = await supabase
    .from("meta_conversion_events")
    .select("*")
    .in("status", ["PENDING", "RETRY_SCHEDULED"])
    .lte("next_attempt_at", nowIso)
    .order("next_attempt_at", { ascending: true })
    .limit(limit);

  const candidates: MetaConversionEvent[] = Array.isArray(dueRows) ? (dueRows as unknown as MetaConversionEvent[]) : [];

  if (candidates.length < limit) {
    const { data: staleRows } = await supabase
      .from("meta_conversion_events")
      .select("*")
      .eq("status", "PROCESSING")
      .lt("lease_expires_at", nowIso)
      .order("lease_expires_at", { ascending: true })
      .limit(limit - candidates.length);

    if (Array.isArray(staleRows)) {
      candidates.push(...(staleRows as unknown as MetaConversionEvent[]));
    }
  }

  for (const row of candidates) {
    if (Date.now() - startedAt >= timeBudgetMs) {
      result.skipped += 1;
      continue;
    }

    const claimed = await claimRowForLease(supabase, row);
    if (!claimed) {
      result.skipped += 1;
      continue;
    }

    result.claimed += 1;
    const outcome = await dispatchClaimedEvent(supabase, claimed, config, options?.fetchImpl);

    if (outcome.status === "SENT") {
      result.sent += 1;
    } else if (outcome.status === "PERMANENT_FAILED") {
      result.permanentFailed += 1;
      if (outcome.error) result.errors.push({ id: claimed.id, eventId: claimed.event_id, error: outcome.error });
    } else {
      result.retried += 1;
      if (outcome.error) result.errors.push({ id: claimed.id, eventId: claimed.event_id, error: outcome.error });
    }
  }

  return result;
}

/** Sends a non-PII diagnostic test event to Meta Graph API (`Authorization: Bearer`). */
export async function sendTestMetaEvent(overrides?: SendTestMetaEventOverrides): Promise<SendTestMetaEventResult> {
  const config = await getServerMetaConfig();
  const pixelId = sanitizeMetaPixelId(overrides?.pixelId ?? config.pixelId);
  const overrideToken = typeof overrides?.capiToken === "string" ? overrides.capiToken.trim() : "";
  const capiToken = overrideToken && !isMaskedMetaToken(overrideToken) ? overrideToken : config.capiToken;
  const testEventCode = (overrides?.testEventCode ?? config.testEventCode).trim();
  const apiVersion = normalizeMetaApiVersion(overrides?.apiVersion ?? config.apiVersion);

  if (!pixelId) {
    return {
      success: false,
      configured: false,
      capiConfigured: Boolean(capiToken),
      apiVersion,
      message: "معرّف Pixel ID غير صالح أو غير مكتمل (يجب أن يتكون من 12 إلى 20 رقماً).",
    };
  }

  if (!capiToken) {
    return {
      success: false,
      configured: true,
      pixelId,
      capiConfigured: false,
      apiVersion,
      message: "رمز Meta CAPI غير مضبوط بعد؛ تكوين Pixel ID سليم لكن لا يمكن إرسال حدث اختبار للخادم.",
    };
  }

  if (isServerDemoMode()) {
    return {
      success: false,
      configured: true,
      pixelId,
      capiConfigured: true,
      apiVersion,
      message: "تم تعطيل إرسال أحداث Meta التجريبية في وضع التجربة (Demo Mode).",
    };
  }

  const endpoint = `https://graph.facebook.com/${apiVersion}/${pixelId}/events`;
  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: "PageView",
        event_time: Math.floor(Date.now() / 1000),
        event_id: `test:${crypto.randomUUID()}`,
        action_source: "website",
        event_source_url: sanitizeEventSourceUrl(overrides?.eventSourceUrl),
        user_data: {
          external_id: [sha256Hex("orva-store-capi-diagnostic")],
          country: [sha256Hex("dz")],
        },
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };

  try {
    const fetchImpl = overrides?.fetchImpl ?? fetch;
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${capiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(META_CAPI_HTTP_TIMEOUT_MS),
    });

    const rawBody = await res.json().catch(() => null);
    const body = asRecord(rawBody);
    const bodyError = asRecord(body.error);
    const eventsReceived = typeof body.events_received === "number" ? body.events_received : undefined;
    const fbtraceId = extractFbtraceId(body, bodyError) ?? undefined;

    if (res.ok && (eventsReceived ?? 0) >= 1) {
      return {
        success: true,
        configured: true,
        pixelId,
        capiConfigured: true,
        apiVersion,
        testEventCode: testEventCode || undefined,
        httpStatus: res.status,
        eventsReceived,
        fbtraceId,
        message: `تم إرسال حدث الاختبار بنجاح إلى Meta (${apiVersion} · events_received=${eventsReceived}).`,
      };
    }

    const errMsg = sanitizeErrorMessage(bodyError.message ?? `Meta Graph API returned HTTP ${res.status}`);
    return {
      success: false,
      configured: true,
      pixelId,
      capiConfigured: true,
      apiVersion,
      testEventCode: testEventCode || undefined,
      httpStatus: res.status,
      eventsReceived,
      fbtraceId,
      message: `فشل إرسال حدث الاختبار إلى Meta: ${errMsg}`,
    };
  } catch (err) {
    return {
      success: false,
      configured: true,
      pixelId,
      capiConfigured: true,
      apiVersion,
      testEventCode: testEventCode || undefined,
      message: `تعذر الاتصال بخادم Meta Graph API: ${sanitizeErrorMessage(err instanceof Error ? err.message : err)}`,
    };
  }
}

function toMetaOutboxEventDto(row: MetaConversionEvent): MetaOutboxEventDto {
  const ud =
    row.user_data && typeof row.user_data === "object" && !Array.isArray(row.user_data)
      ? (row.user_data as Record<string, unknown>)
      : {};
  const matchedFields = Object.keys(ud).filter((k) => {
    const val = ud[k];
    if (Array.isArray(val)) return val.length > 0;
    return Boolean(val);
  });

  return {
    id: row.id,
    eventName: row.event_name,
    eventId: row.event_id,
    orderId: row.order_id,
    pixelId: row.pixel_id,
    actionSource: row.action_source,
    eventTime: Number(row.event_time),
    eventSourceUrl: row.event_source_url,
    matchedFields,
    matchedFieldCount: matchedFields.length,
    customData: row.custom_data,
    testEventCode: row.test_event_code,
    status: row.status,
    attemptCount: Number(row.attempt_count ?? 0),
    maxAttempts: Number(row.max_attempts ?? META_MAX_ATTEMPTS),
    nextAttemptAt: row.next_attempt_at,
    httpStatus: row.http_status,
    metaEventsReceived: row.meta_events_received,
    metaFbtraceId: row.meta_fbtrace_id,
    errorMessage: row.error_message,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Lists recent Meta CAPI outbox events for the Admin Inspector without exposing PII or tokens. */
export async function listMetaOutboxEvents(limit = 20, eventName?: string): Promise<MetaOutboxEventDto[]> {
  const supabase = getSafeSupabaseClient();
  if (!supabase) return [];

  const safeLimit = Math.max(1, Math.min(100, limit));
  let query = supabase.from("meta_conversion_events").select("*");

  const cleanEvent = typeof eventName === "string" ? eventName.trim() : "";
  if (cleanEvent === "other") {
    query = query.not("event_name", "in", '("Purchase","OrderDelivered")');
  } else if (cleanEvent && cleanEvent !== "all") {
    query = query.eq("event_name", cleanEvent);
  }

  const { data, error } = await query.order("created_at", { ascending: false }).limit(safeLimit);

  if (error || !Array.isArray(data)) return [];
  return data.map((row) => toMetaOutboxEventDto(row as unknown as MetaConversionEvent));
}

async function listMetaOutboxAttentionEvents(limit = 35): Promise<MetaOutboxEventDto[]> {
  const supabase = getSafeSupabaseClient();
  if (!supabase) return [];

  const safeLimit = Math.max(1, Math.min(50, limit));
  const { data, error } = await supabase
    .from("meta_conversion_events")
    .select("*")
    .in("status", ["PERMANENT_FAILED", "RETRY_SCHEDULED", "PENDING", "PROCESSING"])
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error || !Array.isArray(data)) return [];
  return data.map((row) => toMetaOutboxEventDto(row as unknown as MetaConversionEvent));
}

function isAttentionOutboxStatus(status: string): boolean {
  return status !== "SENT" && status !== "SKIPPED";
}

/**
 * Fetches balanced recent slices across `Purchase`, `OrderDelivered`, and other events
 * PLUS any pending/failed events so older failed rows are never hidden behind busy traffic.
 */
export async function listMetaOutboxEventsBalanced(perEventLimit = 35): Promise<MetaOutboxEventDto[]> {
  const safePerEvent = Math.max(1, Math.min(50, perEventLimit));
  const [attentionRows, purchases, delivered, others] = await Promise.all([
    listMetaOutboxAttentionEvents(safePerEvent),
    listMetaOutboxEvents(safePerEvent, "Purchase"),
    listMetaOutboxEvents(safePerEvent, "OrderDelivered"),
    listMetaOutboxEvents(safePerEvent, "other"),
  ]);

  const seen = new Set<string>();
  const combined: MetaOutboxEventDto[] = [];
  for (const row of [...attentionRows, ...purchases, ...delivered, ...others]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    combined.push(row);
  }
  return combined.sort((a, b) => {
    const aNeedsAttention = isAttentionOutboxStatus(a.status);
    const bNeedsAttention = isAttentionOutboxStatus(b.status);
    if (aNeedsAttention !== bNeedsAttention) return aNeedsAttention ? -1 : 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

/** Summarizes outbox queue & cron processing health without exposing PII or credentials. */
export async function getMetaCapiOutboxHealth(): Promise<MetaOutboxHealthSummary> {
  const empty: MetaOutboxHealthSummary = {
    available: false,
    totalSampled: 0,
    byStatus: {
      PENDING: 0,
      PROCESSING: 0,
      RETRY_SCHEDULED: 0,
      SENT: 0,
      PERMANENT_FAILED: 0,
      SKIPPED: 0,
    },
    dueRetryCount: 0,
    expiredLeaseCount: 0,
    oldestPendingAt: null,
    lastSentAt: null,
  };

  const supabase = getSafeSupabaseClient();
  if (!supabase) return empty;

  try {
    const { data, error } = await supabase
      .from("meta_conversion_events")
      .select("status, next_attempt_at, lease_expires_at, sent_at, created_at")
      .order("created_at", { ascending: false })
      .limit(500);

    if (error || !Array.isArray(data)) return empty;

    const nowMs = Date.now();
    const byStatus: Record<MetaOutboxStatus, number> = {
      PENDING: 0,
      PROCESSING: 0,
      RETRY_SCHEDULED: 0,
      SENT: 0,
      PERMANENT_FAILED: 0,
      SKIPPED: 0,
    };
    let dueRetryCount = 0;
    let expiredLeaseCount = 0;
    let oldestPendingAt: string | null = null;
    let lastSentAt: string | null = null;

    for (const row of data) {
      const status = String(row.status ?? "") as MetaOutboxStatus;
      if (status in byStatus) {
        byStatus[status] += 1;
      }
      if (status === "PENDING" || status === "RETRY_SCHEDULED") {
        const nextMs = typeof row.next_attempt_at === "string" ? Date.parse(row.next_attempt_at) : Number.NaN;
        if (Number.isFinite(nextMs) && nextMs <= nowMs) {
          dueRetryCount += 1;
        }
        const createdAt = typeof row.created_at === "string" ? row.created_at : null;
        if (createdAt && (!oldestPendingAt || Date.parse(createdAt) < Date.parse(oldestPendingAt))) {
          oldestPendingAt = createdAt;
        }
      }
      if (status === "PROCESSING") {
        const leaseMs = typeof row.lease_expires_at === "string" ? Date.parse(row.lease_expires_at) : Number.NaN;
        if (Number.isFinite(leaseMs) && leaseMs < nowMs) {
          expiredLeaseCount += 1;
        }
      }
      if (status === "SENT" && typeof row.sent_at === "string") {
        if (!lastSentAt || Date.parse(row.sent_at) > Date.parse(lastSentAt)) {
          lastSentAt = row.sent_at;
        }
      }
    }

    return {
      available: true,
      totalSampled: data.length,
      byStatus,
      dueRetryCount,
      expiredLeaseCount,
      oldestPendingAt,
      lastSentAt,
    };
  } catch {
    return empty;
  }
}

/** Re-queues and dispatches a failed/pending Meta CAPI outbox event by ID. */
export async function retryMetaOutboxEvent(id: string, options?: MetaDispatchOptions): Promise<RetryMetaOutboxResult> {
  const cleanId = String(id).trim();
  if (!cleanId) {
    return { success: false, error: "Outbox event id is required." };
  }

  const supabase = getSafeSupabaseClient();
  if (!supabase) {
    return { success: false, error: "Database unavailable." };
  }

  const { data: existing, error: readErr } = await supabase
    .from("meta_conversion_events")
    .select("*")
    .eq("id", cleanId)
    .maybeSingle();

  if (readErr) {
    return { success: false, error: sanitizeErrorMessage(readErr.message) };
  }
  if (!existing) {
    return { success: false, error: "Outbox event not found." };
  }

  const typed = existing as unknown as MetaConversionEvent;
  if (typed.status === "SENT") {
    return { success: true, alreadySent: true, event: toMetaOutboxEventDto(typed) };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const existingEventTime = Number(typed.event_time);
  if (
    typed.status === "SKIPPED" &&
    (!Number.isFinite(existingEventTime) ||
      existingEventTime <= 0 ||
      nowSec - existingEventTime > META_MAX_EVENT_AGE_SECONDS)
  ) {
    return {
      success: false,
      error: typed.error_message || "Event is stale outside Meta's 7-day window and cannot be re-sent.",
      event: toMetaOutboxEventDto(typed),
    };
  }

  const nowIso = new Date().toISOString();
  const nextMaxAttempts =
    Number(typed.attempt_count ?? 0) >= Number(typed.max_attempts ?? META_MAX_ATTEMPTS)
      ? Number(typed.attempt_count ?? 0) + 1
      : Number(typed.max_attempts ?? META_MAX_ATTEMPTS);

  const { data: resetRow, error: resetErr } = await supabase
    .from("meta_conversion_events")
    .update({
      status: "PENDING",
      max_attempts: nextMaxAttempts,
      next_attempt_at: nowIso,
      lease_token: null,
      lease_expires_at: null,
      error_message: null,
      updated_at: nowIso,
    })
    .eq("id", cleanId)
    .select("*")
    .maybeSingle();

  if (resetErr || !resetRow) {
    return { success: false, error: sanitizeErrorMessage(resetErr?.message ?? "Failed to reset outbox row") };
  }

  const resetTyped = resetRow as unknown as MetaConversionEvent;
  if (isServerDemoMode()) {
    return { success: true, event: toMetaOutboxEventDto(resetTyped) };
  }

  const config = await getServerMetaConfig();
  if (options?.immediateDispatch === false || !config.capiToken) {
    return { success: true, event: toMetaOutboxEventDto(resetTyped) };
  }

  const claimed = await claimRowForLease(supabase, resetTyped);
  if (!claimed) {
    return { success: true, event: toMetaOutboxEventDto(resetTyped) };
  }

  const outcome = await dispatchClaimedEvent(supabase, claimed, config, options?.fetchImpl);
  const { data: refreshed } = await supabase.from("meta_conversion_events").select("*").eq("id", cleanId).maybeSingle();

  return {
    success: outcome.status === "SENT" || outcome.status === "RETRY_SCHEDULED",
    error: outcome.error,
    event: toMetaOutboxEventDto((refreshed as unknown as MetaConversionEvent | null) ?? claimed),
  };
}
