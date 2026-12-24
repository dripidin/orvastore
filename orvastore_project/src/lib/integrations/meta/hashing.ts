import crypto from "node:crypto";

export const DEFAULT_EVENT_SOURCE_URL = "https://orva-store.com/";
export const DEFAULT_USD_TO_DZD_RATE = 245;

export const STRICT_META_FBCLID_REGEX = /^[A-Za-z0-9_.=-]+$/;
export const STRICT_META_FBP_REGEX = /^fb\.[0-2]\.[1-9]\d{9,12}\.[A-Za-z0-9_.-]+$/;
export const STRICT_META_FBC_REGEX = /^fb\.[0-2]\.[1-9]\d{12}\.[A-Za-z0-9_.=-]+$/;

const PII_QUERY_PARAM_KEYS = new Set([
  "name",
  "full_name",
  "fullname",
  "customer_name",
  "customername",
  "first_name",
  "firstname",
  "last_name",
  "lastname",
  "fn",
  "ln",
  "phone",
  "phone2",
  "customer_phone",
  "customerphone",
  "tel",
  "telephone",
  "mobile",
  "email",
  "mail",
  "address",
  "street",
  "delivery_address",
  "deliveryaddress",
  "wilaya",
  "commune",
  "city",
  "state",
  "zip",
  "postal",
  "ip",
  "client_ip",
  "ua",
  "user_agent",
  "useragent",
  "token",
  "access_token",
  "capi_token",
  "secret",
  "password",
]);

export interface MetaUserDataInput {
  phone?: string | null;
  phone2?: string | null;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  city?: string | null;
  wilaya?: string | null;
  country?: string | null;
  externalId?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  fbclid?: string | null;
  createdAt?: string | Date | number | null;
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
}

export interface MetaUserData {
  ph?: string[];
  fn?: string[];
  ln?: string[];
  ct?: string[];
  st?: string[];
  country?: string[];
  external_id?: string[];
  fbp?: string;
  fbc?: string;
  client_ip_address?: string;
  client_user_agent?: string;
}

function toAsciiDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
}

/** Returns lowercase 64-char SHA-256 hex digest of a normalized UTF-8 string. */
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Normalizes phone numbers to Meta E.164 digits without leading `+` or `00`.
 * Algerian formats (`0550123456`, `+213 550 12 34 56`, `002130550123456`, etc.)
 * become `213` + 9 digits (e.g. `213550123456`).
 */
