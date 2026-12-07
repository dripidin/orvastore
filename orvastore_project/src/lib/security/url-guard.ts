/**
 * SSRF & Outbound URL Guard
 * - Validates HTTPS-only external URLs without credentials, queries, or fragments
 * - Blocks localhost, internal TLDs, private/reserved IPv4/IPv6 ranges, and IPv4-mapped IPv6
 * - Performs DNS resolution verification to block DNS-rebinding attacks
 */

import dns from "node:dns/promises";
import net from "node:net";

export type DnsLookupAllFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

let testDnsLookupOverride: DnsLookupAllFn | null = null;

/**
 * Test-only hook to deterministically mock DNS resolution in offline unit suites.
 */
export function __testSetDnsLookupOverride(override: DnsLookupAllFn | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("__testSetDnsLookupOverride is forbidden in production");
  }
  testDnsLookupOverride = override;
}

function isPrivateOrReservedIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    !Number.isInteger(d) ||
    a < 0 ||
    a > 255 ||
    b < 0 ||
    b > 255 ||
    c < 0 ||
    c > 255 ||
    d < 0 ||
    d > 255
  ) {
    return true;
  }

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a >= 224) return true; // 224.0.0.0/4+ (multicast & reserved)

  return false;
}

function parseIpv6ToGroups(ip: string): number[] | null {
  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (seg: string): number[] | null => {
    if (!seg) return [];
    const parts = seg.split(":");
    const out: number[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.includes(".")) {
        if (i !== parts.length - 1 || !net.isIPv4(part)) return null;
        const octets = part.split(".").map((n) => Number.parseInt(n, 10));
        out.push((octets[0] << 8) | octets[1]);
        out.push((octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
        out.push(Number.parseInt(part, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegmentList(doubleColonParts[0]);
  const right = parseSegmentList(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function groupsToIpv4Octets(gHigh: number, gLow: number): [number, number, number, number] {
  return [(gHigh >> 8) & 0xff, gHigh & 0xff, (gLow >> 8) & 0xff, gLow & 0xff];
}

/**
 * Checks whether an IPv4 or IPv6 literal (including bracketed/zoned/IPv4-mapped)
 * falls into any private, loopback, link-local, metadata, or reserved range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const stripped = String(ip || "")
    .trim()
    .replace(/^\[|\]$/g, "")
    .split("%")[0]
    .trim()
    .toLowerCase();

  if (!stripped) return false;

  if (net.isIPv4(stripped)) {
    const [a, b, c, d] = stripped.split(".").map((n) => Number.parseInt(n, 10));
    return isPrivateOrReservedIpv4Octets(a, b, c, d);
  }

  if (net.isIPv6(stripped)) {
    const groups = parseIpv6ToGroups(stripped);
    if (!groups) return true;

    const allZeroPrefix5 = groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0;

    // :: and ::1
    if (allZeroPrefix5 && groups[5] === 0 && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) {
      return true;
    }

    // IPv4-mapped IPv6 ::ffff:0:0/96
    if (allZeroPrefix5 && groups[5] === 0xffff) {
      const [a, b, c, d] = groupsToIpv4Octets(groups[6], groups[7]);
      return isPrivateOrReservedIpv4Octets(a, b, c, d);
    }

    // Deprecated IPv4-compatible ::/96
    if (allZeroPrefix5 && groups[5] === 0) {
      const [a, b, c, d] = groupsToIpv4Octets(groups[6], groups[7]);
      return isPrivateOrReservedIpv4Octets(a, b, c, d);
    }

    // NAT64 well-known prefix 64:ff9b::/96
    if (
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0
    ) {
      const [a, b, c, d] = groupsToIpv4Octets(groups[6], groups[7]);
      return isPrivateOrReservedIpv4Octets(a, b, c, d);
    }

    // fc00::/7 (Unique Local Addresses)
    if ((groups[0] & 0xfe00) === 0xfc00) return true;

    // fe80::/10 (Link-local)
    if ((groups[0] & 0xffc0) === 0xfe80) return true;

    // fec0::/10 (Deprecated site-local)
    if ((groups[0] & 0xffc0) === 0xfec0) return true;

    // ff00::/8 (Multicast)
    if ((groups[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return false;
}

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".arpa", ".home.arpa"];

/**
 * Validates external HTTPS base URL syntax, rejecting non-HTTPS protocols,
 * embedded credentials, query/fragment tricks, internal hostnames, and private IPs.
 */
export function validateExternalHttpsUrlSyntax(rawUrl: string): string {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    throw new Error("عنوان الخادم (URL) مطلوب.");
  }

  if (trimmed.includes("?") || trimmed.includes("#")) {
    throw new Error("غير مسموح بوجود معاملات استعلام (?) أو أجزاء (#) في عنوان الخادم.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("صيغة عنوان الخادم (URL) غير صالحة.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("يجب أن يستخدم عنوان الخادم الخارجي بروتوكول HTTPS فقط.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("غير مسموح بتضمين اسم مستخدم أو كلمة مرور داخل عنوان الخادم.");
  }

  if (parsed.search || parsed.hash) {
    throw new Error("غير مسموح بوجود معاملات استعلام (?) أو أجزاء (#) في عنوان الخادم.");
  }

  const bareHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const normalizedHost = bareHost.replace(/\.+$/, "");

  if (
    !normalizedHost ||
    normalizedHost === "localhost" ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix))
  ) {
    throw new Error("عنوان المضيف المحلي أو الداخلي غير مسموح به.");
  }

  if (isPrivateOrReservedIp(normalizedHost)) {
    throw new Error("عنوان IP خاص أو محجوز غير مسموح به.");
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

/**
 * Validates syntax and resolves DNS records to ensure the target hostname
 * does not resolve to any private, loopback, link-local, or reserved IP.
 */
export async function assertSafeExternalHttpsUrl(rawUrl: string, resolver?: typeof dns.lookup): Promise<string> {
  const normalized = validateExternalHttpsUrlSyntax(rawUrl);
  const hostname = new URL(normalized).hostname.replace(/^\[|\]$/g, "");

  if (net.isIP(hostname) !== 0) {
    return normalized;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    const lookupFn = resolver ?? (process.env.NODE_ENV !== "production" ? testDnsLookupOverride : null) ?? dns.lookup;
    const result = await lookupFn(hostname, { all: true });
    records = Array.isArray(result) ? result : [];
  } catch {
    throw new Error("تعذر التحقق من عنوان المضيف الخارجي.");
  }

  if (records.length === 0) {
    throw new Error("تعذر التحقق من عنوان المضيف الخارجي.");
  }

  for (const entry of records) {
    const addr =
      typeof entry?.address === "string"
        ? entry.address
            .replace(/^\[|\]$/g, "")
            .split("%")[0]
            .trim()
        : "";
    if (!addr || net.isIP(addr) === 0 || isPrivateOrReservedIp(addr)) {
      throw new Error("عنوان المضيف يحيل إلى شبكة داخلية أو محجوزة غير مسموح بها.");
    }
  }

  return normalized;
}
