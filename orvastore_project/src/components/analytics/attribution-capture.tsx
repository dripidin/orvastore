"use client";

import { Suspense, useEffect, useRef } from "react";

import { usePathname, useSearchParams } from "next/navigation";

import {
  captureAttributionFromUrl,
  detectDeviceCategory,
  getOrCreateSessionId,
  getOrCreateVisitorId,
  refreshAttributionFromCookies,
} from "@/lib/analytics/attribution-tracker";

function isTrackableStorefrontPath(pathname: string): boolean {
  if (!pathname) return false;
  return (
    !pathname.startsWith("/dashboard") &&
    !pathname.startsWith("/confirm-desk") &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/unauthorized")
  );
}

function AttributionCaptureInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastTrackedKeyRef = useRef<string>("");

  useEffect(() => {
    const query = searchParams.toString();
    const attr = captureAttributionFromUrl(query ? `?${query}` : undefined, pathname);

    if (typeof window === "undefined" || !isTrackableStorefrontPath(pathname)) {
      return;
    }

    const sessionId = attr?.sessionId ?? getOrCreateSessionId();
    if (!sessionId) return;

    const adKey = attr?.fbAdId ?? "__organic__";
    const dedupKey = `${sessionId}::${adKey}`;
    if (lastTrackedKeyRef.current === dedupKey) return;
    lastTrackedKeyRef.current = dedupKey;

    const payload = JSON.stringify({
      sessionId,
      visitorId: attr?.visitorId ?? getOrCreateVisitorId() ?? null,
      adId: attr?.fbAdId ?? null,
      adName: attr?.adName ?? attr?.utmContent ?? null,
      adsetId: attr?.fbAdsetId ?? null,
      campaignId: attr?.fbCampaignId ?? null,
      utmSource: attr?.utmSource ?? null,
      utmMedium: attr?.utmMedium ?? null,
      utmCampaign: attr?.utmCampaign ?? null,
      utmContent: attr?.utmContent ?? null,
      utmTerm: attr?.utmTerm ?? null,
      fbclid: attr?.fbclid ?? null,
      attributionSource: attr?.attributionSource ?? "direct",
      landingUrl: attr?.landingUrl ?? `${window.location.origin}${pathname}`,
      landingPath: pathname,
      referrer: typeof document !== "undefined" && document.referrer ? document.referrer.slice(0, 512) : null,
      device: attr?.device ?? detectDeviceCategory(),
    });

    fetch("/api/visits/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => undefined);
  }, [pathname, searchParams]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncCookies = () => {
      refreshAttributionFromCookies();
    };
    window.addEventListener("orva:meta-pixel-loaded", syncCookies);
    // Catch async fbevents.js cookie writes if pixel loaded before React attached the listener
    const delayedTimer = window.setTimeout(syncCookies, 800);
    return () => {
      window.removeEventListener("orva:meta-pixel-loaded", syncCookies);
      window.clearTimeout(delayedTimer);
    };
  }, []);

  return null;
}

export function AttributionCapture() {
  return (
    <Suspense fallback={null}>
      <AttributionCaptureInner />
    </Suspense>
  );
}
