"use client";

import * as React from "react";

import { orvaFetch } from "@/lib/orva-api";

/**
 * Spam-queue badge count. Polls a small count endpoint while the tab is visible,
 * on a slower cadence than team chat (which refreshes every few seconds).
 */
export function useSpamQueueCount(enabled = true): number {
  const [count, setCount] = React.useState(0);

  React.useEffect(() => {
    if (!enabled) return;
    let active = true;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      void orvaFetch("/api/risk/spams/count")
        .then((response) => (response.ok ? response.json() : null))
        .then((data: { success?: boolean; count?: number } | null) => {
          if (active && data?.success) setCount(Math.max(0, Number(data.count) || 0));
        })
        .catch(() => undefined);
    };

    load();
    const id = window.setInterval(load, 20_000);
    window.addEventListener("orva:orders-updated", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      window.clearInterval(id);
      window.removeEventListener("orva:orders-updated", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [enabled]);

  return count;
}
