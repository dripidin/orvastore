/**
 * ORVA Store — Meta Pixel Configuration, Sanitizers & Client Event Helpers
 *
 * Dual client/server safe module (zero server-only imports).
 */

import { getOrCreateVisitorId, isValidFbclid } from "@/lib/analytics/attribution-tracker";
import { isDemoModeAllowed } from "@/lib/demo-environment";
import {
  normalizeEmailForMeta,
  normalizePhoneForMetaE164,
  normalizePostalCodeForMeta,
  resolveAlgeriaGeoForMeta,
  transliterateArabicToLatin,
} from "@/lib/integrations/meta/algeria-geo-meta";
import {
  buildMetaFunnelCustomData,
  buildMetaFunnelEventId,
  buildMetaOrderCustomData,
  buildMetaPurchaseEventId,
  DEFAULT_META_USD_TO_DZD_RATE,
} from "@/lib/integrations/meta/custom-data";
import { safeJsonForScript, sanitizePixelPages } from "@/lib/security/html-csv-sanitize";

import { isExcludedAdminPixelPath, normalizePixelPathname } from "./tiktok-pixel";

export const META_PIXEL_ID_REGEX = /^\d{12,20}$/;
export { DEFAULT_META_USD_TO_DZD_RATE };

export type MetaPixelScope = "all" | "selected";

export interface MetaPixelConfig {
  pixelId: string;
  enabled: boolean;
  scope: MetaPixelScope;
  pages: string[];
  usdToDzdRate?: number;
}

export type FbqFunction = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  loaded?: boolean;
  version?: string;
};

declare global {
  interface Window {
    fbq?: FbqFunction;
    _fbq?: unknown;
    _metaPixelId?: string;
    __orvaMetaLoadedIds?: Record<string, boolean>;
    __orvaMetaVisitorAmApplied?: Record<string, boolean>;
    __orvaMetaUsdToDzdRate?: number;
    __orvaMetaConfig?: Pick<MetaPixelConfig, "enabled" | "scope" | "pages">;
    __orvaMetaPendingQueue?: Array<() => void>;
  }
}

/** Strictly validates a Meta Pixel ID (12-20 ASCII digits) for XSS-safe injection. */
export function sanitizeMetaPixelId(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return META_PIXEL_ID_REGEX.test(trimmed) ? trimmed : "";
}

export interface RawMetaPixelSettingsLike {
  pixelId?: string | null;
  enabled?: boolean | null;
  scope?: string | null;
  pages?: unknown;
  usdToDzdRate?: unknown;
}

/**
 * Normalizes public Meta Pixel settings consistently between Root `<head>` bootstrap
 * (`src/app/layout.tsx`) and Storefront runtime tracker (`src/app/(storefront)/layout.tsx`).
 */
export function resolvePublicMetaPixelRuntimeConfig(metaSettings?: RawMetaPixelSettingsLike | null): MetaPixelConfig {
  const envPixelId = sanitizeMetaPixelId(
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_META_PIXEL_ID || process.env?.META_PIXEL_ID : "",
  );
  const rawPixelId = typeof metaSettings?.pixelId === "string" ? metaSettings.pixelId.trim() : "";
  const resolvedRate = metaSettings?.usdToDzdRate;
  return {
    pixelId: rawPixelId ? sanitizeMetaPixelId(rawPixelId) : envPixelId,
    enabled: metaSettings ? metaSettings.enabled !== false : true,
    scope: metaSettings?.scope === "selected" ? "selected" : "all",
    pages: Array.isArray(metaSettings?.pages)
      ? metaSettings.pages.filter((p): p is string => typeof p === "string")
      : [],
    usdToDzdRate:
      typeof resolvedRate === "number" && Number.isFinite(resolvedRate) && resolvedRate > 0 ? resolvedRate : undefined,
  };
}

/** Returns true only when an explicit Demo Mode session is active in an allowed environment. */
export function isMetaDemoModeActive(): boolean {
  if (typeof window === "undefined") return false;
  if (!isDemoModeAllowed()) return false;
  try {
    return window.localStorage.getItem("orva_demo_session_active") === "true";
  } catch {
    return false;
  }
}

