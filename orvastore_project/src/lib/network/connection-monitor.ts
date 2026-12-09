"use client";

import { useSyncExternalStore } from "react";

export type ConnectionQuality = "fast" | "slow" | "offline";
export type NetworkOverrideMode = "auto" | "slow" | "offline" | "fast";

export interface ConnectionSnapshot {
  quality: ConnectionQuality;
  effectiveType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
  isOnline: boolean;
  hasSlowPendingRequest: boolean;
  pendingCount: number;
  overrideMode: NetworkOverrideMode;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
}

interface NavigatorWithConnection extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
}

declare global {
  interface Window {
    __ORVA_SET_NETWORK_STATE__?: (mode: NetworkOverrideMode) => void;
  }
}

const SLOW_EFFECTIVE_TYPES = new Set(["slow-2g", "2g", "3g"]);
const DEFAULT_SLOW_THRESHOLD_MS = 1500;

export function evaluateConnectionQuality(input: {
  isOnline: boolean;
  effectiveType?: string | null;
  downlinkMbps?: number | null;
  rttMs?: number | null;
  saveData?: boolean;
  hasSlowPendingRequest: boolean;
  overrideMode?: NetworkOverrideMode;
}): ConnectionQuality {
  if (input.overrideMode === "offline") return "offline";
  if (input.overrideMode === "slow") return "slow";
  if (input.overrideMode === "fast") return "fast";

  if (!input.isOnline) return "offline";

  const normalizedType = input.effectiveType?.trim().toLowerCase() ?? null;
  if (input.saveData === true) return "slow";
  if (normalizedType && SLOW_EFFECTIVE_TYPES.has(normalizedType)) return "slow";
  if (typeof input.downlinkMbps === "number" && Number.isFinite(input.downlinkMbps) && input.downlinkMbps < 1.5) {
    return "slow";
  }
  if (typeof input.rttMs === "number" && Number.isFinite(input.rttMs) && input.rttMs >= 600) {
    return "slow";
  }
  if (input.hasSlowPendingRequest) return "slow";

  return "fast";
}

function parseOverrideMode(value: string | null | undefined): NetworkOverrideMode | null {
  if (value === "auto" || value === "slow" || value === "offline" || value === "fast") {
    return value;
  }
  return null;
}

function readNetworkInformation(): {
  effectiveType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
} {
  if (typeof navigator === "undefined") {
    return { effectiveType: null, downlinkMbps: null, rttMs: null, saveData: false };
  }
  const nav = navigator as NavigatorWithConnection;
  const conn = nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
  if (!conn) {
    return { effectiveType: null, downlinkMbps: null, rttMs: null, saveData: false };
  }
  return {
    effectiveType: typeof conn.effectiveType === "string" ? conn.effectiveType : null,
    downlinkMbps: typeof conn.downlink === "number" && Number.isFinite(conn.downlink) ? conn.downlink : null,
    rttMs: typeof conn.rtt === "number" && Number.isFinite(conn.rtt) ? conn.rtt : null,
    saveData: conn.saveData === true,
  };
}

