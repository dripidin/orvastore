/**
 * ORVA Storefront Attribution Tracker
 * Captures Meta/TikTok/Google campaign parameters and click IDs on landing,
 * persists them across navigation in localStorage (30-day window), and attaches
 * them cleanly to COD checkout submissions.
 */

export const ATTRIBUTION_STORAGE_KEY = "orva_attribution_v1";
export const ATTRIBUTION_COOKIE_NAME = "_orva_attr";
export const SESSION_ID_COOKIE_NAME = "_orva_sid";
export const SESSION_STORAGE_KEY = "orva_visit_session_v1";
export const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const ATTRIBUTION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

export const META_ADS_URL_PARAMS_TEMPLATE =
  "utm_source=facebook&utm_medium=cpc&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&ad_id={{ad.id}}&adset_id={{adset.id}}&campaign_id={{campaign.id}}&fb_campaign_id={{campaign.id}}&fb_adset_id={{adset.id}}&fb_ad_id={{ad.id}}";

export interface AttributionTouchSnapshot {
  fbCampaignId?: string;
  fbAdsetId?: string;
  fbAdId?: string;
  adName?: string;
  fbclid?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  attributionSource: string;
  landingUrl?: string;
  capturedAt: string;
}

export interface OrderAttribution {
  fbCampaignId?: string;
  fbAdsetId?: string;
  fbAdId?: string;
  adName?: string;
  fbclid?: string;
  fbc?: string;
  fbp?: string;
  ttclid?: string;
  ttp?: string;
  utmCampaign?: string;
  utmSource?: string;
  utmMedium?: string;
  utmContent?: string;
  utmTerm?: string;
  attributionSource: string;
  sessionId?: string;
  visitorId?: string;
  referrer?: string;
  device?: "mobile" | "tablet" | "desktop";
  landingPath?: string;
  landingUrl?: string;
  firstTouch?: AttributionTouchSnapshot;
  capturedAt: string;
  expiresAt: number;
}

