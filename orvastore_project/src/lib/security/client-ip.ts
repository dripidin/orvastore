import type { NextRequest } from "next/server";

const SAFE_IP_TOKEN_PATTERN = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]{2,45})$/;

export function isValidIpToken(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 45 || !SAFE_IP_TOKEN_PATTERN.test(trimmed)) {
    return false;
  }
  if (trimmed.includes(".")) {
    const parts = trimmed.split(".");
    if (parts.length !== 4) return false;
    return parts.every((p) => {
      const n = Number(p);
      return Number.isInteger(n) && n >= 0 && n <= 255 && String(n) === p;
    });
  }
  return trimmed.includes(":");
}

/**
 * Extracts a client IP bucket key without trusting spoofable leftmost `x-forwarded-for[0]` entries.
 * Priority: `cf-connecting-ip` -> `x-real-ip` -> `request.ip` -> rightmost valid hop in `x-forwarded-for`.
 */
export function extractTrustedClientIp(request: NextRequest): string {
  const cfIp = (request.headers.get("cf-connecting-ip") || "").split(",")[0]?.trim() || "";
  if (isValidIpToken(cfIp)) return cfIp;

  const realIp = (request.headers.get("x-real-ip") || "").split(",")[0]?.trim() || "";
  if (isValidIpToken(realIp)) return realIp;

  const runtimeIp =
    typeof (request as { ip?: unknown }).ip === "string" ? (request as { ip?: string }).ip?.trim() || "" : "";
  if (isValidIpToken(runtimeIp)) return runtimeIp;

  const xff = (request.headers.get("x-forwarded-for") || "").trim();
  if (xff) {
    const hops = xff
      .split(",")
      .map((s) => s.trim())
      .filter((s) => isValidIpToken(s));
    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }

  return "unattributed-client";
}
