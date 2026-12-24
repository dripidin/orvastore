import {
  containsArabicScript,
  normalizeEmailForMeta,
  normalizePhoneForMetaE164,
  normalizePostalCodeForMeta,
  resolveAlgeriaGeoForMeta,
  toAsciiDigitsMeta,
  transliterateArabicToLatin,
} from "./algeria-geo-meta";
import crypto from "node:crypto";

export {
  containsArabicScript,
  normalizeEmailForMeta,
  normalizePhoneForMetaE164,
  normalizePostalCodeForMeta,
  resolveAlgeriaGeoForMeta,
  transliterateArabicToLatin,
};

export const DEFAULT_EVENT_SOURCE_URL = `${(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://orva-store.com").replace(/\/+$/, "")}/`;
export const DEFAULT_USD_TO_DZD_RATE = 245;

export const STRICT_META_FBCLID_REGEX = /^[A-Za-z0-9_.=-]+$/;
export const STRICT_META_FBP_REGEX = /^fb\.[0-2]\.[1-9]\d{9,12}\.[A-Za-z0-9_.-]+$/;
export const STRICT_META_FBC_REGEX = /^fb\.[0-2]\.[1-9]\d{12}\.[A-Za-z0-9_.=-]+$/;
export const MIN_META_FBCLID_LENGTH = 7;
export const MAX_META_FBCLID_LENGTH = 2000;
export const MAX_META_FBC_LENGTH = 2048;
export const INVALID_FBCLID_PLACEHOLDERS = new Set([
  "fbclid",
  "null",
  "undefined",
  "none",
  "nan",
  "true",
  "false",
  "test",
  "example",
  "clickid",
]);

export type MetaFbcValidationReason =
  | "missing"
  | "too_long"
  | "malformed_format"
  | "literal_placeholder"
  | "too_short"
  | "invalid_fbclid";

export type MetaFbcValidationResult = { ok: true; value: string } | { ok: false; reason: MetaFbcValidationReason };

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
  email?: string | null;
  phone?: string | null;
  phone2?: string | null;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  city?: string | null;
  wilaya?: string | null;
  wilayaCode?: number | null;
  postalCode?: string | null;
  country?: string | null;
  externalId?: string | null;
  visitorId?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  fbclid?: string | null;
  createdAt?: string | Date | number | null;
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
}

export interface MetaUserData {
  em?: string[];
  ph?: string[];
  fn?: string[];
  ln?: string[];
  ct?: string[];
  st?: string[];
  zp?: string[];
  country?: string[];
  external_id?: string[];
  fbp?: string;
  fbc?: string;
  client_ip_address?: string;
  client_user_agent?: string;
}

/** Returns lowercase 64-char SHA-256 hex digest of a normalized UTF-8 string. */
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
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
  const ascii = toAsciiDigitsMeta(value);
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

/** Validates a raw Meta `fbclid` click ID without modifying or truncating it. */
export function isValidMetaFbclid(raw?: string | null): boolean {
  if (typeof raw !== "string") return false;
  const clean = raw.trim();
  if (!clean || clean.length < MIN_META_FBCLID_LENGTH || clean.length > MAX_META_FBCLID_LENGTH) return false;
  if (clean.startsWith("{{") || !STRICT_META_FBCLID_REGEX.test(clean)) return false;
  if (INVALID_FBCLID_PLACEHOLDERS.has(clean.toLowerCase())) return false;
  if (clean.length < 16 && /^[a-z]+$/.test(clean)) return false;
  return true;
}

/** Strictly validates a Meta `fbc` value (`fb.<0-2>.<13-digit-ms>.<fbclid>`) without mutating or slicing it. */
export function validateMetaFbcPayload(raw?: string | null): MetaFbcValidationResult {
  if (typeof raw !== "string") return { ok: false, reason: "missing" };
  const clean = raw.trim();
  if (!clean) return { ok: false, reason: "missing" };
  if (clean.length > MAX_META_FBC_LENGTH) return { ok: false, reason: "too_long" };
  if (!STRICT_META_FBC_REGEX.test(clean)) return { ok: false, reason: "malformed_format" };
  const parts = clean.split(".");
  if (parts.length < 4) return { ok: false, reason: "malformed_format" };
  const clickPart = parts.slice(3).join(".");
  if (INVALID_FBCLID_PLACEHOLDERS.has(clickPart.toLowerCase())) {
    return { ok: false, reason: "literal_placeholder" };
  }
  if (clickPart.length < MIN_META_FBCLID_LENGTH) {
    return { ok: false, reason: "too_short" };
  }
  if (!isValidMetaFbclid(clickPart)) {
    return { ok: false, reason: "invalid_fbclid" };
  }
  return { ok: true, value: clean };
}

/**
 * Checks whether an `fbc` click segment matches a raw `fbclid`, allowing ONLY an exact
 * match or Meta's official `capi-param-builder-nodejs` appended token (`.AQ...`).
 */
export function isMatchingMetaFbcClick(fbcClick: string, rawFbclid: string): boolean {
  if (!fbcClick || !rawFbclid) return false;
  if (fbcClick === rawFbclid) return true;
  if (!fbcClick.startsWith(`${rawFbclid}.`)) return false;
  const suffix = fbcClick.slice(rawFbclid.length + 1);
  return /^AQ[A-Za-z0-9_-]{4,32}$/.test(suffix);
}