/** Determines whether Meta Pixel is allowed for a given pathname and scope configuration. */
export function isMetaPixelAllowedForPath(
  pathname: string | null | undefined,
  config: Pick<MetaPixelConfig, "enabled" | "scope" | "pages">,
): boolean {
  if (!config.enabled) return false;
  if (isExcludedAdminPixelPath(pathname)) return false;
  if (config.scope !== "selected") return true;

  const normPath = normalizePixelPathname(pathname);
  const allowed = Array.isArray(config.pages) ? config.pages : [];
  return allowed.some((page) => {
    const normAllowed = normalizePixelPathname(page);
    if (normAllowed === "/") return normPath === "/";
    return normPath === normAllowed || normPath.startsWith(`${normAllowed}/`);
  });
}

/** Resolves the DZD-per-USD conversion rate from settings override or injected runtime config. */
export function resolveMetaUsdToDzdRate(rateOverride?: number): number {
  if (typeof rateOverride === "number" && Number.isFinite(rateOverride) && rateOverride > 0) {
    return rateOverride;
  }
  if (
    typeof window !== "undefined" &&
    typeof window.__orvaMetaUsdToDzdRate === "number" &&
    Number.isFinite(window.__orvaMetaUsdToDzdRate) &&
    window.__orvaMetaUsdToDzdRate > 0
  ) {
    return window.__orvaMetaUsdToDzdRate;
  }
  const envRate = typeof process !== "undefined" ? Number(process.env?.NEXT_PUBLIC_META_USD_TO_DZD_RATE) : Number.NaN;
  if (Number.isFinite(envRate) && envRate > 0) {
    return envRate;
  }
  return DEFAULT_META_USD_TO_DZD_RATE;
}

/** Converts a DZD amount to USD rounded to 2 decimal places. */
export function convertDzdToUsd(amountDzd: number, rateOverride?: number): number {
  const numeric = Number(amountDzd);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  const rate = resolveMetaUsdToDzdRate(rateOverride);
  return Number((numeric / rate).toFixed(2));
}

