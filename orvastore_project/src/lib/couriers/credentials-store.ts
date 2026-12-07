/**
 * Server-only Encrypted Courier Credentials Store
 * - Uses AES-256-GCM to protect courier tokens/keys in public.courier_configurations
 * - Exposes write-only public DTOs so raw tokens never reach the browser
 */

import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import { normalizeWeightPricing, type WeightPricing } from "@/lib/delivery/weight-surcharge";
import { assertSafeExternalHttpsUrl, validateExternalHttpsUrlSyntax } from "@/lib/security/url-guard";

import crypto from "node:crypto";

const ENC_PREFIX = "enc:v1:";

function getEncryptionKeyCandidates(): string[] {
  const configured = Array.from(
    new Set(
      [
        process.env.COURIER_ENCRYPTION_KEY,
        process.env.ADMIN_SESSION_SECRET,
        process.env.ADMIN_JWT_SECRET,
        process.env.ADMIN_PASSWORD,
      ]
        .map((v) => (v || "").trim())
        .filter(Boolean),
    ),
  );

  if (configured.length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "[FATAL SECURITY EXCEPTION]: Production deployment requires COURIER_ENCRYPTION_KEY (or ADMIN_SESSION_SECRET / ADMIN_JWT_SECRET / ADMIN_PASSWORD).",
    );
  }

  return ["orva-default-local-courier-secret-v1"];
}

function getEncryptionKey(): Buffer {
  const secretSource = getEncryptionKeyCandidates()[0];
  return crypto.createHash("sha256").update(secretSource).digest();
}