const FBP_COOKIE_REGEX = /^fb\.[0-2]\.[1-9]\d{9,12}\.[A-Za-z0-9_.-]+$/;
const FBC_COOKIE_REGEX = /^fb\.[0-2]\.[1-9]\d{12}\.[A-Za-z0-9_.=-]+$/;
const FBCLID_VALUE_REGEX = /^[A-Za-z0-9_.=-]+$/;
const MIN_META_FBCLID_LENGTH = 7;
const MAX_FBCLID_LENGTH = 2000;
const MAX_CLICK_ID_LENGTH = 2048;
const INVALID_FBCLID_PLACEHOLDERS = new Set([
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
const FBC_COOKIE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60; // 90 days per Meta specification
export const VISITOR_ID_COOKIE_NAME = "_orva_vid";
const VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;

/** Reads persistent anonymous first-party visitor ID (`_orva_vid`) from cookie header. */
export function readVisitorIdFromCookie(cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return undefined;
  const match = source.match(/(?:^|;\s*)_orva_vid=([^;]+)/);
  if (!match) return undefined;
  const value = match[1].trim();
  return VISITOR_ID_REGEX.test(value) ? value : undefined;
}

/** Ensures a stable anonymous `_orva_vid` cookie exists (90-day Max-Age, zero PII). */
export function getOrCreateVisitorId(options?: {
  cookieString?: string;
  protocol?: string;
  writeCookie?: (cookieHeader: string) => void;
}): string | undefined {
  const existing = readVisitorIdFromCookie(options?.cookieString);
  if (existing) return existing;

  let generated = "";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    generated = crypto.randomUUID().replace(/-/g, "");
  } else {
    generated = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 18)}`;
  }
  if (!VISITOR_ID_REGEX.test(generated)) return undefined;

  const protocol =
    options?.protocol ?? (typeof window !== "undefined" ? window.location?.protocol : undefined) ?? "http:";
  const secureFlag = protocol === "https:" ? "; Secure" : "";
  const cookieHeader = `${VISITOR_ID_COOKIE_NAME}=${generated}; Path=/; Max-Age=${FBC_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;

  if (options?.writeCookie) {
    options.writeCookie(cookieHeader);
  } else if (typeof document !== "undefined") {
    document.cookie = cookieHeader;
  }
  return generated;
}

const SESSION_TTL_SECONDS = 30 * 60; // 30-minute rolling visit session

/** Reads or creates a 30-minute rolling anonymous visit `session_id` (`_orva_sid`). */
export function getOrCreateSessionId(options?: {
  cookieString?: string;
  protocol?: string;
  writeCookie?: (cookieHeader: string) => void;
}): string | undefined {
  const source = options?.cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  const match = source ? source.match(/(?:^|;\s*)_orva_sid=([^;]+)/) : null;
  if (match && VISITOR_ID_REGEX.test(match[1].trim())) {
    return match[1].trim();
  }
  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (existing && VISITOR_ID_REGEX.test(existing)) return existing;
    } catch {
      // Ignore sessionStorage errors
    }
  }

  let generated = "";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    generated = `s_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  } else {
    generated = `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 16)}`;
  }
  if (!VISITOR_ID_REGEX.test(generated)) return undefined;

  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, generated);
    } catch {
      // Ignore sessionStorage errors
    }
  }
  const protocol =
    options?.protocol ?? (typeof window !== "undefined" ? window.location?.protocol : undefined) ?? "http:";
  const secureFlag = protocol === "https:" ? "; Secure" : "";
  const cookieHeader = `${SESSION_ID_COOKIE_NAME}=${generated}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; SameSite=Lax${secureFlag}`;
  if (options?.writeCookie) {
    options.writeCookie(cookieHeader);
  } else if (typeof document !== "undefined") {
    document.cookie = cookieHeader;
  }
  return generated;
}

/** Classifies user-agent into mobile / tablet / desktop without external deps. */
export function detectDeviceCategory(userAgent?: string): "mobile" | "tablet" | "desktop" {
  const ua = (userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "")).toLowerCase();
  if (!ua) return "desktop";
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return "mobile";
  return "desktop";
}

function writeAttributionCookie(attr: OrderAttribution): void {
  if (typeof document === "undefined") return;
  try {
    // Compact cookie payload (<1.5KB) so browser 4KB cookie limit is never exceeded even with long fbclid
    const compact: OrderAttribution = {
      fbCampaignId: attr.fbCampaignId,
      fbAdsetId: attr.fbAdsetId,
      fbAdId: attr.fbAdId,
      adName: attr.adName,
      fbclid: attr.fbclid ? attr.fbclid.slice(0, 400) : undefined,
      utmCampaign: attr.utmCampaign,
      utmSource: attr.utmSource,
      utmMedium: attr.utmMedium,
      utmContent: attr.utmContent,
      utmTerm: attr.utmTerm,
      attributionSource: attr.attributionSource,
      sessionId: attr.sessionId,
      visitorId: attr.visitorId,
      landingPath: attr.landingPath,
      landingUrl: attr.landingUrl,
      capturedAt: attr.capturedAt,
      expiresAt: attr.expiresAt,
    };
    const protocol = typeof window !== "undefined" ? window.location?.protocol : "http:";
    const secureFlag = protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ATTRIBUTION_COOKIE_NAME}=${encodeURIComponent(JSON.stringify(compact))}; Path=/; Max-Age=${ATTRIBUTION_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;
  } catch {
    // Ignore cookie serialization errors
  }
}

/** Reads the 30-day `_orva_attr` first-party cookie (usable in both browser and server Route Handlers / Actions). */
export function readAttributionFromCookie(cookieString?: string, nowMs = Date.now()): OrderAttribution | null {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return null;
  const match = source.match(/(?:^|;\s*)_orva_attr=([^;]+)/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(match[1])) as OrderAttribution;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.expiresAt && nowMs > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Validates a raw Meta `fbclid` query parameter value. */
export function isValidFbclid(raw?: string | null): boolean {
  if (typeof raw !== "string") return false;
  const clean = raw.trim();
  if (!clean || clean.length < MIN_META_FBCLID_LENGTH || clean.length > MAX_FBCLID_LENGTH) return false;
  if (clean.startsWith("{{") || !FBCLID_VALUE_REGEX.test(clean)) return false;
  if (INVALID_FBCLID_PLACEHOLDERS.has(clean.toLowerCase())) return false;
  if (clean.length < 16 && /^[a-z]+$/.test(clean)) return false;
  return true;
}

/** Extracts verbatim `fbclid` from a strictly valid `fbc` value (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function extractFbclidFromFbc(fbc?: string | null): string | undefined {
  const clean = typeof fbc === "string" ? fbc.trim() : "";
  if (!clean || clean.length > MAX_CLICK_ID_LENGTH || !FBC_COOKIE_REGEX.test(clean)) return undefined;
  const parts = clean.split(".");
  if (parts.length < 4) return undefined;
  const extracted = parts.slice(3).join(".");
  return isValidFbclid(extracted) ? extracted : undefined;
}

/** Validates official Meta `fbc` format (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function isValidFbc(raw?: string | null): boolean {
  return Boolean(extractFbclidFromFbc(raw));
}

function readCleanParam(params: URLSearchParams, ...keys: string[]): string | undefined {
  return readParamWithLimit(params, 255, ...keys);
}

function readParamWithLimit(params: URLSearchParams, maxLen: number, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const val = params.get(key)?.trim();
    if (val && !val.startsWith("{{")) {
      return val.slice(0, maxLen);
    }
  }
  return undefined;
}

/** Extracts Meta browser `_fbc` cookie verbatim ONLY if strictly valid (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function readFbcFromCookie(cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return undefined;
  const match = source.match(/(?:^|;\s*)_fbc=([^;]+)/);
  if (!match) return undefined;
  try {
    const value = decodeURIComponent(match[1]).trim();
    return isValidFbc(value) ? value.slice(0, MAX_CLICK_ID_LENGTH) : undefined;
  } catch {
    return undefined;
  }
}

/** Extracts Meta browser `_fbp` cookie safely if present and matching Meta's format. */
export function readFbpFromCookie(cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return undefined;
  const match = source.match(/(?:^|;\s*)_fbp=([^;]+)/);
  if (!match) return undefined;
  try {
    const value = decodeURIComponent(match[1]).trim();
    return FBP_COOKIE_REGEX.test(value) ? value.slice(0, 255) : undefined;
  } catch {
    return undefined;
  }
}

/** Strips query strings and hashes from a URL, keeping clean `origin + pathname`. */
export function buildCleanLandingUrl(rawUrl?: string | null): string | undefined {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return `${parsed.origin}${parsed.pathname}`.slice(0, 512);
  } catch {
    return undefined;
  }
}

/** Extracts full fbclid from browser `_fbc` cookie if strictly valid (`fb.<0-2>.<13-digit-ms>.<fbclid>`). */
export function readFbclidFromCookie(cookieString?: string): string | undefined {
  return extractFbclidFromFbc(readFbcFromCookie(cookieString));
}

/**
 * Converts a genuine `fbclid` into Meta CAPI `fbc` format (`fb.1.<unix_ms>.<fbclid>`).
 * Rejects invalid click IDs or malformed `fb.*` values without fabricating timestamps.
 */
export function buildFbcFromFbclid(fbclid?: string | null, timestampMs = Date.now()): string | undefined {
  const clean = typeof fbclid === "string" ? fbclid.trim() : "";
  if (!clean) return undefined;
  if (clean.startsWith("fb.")) {
    return isValidFbc(clean) ? clean.slice(0, MAX_CLICK_ID_LENGTH) : undefined;
  }
  if (!isValidFbclid(clean)) return undefined;
  if (!Number.isFinite(timestampMs) || timestampMs < 1_000_000_000_000 || timestampMs > 9_999_999_999_999) {
    return undefined;
  }
  return `fb.1.${Math.round(timestampMs)}.${clean.slice(0, 2000)}`;
}

/**
 * Persists a valid first-party `_fbc` cookie if none exists yet for the given `fbc` click ID.
 * Never overwrites an already-valid `_fbc` cookie belonging to the same `fbclid`.
 */
export function writeFirstPartyFbcCookieIfNeeded(
  fbcValue?: string | null,
  options?: { cookieString?: string; protocol?: string; writeCookie?: (cookieHeader: string) => void },
): boolean {
  if (!isValidFbc(fbcValue)) return false;
  const cleanFbc = String(fbcValue).trim();
  const targetFbclid = extractFbclidFromFbc(cleanFbc);
  if (!targetFbclid) return false;

  const currentCookieFbc = readFbcFromCookie(options?.cookieString);
  if (currentCookieFbc && extractFbclidFromFbc(currentCookieFbc) === targetFbclid) {
    // Preserve real existing _fbc cookie verbatim (never overwrite with artificial value)
    return false;
  }

  const protocol =
    options?.protocol ?? (typeof window !== "undefined" ? window.location?.protocol : undefined) ?? "http:";
  const secureFlag = protocol === "https:" ? "; Secure" : "";
  const cookieHeader = `_fbc=${encodeURIComponent(cleanFbc)}; Path=/; Max-Age=${FBC_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;

  if (options?.writeCookie) {
    options.writeCookie(cookieHeader);
    return true;
  }
  if (typeof document !== "undefined") {
    document.cookie = cookieHeader;
    return true;
  }
  return false;
}