/** Extracts verbatim `fbclid` from a strictly valid Meta `fbc` string (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function extractFbclidFromMetaFbc(raw?: string | null): string | undefined {
  const checked = validateMetaFbcPayload(raw);
  if (!checked.ok) return undefined;
  return checked.value.split(".").slice(3).join(".");
}

/** Validates official Meta Conversions API `fbc` format (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function isValidMetaFbc(raw?: string | null): boolean {
  return validateMetaFbcPayload(raw).ok;
}

/** Validates official Meta `fbp` format (`fb.<0-2>.<timestamp>.<id>`). */
export function isValidMetaFbp(raw?: string | null): boolean {
  const clean = String(raw ?? "").trim();
  return Boolean(clean) && clean.length <= 255 && STRICT_META_FBP_REGEX.test(clean);
}

/**
 * Formats a Meta `fbc` (`fb.1.<unix_ms>.<fbclid>`) ONLY when given an already valid `fbc`
 * or a genuine `fbclid` paired with an explicit valid millisecond click timestamp.
 */
export function buildMetaFbc(
  fbclidOrFbc?: string | null,
  clickTimestampMs?: string | Date | number | null,
): string | undefined {
  if (typeof fbclidOrFbc !== "string") return undefined;
  const clean = fbclidOrFbc.trim();
  if (!clean) return undefined;
  if (clean.startsWith("fb.")) {
    return isValidMetaFbc(clean) ? clean : undefined;
  }
  if (!isValidMetaFbclid(clean)) return undefined;
  const resolvedMs = parseStrictTimestampMs(clickTimestampMs);
  if (resolvedMs === undefined) return undefined;
  const candidate = `fb.1.${resolvedMs}.${clean}`;
  return candidate.length <= MAX_META_FBC_LENGTH ? candidate : undefined;
}

function normalizeClientIp(raw?: string | null): string | undefined {
  const candidates = String(raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && part.toLowerCase() !== "unknown");
  if (candidates.length === 0) return undefined;
  const ipv6 = candidates.find((ip) => ip.includes(":"));
  return (ipv6 ?? candidates[0]).slice(0, 128);
}

function buildHashedVariants(rawValues: Array<string | null | undefined>, includeLatin = false): string[] {
  const hashes = new Set<string>();
  for (const raw of rawValues) {
    const clean = String(raw ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, "");
    if (!clean) continue;
    hashes.add(sha256Hex(clean));
    if (includeLatin && containsArabicScript(raw)) {
      const latin = transliterateArabicToLatin(raw);
      if (latin) hashes.add(sha256Hex(latin));
    }
  }
  return Array.from(hashes);
}

/**
 * Builds a Meta CAPI-compliant `user_data` payload with SHA-256 hashed PII arrays
 * (`em`, `ph`, `fn`, `ln`, `ct`, `st`, `zp`, `country`, `external_id`) and unhashed
 * browser/click parameters (`fbp`, `fbc`, `client_ip_address`, `client_user_agent`).
 */
export function buildMetaUserData(input: MetaUserDataInput): MetaUserData {
  const userData: MetaUserData = {};

  const emailNorm = normalizeEmailForMeta(input.email);
  if (emailNorm) {
    userData.em = [sha256Hex(emailNorm)];
  }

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
  const fnHashes = buildHashedVariants([fnRaw], true);
  const lnHashes = buildHashedVariants([lnRaw], true);
  if (fnHashes.length > 0) userData.fn = fnHashes;
  if (lnHashes.length > 0) userData.ln = lnHashes;

  const geo = resolveAlgeriaGeoForMeta({
    wilayaCode: input.wilayaCode,
    wilayaName: input.wilaya,
    communeName: input.city,
    postalCode: input.postalCode,
  });

  const cityNorm = normalizeCityForMeta(input.city);
  const ctHashes = buildHashedVariants([geo.cityFr, cityNorm], true);
  if (ctHashes.length > 0) userData.ct = ctHashes;

  const wilayaNorm = normalizeWilayaForMeta(input.wilaya);
  const stHashes = buildHashedVariants([geo.stateFr, wilayaNorm], true);
  if (stHashes.length > 0) userData.st = stHashes;

  const zpNorm = normalizePostalCodeForMeta(geo.postalCode ?? input.postalCode);
  if (zpNorm) userData.zp = [sha256Hex(zpNorm)];

  userData.country = [sha256Hex(normalizeCountryForMeta(input.country))];

  const extHashes = new Set<string>();
  const cleanVisitorId = String(input.visitorId ?? "").trim();
  if (cleanVisitorId) extHashes.add(sha256Hex(cleanVisitorId));
  const extIdNorm = normalizeExternalIdForMeta(input.externalId);
  if (extIdNorm) extHashes.add(sha256Hex(extIdNorm));
  if (extHashes.size > 0) {
    userData.external_id = Array.from(extHashes);
  }

  const cleanFbp = String(input.fbp ?? "").trim();
  if (isValidMetaFbp(cleanFbp)) {
    userData.fbp = cleanFbp.slice(0, 255);
  }

  const explicitFbc = typeof input.fbc === "string" ? input.fbc.trim() : "";
  const cleanFbclid = typeof input.fbclid === "string" ? input.fbclid.trim() : "";
  if (isValidMetaFbc(explicitFbc)) {
    const cookieFbclid = extractFbclidFromMetaFbc(explicitFbc);
    if (cookieFbclid && (!cleanFbclid || isMatchingMetaFbcClick(cookieFbclid, cleanFbclid))) {
      userData.fbc = explicitFbc;
    }
  }

  const cleanIp = normalizeClientIp(input.clientIpAddress);
  if (cleanIp) userData.client_ip_address = cleanIp;

  const cleanUa = String(input.clientUserAgent ?? "").trim();
  if (cleanUa) userData.client_user_agent = cleanUa.slice(0, 512);

  return userData;
}