/** Builds the validated Meta Pixel initialization script with admin/demo/scope guards. */
export function buildMetaPixelHeadScript(config: MetaPixelConfig): string {
  const cleanId = sanitizeMetaPixelId(config.pixelId);
  if (!config.enabled || !cleanId) return "";

  const scopeJson = safeJsonForScript(config.scope === "selected" ? "selected" : "all");
  const normalizedPages = Array.from(new Set(sanitizePixelPages(config.pages).map((p) => normalizePixelPathname(p))));
  const pagesJson = safeJsonForScript(normalizedPages);
  const cleanIdJson = safeJsonForScript(cleanId);
  const rateJson = safeJsonForScript(resolveMetaUsdToDzdRate(config.usdToDzdRate));
  const demoEnvAllowedJson = safeJsonForScript(
    typeof process !== "undefined" &&
      (process.env?.NEXT_PUBLIC_ALLOW_DEMO_MODE === "true" || process.env?.NODE_ENV !== "production"),
  );

  return `
(function () {
  try {
    var path = (window.location && window.location.pathname) || "/";
    var normPath = path === "/" ? "/" : path.replace(/\\/+$/, "") || "/";
    if (/^\\/(dashboard|auth)(\\/|$)/i.test(normPath)) return;
    var host = ((window.location && window.location.hostname) || "").toLowerCase();
    var demoAllowed = ${demoEnvAllowedJson} || host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host.slice(-6) === ".local";
    if (demoAllowed && window.localStorage && window.localStorage.getItem("orva_demo_session_active") === "true") return;
    var scope = ${scopeJson};
    var allowedPages = ${pagesJson};
    if (scope === "selected") {
      var matched = allowedPages.some(function (p) {
        return p === "/" ? normPath === "/" : (normPath === p || normPath.indexOf(p + "/") === 0);
      });
      if (!matched) return;
    }
    var pixelId = ${cleanIdJson};
    window._metaPixelId = pixelId;
    window.__orvaMetaUsdToDzdRate = ${rateJson};
    window.__orvaMetaLoadedIds = window.__orvaMetaLoadedIds || {};
    var vidMatch = (document.cookie || '').match(/(?:^|;\\s*)_orva_vid=([^;]+)/);
    var vid = vidMatch && /^[a-zA-Z0-9_-]{12,64}$/.test(vidMatch[1].trim()) ? vidMatch[1].trim() : '';
    if (!vid) {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        vid = window.crypto.randomUUID().replace(/-/g, '');
      } else {
        vid = Date.now().toString(36) + Math.random().toString(36).slice(2, 18);
      }
      if (/^[a-zA-Z0-9_-]{12,64}$/.test(vid)) {
        var sec = (window.location && window.location.protocol === 'https:') ? '; Secure' : '';
        document.cookie = '_orva_vid=' + vid + '; Path=/; Max-Age=7776000; SameSite=Lax' + sec;
      } else {
        vid = '';
      }
    }
    var initMatched = { country: 'dz' };
    if (vid) initMatched.external_id = vid;
    !function(f,b,e,v,n,t,s)
    {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[];t=b.createElement(e);t.async=!0;
    t.onload=function(){try{if(typeof CustomEvent==='function'){window.dispatchEvent(new CustomEvent('orva:meta-pixel-loaded'));}}catch(err){}};
    t.src=v;s=b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t,s)}(window, document,'script',
    'https://connect.facebook.net/en_US/fbevents.js');
    if (!window.__orvaMetaLoadedIds[pixelId]) {
      window.__orvaMetaLoadedIds[pixelId] = true;
      window.fbq('init', pixelId, initMatched);
      if (vid) {
        window.__orvaMetaVisitorAmApplied = window.__orvaMetaVisitorAmApplied || {};
        window.__orvaMetaVisitorAmApplied[pixelId] = true;
      }
    }
    window.fbq('trackSingle', pixelId, 'PageView');
    try { if (typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('orva:meta-pixel-loaded')); } catch (err) {}
    if (Array.isArray(window.__orvaMetaPendingQueue) && window.__orvaMetaPendingQueue.length) {
      var q = window.__orvaMetaPendingQueue.splice(0);
      for (var i = 0; i < q.length; i++) {
        try { q[i](); } catch (err) {}
      }
    }
  } catch (e) {}
})();
`.trim();
}

function canEmitMetaPathAndSession(): boolean {
  if (typeof window === "undefined") return false;
  if (isExcludedAdminPixelPath(window.location?.pathname)) return false;
  if (isMetaDemoModeActive()) return false;
  if (window.__orvaMetaConfig && !isMetaPixelAllowedForPath(window.location?.pathname, window.__orvaMetaConfig)) {
    return false;
  }
  return true;
}

/** Executes a Meta event immediately when `fbq` is ready, or queues until the afterInteractive boot runs. */
function runWhenMetaReady(callback: () => void): void {
  if (!canEmitMetaPathAndSession()) return;
  try {
    if (typeof window.fbq === "function") {
      callback();
      return;
    }
    window.__orvaMetaPendingQueue = window.__orvaMetaPendingQueue || [];
    window.__orvaMetaPendingQueue.push(() => {
      if (!canEmitMetaPathAndSession() || typeof window.fbq !== "function") return;
      callback();
    });
  } catch {
    // Non-blocking analytics
  }
}

function resolveActiveMetaPixelId(): string {
  if (typeof window !== "undefined") {
    const runtimeId = sanitizeMetaPixelId(window._metaPixelId);
    if (runtimeId) return runtimeId;
  }
  return typeof process !== "undefined" ? sanitizeMetaPixelId(process.env?.NEXT_PUBLIC_META_PIXEL_ID) : "";
}

export function trackMetaPageView(): void {
  if (!canEmitMetaPathAndSession() || typeof window.fbq !== "function") return;
  const activePixelId = resolveActiveMetaPixelId();
  if (!activePixelId) return;
  try {
    window.fbq("trackSingle", activePixelId, "PageView");
  } catch {
    // Non-blocking analytics
  }
}

