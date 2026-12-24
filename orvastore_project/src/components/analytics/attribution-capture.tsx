"use client";

import { Suspense, useEffect } from "react";

import { usePathname, useSearchParams } from "next/navigation";

import { captureAttributionFromUrl, refreshAttributionFromCookies } from "@/lib/analytics/attribution-tracker";

function AttributionCaptureInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const query = searchParams.toString();
    captureAttributionFromUrl(query ? `?${query}` : undefined, pathname);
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
