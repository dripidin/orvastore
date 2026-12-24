/**
 * ORVA Store — Meta Pixel Configuration, Sanitizers & Client Event Helpers
 *
 * Dual client/server safe module (zero server-only imports).
 */

import { isDemoModeAllowed } from "@/lib/demo-environment";
import { safeJsonForScript, sanitizePixelPages } from "@/lib/security/html-csv-sanitize";

import { isExcludedAdminPixelPath, normalizePixelPathname } from "./tiktok-pixel";

export const META_PIXEL_ID_REGEX = /^\d{12,20}$/;
export const DEFAULT_META_USD_TO_DZD_RATE = 245;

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

/** Resolves the DZD-per-USD conversion rate from override, runtime config, env, or fallback 245. */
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
      window.fbq('init', pixelId);
    }
    window.fbq('track', 'PageView');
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
    // Child effects run before parent <Script strategy="afterInteractive">; queue for immediate post-init flush.
    window.__orvaMetaPendingQueue = window.__orvaMetaPendingQueue || [];
    window.__orvaMetaPendingQueue.push(() => {
      if (!canEmitMetaPathAndSession() || typeof window.fbq !== "function") return;
      callback();
    });
  } catch {
    // Non-blocking analytics
  }
}

export function trackMetaPageView(): void {
  if (!canEmitMetaPathAndSession() || typeof window.fbq !== "function") return;
  try {
    window.fbq("track", "PageView");
  } catch {
    // Non-blocking analytics
  }
}

export function trackMetaViewContent(params: {
  contentId: string;
  contentName: string;
  priceDzd: number;
  rate?: number;
}): void {
  runWhenMetaReady(() => {
    window.fbq?.("track", "ViewContent", {
      currency: "USD",
      value: convertDzdToUsd(params.priceDzd, params.rate),
      content_ids: [params.contentId],
      content_name: params.contentName,
      content_type: "product",
    });
  });
}

export function trackMetaInitiateCheckout(params: {
  contentId: string;
  contentName: string;
  valueDzd: number;
  rate?: number;
}): void {
  runWhenMetaReady(() => {
    window.fbq?.("track", "InitiateCheckout", {
      currency: "USD",
      value: convertDzdToUsd(params.valueDzd, params.rate),
      content_ids: [params.contentId],
      content_name: params.contentName,
      content_type: "product",
    });
  });
}

export function trackMetaLead(params: {
  orderNumber: string;
  contentId: string;
  contentName: string;
  subtotalDzd: number;
  rate?: number;
}): void {
  const cleanOrderNumber = params.orderNumber.trim();
  if (!cleanOrderNumber) return;

  runWhenMetaReady(() => {
    const dedupKey = `orva_meta_lead_${cleanOrderNumber}`;
    try {
      if (window.sessionStorage?.getItem(dedupKey) === "1") return;
      window.sessionStorage?.setItem(dedupKey, "1");
    } catch {
      // Ignore storage restrictions and emit once per mount
    }

    window.fbq?.(
      "track",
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
