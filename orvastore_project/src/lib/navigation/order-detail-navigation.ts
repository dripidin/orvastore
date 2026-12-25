"use client";

import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { mapOrvaOrderToOrderRow } from "@/lib/orders/order-row-mapper";
import type { OrvaOrder } from "@/lib/orva-api";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

const SNAPSHOT_STORAGE_PREFIX = "orva:order-detail-snapshot:v1:";
const snapshotMemoryCache = new Map<string, OrderRow>();

interface RouterLike {
  push: (href: string) => void;
  prefetch?: (href: string) => void;
}

interface DocumentWithViewTransition {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => {
    finished?: Promise<void>;
  };
}

export function getOrderDetailHref(orderId: string, audience: WorkspaceAudience = "admin"): string {
  const safeId = encodeURIComponent(orderId.trim());
  return audience === "member" ? `/confirm-desk/orders/${safeId}/` : `/dashboard/orders/${safeId}/`;
}

export function seedOrderDetailSnapshot(order: OrderRow | OrvaOrder): OrderRow {
  const row = "createdAt" in order ? mapOrvaOrderToOrderRow(order) : order;
  snapshotMemoryCache.set(row.id, row);

  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(`${SNAPSHOT_STORAGE_PREFIX}${row.id}`, JSON.stringify(row));
    } catch {
      // Ignore quota/private-mode storage errors; memory cache remains intact.
    }
  }

  return row;
}

export function readOrderDetailSnapshot(orderId: string): OrderRow | null {
  const normalizedId = orderId.trim();
  const cached = snapshotMemoryCache.get(normalizedId);
  if (cached) return cached;

  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${SNAPSHOT_STORAGE_PREFIX}${normalizedId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OrderRow;
    if (parsed && typeof parsed.id === "string") {
      snapshotMemoryCache.set(normalizedId, parsed);
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Navigates to the hidden order route with background prefetch + View Transition API stretched deceleration
 * so opening an order page feels continuous with zero abrupt reload flash.
 */
export function navigateWithOrderTransition(
  router: RouterLike,
  href: string,
  orderSnapshot?: OrderRow | OrvaOrder | null,
): void {
  if (orderSnapshot) {
    seedOrderDetailSnapshot(orderSnapshot);
  }
  router.prefetch?.(href);

  if (typeof document === "undefined") {
    router.push(href);
    return;
  }

  const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const doc = document as DocumentWithViewTransition;

  if (prefersReducedMotion || typeof doc.startViewTransition !== "function") {
    router.push(href);
    return;
  }

  document.documentElement.dataset.orderTransition = "true";
  const transition = doc.startViewTransition(() => {
    router.push(href);
  });

  const clearFlag = () => {
    delete document.documentElement.dataset.orderTransition;
  };

  const finishedPromise = transition && typeof transition === "object" ? transition.finished : undefined;
  if (finishedPromise !== undefined) {
    void Promise.resolve(finishedPromise).then(clearFlag, clearFlag);
  } else {
    window.setTimeout(clearFlag, 520);
  }
}