/** Infers normalized attribution_source from URL parameters, click IDs, and referrer. */
export function resolveAttributionSource(input: {
  explicitSource?: string;
  utmSource?: string;
  utmMedium?: string;
  fbclid?: string;
  fbCampaignId?: string;
  ttclid?: string;
  gclid?: string;
  referrer?: string;
}): string {
  const explicit = input.explicitSource?.trim().toLowerCase();
  if (explicit) return explicit;

  const utm = input.utmSource?.trim().toLowerCase() || "";
  const medium = input.utmMedium?.trim().toLowerCase() || "";

  if (utm.includes("facebook") || utm === "fb" || utm === "meta") {
    return medium.includes("organic") ? "facebook_organic" : "facebook_ads";
  }
  if (utm.includes("instagram") || utm === "ig") {
    return medium.includes("organic") ? "instagram_organic" : "instagram_ads";
  }
  if (utm.includes("tiktok") || utm === "tt" || input.ttclid) {
    return "tiktok_ads";
  }
  if (utm.includes("whatsapp") || utm === "wa") {
    return "whatsapp";
  }
  if (utm.includes("google") || input.gclid) {
    return input.gclid || medium.includes("cpc") || medium.includes("paid") ? "google_ads" : "google_organic";
  }
  if (input.fbclid || input.fbCampaignId) {
    return "facebook_ads";
  }
  if (utm) {
    return utm.replace(/[^a-z0-9_-]/g, "_").slice(0, 64) || "direct";
  }

  const ref = input.referrer?.trim().toLowerCase() || "";
  if (ref.includes("facebook.com") || ref.includes("fb.com")) return "facebook_organic";
  if (ref.includes("instagram.com")) return "instagram_organic";
  if (ref.includes("tiktok.com")) return "tiktok_organic";
  if (ref.includes("google.")) return "google_organic";
  if (ref.includes("wa.me") || ref.includes("whatsapp.com")) return "whatsapp";

  return "direct";
}