export function encryptSecret(plainText: string | null | undefined): string | null {
  const clean = (plainText || "").trim();
  if (!clean) return null;
  if (clean.startsWith(ENC_PREFIX)) return clean;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(stored: string | null | undefined): string {
  const raw = (stored || "").trim();
  if (!raw) return "";
  if (!raw.startsWith(ENC_PREFIX)) {
    // Support legacy plaintext DB rows transparently until next write
    return raw;
  }

  const parts = raw.slice(ENC_PREFIX.length).split(":");
  if (parts.length !== 3) return "";
  const iv = Buffer.from(parts[0], "base64");
  const tag = Buffer.from(parts[1], "base64");
  const ciphertext = Buffer.from(parts[2], "base64");
  for (const secretSource of getEncryptionKeyCandidates()) {
    try {
      const key = crypto.createHash("sha256").update(secretSource).digest();
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    } catch {
      // Try next key candidate
    }
  }
  return "";
}

export interface StoredCourierConfig {
  id: string;
  name: string;
  nameAr: string;
  family: string;
  baseUrl: string;
  isActive: boolean;
  isDefault: boolean;
  supportsStopDesk: boolean;
  autoValidate: boolean;
  isExternalExcelOnly: boolean;
  originHub: string;
  trackingUrlTemplate: string | null;
  apiKey: string;
  apiToken: string;
  apiSecret: string;
  accountId: string;
  webhookSecret: string;
  storeIdentifiers: string[];
  rateLimitSnapshot: Record<string, unknown>;
  lastSyncedAt: string | null;
  config: Record<string, unknown>;
}

export interface PublicCourierConfigDTO {
  id: string;
  name: string;
  nameAr: string;
  family: string;
  baseUrl: string;
  isActive: boolean;
  isDefault: boolean;
  supportsStopDesk: boolean;
  autoValidate: boolean;
  isExternalExcelOnly: boolean;
  originHub: string;
  trackingUrlTemplate: string | null;
  hasApiKey: boolean;
  hasApiToken: boolean;
  hasApiSecret: boolean;
  hasAccountId: boolean;
  maskedTokenPreview: string | null;
  storeIdentifiers: string[];
  rateLimitSnapshot: Record<string, unknown>;
  lastSyncedAt: string | null;
  weightPricing: WeightPricing;
}

const DEFAULT_STORE_IDENTIFIERS = ["ORVA", "ORV-", "PACK1-", "PACK2-", "PACK3-", "REROUTE-", "ORD-"];

function maskPreview(secret: string): string | null {
  if (!secret) return null;
  if (secret.length <= 6) return "••••••";
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

export function isMaskedSecret(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const clean = value.trim();
  if (!clean) return false;
  return clean.includes("•••") || clean.includes("***") || /^[•*]+$/.test(clean);
}

export function hasNonMaskedSecret(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !isMaskedSecret(value);
}

export function safeUrlOrigin(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export function getOfficialCourierOrigin(courierId?: string, family?: string): string {
  const id = (courierId || "").trim().toLowerCase();
  const fam = (family || "").trim().toLowerCase();
  if (fam === "yalidine" || id === "yalidine") return "https://api.yalidine.app";
  if (fam === "procolis" || fam === "zrexpress" || id === "zrexpress" || id === "zr_express") {
    return "https://procolis.com";
  }
  if (fam === "maystro" || id === "maystro") return "https://api.maystro-delivery.com";
  if (fam === "noest" || id === "noest") return "https://app.noest-dz.com";
  if (id === "redex") {
    return safeUrlOrigin(process.env.REDEX_BASE_URL || process.env.ECOTRACK_BASE_URL || "https://redex.ecotrack.dz");
  }
  return "";
}

export function hasExplicitCourierCredentialsOrBase(credentials?: Record<string, string>): boolean {
  if (!credentials) return false;
  return (
    "baseUrl" in credentials ||
    "token" in credentials ||
    "apiToken" in credentials ||
    "apiKey" in credentials ||
    "apiId" in credentials ||
    "apiSecret" in credentials ||
    "accountId" in credentials ||
    "key" in credentials
  );
}

export function shouldAllowEnvCourierFallback(
  effectiveBaseUrl: string,
  officialOrigin: string,
  credentials?: Record<string, string>,
): boolean {
  if (hasExplicitCourierCredentialsOrBase(credentials)) {
    return false;
  }
  return safeUrlOrigin(effectiveBaseUrl) === officialOrigin;
}

export interface CourierCredentialInputShape {
  apiKey?: unknown;
  apiId?: unknown;
  key?: unknown;
  apiToken?: unknown;
  token?: unknown;
  apiSecret?: unknown;
  accountId?: unknown;
  webhookSecret?: unknown;
}

export function hasAnyMaskedCredentialField(creds: CourierCredentialInputShape): boolean {
  return [
    creds.apiKey,
    creds.apiId,
    creds.key,
    creds.apiToken,
    creds.token,
    creds.apiSecret,
    creds.accountId,
    creds.webhookSecret,
  ].some((v) => isMaskedSecret(v));
}

export function hasCompleteFreshCredentialsForFamily(
  courierId: string | undefined,
  family: string | undefined,
  creds: CourierCredentialInputShape,
): boolean {
  if (hasAnyMaskedCredentialField(creds)) {
    return false;
  }

  const id = (courierId || "").trim().toLowerCase();
  const fam = (family || "").trim().toLowerCase();

  const hasToken = hasNonMaskedSecret(creds.apiToken) || hasNonMaskedSecret(creds.token);
  const hasKeyOrId =
    hasNonMaskedSecret(creds.apiKey) || hasNonMaskedSecret(creds.apiId) || hasNonMaskedSecret(creds.key);
  const hasSecret = hasNonMaskedSecret(creds.apiSecret);
  const hasAccountId = hasNonMaskedSecret(creds.accountId) || hasNonMaskedSecret(creds.apiId);

  if (fam === "yalidine" || id === "yalidine") {
    return hasKeyOrId && hasToken;
  }
  if (fam === "procolis" || fam === "zrexpress" || id === "zrexpress" || id === "zr_express") {
    return hasKeyOrId && hasSecret;
  }
  if (fam === "noest" || id === "noest") {
    return hasToken && hasAccountId;
  }
  if (fam === "maystro" || id === "maystro" || fam === "ecotrack" || id === "redex") {
    return hasToken || hasNonMaskedSecret(creds.apiKey);
  }
  return hasToken || hasKeyOrId || hasSecret;
}

function normalizeRow(row: any): StoredCourierConfig {
  const id = String(row.id);
  const family = String(row.family || "ecotrack");
  const isExcelOnly = Boolean(row.is_external_excel_only ?? false) || family.toLowerCase() === "excel_only";
  const envFallbackBaseUrl = id === "redex" ? process.env.REDEX_BASE_URL || process.env.ECOTRACK_BASE_URL || "" : "";
  const resolvedBaseUrl = isExcelOnly
    ? (row.base_url ? String(row.base_url) : "").replace(/\/+$/, "")
    : String(row.base_url || envFallbackBaseUrl || "https://redex.ecotrack.dz").replace(/\/+$/, "");
  const rowOrigin = safeUrlOrigin(resolvedBaseUrl);
  const defaultRedexOrigin = safeUrlOrigin(envFallbackBaseUrl || "https://redex.ecotrack.dz");

  const envFallbackToken =
    id === "redex" && rowOrigin === defaultRedexOrigin
      ? process.env.REDEX_API_TOKEN || process.env.ECOTRACK_API_TOKEN || ""
      : id === "yalidine" && rowOrigin === "https://api.yalidine.app"
        ? process.env.YALIDINE_API_TOKEN || ""
        : (id === "zrexpress" || id === "zr_express") && rowOrigin === "https://procolis.com"
          ? process.env.ZR_EXPRESS_API_SECRET || ""
          : "";
  const envFallbackKey =
    id === "yalidine" && rowOrigin === "https://api.yalidine.app"
      ? process.env.YALIDINE_API_ID || ""
      : (id === "zrexpress" || id === "zr_express") && rowOrigin === "https://procolis.com"
        ? process.env.ZR_EXPRESS_API_KEY || ""
        : "";

  const apiToken = decryptSecret(row.api_token) || envFallbackToken;
  const apiKey = decryptSecret(row.api_key) || envFallbackKey;
  const apiSecret = decryptSecret(row.api_secret);
  const webhookSecret = decryptSecret(row.webhook_secret);

  return {
    id,
    name: String(row.name || id),
    nameAr: String(row.name_ar || row.name || id),
    family,
    baseUrl: resolvedBaseUrl,
    isActive: Boolean(row.is_active),
    isDefault: Boolean(row.is_default),
    supportsStopDesk: Boolean(row.supports_stop_desk ?? true),
    autoValidate: Boolean(row.auto_validate ?? false),
    isExternalExcelOnly: isExcelOnly,
    originHub: String(row.origin_hub || "07"),
    trackingUrlTemplate: row.tracking_url_template || null,
    apiKey,
    apiToken,
    apiSecret,
    accountId: String(row.account_id || ""),
    webhookSecret,
    storeIdentifiers:
      Array.isArray(row.store_identifiers) && row.store_identifiers.length > 0
        ? row.store_identifiers.map(String)
        : DEFAULT_STORE_IDENTIFIERS,
    rateLimitSnapshot:
      row.rate_limit_snapshot && typeof row.rate_limit_snapshot === "object" ? row.rate_limit_snapshot : {},
    lastSyncedAt: row.last_synced_at || null,
    config: row.config && typeof row.config === "object" ? row.config : {},
  };
}

export function toPublicCourierDTO(item: StoredCourierConfig): PublicCourierConfigDTO {
  return {
    id: item.id,
    name: item.name,
    nameAr: item.nameAr,
    family: item.family,
    baseUrl: item.baseUrl,
    isActive: item.isActive,
    isDefault: item.isDefault,
    supportsStopDesk: item.supportsStopDesk,
    autoValidate: item.autoValidate,
    isExternalExcelOnly: item.isExternalExcelOnly,
    originHub: item.originHub,
    trackingUrlTemplate: item.trackingUrlTemplate,
    hasApiKey: Boolean(item.apiKey),
    hasApiToken: Boolean(item.apiToken),
    hasApiSecret: Boolean(item.apiSecret),
    hasAccountId: Boolean(item.accountId),
    maskedTokenPreview: maskPreview(item.apiToken || item.apiKey),
    storeIdentifiers: item.storeIdentifiers,
    rateLimitSnapshot: item.rateLimitSnapshot,
    lastSyncedAt: item.lastSyncedAt,
    weightPricing: normalizeWeightPricing(item.config?.weightPricing),
  };
}

function defaultRedexFallback(): StoredCourierConfig {
  return {
    id: "redex",
    name: "Redex Delivery DZ",
    nameAr: "ريديكس للتوصيل (Redex)",
    family: "ecotrack",
    baseUrl: (process.env.REDEX_BASE_URL || process.env.ECOTRACK_BASE_URL || "https://redex.ecotrack.dz").replace(
      /\/+$/,
      "",
    ),
    isActive: true,
    isDefault: true,
    supportsStopDesk: true,
    autoValidate: false,
    isExternalExcelOnly: false,
    originHub: "07",
    trackingUrlTemplate: "https://redex.ecotrack.dz/tracking?tracking={tracking}",
    apiKey: "",
    apiToken: (process.env.REDEX_API_TOKEN || process.env.ECOTRACK_API_TOKEN || "").trim(),
    apiSecret: "",
    accountId: "",
    webhookSecret: "",
    storeIdentifiers: DEFAULT_STORE_IDENTIFIERS,
    rateLimitSnapshot: {},
    lastSyncedAt: null,
    config: {},
  };
}

export async function listCourierConfigs(): Promise<StoredCourierConfig[]> {
  if (!isDatabaseConfigured()) {
    return [defaultRedexFallback()];
  }
  try {
    const supabase = getDatabaseClient() as any;
    const { data, error } = await supabase
      .from("courier_configurations")
      .select("*")
      .order("is_default", { ascending: false })
      .order("name", { ascending: true });
    if (error || !Array.isArray(data) || data.length === 0) {
      return [defaultRedexFallback()];
    }
    return data.map(normalizeRow);
  } catch {
    return [defaultRedexFallback()];
  }
}

export async function listCourierConfigsPublic(): Promise<PublicCourierConfigDTO[]> {
  const list = await listCourierConfigs();
  return list.map(toPublicCourierDTO);
}

export async function loadCourierConfig(courierId: string): Promise<StoredCourierConfig | null> {
  const cleanId = (courierId || "redex").trim().toLowerCase();
  const all = await listCourierConfigs();
  return all.find((c) => c.id.toLowerCase() === cleanId) || (cleanId === "redex" ? defaultRedexFallback() : null);
}

export async function upsertCourierConfig(input: {
  id: string;
  name?: string;
  nameAr?: string;
  family?: string;
  baseUrl?: string;
  isActive?: boolean;
  isDefault?: boolean;
  supportsStopDesk?: boolean;
  autoValidate?: boolean;
  isExternalExcelOnly?: boolean;
  originHub?: string;
  trackingUrlTemplate?: string | null;
  apiKey?: string | null;
  apiToken?: string | null;
  apiSecret?: string | null;
  accountId?: string | null;
  webhookSecret?: string | null;
  storeIdentifiers?: string[];
  weightPricing?: Partial<WeightPricing>;
}): Promise<PublicCourierConfigDTO> {
  return upsertCourierConfigInternal(input, { allowSyntheticExcelLocal: false });
}

function resolveNextCredentialValue(
  incoming: string | null | undefined,
  existingValue: string | undefined,
  originChanged: boolean,
): string {
  if (incoming === undefined) {
    return originChanged ? "" : (existingValue ?? "");
  }
  const trimmed = typeof incoming === "string" ? incoming.trim() : "";
  if (!trimmed) {
    return "";
  }
  if (!hasNonMaskedSecret(trimmed)) {
    if (originChanged) {
      throw new Error("لا يمكن استخدام بيانات اعتماد مقنّعة عند تغيير عنوان الخادم (baseUrl).");
    }
    return existingValue ?? "";
  }
  return trimmed;
}

async function upsertCourierConfigInternal(
  input: {
    id: string;
    name?: string;
    nameAr?: string;
    family?: string;
    baseUrl?: string;
    isActive?: boolean;
    isDefault?: boolean;
    supportsStopDesk?: boolean;
    autoValidate?: boolean;
    isExternalExcelOnly?: boolean;
    originHub?: string;
    trackingUrlTemplate?: string | null;
    apiKey?: string | null;
    apiToken?: string | null;
    apiSecret?: string | null;
    accountId?: string | null;
    webhookSecret?: string | null;
    storeIdentifiers?: string[];
    weightPricing?: Partial<WeightPricing>;
  },
  options: { allowSyntheticExcelLocal: boolean },
): Promise<PublicCourierConfigDTO> {
  const cleanId = input.id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  const existing = await loadCourierConfig(cleanId);

  const effectiveFamily = String(input.family ?? existing?.family ?? "ecotrack").toLowerCase();
  const isExcelOnly =
    Boolean(input.isExternalExcelOnly ?? existing?.isExternalExcelOnly) || effectiveFamily === "excel_only";

  let validatedBaseUrl: string | undefined;
  let originChanged = false;
  if (input.baseUrl !== undefined) {
    const trimmedUrl = String(input.baseUrl).trim();
    if (options.allowSyntheticExcelLocal && isExcelOnly && trimmedUrl.startsWith("https://excel-import.local/")) {
      validatedBaseUrl = trimmedUrl.replace(/\/+$/, "");
    } else if (isExcelOnly && trimmedUrl === "") {
      validatedBaseUrl = "";
    } else {
      const syntaxChecked = validateExternalHttpsUrlSyntax(trimmedUrl);
      const existingOrigin = safeUrlOrigin(existing?.baseUrl);
      const incomingOrigin = safeUrlOrigin(syntaxChecked);
      const officialOrigin = getOfficialCourierOrigin(cleanId, effectiveFamily);
      const differsFromExisting = Boolean(existing && (!existingOrigin || incomingOrigin !== existingOrigin));
      const differsFromOfficial = Boolean(officialOrigin && incomingOrigin !== officialOrigin);
      if (differsFromExisting || differsFromOfficial) {
        originChanged = true;
        if (!hasCompleteFreshCredentialsForFamily(cleanId, effectiveFamily, input)) {
          throw new Error(
            "تغيير عنوان الخادم (baseUrl) أو استخدام نطاق مخصص يتطلب إدخال جميع بيانات الاعتماد الجديدة وغير المقنّعة.",
          );
        }
      }
      validatedBaseUrl = await assertSafeExternalHttpsUrl(syntaxChecked);
    }
  }

  const resolvedBaseUrl = (
    validatedBaseUrl ??
    existing?.baseUrl ??
    (isExcelOnly ? "" : "https://redex.ecotrack.dz")
  ).replace(/\/+$/, "");

  const nextConfig = {
    ...(existing?.config ?? {}),
    ...(input.weightPricing
      ? {
          weightPricing: normalizeWeightPricing({
            ...normalizeWeightPricing(existing?.config?.weightPricing),
            ...input.weightPricing,
          }),
        }
      : {}),
  };

  const nextApiToken = resolveNextCredentialValue(input.apiToken, existing?.apiToken, originChanged);
  const nextApiKey = resolveNextCredentialValue(input.apiKey, existing?.apiKey, originChanged);
  const nextApiSecret = resolveNextCredentialValue(input.apiSecret, existing?.apiSecret, originChanged);
  const nextAccountId = resolveNextCredentialValue(input.accountId, existing?.accountId, originChanged);
  const nextWebhookSecret = resolveNextCredentialValue(input.webhookSecret, existing?.webhookSecret, originChanged);

  if (isDatabaseConfigured()) {
    const supabase = getDatabaseClient() as any;
    if (input.isDefault) {
      await supabase.from("courier_configurations").update({ is_default: false }).neq("id", cleanId);
    }

    const row: Record<string, unknown> = {
      id: cleanId,
      name: input.name ?? existing?.name ?? cleanId,
      name_ar: input.nameAr ?? existing?.nameAr ?? input.name ?? cleanId,
      family: input.family ?? existing?.family ?? "ecotrack",
      base_url: resolvedBaseUrl,
      is_active: input.isActive ?? existing?.isActive ?? true,
      is_default: input.isDefault ?? existing?.isDefault ?? false,
      supports_stop_desk: input.supportsStopDesk ?? existing?.supportsStopDesk ?? true,
      origin_hub: input.originHub ?? existing?.originHub ?? "07",
      updated_at: new Date().toISOString(),
    };

    // Optional migration columns (safe fallback if migration pending)
    const extendedFields: Record<string, unknown> = {
      auto_validate: input.autoValidate ?? existing?.autoValidate ?? false,
      is_external_excel_only: input.isExternalExcelOnly ?? existing?.isExternalExcelOnly ?? isExcelOnly,
      tracking_url_template:
        input.trackingUrlTemplate !== undefined ? input.trackingUrlTemplate : (existing?.trackingUrlTemplate ?? null),
      store_identifiers: input.storeIdentifiers ?? existing?.storeIdentifiers ?? DEFAULT_STORE_IDENTIFIERS,
      config: nextConfig,
    };

    row.api_token = encryptSecret(nextApiToken);
    row.api_key = encryptSecret(nextApiKey);
    row.api_secret = encryptSecret(nextApiSecret);
    row.account_id = nextAccountId || null;
    row.webhook_secret = encryptSecret(nextWebhookSecret);

    const attempt = await supabase
      .from("courier_configurations")
      .upsert({ ...row, ...extendedFields }, { onConflict: "id" })
      .select()
      .maybeSingle();

    if (attempt.error) {
      // Retry without extended columns if SQL migration hasn't been applied yet
      const retry = await supabase
        .from("courier_configurations")
        .upsert(row, { onConflict: "id" })
        .select()
        .maybeSingle();
      if (retry.data) return toPublicCourierDTO(normalizeRow(retry.data));
    } else if (attempt.data) {
      return toPublicCourierDTO(normalizeRow(attempt.data));
    }
  }

  return toPublicCourierDTO({
    id: cleanId,
    name: String(input.name ?? existing?.name ?? cleanId),
    nameAr: String(input.nameAr ?? existing?.nameAr ?? input.name ?? cleanId),
    family: String(input.family ?? existing?.family ?? "ecotrack"),
    baseUrl: resolvedBaseUrl,
    isActive: input.isActive ?? existing?.isActive ?? true,
    isDefault: input.isDefault ?? existing?.isDefault ?? false,
    supportsStopDesk: input.supportsStopDesk ?? existing?.supportsStopDesk ?? true,
    autoValidate: input.autoValidate ?? existing?.autoValidate ?? false,
    isExternalExcelOnly: input.isExternalExcelOnly ?? existing?.isExternalExcelOnly ?? isExcelOnly,
    originHub: input.originHub ?? existing?.originHub ?? "07",
    trackingUrlTemplate: input.trackingUrlTemplate ?? existing?.trackingUrlTemplate ?? null,
    apiKey: nextApiKey,
    apiToken: nextApiToken,
    apiSecret: nextApiSecret,
    accountId: nextAccountId,
    webhookSecret: nextWebhookSecret,
    storeIdentifiers: input.storeIdentifiers ?? existing?.storeIdentifiers ?? DEFAULT_STORE_IDENTIFIERS,
    rateLimitSnapshot: existing?.rateLimitSnapshot ?? {},
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    config: nextConfig,
  });
}

/**
 * Auto-registers an external courier encountered during Excel reconciliation when not yet saved in DB.
 */
export async function autoRegisterExternalCourier(params: {
  courierId?: string;
  courierName: string;
  family?: string;
  baseUrl?: string;
}): Promise<PublicCourierConfigDTO> {
  const cleanName = params.courierName.trim() || "External Courier";
  const slug =
    (params.courierId || cleanName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || `ext_${Date.now()}`;

  const existing = await loadCourierConfig(slug);
  if (existing) return toPublicCourierDTO(existing);

  const safeCustomBaseUrl = params.baseUrl ? await assertSafeExternalHttpsUrl(params.baseUrl) : undefined;

  return upsertCourierConfigInternal(
    {
      id: slug,
      name: cleanName,
      nameAr: cleanName,
      family: params.family || "excel_only",
      baseUrl: safeCustomBaseUrl || `https://excel-import.local/${slug}`,
      isActive: true,
      isDefault: false,
      supportsStopDesk: true,
      isExternalExcelOnly: true,
    },
    { allowSyntheticExcelLocal: !safeCustomBaseUrl },
  );
}