export function normalizePhoneForMetaE164(raw?: string | null): string {
  if (!raw) return "";
  const digits = toAsciiDigits(String(raw)).replace(/\D/g, "");
  if (!digits) return "";

  let match = digits.match(/^002130([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^00213([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^2130([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^213([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^0([567]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^0([1-4]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^([567]\d{8})$/);
  if (match) return `213${match[1]}`;

  const stripped = digits.replace(/^00+/, "");
  return stripped.length >= 6 ? stripped : "";
}

/** Splits a full name into lowercase trimmed first token (`fn`) and remaining tokens (`ln`). */
export function splitNameForMeta(fullName?: string | null): { fn: string; ln: string } {
  const clean = String(fullName ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (!clean) return { fn: "", ln: "" };

  const tokens = clean.split(" ").filter(Boolean);
  if (tokens.length === 0) return { fn: "", ln: "" };
  return {
    fn: tokens[0],
    ln: tokens.slice(1).join(" "),
  };
}

/** Normalizes city/commune for Meta (`ct`): lowercase with whitespace and punctuation removed. */
export function normalizeCityForMeta(city?: string | null): string {
  return String(city ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** Normalizes wilaya/state for Meta (`st`): strips numeric prefix like `16 - ` and removes spaces/punctuation. */
export function normalizeWilayaForMeta(wilaya?: string | null): string {
  const trimmed = String(wilaya ?? "").trim();
  if (!trimmed) return "";
  const codeStripped = trimmed.replace(/^\d{1,2}\s*[-–—:]\s*(.+)$/, "$1");
  return codeStripped.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** Normalizes 2-letter ISO country code for Meta (`country`), defaulting to `'dz'`. */
export function normalizeCountryForMeta(country?: string | null): string {
  const clean = String(country ?? "")
    .trim()
    .toLowerCase();
  return /^[a-z]{2}$/.test(clean) ? clean : "dz";
}

/** Trims external identifier (`external_id`) prior to SHA-256 hashing. */
export function normalizeExternalIdForMeta(externalId?: string | null): string {
  return String(externalId ?? "").trim();
}

function looksLikePiiQueryValue(value: string): boolean {
  if (!value) return false;
  if (value.includes("@")) return true;
  const ascii = toAsciiDigits(value);
  return /(?:^|[^\d])(?:\+?213|00213|0)?[567](?:[\s.-]?\d){8}(?:[^\d]|$)/.test(ascii);
}

/**
 * Sanitizes event_source_url by rejecting unsafe schemes, stripping hashes, and removing
 * query params containing customer PII or secrets. Defaults to `https://orva-store.com/`.
 */
export function sanitizeEventSourceUrl(url?: string | null): string {
  const raw = String(url ?? "").trim();
  if (!raw) return DEFAULT_EVENT_SOURCE_URL;

  try {
    const parsed = raw.startsWith("/") && !raw.startsWith("//") ? new URL(raw, DEFAULT_EVENT_SOURCE_URL) : new URL(raw);

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_EVENT_SOURCE_URL;
    }

    parsed.hash = "";
    for (const [key, val] of Array.from(parsed.searchParams.entries())) {
      const normalizedKey = key.trim().toLowerCase();
      if (PII_QUERY_PARAM_KEYS.has(normalizedKey) || looksLikePiiQueryValue(val)) {
        parsed.searchParams.delete(key);
      }
    }

    return parsed.toString();
  } catch {
    return DEFAULT_EVENT_SOURCE_URL;
  }
}

/** Converts a DZD amount into 2-decimal USD using `exchangeRateDzd` (default 245). */
export function convertDzdToUsd(amountDzd: number, exchangeRateDzd = DEFAULT_USD_TO_DZD_RATE): number {
  const rate = Number.isFinite(exchangeRateDzd) && exchangeRateDzd > 0 ? exchangeRateDzd : DEFAULT_USD_TO_DZD_RATE;
  const safeDzd = Number.isFinite(amountDzd) ? Math.max(0, amountDzd) : 0;
  return Number((safeDzd / rate).toFixed(2));
}

function parseStrictTimestampMs(value?: string | Date | number | null): number | undefined {
  let ms: number | null = null;
  if (value instanceof Date) {
    ms = Number.isFinite(value.getTime()) ? Math.round(value.getTime()) : null;
  } else if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    ms = value < 1_000_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  } else if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) ms = Math.round(parsed);
  }
  if (ms === null || ms < 1_000_000_000_000 || ms > 9_999_999_999_999) return undefined;
  return ms;
}

/** Validates a raw Meta `fbclid` click ID (non-empty, URL-safe, no whitespace or template placeholders). */
export function isValidMetaFbclid(raw?: string | null): boolean {
  const clean = String(raw ?? "").trim();
  return Boolean(clean) && clean.length <= 2000 && !clean.startsWith("{{") && STRICT_META_FBCLID_REGEX.test(clean);
}

/** Extracts verbatim `fbclid` from a strictly valid Meta `fbc` string (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function extractFbclidFromMetaFbc(raw?: string | null): string | undefined {
  const clean = String(raw ?? "").trim();
  if (!clean || clean.length > 2048 || !STRICT_META_FBC_REGEX.test(clean)) return undefined;
  const parts = clean.split(".");
  if (parts.length < 4) return undefined;
  const clickPart = parts.slice(3).join(".");
  return isValidMetaFbclid(clickPart) ? clickPart : undefined;
}

/** Validates official Meta Conversions API `fbc` format (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function isValidMetaFbc(raw?: string | null): boolean {
  return Boolean(extractFbclidFromMetaFbc(raw));
}

/** Validates official Meta `fbp` format (`fb.<0-2>.<timestamp>.<id>`). */
export function isValidMetaFbp(raw?: string | null): boolean {
  const clean = String(raw ?? "").trim();
  return Boolean(clean) && clean.length <= 255 && STRICT_META_FBP_REGEX.test(clean);
}

/**
 * Formats a Meta `fbc` (`fb.1.<unix_ms>.<fbclid>`) ONLY when given an already valid `fbc`
 * or a genuine `fbclid` paired with an explicit valid millisecond click timestamp.
 * Rejects malformed values and never fabricates a timestamp from missing/invalid inputs.
 */
export function buildMetaFbc(
  fbclidOrFbc?: string | null,
  clickTimestampMs?: string | Date | number | null,
): string | undefined {
  const clean = String(fbclidOrFbc ?? "").trim();
  if (!clean) return undefined;
  if (clean.startsWith("fb.")) {
    return isValidMetaFbc(clean) ? clean.slice(0, 2048) : undefined;
  }
  if (!isValidMetaFbclid(clean)) return undefined;
  const resolvedMs = parseStrictTimestampMs(clickTimestampMs);
  if (resolvedMs === undefined) return undefined;
  return `fb.1.${resolvedMs}.${clean.slice(0, 2000)}`;
}

function normalizeClientIp(raw?: string | null): string | undefined {
  const first = String(raw ?? "")
    .split(",")[0]
    ?.trim();
  if (!first || first.toLowerCase() === "unknown") return undefined;
  return first.slice(0, 128);
}

/**
 * Builds a Meta CAPI-compliant `user_data` payload with SHA-256 hashed PII arrays
 * and unhashed browser/click parameters (`fbp`, `fbc`, `client_ip_address`, `client_user_agent`).
 * Never stores plaintext phone, name, city, wilaya, or external_id.
 */
export function buildMetaUserData(input: MetaUserDataInput): MetaUserData {
  const userData: MetaUserData = {};

  const phoneHashes = new Set<string>();
  for (const candidate of [input.phone, input.phone2]) {
    const e164 = normalizePhoneForMetaE164(candidate);
    if (e164) phoneHashes.add(sha256Hex(e164));
  }
  if (phoneHashes.size > 0) {
    userData.ph = Array.from(phoneHashes);
  }

  const split = splitNameForMeta(input.fullName);
  const fnRaw = input.firstName?.trim().toLowerCase() || split.fn;
  const lnRaw = input.lastName?.trim().toLowerCase() || split.ln;
  if (fnRaw) userData.fn = [sha256Hex(fnRaw)];
  if (lnRaw) userData.ln = [sha256Hex(lnRaw)];

  const cityNorm = normalizeCityForMeta(input.city);
  if (cityNorm) userData.ct = [sha256Hex(cityNorm)];

  const wilayaNorm = normalizeWilayaForMeta(input.wilaya);
  if (wilayaNorm) userData.st = [sha256Hex(wilayaNorm)];

  userData.country = [sha256Hex(normalizeCountryForMeta(input.country))];

  const extIdNorm = normalizeExternalIdForMeta(input.externalId);
  if (extIdNorm) userData.external_id = [sha256Hex(extIdNorm)];

  const cleanFbp = String(input.fbp ?? "").trim();
  if (isValidMetaFbp(cleanFbp)) {
    userData.fbp = cleanFbp.slice(0, 255);
  }

  const explicitFbc = String(input.fbc ?? "").trim();
  const cleanFbclid = String(input.fbclid ?? "").trim();
  if (isValidMetaFbc(explicitFbc)) {
    const cookieFbclid = extractFbclidFromMetaFbc(explicitFbc);
    if (cookieFbclid) {
      if (isValidMetaFbclid(cleanFbclid)) {
        if (cleanFbclid === cookieFbclid) {
          userData.fbc = explicitFbc.slice(0, 2048);
        } else if (cleanFbclid.length > cookieFbclid.length && cleanFbclid.startsWith(cookieFbclid)) {
          // Recover longer exact fbclid while keeping original click timestamp from valid stored _fbc
          const prefix = explicitFbc.split(".").slice(0, 3).join(".");
          userData.fbc = `${prefix}.${cleanFbclid.slice(0, 2000)}`.slice(0, 2048);
        }
        // If explicitFbc belongs to a different click ID than cleanFbclid, omit mismatched fbc rather than attributing to wrong click
      } else {
        userData.fbc = explicitFbc.slice(0, 2048);
      }
    }
  }
  // Never fabricate user_data.fbc from createdAt or current time when genuine fbc is absent or invalid

  const cleanIp = normalizeClientIp(input.clientIpAddress);
  if (cleanIp) userData.client_ip_address = cleanIp;

  const cleanUa = String(input.clientUserAgent ?? "").trim();
  if (cleanUa) userData.client_user_agent = cleanUa.slice(0, 512);

  return userData;
}