export function parseAttributionFromUrl(
  search: string,
  options?: { referrer?: string; cookieString?: string; landingPath?: string; landingUrl?: string; nowMs?: number },
): OrderAttribution | null {
  const query = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(query);

  const fbCampaignId = readCleanParam(params, "fb_campaign_id", "campaign_id", "utm_id");
  const fbAdsetId = readCleanParam(params, "fb_adset_id", "adset_id");
  const fbAdId = readCleanParam(params, "fb_ad_id", "ad_id");
  const rawUrlFbclid = readParamWithLimit(params, MAX_CLICK_ID_LENGTH, "fbclid");
  const urlFbclid = rawUrlFbclid && isValidFbclid(rawUrlFbclid) ? rawUrlFbclid : undefined;
  const cookieFbc = readFbcFromCookie(options?.cookieString);
  const cookieFbclid = extractFbclidFromFbc(cookieFbc);
  const fbclid = urlFbclid ?? cookieFbclid;
  const nowMs = options?.nowMs ?? Date.now();
  let fbc: string | undefined = cookieFbc;
  if (urlFbclid) {
    fbc = cookieFbc && cookieFbclid === urlFbclid ? cookieFbc : buildFbcFromFbclid(urlFbclid, nowMs);
  }
  const fbp = readFbpFromCookie(options?.cookieString);
  const ttclid = readParamWithLimit(params, MAX_CLICK_ID_LENGTH, "ttclid");
  const ttpMatch = (options?.cookieString ?? "").match(/(?:^|;\s*)_ttp=([^;]+)/);
  let ttp: string | undefined;
  if (ttpMatch) {
    try {
      const decoded = decodeURIComponent(ttpMatch[1]).trim();
      if (/^[A-Za-z0-9_.-]{6,200}$/.test(decoded)) ttp = decoded;
    } catch {
      // Ignore malformed _ttp cookie
    }
  }
  const gclid = readCleanParam(params, "gclid");
  const utmCampaign = readCleanParam(params, "utm_campaign");
  const utmSource = readCleanParam(params, "utm_source");
  const utmMedium = readCleanParam(params, "utm_medium");
  const utmContent = readCleanParam(params, "utm_content");
  const utmTerm = readCleanParam(params, "utm_term");
  const adName = readCleanParam(params, "ad_name") ?? utmContent;
  const explicitSource = readCleanParam(params, "attribution_source");

  const hasExplicitSignals = [
    fbCampaignId,
    fbAdsetId,
    fbAdId,
    fbclid,
    ttclid,
    gclid,
    utmCampaign,
    utmSource,
    utmContent,
    utmTerm,
    explicitSource,
  ].some(Boolean);

  const inferredSource = resolveAttributionSource({
    explicitSource,
    utmSource,
    utmMedium,
    fbclid,
    fbCampaignId: fbCampaignId ?? fbAdId ?? fbAdsetId,
    ttclid,
    gclid,
    referrer: options?.referrer,
  });

  if (!hasExplicitSignals && inferredSource === "direct") {
    return null;
  }

  const cleanLandingUrl = buildCleanLandingUrl(options?.landingUrl);
  const capturedAt = new Date(nowMs).toISOString();

  return {
    fbCampaignId,
    fbAdsetId,
    fbAdId,
    adName,
    fbclid,
    fbc,
    fbp,
    ttclid,
    ttp,
    utmCampaign,
    utmSource,
    utmMedium,
    utmContent,
    utmTerm,
    attributionSource: inferredSource,
    referrer: options?.referrer ? options.referrer.slice(0, 512) : undefined,
    landingPath: options?.landingPath,
    landingUrl: cleanLandingUrl,
    firstTouch: {
      fbCampaignId,
      fbAdsetId,
      fbAdId,
      adName,
      fbclid,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      attributionSource: inferredSource,
      landingUrl: cleanLandingUrl,
      capturedAt,
    },
    capturedAt,
    expiresAt: nowMs + ATTRIBUTION_TTL_MS,
  };
}