/** Client fallback loader when SPA navigation enters an allowed route after `<head>` skipped init. */
export function ensureMetaPixelLoadedClient(config: MetaPixelConfig): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  const cleanId = sanitizeMetaPixelId(config.pixelId);
  if (!config.enabled || !cleanId) return false;
  if (!isMetaPixelAllowedForPath(window.location?.pathname, config)) return false;
  if (isMetaDemoModeActive()) return false;

  window._metaPixelId = cleanId;
  window.__orvaMetaUsdToDzdRate = resolveMetaUsdToDzdRate(config.usdToDzdRate);
  window.__orvaMetaLoadedIds = window.__orvaMetaLoadedIds || {};
  if (window.__orvaMetaLoadedIds[cleanId] && typeof window.fbq === "function") {
    return true;
  }

  try {
    if (typeof window.fbq !== "function") {
      const n: FbqFunction = ((...args: unknown[]) => {
        if (n.callMethod) {
          n.callMethod(...args);
        } else {
          n.queue = n.queue ?? [];
          n.queue.push(args);
        }
      }) as FbqFunction;
      if (!window._fbq) window._fbq = n;
      n.loaded = true;
      n.version = "2.0";
      n.queue = [];
      window.fbq = n;

      const script = document.createElement("script");
      script.async = true;
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      script.onload = () => {
        try {
          window.dispatchEvent(new CustomEvent("orva:meta-pixel-loaded"));
        } catch {
          // Ignore custom event errors
        }
      };
      const firstScript = document.getElementsByTagName("script")[0];
      firstScript?.parentNode?.insertBefore(script, firstScript);
    }

    const vid = getOrCreateVisitorId();
    const initMatched: Record<string, string> = { country: "dz" };
    if (vid) initMatched.external_id = vid;
    window.__orvaMetaLoadedIds[cleanId] = true;
    window.fbq("init", cleanId, initMatched);
    if (vid) {
      window.__orvaMetaVisitorAmApplied = window.__orvaMetaVisitorAmApplied || {};
      window.__orvaMetaVisitorAmApplied[cleanId] = true;
    }
    return true;
  } catch {
    return false;
  }
}

function readValidQueryFbclidFromLocation(): string | undefined {
  if (typeof window === "undefined" || !window.location?.search) return undefined;
  try {
    const raw = new URLSearchParams(window.location.search).get("fbclid");
    if (raw && isValidFbclid(raw)) return raw.trim();
  } catch {
    // Ignore malformed query strings
  }
  return undefined;
}

function readFbpFromDocumentCookie(): string | undefined {
  if (typeof document === "undefined" || !document.cookie) return undefined;
  try {
    const match = document.cookie.match(/(?:^|;\s*)_fbp=([^;]+)/);
    const val = match?.[1] ? decodeURIComponent(match[1].trim()) : "";
    return /^fb\.[0-2]\.[1-9]\d{9,12}\.[A-Za-z0-9_.-]+$/.test(val) ? val : undefined;
  } catch {
    return undefined;
  }
}

function waitForBrowserFbp(maxWaitMs = 900): Promise<string | undefined> {
  const immediate = readFbpFromDocumentCookie();
  if (immediate || typeof window === "undefined") {
    return Promise.resolve(immediate);
  }
  return new Promise((resolve) => {
    let done = false;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const finish = (value?: string) => {
      if (done) return;
      done = true;
      for (const t of timers) clearTimeout(t);
      window.removeEventListener("orva:meta-pixel-loaded", check);
      resolve(value);
    };
    const check = () => {
      const fbp = readFbpFromDocumentCookie();
      if (fbp) finish(fbp);
    };
    window.addEventListener("orva:meta-pixel-loaded", check);
    for (const delay of [150, 400, 700]) {
      timers.push(setTimeout(check, Math.min(delay, maxWaitMs)));
    }
    timers.push(setTimeout(() => finish(readFbpFromDocumentCookie()), maxWaitMs));
  });
}

