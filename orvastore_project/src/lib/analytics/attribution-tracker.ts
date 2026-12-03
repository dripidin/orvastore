/**
 * ORVA Storefront Attribution Tracker
 * Captures Meta/TikTok/Google campaign parameters and click IDs on landing,
 * persists them across navigation in localStorage (30-day window), and attaches
 * them cleanly to COD checkout submissions.
 */

export const ATTRIBUTION_STORAGE_KEY = "orva_attribution_v1";
export const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const META_ADS_URL_PARAMS_TEMPLATE =
  "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&fb_campaign_id={{campaign.id}}&fb_adset_id={{adset.id}}&fb_ad_id={{ad.id}}";

export interface OrderAttribution {
  fbCampaignId?: string;
  fbAdsetId?: string;
  fbAdId?: string;
  fbclid?: string;
  fbc?: string;
  fbp?: string;
  ttclid?: string;
  ttp?: string;
  utmCampaign?: string;
  utmSource?: string;
  utmMedium?: string;
  attributionSource: string;
  landingPath?: string;
  landingUrl?: string;
  capturedAt: string;
  expiresAt: number;
}

const FBP_COOKIE_REGEX = /^fb\.\d+\.\d+\.[A-Za-z0-9_-]+$/;
const FBC_COOKIE_REGEX = /^fb\.\d+\.\d+\..+$/;
const MAX_CLICK_ID_LENGTH = 2048;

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

/** Extracts Meta browser `_fbc` cookie verbatim if present and matching Meta's format. */
export function readFbcFromCookie(cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return undefined;
  const match = source.match(/(?:^|;\s*)_fbc=([^;]+)/);
  if (!match) return undefined;
  try {
    const value = decodeURIComponent(match[1]).trim();
    return FBC_COOKIE_REGEX.test(value) ? value.slice(0, MAX_CLICK_ID_LENGTH) : undefined;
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

/** Extracts full fbclid from browser `_fbc` cookie if present (format: fb.1.<ts>.<fbclid>). */
export function readFbclidFromCookie(cookieString?: string): string | undefined {
  const fbc = readFbcFromCookie(cookieString);
  if (!fbc) return undefined;
  const parts = fbc.split(".");
  if (parts.length < 4) return undefined;
  const extracted = parts.slice(3).join(".").trim();
  return extracted ? extracted.slice(0, MAX_CLICK_ID_LENGTH) : undefined;
}

/** Converts a raw fbclid into Meta CAPI `fbc` format (`fb.1.<unix_ms>.<fbclid>`). */
export function buildFbcFromFbclid(fbclid?: string | null, timestampMs = Date.now()): string | undefined {
  const clean = fbclid?.trim();
  if (!clean) return undefined;
  if (clean.startsWith("fb.")) return clean;
  return `fb.1.${timestampMs}.${clean}`;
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
  const urlFbclid = readParamWithLimit(params, MAX_CLICK_ID_LENGTH, "fbclid");
  const cookieFbc = readFbcFromCookie(options?.cookieString);
  const cookieFbclid = readFbclidFromCookie(options?.cookieString);
  const fbclid = urlFbclid ?? cookieFbclid;
  const nowMs = options?.nowMs ?? Date.now();
  let fbc = cookieFbc;
  if (urlFbclid) {
    fbc = cookieFbc?.endsWith(`.${urlFbclid}`) ? cookieFbc : buildFbcFromFbclid(urlFbclid, nowMs);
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
    explicitSource,
  ].some(Boolean);

  const inferredSource = resolveAttributionSource({
    explicitSource,
    utmSource,
    utmMedium,
    fbclid,
    fbCampaignId,
    ttclid,
    gclid,
    referrer: options?.referrer,
  });

  if (!hasExplicitSignals && inferredSource === "direct") {
    return null;
  }

  return {
    fbCampaignId,
    fbAdsetId,
    fbAdId,
    fbclid,
    fbc,
    fbp,
    ttclid,
    ttp,
    utmCampaign,
    utmSource,
    utmMedium,
    attributionSource: inferredSource,
    landingPath: options?.landingPath,
    landingUrl: buildCleanLandingUrl(options?.landingUrl),
    capturedAt: new Date(nowMs).toISOString(),
    expiresAt: nowMs + ATTRIBUTION_TTL_MS,
  };
}

export function getStoredAttribution(nowMs = Date.now()): OrderAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OrderAttribution;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.expiresAt && nowMs > parsed.expiresAt) {
      window.localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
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
    // Keep any previous non-expired ad click attribution; refresh fbp/fbc/landingUrl if newly available.
    if (existing) {
      const nextFbp = currentFbp ?? existing.fbp;
      const nextFbc =
        existing.fbc ??
        (currentFbc && (!existing.fbclid || currentFbc.endsWith(`.${existing.fbclid}`)) ? currentFbc : undefined);
      const nextLandingUrl = existing.landingUrl ?? currentLandingUrl;
      if (nextFbp !== existing.fbp || nextFbc !== existing.fbc || nextLandingUrl !== existing.landingUrl) {
        const refreshed: OrderAttribution = {
          ...existing,
          fbp: nextFbp,
          fbc: nextFbc,
          landingUrl: nextLandingUrl,
        };
        try {
          window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(refreshed));
        } catch {
          // Ignore storage quota errors
        }
        return refreshed;
      }
      return existing;
    }
    const direct: OrderAttribution = {
      attributionSource: "direct",
      fbp: currentFbp,
      fbc: currentFbc,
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
    return direct;
  }

  const sameSource = existing && existing.attributionSource === parsed.attributionSource;
  const mergedFbclid = parsed.fbclid ?? (sameSource ? existing?.fbclid : undefined);
  const mergedFbc =
    parsed.fbc ??
    (currentFbc && (!mergedFbclid || currentFbc.endsWith(`.${mergedFbclid}`)) ? currentFbc : undefined) ??
    (sameSource ? existing?.fbc : undefined);
  const merged: OrderAttribution = {
    fbCampaignId: parsed.fbCampaignId ?? (sameSource ? existing?.fbCampaignId : undefined),
    fbAdsetId: parsed.fbAdsetId ?? (sameSource ? existing?.fbAdsetId : undefined),
    fbAdId: parsed.fbAdId ?? (sameSource ? existing?.fbAdId : undefined),
    fbclid: mergedFbclid,
    fbc: mergedFbc,
    fbp: parsed.fbp ?? currentFbp ?? existing?.fbp,
    ttclid: parsed.ttclid ?? (sameSource ? existing?.ttclid : undefined),
    ttp: parsed.ttp ?? existing?.ttp,
    utmCampaign: parsed.utmCampaign ?? (sameSource ? existing?.utmCampaign : undefined),
    utmSource: parsed.utmSource ?? (sameSource ? existing?.utmSource : undefined),
    utmMedium: parsed.utmMedium ?? (sameSource ? existing?.utmMedium : undefined),
    attributionSource: parsed.attributionSource || (existing?.attributionSource ?? "direct"),
    landingPath: parsed.landingPath ?? existing?.landingPath,
    landingUrl: parsed.landingUrl ?? existing?.landingUrl ?? currentLandingUrl,
    capturedAt: parsed.capturedAt,
    expiresAt: parsed.expiresAt,
  };

  try {
    window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }

  return merged;
}