export function getStoredAttribution(nowMs = Date.now()): OrderAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as OrderAttribution;
      if (parsed && typeof parsed === "object") {
        if (parsed.expiresAt && nowMs > parsed.expiresAt) {
          window.localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
        } else {
          return parsed;
        }
      }
    }
  } catch {
    // Fall back to 30-day first-party cookie
  }
  return readAttributionFromCookie(undefined, nowMs);
}

export function captureAttributionFromUrl(
  searchOverride?: string,
  landingPathOverride?: string,
): OrderAttribution | null {
  if (typeof window === "undefined") return null;

  const existing = getStoredAttribution();
  const cookieString = typeof document !== "undefined" ? document.cookie : "";
  const currentFbp = readFbpFromCookie(cookieString);
  const currentFbc = readFbcFromCookie(cookieString);
  const currentCookieFbclid = extractFbclidFromFbc(currentFbc);
  const cleanLandingPath = (landingPathOverride ?? window.location.pathname).split("?")[0].split("#")[0] || "/";
  const origin = window.location?.origin && window.location.origin !== "null" ? window.location.origin : "";
  const currentLandingUrl = buildCleanLandingUrl(origin ? `${origin}${cleanLandingPath}` : undefined);

  const parsed = parseAttributionFromUrl(searchOverride ?? window.location.search, {
    referrer: typeof document !== "undefined" ? document.referrer : "",
    cookieString,
    landingPath: cleanLandingPath,
    landingUrl: currentLandingUrl,
  });

  if (!parsed) {
    // Keep previous non-expired attribution; real _fbc / _fbp cookies ALWAYS win over synthesized localStorage.
    if (existing) {
      const existingFbclid = isValidFbclid(existing.fbclid) ? existing.fbclid?.trim() : undefined;
      const validStoredFbc =
        isValidFbc(existing.fbc) && (!existingFbclid || extractFbclidFromFbc(existing.fbc) === existingFbclid)
          ? existing.fbc
          : undefined;
      const nextFbp = currentFbp ?? (existing.fbp && FBP_COOKIE_REGEX.test(existing.fbp) ? existing.fbp : undefined);
      // Real _fbc cookie overrides any synthesized localStorage fbc and keeps fbclid consistent
      const nextFbc = currentFbc ?? validStoredFbc;
      const nextFbclid = (currentFbc ? currentCookieFbclid : undefined) ?? existingFbclid;
      const nextLandingUrl = existing.landingUrl ?? currentLandingUrl;

      if (
        nextFbp !== existing.fbp ||
        nextFbc !== existing.fbc ||
        nextFbclid !== existing.fbclid ||
        nextLandingUrl !== existing.landingUrl
      ) {
        const refreshed: OrderAttribution = {
          ...existing,
          fbclid: nextFbclid,
          fbp: nextFbp,
          fbc: nextFbc,
          sessionId: existing.sessionId ?? getOrCreateSessionId({ cookieString }),
          visitorId: existing.visitorId ?? getOrCreateVisitorId({ cookieString }),
          device: existing.device ?? detectDeviceCategory(),
          landingUrl: nextLandingUrl,
        };
        try {
          window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(refreshed));
        } catch {
          // Ignore storage quota errors
        }
        writeAttributionCookie(refreshed);
        return refreshed;
      }
      return existing;
    }

    const direct: OrderAttribution = {
      attributionSource: currentFbc ? "facebook_ads" : "direct",
      fbclid: currentCookieFbclid,
      fbp: currentFbp,
      fbc: currentFbc,
      sessionId: getOrCreateSessionId({ cookieString }),
      visitorId: getOrCreateVisitorId({ cookieString }),
      device: detectDeviceCategory(),
      referrer: typeof document !== "undefined" && document.referrer ? document.referrer.slice(0, 512) : undefined,
      landingPath: cleanLandingPath,
      landingUrl: currentLandingUrl,
      capturedAt: new Date().toISOString(),
      expiresAt: Date.now() + ATTRIBUTION_TTL_MS,
    };
    try {
      window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(direct));
    } catch {
      // Ignore storage quota errors
    }
    writeAttributionCookie(direct);
    return direct;
  }

  // Only persist first-party _fbc cookie when URL carries a genuine fbclid and no matching _fbc cookie exists yet.
  if (parsed.fbclid && parsed.fbc) {
    writeFirstPartyFbcCookieIfNeeded(parsed.fbc);
  }

  const reReadFbc = readFbcFromCookie();
  const reReadFbclid = extractFbclidFromFbc(reReadFbc);
  const reReadFbp = readFbpFromCookie();

  const existingFbclid = isValidFbclid(existing?.fbclid) ? existing?.fbclid?.trim() : undefined;
  const sameSource = existing && existing.attributionSource === parsed.attributionSource;
  const mergedFbclid = parsed.fbclid ?? reReadFbclid ?? (sameSource ? existingFbclid : undefined);

  let mergedFbc: string | undefined;
  if (reReadFbc && (!mergedFbclid || reReadFbclid === mergedFbclid)) {
    // Real _fbc cookie strictly wins over synthesized localStorage value
    mergedFbc = reReadFbc;
  } else if (parsed.fbc && (!mergedFbclid || extractFbclidFromFbc(parsed.fbc) === mergedFbclid)) {
    mergedFbc = parsed.fbc;
  } else if (
    sameSource &&
    isValidFbc(existing?.fbc) &&
    (!mergedFbclid || extractFbclidFromFbc(existing?.fbc) === mergedFbclid)
  ) {
    mergedFbc = existing?.fbc;
  }

  const sessionId = getOrCreateSessionId({ cookieString });
  const visitorId = getOrCreateVisitorId({ cookieString });
  const device = detectDeviceCategory();

  const preservedFirstTouch: AttributionTouchSnapshot | undefined =
    existing?.firstTouch && existing.firstTouch.attributionSource !== "direct"
      ? existing.firstTouch
      : parsed.firstTouch;

  const merged: OrderAttribution = {
    fbCampaignId: parsed.fbCampaignId ?? (sameSource ? existing?.fbCampaignId : undefined),
    fbAdsetId: parsed.fbAdsetId ?? (sameSource ? existing?.fbAdsetId : undefined),
    fbAdId: parsed.fbAdId ?? (sameSource ? existing?.fbAdId : undefined),
    adName: parsed.adName ?? (sameSource ? existing?.adName : undefined),
    fbclid: mergedFbclid,
    fbc: mergedFbc,
    fbp: reReadFbp ?? parsed.fbp ?? existing?.fbp,
    ttclid: parsed.ttclid ?? (sameSource ? existing?.ttclid : undefined),
    ttp: parsed.ttp ?? existing?.ttp,
    utmCampaign: parsed.utmCampaign ?? (sameSource ? existing?.utmCampaign : undefined),
    utmSource: parsed.utmSource ?? (sameSource ? existing?.utmSource : undefined),
    utmMedium: parsed.utmMedium ?? (sameSource ? existing?.utmMedium : undefined),
    utmContent: parsed.utmContent ?? (sameSource ? existing?.utmContent : undefined),
    utmTerm: parsed.utmTerm ?? (sameSource ? existing?.utmTerm : undefined),
    attributionSource: parsed.attributionSource || (existing?.attributionSource ?? "direct"),
    sessionId: sessionId ?? existing?.sessionId,
    visitorId: visitorId ?? existing?.visitorId,
    referrer: parsed.referrer ?? existing?.referrer,
    device,
    landingPath: parsed.landingPath ?? existing?.landingPath,
    landingUrl: parsed.landingUrl ?? existing?.landingUrl ?? currentLandingUrl,
    firstTouch: preservedFirstTouch,
    capturedAt: parsed.capturedAt,
    expiresAt: parsed.expiresAt,
  };

  try {
    window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
  writeAttributionCookie(merged);

  return merged;
}