function sendMetaFunnelEventToServer(payload: {
  eventName: "ViewContent" | "InitiateCheckout";
  eventId: string;
  contentId: string;
  contentName: string;
  valueDzd: number;
  gateSignals?: {
    honeypot?: string;
    keystrokeCount?: number;
    pointerOrScrollCount?: number;
    pageDwellMs?: number;
  };
}): void {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    const visitorId = getOrCreateVisitorId();
    const queryFbclid = readValidQueryFbclidFromLocation();
    const eventSourceUrl =
      window.location?.origin && window.location.origin !== "null"
        ? `${window.location.origin}${window.location.pathname}`
        : undefined;

    void (async () => {
      const fbp = await waitForBrowserFbp(900);
      await fetch("/api/meta/funnel-event/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        credentials: "same-origin",
        body: JSON.stringify({
          eventName: payload.eventName,
          eventId: payload.eventId,
          contentId: payload.contentId,
          contentName: payload.contentName,
          valueDzd: Number.isFinite(payload.valueDzd) && payload.valueDzd > 0 ? payload.valueDzd : 0,
          eventSourceUrl,
          ...(visitorId ? { visitorId } : {}),
          ...(fbp ? { fbp } : {}),
          ...(queryFbclid ? { queryFbclid } : {}),
          ...(payload.gateSignals ? { gateSignals: payload.gateSignals } : {}),
        }),
      });
    })().catch(() => undefined);
  } catch {
    // Non-blocking analytics mirror
  }
}

export function trackMetaViewContent(params: {
  contentId: string;
  contentName: string;
  priceDzd: number;
  rate?: number;
  eventId?: string;
}): void {
  const eventId = params.eventId?.trim() || buildMetaFunnelEventId("vc");
  runWhenMetaReady(() => {
    const activePixelId = resolveActiveMetaPixelId();
    if (!activePixelId) return;
    const customData = buildMetaFunnelCustomData({
      contentId: params.contentId,
      contentName: params.contentName,
      valueDzd: params.priceDzd,
      usdToDzdRate: resolveMetaUsdToDzdRate(params.rate),
    });
    window.fbq?.("trackSingle", activePixelId, "ViewContent", customData, { eventID: eventId });
    sendMetaFunnelEventToServer({
      eventName: "ViewContent",
      eventId,
      contentId: params.contentId,
      contentName: params.contentName,
      valueDzd: params.priceDzd,
    });
  });
}

export const INITIATE_CHECKOUT_MIN_DWELL_MS = 1_500;
export const HEADLESS_USER_AGENT_REGEX =
  /headlesschrome|headless|phantomjs|playwright|puppeteer|selenium|webdriver|slimerjs|crawl|spider|\bbot\b/i;

export interface InitiateCheckoutGateInput {
  honeypot?: string | null;
  userAgent?: string | null;
  webdriver?: boolean | null;
  keystrokeCount?: number;
  pointerOrScrollCount?: number;
  pageDwellMs?: number;
  minDwellMs?: number;
}

export function passesInitiateCheckoutHumanGate(input: InitiateCheckoutGateInput): {
  allowed: boolean;
  reason?: "honeypot_filled" | "headless_user_agent" | "no_real_interaction" | "min_dwell_not_met";
} {
  if (typeof input.honeypot === "string" && input.honeypot.trim().length > 0) {
    return { allowed: false, reason: "honeypot_filled" };
  }
  const ua =
    input.userAgent !== undefined
      ? String(input.userAgent ?? "")
      : typeof navigator !== "undefined"
        ? navigator.userAgent || ""
        : "";
  if (HEADLESS_USER_AGENT_REGEX.test(ua)) {
    return { allowed: false, reason: "headless_user_agent" };
  }
  const isWebdriver =
    input.webdriver !== undefined
      ? Boolean(input.webdriver)
      : typeof navigator !== "undefined" && Boolean((navigator as { webdriver?: boolean }).webdriver);
  if (isWebdriver) {
    return { allowed: false, reason: "headless_user_agent" };
  }
  const interactions =
    Math.max(0, Number(input.keystrokeCount ?? 0)) + Math.max(0, Number(input.pointerOrScrollCount ?? 0));
  if (interactions < 1) {
    return { allowed: false, reason: "no_real_interaction" };
  }
  const minDwell = Math.max(0, Number(input.minDwellMs ?? INITIATE_CHECKOUT_MIN_DWELL_MS));
  const dwell = Math.max(0, Number(input.pageDwellMs ?? 0));
  if (dwell < minDwell) {
    return { allowed: false, reason: "min_dwell_not_met" };
  }
  return { allowed: true };
}

