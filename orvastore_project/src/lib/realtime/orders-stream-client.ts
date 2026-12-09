"use client";

let activeSubscribers = 0;
let sharedSource: EventSource | null = null;
let streamConnected = false;
let lastKnownWatermark: string | null = null;

function dispatchOrderSync(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("orva:orders-updated"));
}

/** Returns true when the shared SSE orders stream is currently open and receiving events. */
export function isOrdersStreamConnected(): boolean {
  if (typeof EventSource === "undefined" || !sharedSource) return false;
  return streamConnected && sharedSource.readyState === EventSource.OPEN;
}

function startSharedStream(): void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") return;
  if (sharedSource) return;

  const source = new EventSource("/api/orders/stream/", { withCredentials: true });
  sharedSource = source;

  source.onopen = () => {
    streamConnected = true;
  };

  source.onerror = () => {
    streamConnected = false;
  };

  source.addEventListener("connected", (event) => {
    streamConnected = true;
    try {
      const payload = JSON.parse((event as MessageEvent).data || "{}") as { watermark?: string };
      if (payload.watermark) {
        // If reconnect detected an orders change while disconnected, trigger immediate sync
        if (lastKnownWatermark !== null && payload.watermark !== lastKnownWatermark) {
          dispatchOrderSync();
        }
        lastKnownWatermark = payload.watermark;
      }
    } catch {
      // Ignore malformed connect frame
    }
  });

  source.addEventListener("orders_changed", (event) => {
    streamConnected = true;
    try {
      const payload = JSON.parse((event as MessageEvent).data || "{}") as { watermark?: string };
      if (payload.watermark) {
        lastKnownWatermark = payload.watermark;
      }
    } catch {
      // Still dispatch update
    }
    dispatchOrderSync();
  });
}

function stopSharedStreamIfUnused(): void {
  if (activeSubscribers > 0 || !sharedSource) return;
  streamConnected = false;
  try {
    sharedSource.close();
  } catch {
    // Ignore close error
  }
  sharedSource = null;
}

/**
 * Ref-counted tab-wide SSE subscription to /api/orders/stream.
 * Ensures all dashboard hooks & audio alerts receive live server pushes over one connection.
 */
export function subscribeToOrdersStream(): () => void {
  activeSubscribers += 1;
  startSharedStream();
  return () => {
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    stopSharedStreamIfUnused();
  };
}