/**
 * Re-synchronizes stored attribution with live `_fbc` / `_fbp` cookies (e.g. after Meta Pixel script finishes loading).
 */
export function refreshAttributionFromCookies(cookieStringOverride?: string): OrderAttribution | null {
  if (typeof window === "undefined") return null;
  const cookieString = cookieStringOverride ?? (typeof document !== "undefined" ? document.cookie : "");
  const cookieFbc = readFbcFromCookie(cookieString);
  const cookieFbclid = extractFbclidFromFbc(cookieFbc);
  const cookieFbp = readFbpFromCookie(cookieString);
  const existing = getStoredAttribution();

  if (!existing && !cookieFbc && !cookieFbp) return null;

  const existingFbclid = isValidFbclid(existing?.fbclid) ? existing?.fbclid?.trim() : undefined;
  const validExistingFbc =
    isValidFbc(existing?.fbc) && (!existingFbclid || extractFbclidFromFbc(existing?.fbc) === existingFbclid)
      ? existing?.fbc
      : undefined;

  const nextFbc = cookieFbc ?? validExistingFbc;
  const nextFbclid = cookieFbclid ?? existingFbclid;
  const nextFbp = cookieFbp ?? (existing?.fbp && FBP_COOKIE_REGEX.test(existing.fbp) ? existing.fbp : undefined);

  const base: OrderAttribution = existing ?? {
    attributionSource: cookieFbc ? "facebook_ads" : "direct",
    capturedAt: new Date().toISOString(),
    expiresAt: Date.now() + ATTRIBUTION_TTL_MS,
  };
  const updated: OrderAttribution = {
    ...base,
    fbclid: nextFbclid,
    fbc: nextFbc,
    fbp: nextFbp,
    attributionSource: base.attributionSource === "direct" && cookieFbc ? "facebook_ads" : base.attributionSource,
  };

  if (!existing || updated.fbc !== existing.fbc || updated.fbclid !== existing.fbclid || updated.fbp !== existing.fbp) {
    try {
      window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  }
  return updated;
}

/**
 * Resolves checkout submission `fbclid`, `fbc`, and `fbp` enforcing cookie-over-localStorage priority,
 * strict Meta format validation, and zero contradiction between cookie and click identifiers.
 */
export function resolveCheckoutMetaIdentifiers(options?: {
  cookieString?: string;
  storedAttribution?: OrderAttribution | null;
}): { fbclid?: string; fbc?: string; fbp?: string; visitorId?: string } {
  const cookieFbc = readFbcFromCookie(options?.cookieString);
  const cookieFbclid = extractFbclidFromFbc(cookieFbc);
  const cookieFbp = readFbpFromCookie(options?.cookieString);
  const visitorId =
    readVisitorIdFromCookie(options?.cookieString) ??
    (typeof document !== "undefined" ? getOrCreateVisitorId({ cookieString: options?.cookieString }) : undefined);
  const attr = options?.storedAttribution ?? getStoredAttribution();

  const storedFbclid = isValidFbclid(attr?.fbclid) ? attr?.fbclid?.trim() : undefined;
  const validStoredFbc =
    isValidFbc(attr?.fbc) && (!storedFbclid || extractFbclidFromFbc(attr?.fbc) === storedFbclid)
      ? attr?.fbc?.trim()
      : undefined;
  const validStoredFbp = attr?.fbp && FBP_COOKIE_REGEX.test(attr.fbp.trim()) ? attr.fbp.trim() : undefined;

  // Real valid _fbc cookie strictly takes priority over synthesized localStorage; keep fbclid aligned with fbc
  let fbc: string | undefined;
  let fbclid: string | undefined;
  if (cookieFbc && cookieFbclid) {
    fbc = cookieFbc;
    fbclid = cookieFbclid;
  } else {
    fbc = validStoredFbc;
    fbclid = storedFbclid ?? extractFbclidFromFbc(validStoredFbc);
  }

  return {
    fbclid,
    fbc,
    fbp: cookieFbp ?? validStoredFbp,
    visitorId,
  };
}
