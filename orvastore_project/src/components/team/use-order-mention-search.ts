"use client";

import * as React from "react";

import { orvaFetch } from "@/lib/orva-api";
import { type ChatOrderMentionSummary, extractOrderMentionCodes } from "@/lib/team/order-mentions";

interface UseOrderMentionSearchParams {
  actor: "admin" | "staff";
  messages: Array<{ body: string }>;
  activeQuery: string | null;
  enabled?: boolean;
}

export function useOrderMentionSearch({ actor, messages, activeQuery, enabled = true }: UseOrderMentionSearchParams) {
  const [recentOrders, setRecentOrders] = React.useState<ChatOrderMentionSummary[]>([]);
  const [remoteMatches, setRemoteMatches] = React.useState<ChatOrderMentionSummary[] | null>(null);
  const [orderByCode, setOrderByCode] = React.useState<Record<string, ChatOrderMentionSummary>>({});
  const [isSearching, setIsSearching] = React.useState(false);
  const attemptedCodesRef = React.useRef<Set<string>>(new Set());

  const fetcher = React.useCallback(
    (url: string, init?: RequestInit) => (actor === "admin" ? orvaFetch(url, init) : fetch(url, init)),
    [actor],
  );

  // Prefetch recent orders once when chat mounts for instant 0ms autocomplete
  React.useEffect(() => {
    attemptedCodesRef.current.clear();
    if (!enabled) return;
    const controller = new AbortController();
    const run = async () => {
      try {
        const res = await fetcher(`/api/team/confirmation/orders-mention/?actor=${actor}&limit=20`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { success?: boolean; orders?: ChatOrderMentionSummary[] };
        if (json.success && Array.isArray(json.orders)) {
          setRecentOrders(json.orders);
          for (const o of json.orders) {
            attemptedCodesRef.current.add(o.orderNumber.toUpperCase());
            attemptedCodesRef.current.add(o.id.toUpperCase());
          }
          setOrderByCode((prev) => {
            const next = { ...prev };
            for (const o of json.orders ?? []) {
              next[o.orderNumber.toUpperCase()] = o;
              next[o.id.toUpperCase()] = o;
            }
            return next;
          });
        }
      } catch {
        // Silent ignore on abort / transient network error
      }
    };
    void run();
    return () => controller.abort();
  }, [actor, enabled, fetcher]);

  // Debounced server search when user types >= 2 characters after @
  React.useEffect(() => {
    if (!enabled || activeQuery === null) {
      setRemoteMatches(null);
      setIsSearching(false);
      return;
    }
    const clean = activeQuery.trim();
    if (clean.length < 2) {
      setRemoteMatches(null);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetcher(
          `/api/team/confirmation/orders-mention/?actor=${actor}&q=${encodeURIComponent(clean)}&limit=10`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!res.ok) return;
        const json = (await res.json()) as { success?: boolean; orders?: ChatOrderMentionSummary[] };
        if (json.success && Array.isArray(json.orders)) {
          setRemoteMatches(json.orders);
          for (const o of json.orders) {
            attemptedCodesRef.current.add(o.orderNumber.toUpperCase());
            attemptedCodesRef.current.add(o.id.toUpperCase());
          }
          setOrderByCode((prev) => {
            const next = { ...prev };
            for (const o of json.orders ?? []) {
              next[o.orderNumber.toUpperCase()] = o;
              next[o.id.toUpperCase()] = o;
            }
            return next;
          });
        }
      } catch {
        // Aborted or offline
      } finally {
        setIsSearching(false);
      }
    }, 180);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeQuery, actor, enabled, fetcher]);

  // Batch hydrate any @ORDER codes present inside chat messages
  const codesKey = React.useMemo(() => {
    const allCodes = new Set<string>();
    for (const msg of messages) {
      for (const code of extractOrderMentionCodes(msg.body)) {
        allCodes.add(code);
      }
    }
    return Array.from(allCodes).sort().join(",");
  }, [messages]);

  React.useEffect(() => {
    if (!enabled || !codesKey) return;
    const requestedCodes = codesKey.split(",").filter((c) => c && !attemptedCodesRef.current.has(c));
    if (requestedCodes.length === 0) return;

    for (const code of requestedCodes) {
      attemptedCodesRef.current.add(code);
    }

    const controller = new AbortController();
    const hydrate = async () => {
      try {
        const res = await fetcher(
          `/api/team/confirmation/orders-mention/?actor=${actor}&ids=${encodeURIComponent(requestedCodes.join(","))}&limit=1`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!res.ok) {
          for (const code of requestedCodes) {
            attemptedCodesRef.current.delete(code);
          }
          return;
        }
        const json = (await res.json()) as {
          success?: boolean;
          byCode?: Record<string, ChatOrderMentionSummary>;
        };
        if (json.success && json.byCode && Object.keys(json.byCode).length > 0) {
          const resolvedByCode = json.byCode;
          setOrderByCode((prev) => ({ ...prev, ...resolvedByCode }));
        }
      } catch {
        for (const code of requestedCodes) {
          attemptedCodesRef.current.delete(code);
        }
      }
    };
    void hydrate();
    return () => controller.abort();
  }, [actor, codesKey, enabled, fetcher]);

  // Instant 0ms local filtering combined with server search results
  const suggestions = React.useMemo(() => {
    if (activeQuery === null) return [];
    const q = activeQuery.trim().toLowerCase();
    const base = remoteMatches && q.length >= 2 ? remoteMatches : recentOrders;
    if (!q) return base.slice(0, 8);

    const localFiltered = recentOrders.filter((item) =>
      [
        item.orderNumber,
        item.id,
        item.customerName,
        item.wilaya,
        item.commune,
        item.productName,
        item.trackingCode ?? "",
        item.phoneRevealed ? item.phone : "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );

    const merged = new Map<string, ChatOrderMentionSummary>();
    for (const item of remoteMatches ?? []) {
      merged.set(item.orderNumber.toUpperCase(), item);
    }
    for (const item of localFiltered) {
      const key = item.orderNumber.toUpperCase();
      if (!merged.has(key)) merged.set(key, item);
    }
    return Array.from(merged.values()).slice(0, 8);
  }, [activeQuery, recentOrders, remoteMatches]);

  return {
    suggestions,
    orderByCode,
    isSearching,
  };
}
