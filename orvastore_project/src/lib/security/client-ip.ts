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

const IPV4_MAPPED_IPV6_REGEX = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

function stripIpFormatting(raw: string): string {
  let clean = raw.trim();
  if (!clean) return "";
  if (clean.startsWith("[") && clean.includes("]")) {
    clean = clean.slice(1, clean.indexOf("]"));
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(clean)) {
    clean = clean.slice(0, clean.lastIndexOf(":"));
  }
  const mappedMatch = clean.match(IPV4_MAPPED_IPV6_REGEX);
  if (mappedMatch) {
    clean = mappedMatch[1];
  }
  return clean;
}

/** Returns true when a valid IPv4/IPv6 literal is loopback, link-local, RFC1918, or ULA private. */
export function isPrivateOrNonRoutableIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean) return true;
  if (clean.includes(".")) {
    const parts = clean.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (clean === "::" || clean === "::1") return true;
  if (clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) return true;
  return false;
}

export interface HeaderReadable {
  get(name: string): string | null;
}

/**
 * Resolves the visitor's public IP address from Cloudflare / Hostinger / reverse-proxy headers
 * for Meta CAPI, ignoring internal/loopback hops and preferring public IPv6 over public IPv4.
 */
export function resolvePreferredPublicIp(headersLike: HeaderReadable): string | undefined {
  const rawTokens: string[] = [];
  for (const headerName of ["cf-connecting-ip", "x-real-ip", "x-forwarded-for", "x-vercel-forwarded-for"]) {
    const val = headersLike.get(headerName);
    if (!val) continue;
    for (const part of val.split(",")) {
      const cleaned = stripIpFormatting(part);
      if (cleaned && cleaned.toLowerCase() !== "unknown") {
        rawTokens.push(cleaned);
      }
    }
  }

  const publicCandidates = rawTokens.filter((ip) => isValidIpToken(ip) && !isPrivateOrNonRoutableIp(ip));
  if (publicCandidates.length === 0) return undefined;
  const preferredIpv6 = publicCandidates.find((ip) => ip.includes(":"));
  return (preferredIpv6 ?? publicCandidates[0]).slice(0, 128);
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