function readUrlOverrideMode(): NetworkOverrideMode | null {
  if (typeof window === "undefined") return null;
  try {
    const param = new URLSearchParams(window.location.search).get("__network");
    return parseOverrideMode(param);
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let overrideMode: NetworkOverrideMode = "auto";
let pendingCount = 0;
let slowPendingCount = 0;
let nextRequestId = 1;
const activeSlowFlags = new Map<number, boolean>();
let initializedBrowserListeners = false;
let currentSnapshot: ConnectionSnapshot = buildSnapshot();

function buildSnapshot(): ConnectionSnapshot {
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  const info = readNetworkInformation();
  const hasSlowPendingRequest = slowPendingCount > 0;
  const quality = evaluateConnectionQuality({
    isOnline,
    effectiveType: info.effectiveType,
    downlinkMbps: info.downlinkMbps,
    rttMs: info.rttMs,
    saveData: info.saveData,
    hasSlowPendingRequest,
    overrideMode,
  });

  return {
    quality,
    effectiveType: info.effectiveType,
    downlinkMbps: info.downlinkMbps,
    rttMs: info.rttMs,
    saveData: info.saveData,
    isOnline,
    hasSlowPendingRequest,
    pendingCount,
    overrideMode,
  };
}

function snapshotsEqual(a: ConnectionSnapshot, b: ConnectionSnapshot): boolean {
  return (
    a.quality === b.quality &&
    a.effectiveType === b.effectiveType &&
    a.downlinkMbps === b.downlinkMbps &&
    a.rttMs === b.rttMs &&
    a.saveData === b.saveData &&
    a.isOnline === b.isOnline &&
    a.hasSlowPendingRequest === b.hasSlowPendingRequest &&
    a.pendingCount === b.pendingCount &&
    a.overrideMode === b.overrideMode
  );
}

function refreshSnapshot(): void {
  const next = buildSnapshot();
  if (snapshotsEqual(currentSnapshot, next)) return;
  currentSnapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function ensureBrowserListeners(): void {
  if (initializedBrowserListeners || typeof window === "undefined") return;
  initializedBrowserListeners = true;

  const urlOverride = readUrlOverrideMode();
  if (urlOverride) {
    overrideMode = urlOverride;
  }

  window.__ORVA_SET_NETWORK_STATE__ = (mode: NetworkOverrideMode) => {
    setNetworkOverrideMode(mode);
  };

  window.addEventListener("online", refreshSnapshot);
  window.addEventListener("offline", refreshSnapshot);

  const nav = navigator as NavigatorWithConnection;
  const conn = nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
  conn?.addEventListener?.("change", refreshSnapshot);

  currentSnapshot = buildSnapshot();
}

export function setNetworkOverrideMode(mode: NetworkOverrideMode): void {
  const parsed = parseOverrideMode(mode) ?? "auto";
  overrideMode = parsed;
  refreshSnapshot();
}

export function getConnectionSnapshot(): ConnectionSnapshot {
  ensureBrowserListeners();
  const latest = buildSnapshot();
  if (!snapshotsEqual(currentSnapshot, latest)) {
    currentSnapshot = latest;
  }
  return currentSnapshot;
}

export function subscribeConnectionSnapshot(listener: () => void): () => void {
  ensureBrowserListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function trackPendingRequest(durationThresholdMs = DEFAULT_SLOW_THRESHOLD_MS): () => void {
  ensureBrowserListeners();
  const id = nextRequestId++;
  let settled = false;
  pendingCount += 1;
  activeSlowFlags.set(id, false);

  const threshold =
    Number.isFinite(durationThresholdMs) && durationThresholdMs >= 0 ? durationThresholdMs : DEFAULT_SLOW_THRESHOLD_MS;
  const timer = setTimeout(() => {
    if (settled) return;
    if (!activeSlowFlags.get(id)) {
      activeSlowFlags.set(id, true);
      slowPendingCount += 1;
      refreshSnapshot();
    }
  }, threshold);

  // Do not hold Node.js test/CLI processes open on orphaned pending timers.
  if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") {
    timer.unref();
  }

  refreshSnapshot();

  return () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (activeSlowFlags.get(id)) {
      slowPendingCount = Math.max(0, slowPendingCount - 1);
    }
    activeSlowFlags.delete(id);
    pendingCount = Math.max(0, pendingCount - 1);
    refreshSnapshot();
  };
}

let trackedFetchDepth = 0;

export function runWithTrackedOrvaFetch<T>(fn: () => Promise<T>): Promise<T> {
  trackedFetchDepth += 1;
  try {
    return fn();
  } finally {
    trackedFetchDepth = Math.max(0, trackedFetchDepth - 1);
  }
}

export function isInsideTrackedOrvaFetch(): boolean {
  return trackedFetchDepth > 0;
}

export function __testResetConnectionMonitor(): void {
  overrideMode = "auto";
  pendingCount = 0;
  slowPendingCount = 0;
  activeSlowFlags.clear();
  trackedFetchDepth = 0;
  currentSnapshot = buildSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

const SERVER_SNAPSHOT: ConnectionSnapshot = {
  quality: "fast",
  effectiveType: null,
  downlinkMbps: null,
  rttMs: null,
  saveData: false,
  isOnline: true,
  hasSlowPendingRequest: false,
  pendingCount: 0,
  overrideMode: "auto",
};

function getServerSnapshot(): ConnectionSnapshot {
  return SERVER_SNAPSHOT;
}

export function useConnectionSnapshot(): ConnectionSnapshot {
  return useSyncExternalStore(subscribeConnectionSnapshot, getConnectionSnapshot, getServerSnapshot);
}

export function useNetworkQuality(): ConnectionQuality {
  return useConnectionSnapshot().quality;
}