export function trackMetaInitiateCheckout(params: {
  contentId: string;
  contentName: string;
  valueDzd: number;
  rate?: number;
  eventId?: string;
  gateSignals?: {
    honeypot?: string;
    keystrokeCount?: number;
    pointerOrScrollCount?: number;
    pageDwellMs?: number;
  };
}): void {
  const eventId = params.eventId?.trim() || buildMetaFunnelEventId("ic");
  runWhenMetaReady(() => {
    const activePixelId = resolveActiveMetaPixelId();
    if (!activePixelId) return;
    const customData = buildMetaFunnelCustomData({
      contentId: params.contentId,
      contentName: params.contentName,
      valueDzd: params.valueDzd,
      usdToDzdRate: resolveMetaUsdToDzdRate(params.rate),
    });
    window.fbq?.("trackSingle", activePixelId, "InitiateCheckout", customData, { eventID: eventId });
    sendMetaFunnelEventToServer({
      eventName: "InitiateCheckout",
      eventId,
      contentId: params.contentId,
      contentName: params.contentName,
      valueDzd: params.valueDzd,
      gateSignals: params.gateSignals,
    });
  });
}

export interface MetaAdvancedMatchingInput {
  email?: string | null;
  phone?: string | null;
  fullName?: string | null;
  city?: string | null;
  wilaya?: string | null;
  wilayaCode?: number | null;
  postalCode?: string | null;
  country?: string | null;
  visitorId?: string | null;
  orderNumber?: string | null;
}

