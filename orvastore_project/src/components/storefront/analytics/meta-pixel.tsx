"use client";

import { useEffect, useRef, useState } from "react";

import { usePathname } from "next/navigation";

import {
  applyMetaInitialVisitorMatching,
  ensureMetaPixelLoadedClient,
  isMetaDemoModeActive,
  isMetaPixelAllowedForPath,
  type MetaPixelScope,
  resolveMetaUsdToDzdRate,
  sanitizeMetaPixelId,
  trackMetaPageView,
} from "@/lib/analytics/meta-pixel";

export interface MetaPixelProps {
  pixelId?: string;
  enabled?: boolean;
  scope?: MetaPixelScope;
  pages?: string[];
  usdToDzdRate?: number;
}

/**
 * Client-side Meta Pixel navigation tracker paired with `<MetaPixelHeadScript />` in `<head>`.
 */
export function MetaPixel({ pixelId, enabled = true, scope = "all", pages = [], usdToDzdRate }: MetaPixelProps) {
  const pathname = usePathname();
  const previousPathRef = useRef<string | null>(null);
  const [demoActive, setDemoActive] = useState(false);

  const activePixelId =
    pixelId !== undefined
      ? sanitizeMetaPixelId(pixelId)
      : sanitizeMetaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.META_PIXEL_ID);

  const pathAllowed = isMetaPixelAllowedForPath(pathname, { enabled, scope, pages });

  useEffect(() => {
    const isDemo = isMetaDemoModeActive();
    setDemoActive(isDemo);

    if (typeof window !== "undefined") {
      window.__orvaMetaConfig = { enabled, scope, pages };
      if (typeof usdToDzdRate === "number" && Number.isFinite(usdToDzdRate) && usdToDzdRate > 0) {
        window.__orvaMetaUsdToDzdRate = usdToDzdRate;
      } else if (window.__orvaMetaUsdToDzdRate === undefined) {
        window.__orvaMetaUsdToDzdRate = resolveMetaUsdToDzdRate();
      }
    }

    if (!enabled || !activePixelId || !pathAllowed || isDemo) {
      previousPathRef.current = pathname;
      return;
    }

    const wasAlreadyLoaded = Boolean(typeof window !== "undefined" && window.__orvaMetaLoadedIds?.[activePixelId]);
    if (!wasAlreadyLoaded) {
      ensureMetaPixelLoadedClient({ pixelId: activePixelId, enabled, scope, pages, usdToDzdRate });
    } else if (typeof window !== "undefined") {
      window._metaPixelId = activePixelId;
    }

    void applyMetaInitialVisitorMatching();

    if (previousPathRef.current === null) {
      previousPathRef.current = pathname;
      if (!wasAlreadyLoaded) {
        trackMetaPageView();
      }
      return;
    }

    if (previousPathRef.current !== pathname) {
      previousPathRef.current = pathname;
      if (typeof window !== "undefined" && window.__orvaMetaLoadedIds?.[activePixelId]) {
        trackMetaPageView();
      }
    }
  }, [pathname, activePixelId, enabled, scope, pages, pathAllowed, usdToDzdRate]);

  if (!enabled || !activePixelId || !pathAllowed || demoActive) {
    return null;
  }

  return (
    <noscript>
      {/* biome-ignore lint/performance/noImgElement: Meta Pixel standard noscript beacon pixel */}
      <img
        height="1"
        width="1"
        style={{ display: "none" }}
        src={`https://www.facebook.com/tr?id=${encodeURIComponent(activePixelId)}&ev=PageView&noscript=1`}
        alt=""
      />
    </noscript>
  );
}

export default MetaPixel;
