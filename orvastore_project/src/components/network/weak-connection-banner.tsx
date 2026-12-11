"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { RefreshCw, Wifi, WifiOff, X } from "lucide-react";

import { isInsideTrackedOrvaFetch, trackPendingRequest, useConnectionSnapshot } from "@/lib/network/connection-monitor";

let fetchPatchRefCount = 0;
let originalWindowFetch: typeof window.fetch | null = null;

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function installGlobalFetchLatencyMonitor(): () => void {
  if (typeof window === "undefined" || typeof window.fetch !== "function") {
    return () => undefined;
  }

  fetchPatchRefCount += 1;
  if (fetchPatchRefCount === 1 && originalWindowFetch === null) {
    const baseFetch = window.fetch.bind(window);
    originalWindowFetch = window.fetch;

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlText = resolveRequestUrl(input);
      const shouldSkip = isInsideTrackedOrvaFetch() || urlText.includes("/api/orders/stream");
      if (shouldSkip) {
        return baseFetch(input, init);
      }

      const stopTracking = trackPendingRequest(1500);
      try {
        return await baseFetch(input, init);
      } finally {
        stopTracking();
      }
    };
  }

  return () => {
    fetchPatchRefCount = Math.max(0, fetchPatchRefCount - 1);
    if (fetchPatchRefCount === 0 && originalWindowFetch !== null) {
      window.fetch = originalWindowFetch;
      originalWindowFetch = null;
    }
  };
}

export function WeakConnectionBanner() {
  const router = useRouter();
  const snapshot = useConnectionSnapshot();
  const [dismissedForSlow, setDismissedForSlow] = React.useState(false);

  React.useEffect(() => {
    return installGlobalFetchLatencyMonitor();
  }, []);

  React.useEffect(() => {
    if (snapshot.quality !== "slow") {
      setDismissedForSlow(false);
    }
  }, [snapshot.quality]);

  React.useEffect(() => {
    if (snapshot.quality !== "slow" || dismissedForSlow) return;
    const timer = window.setTimeout(() => setDismissedForSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [dismissedForSlow, snapshot.quality]);

  if (snapshot.quality === "fast") {
    return null;
  }

  if (snapshot.quality === "slow" && dismissedForSlow) {
    return null;
  }

  const isOffline = snapshot.quality === "offline";

  return (
    <div role="status" aria-live="polite" dir="rtl" className="pointer-events-none">
      {/* Slim non-blocking top indicator bar */}
      <div
        aria-hidden="true"
        className={`fixed inset-x-0 top-0 z-[45] h-1 ${isOffline ? "bg-rose-600" : "bg-neutral-400"}`}
      />

      {/* Compact floating status pill */}
      <div
        data-testid="weak-connection-banner"
        data-network-quality={snapshot.quality}
        className={`pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom,0px)+5.25rem)] left-1/2 z-[45] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-full border px-3.5 py-2 shadow-lg backdrop-blur-md md:bottom-4 ${
          isOffline
            ? "border-rose-500/40 bg-rose-950/95 text-rose-50"
            : "border-neutral-300 bg-neutral-100 text-neutral-700"
        }`}
      >
        {isOffline ? (
          <WifiOff className="size-4 shrink-0 text-rose-400" aria-hidden="true" />
        ) : (
          <Wifi className="size-4 shrink-0 text-neutral-500" aria-hidden="true" />
        )}

        <span className="truncate font-medium text-xs sm:text-sm">
          {isOffline
            ? "انقطع الاتصال بالإنترنت — تحقق من الشبكة ثم أعد المحاولة"
            : "الاتصال ضعيف حالياً — قد يستغرق التحميل وقتاً أطول"}
        </span>

        <button
          type="button"
          onClick={() => router.refresh()}
          className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 font-semibold text-xs transition ${
            isOffline ? "bg-rose-500 text-white hover:bg-rose-400" : "bg-neutral-800 text-white hover:bg-neutral-700"
          }`}
        >
          <RefreshCw className="size-3" aria-hidden="true" />
          <span>إعادة المحاولة</span>
        </button>

        {!isOffline && (
          <button
            type="button"
            onClick={() => setDismissedForSlow(true)}
            aria-label="إخفاء إشعار ضعف الاتصال"
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-200 hover:text-neutral-900"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