async function sha256BrowserHex(value: string): Promise<string | null> {
  if (!value || typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
    return null;
  }
  const encoded = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function buildBrowserAdvancedMatchingPayload(
  input: MetaAdvancedMatchingInput,
): Promise<Record<string, string>> {
  const matched: Record<string, string> = {};
  const setHashed = async (key: string, normalized: string | undefined) => {
    const clean = (normalized ?? "").trim().toLowerCase();
    if (!clean) return;
    const h = await sha256BrowserHex(clean);
    if (h) matched[key] = h;
  };

  await setHashed("em", normalizeEmailForMeta(input.email));
  await setHashed("ph", normalizePhoneForMetaE164(input.phone));

  const nameTokens = String(input.fullName ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean);
  if (nameTokens[0]) {
    const cleanToken0 = nameTokens[0].toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
    await setHashed("fn", transliterateArabicToLatin(nameTokens[0]) || cleanToken0);
  }
  if (nameTokens.length > 1) {
    const lnJoined = nameTokens.slice(1).join(" ");
    const cleanLnJoined = lnJoined.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
    await setHashed("ln", transliterateArabicToLatin(lnJoined) || cleanLnJoined);
  }

  const geo = resolveAlgeriaGeoForMeta({
    wilayaCode: input.wilayaCode,
    wilayaName: input.wilaya,
    communeName: input.city,
    postalCode: input.postalCode,
  });
  await setHashed("ct", geo.cityFr ?? transliterateArabicToLatin(input.city));
  await setHashed("st", geo.stateFr ?? transliterateArabicToLatin(input.wilaya));
  await setHashed("zp", normalizePostalCodeForMeta(geo.postalCode ?? input.postalCode));
  await setHashed(
    "country",
    (input.country ?? "dz").trim().toLowerCase() === "dz" ? "dz" : input.country?.trim().toLowerCase(),
  );

  const extSource = (input.visitorId ?? input.orderNumber ?? "").trim();
  if (extSource) {
    const h = await sha256BrowserHex(extSource);
    if (h) matched.external_id = h;
  }
  return matched;
}

export async function applyMetaInitialVisitorMatching(): Promise<void> {
  if (!canEmitMetaPathAndSession()) return;
  const activePixelId = resolveActiveMetaPixelId();
  if (!activePixelId) return;

  window.__orvaMetaVisitorAmApplied = window.__orvaMetaVisitorAmApplied || {};
  if (window.__orvaMetaVisitorAmApplied[activePixelId]) return;

  const visitorId = getOrCreateVisitorId();
  const matched = await buildBrowserAdvancedMatchingPayload({
    visitorId,
    country: "dz",
  }).catch(() => ({}));
  if (Object.keys(matched).length === 0) return;

  window.__orvaMetaVisitorAmApplied[activePixelId] = true;
  runWhenMetaReady(() => {
    const currentPixelId = resolveActiveMetaPixelId();
    if (!currentPixelId) return;
    try {
      window.fbq?.("init", currentPixelId, matched);
    } catch {
      // Non-blocking analytics
    }
  });
}

export async function applyMetaAdvancedMatching(input: MetaAdvancedMatchingInput): Promise<void> {
  if (!canEmitMetaPathAndSession()) return;
  const matched = await buildBrowserAdvancedMatchingPayload(input).catch(() => ({}));
  if (Object.keys(matched).length === 0) return;

  runWhenMetaReady(() => {
    const activePixelId = resolveActiveMetaPixelId();
    if (!activePixelId) return;
    try {
      window.fbq?.("init", activePixelId, matched);
    } catch {
      // Non-blocking analytics
    }
  });
}

export function trackMetaPurchase(params: {
  orderNumber: string;
  contentId: string;
  contentName: string;
  subtotalDzd?: unknown;
  totalDzd?: unknown;
  rate?: number;
}): void {
  const cleanOrderNumber = params.orderNumber.trim();
  if (!cleanOrderNumber || cleanOrderNumber.toUpperCase() === "ORVA-CONFIRM") return;

  const eventId = buildMetaPurchaseEventId(cleanOrderNumber);

  runWhenMetaReady(() => {
    const activePixelId = resolveActiveMetaPixelId();
    if (!activePixelId) return;

    const customDataResult = buildMetaOrderCustomData({
      orderId: cleanOrderNumber,
      subtotalDzd: params.subtotalDzd,
      totalDzd: params.totalDzd,
      usdToDzdRate: resolveMetaUsdToDzdRate(params.rate),
      contentId: params.contentId,
      contentName: params.contentName,
    });
    if (!customDataResult.ok) {
      console.warn(
        "[Meta Pixel Purchase Skipped]",
        JSON.stringify({ eventId, orderNumber: cleanOrderNumber, reason: customDataResult.reason }),
      );
      return;
    }

    const dedupKey = `orva_meta_purchase_${cleanOrderNumber}`;
    try {
      if (window.sessionStorage?.getItem(dedupKey) === "1") return;
      window.sessionStorage?.setItem(dedupKey, "1");
    } catch {
      // Ignore storage restrictions and emit once per mount
    }

    window.fbq?.("trackSingle", activePixelId, "Purchase", customDataResult.customData, { eventID: eventId });
  });
}

/** @deprecated Orders now emit `Purchase` (`trackMetaPurchase`) instead of `Lead`. */
export function trackMetaLead(params: {
  orderNumber: string;
  contentId: string;
  contentName: string;
  subtotalDzd: number;
  rate?: number;
}): void {
  const cleanOrderNumber = params.orderNumber.trim();
  if (!cleanOrderNumber || cleanOrderNumber.toUpperCase() === "ORVA-CONFIRM") return;

  runWhenMetaReady(() => {
    const activePixelId = resolveActiveMetaPixelId();
    if (!activePixelId) return;

    const dedupKey = `orva_meta_lead_${cleanOrderNumber}`;
    try {
      if (window.sessionStorage?.getItem(dedupKey) === "1") return;
      window.sessionStorage?.setItem(dedupKey, "1");
    } catch {
      // Ignore storage restrictions and emit once per mount
    }

    window.fbq?.(
      "trackSingle",
      activePixelId,
      "Lead",
      {
        currency: "USD",
        value: convertDzdToUsd(params.subtotalDzd, params.rate),
        content_ids: [params.contentId],
        content_name: params.contentName,
        content_type: "product",
      },
      { eventID: `lead:${cleanOrderNumber}` },
    );
  });
}
