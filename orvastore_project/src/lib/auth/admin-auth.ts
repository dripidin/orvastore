import type { NextRequest, NextResponse } from "next/server";

import { getDatabaseClient } from "@/lib/db";

import crypto from "node:crypto";

/**
 * ORVA Store — Production-Grade Administrative Authentication & Session Engine (v2.1.0)
 *
 * Security Architecture:
 * 1. 24-Hour Cryptographic Lifetime: Hard boundary at 86,400,000 ms.
 * 2. HMAC-SHA256 Timing-Safe Signature Verification: Constant-time comparison (crypto.timingSafeEqual).
 * 3. Fail-Closed Durable Multi-Instance Revocation: Uses Supabase `admin_session_revocations` table.
 *    - Revocation writes are strictly verified against database errors.
 *    - Revocation checks fail closed on database errors.
 *    - Logout fails if database persistence fails.
 *    - In-memory cache entries have bounded lifetimes matching token expiration.
 * 4. Strict CSRF & Complete Origin Validation:
 *    - Validates scheme, hostname, and exact port.
 *    - Enforces HTTPS scheme in production mode (blocks HTTP/HTTPS mismatch).
 *    - Cookie-authenticated mutations require valid matching Origin/Referer.
 *    - Missing or malformed Origin on cookie mutations is strictly rejected.
 *    - Requests carrying both a cookie and Bearer/custom tokens MUST pass Origin validation.
 * 5. Timing-Safe Password Verification: Buffer-level comparison preventing side-channel leaks;
 *    zero default fallback passwords in production.
 * 6. Transport Protection: Tokens strictly extracted from HTTP-Only Secure Cookies,
 *    Authorization Bearer headers, or custom headers. Query parameter transport is forbidden.
 */

export const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const SESSION_COOKIE_NAME = "orva_admin_session";
export const REVOCATION_TABLE = "admin_session_revocations";
const MAX_REVOCATION_CACHE = 5000;

const ADMIN_LOGIN_MAX_FAILURES = 5;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_LOGIN_MAX_BUCKETS = 2000;

// Local in-memory hot cache for revoked SIDs (keyed by sid -> expiration timestamp)
const localRevocationCache: Map<string, number> = new Map();

function getOrCreateAdminLoginFailureBuckets(): Map<string, number[]> {
  const g = globalThis as { __orvaAdminLoginFailures?: Map<string, number[]> };
  g.__orvaAdminLoginFailures ??= new Map();
  return g.__orvaAdminLoginFailures;
}

const adminLoginFailureBuckets: Map<string, number[]> = getOrCreateAdminLoginFailureBuckets();

export interface AdminSessionPayload {
  sub: "admin";
  role: "admin";
  sid: string;
  iat: number;
  exp: number;
}

/**
 * Prunes expired entries from local cache to prevent memory leaks.
 */
function pruneLocalRevocationCache() {
  const now = Date.now();
  for (const [sid, exp] of localRevocationCache.entries()) {
    if (now > exp) {
      localRevocationCache.delete(sid);
    }
  }
}

function setLocalRevocationEntry(sid: string, expMs: number) {
  pruneLocalRevocationCache();
  if (!localRevocationCache.has(sid) && localRevocationCache.size >= MAX_REVOCATION_CACHE) {
    const oldestKey = localRevocationCache.keys().next().value;
    if (oldestKey !== undefined) {
      localRevocationCache.delete(oldestKey);
    }
  }
  localRevocationCache.set(sid, expMs);
}

/**
 * Resolves the HMAC signing secret.
 * Enforces minimum entropy and strictly prohibits default keys in production.
 */
function getAuthSecret(): string {
  const secret =
    process.env.ADMIN_JWT_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_PASSWORD ||
    process.env.ORVA_ADMIN_PASSWORD;

  if (secret && secret.trim().length >= 16) {
    return secret.trim();
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "[FATAL SECURITY EXCEPTION]: Production deployment requires ADMIN_JWT_SECRET (or ADMIN_SESSION_SECRET / ADMIN_PASSWORD) configured with at least 16 characters.",
    );
  }

  return "orva-store-dev-jwt-secret-key-32chars-min!!";
}

/**
 * Timing-safe string comparison preventing side-channel analysis.
 */
function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates the administrator password.
 * Production: Strictly checks ADMIN_PASSWORD or ORVA_ADMIN_PASSWORD.
 * Non-production: Only permits development defaults when no environment password is set.
 */
export function isValidPassword(inputPassword: string): boolean {
  const cleanInput = inputPassword.trim();
  if (!cleanInput) return false;

  const envPass = process.env.ADMIN_PASSWORD?.trim();
  const envOrvaPass = process.env.ORVA_ADMIN_PASSWORD?.trim();

  if (envPass && timingSafeEqualStrings(cleanInput, envPass)) return true;
  if (envOrvaPass && timingSafeEqualStrings(cleanInput, envOrvaPass)) return true;

  if (process.env.NODE_ENV !== "production" && !envPass && !envOrvaPass) {
    return cleanInput === "admin123" || cleanInput === "orva2026";
  }

  return false;
}

/**
 * Generates an HMAC-SHA256 signed session token valid for 24 hours.
 */
export function generateSessionToken(customSid?: string): string {
  const now = Date.now();
  const sid = customSid || crypto.randomUUID();

  const payload: AdminSessionPayload = {
    sub: "admin",
    role: "admin",
    sid,
    iat: now,
    exp: now + SESSION_DURATION_MS,
  };

  const secret = getAuthSecret();
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(data).digest("base64url");

  return `${data}.${signature}`;
}

/**
 * Synchronous integrity validation: verifies structure, HMAC signature, lifetime, and payload shape.
 */
export function verifySessionTokenSync(token: string | null | undefined): AdminSessionPayload | null {
  if (!token || typeof token !== "string") return null;

  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const [data, signature] = parts;
    if (!data || !signature) return null;

    const secret = getAuthSecret();
    const expectedSignature = crypto.createHmac("sha256", secret).update(data).digest("base64url");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSignature);

    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload: AdminSessionPayload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (payload?.role !== "admin" || payload.sub !== "admin") {
      return null;
    }

    const now = Date.now();
    if (!payload.exp || now > payload.exp) {
      return null;
    }

    if (payload.iat && payload.iat > now + 60_000) {
      return null;
    }

    // Check local memory cache
    if (payload.sid && localRevocationCache.has(payload.sid)) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

/**
 * Detects remote MySQL IP-whitelist / connectivity errors ONLY during local `next dev`
 * (`NODE_ENV === "development"`), so valid local admin sessions are not treated as revoked
 * when `.env` points to a remote Hostinger DB whose IP whitelist rejects localhost.
 * Strictly returns `false` in `production` and `test`.
 */
function isLocalDevDbUnreachable(errOrMsg: unknown): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  const code = String((errOrMsg as { code?: string })?.code || "");
  const msg = String((errOrMsg as { message?: string })?.message || errOrMsg || "");
  return (
    code === "ER_ACCESS_DENIED_ERROR" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    code === "PROTOCOL_CONNECTION_LOST" ||
    msg.includes("Access denied for user") ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("Database connection is not configured")
  );
}

/**
 * Checks whether a session ID has been revoked in the shared durable store (Supabase).
 * Implements FAIL-CLOSED security: if the database query fails or is unreachable,
 * it returns true (treated as revoked) so that revoked sessions cannot slip through during an outage.
 */
export async function isSessionRevokedDurable(sid: string, exp?: number): Promise<boolean> {
  if (!sid) return true;

  pruneLocalRevocationCache();

  // Fast-path: local cache
  if (localRevocationCache.has(sid)) {
    return true;
  }

  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { data, error } = await supabase.from(REVOCATION_TABLE).select("sid").eq("sid", sid).maybeSingle();

      if (error) {
        // Pre-migration state: table not yet created in remote database
        if (
          error.code === "PGRST205" ||
          error.code === "42P01" ||
          error.message?.includes("schema cache") ||
          error.message?.includes("does not exist")
        ) {
          return localRevocationCache.has(sid);
        }

        if (isLocalDevDbUnreachable(error)) {
          return localRevocationCache.has(sid);
        }

        // Fail-closed on true database runtime errors
        console.error("[Session Revocation Critical Warning]: Supabase revocation lookup failed:", error.message);
        return true;
      }

      if (data?.sid) {
        const cacheExp = Math.min(exp || Date.now() + SESSION_DURATION_MS, Date.now() + SESSION_DURATION_MS);
        setLocalRevocationEntry(sid, cacheExp);
        return true;
      }
    }
  } catch (err: any) {
    if (isLocalDevDbUnreachable(err)) {
      return localRevocationCache.has(sid);
    }
    console.error("[Session Revocation Critical Exception]: Revocation check failed with exception:", err?.message);
    return true; // FAIL-CLOSED
  }

  return false;
}

/**
 * Asynchronously verifies the token including durable cross-instance revocation check.
 */
export async function verifySessionToken(token: string | null | undefined): Promise<boolean> {
  const payload = verifySessionTokenSync(token);
  if (!payload) return false;

  // Durable revocation lookup across Vercel serverless isolates with Fail-Closed semantics
  const isRevoked = await isSessionRevokedDurable(payload.sid, payload.exp);
  return !isRevoked;
}

/**
 * Invalidates a session token durably in Supabase and locally.
 * Verifies database write success: returns false if database write fails.
 */
export async function invalidateSession(token: string | null | undefined): Promise<boolean> {
  const payload = verifySessionTokenSync(token);
  if (!payload || !payload.sid) return false;

  const cappedExp = Math.min(payload.exp, Date.now() + SESSION_DURATION_MS);
  const expiresAt = new Date(cappedExp).toISOString();

  // 1. Add to bounded local isolate cache immediately
  setLocalRevocationEntry(payload.sid, cappedExp);

  // 2. Persist to shared table for cross-instance invalidation
  try {
    const supabase = getDatabaseClient() as any;
    if (supabase) {
      const { error } = await supabase.from(REVOCATION_TABLE).upsert({
        sid: payload.sid,
        expires_at: expiresAt,
      });

      if (error) {
        if (
          error.code === "PGRST205" ||
          error.code === "42P01" ||
          error.message?.includes("schema cache") ||
          error.message?.includes("does not exist")
        ) {
          console.warn(
            "[Session Invalidation Notice]: Revocation table not yet created in DB. Recorded in local isolate cache.",
          );
          return true;
        }

        if (isLocalDevDbUnreachable(error)) {
          return true;
        }

        console.error("[Session Invalidation Error]: Database upsert failed:", error.message);
        return false;
      }
    }
  } catch (dbErr: any) {
    if (isLocalDevDbUnreachable(dbErr)) {
      return true;
    }
    console.error("[Session Invalidation Exception]: Database write exception:", dbErr?.message);
    return false;
  }

  return true;
}

/**
 * Clears in-memory revocation cache (used in testing to simulate cold-starts / process restarts).
 */
export function __testResetLocalRevocationCache() {
  localRevocationCache.clear();
}

/**
 * Injects a revoked SID into local cache (for testing without live DB).
 */
export function __testInjectLocalRevocation(sid: string, exp?: number) {
  setLocalRevocationEntry(sid, exp || Date.now() + SESSION_DURATION_MS);
}

function pruneAdminLoginBuckets(nowMs: number) {
  const cutoff = nowMs - ADMIN_LOGIN_WINDOW_MS;
  for (const [key, timestamps] of adminLoginFailureBuckets.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) {
      adminLoginFailureBuckets.delete(key);
    } else if (fresh.length !== timestamps.length) {
      adminLoginFailureBuckets.set(key, fresh);
    }
  }
}

export function checkAdminLoginRateLimit(
  ipKey: string,
  nowMs = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  pruneAdminLoginBuckets(nowMs);
  const recent = adminLoginFailureBuckets.get(ipKey);
  if (!recent || recent.length < ADMIN_LOGIN_MAX_FAILURES) {
    return { allowed: true, retryAfterSec: 0 };
  }
  const oldest = recent[0] ?? nowMs;
  const retryAfterSec = Math.max(1, Math.ceil((oldest + ADMIN_LOGIN_WINDOW_MS - nowMs) / 1000));
  return { allowed: false, retryAfterSec };
}

export function recordAdminLoginFailure(ipKey: string, nowMs = Date.now()): void {
  pruneAdminLoginBuckets(nowMs);
  if (!adminLoginFailureBuckets.has(ipKey) && adminLoginFailureBuckets.size >= ADMIN_LOGIN_MAX_BUCKETS) {
    const oldestKey = adminLoginFailureBuckets.keys().next().value;
    if (oldestKey !== undefined) {
      adminLoginFailureBuckets.delete(oldestKey);
    }
  }
  const cutoff = nowMs - ADMIN_LOGIN_WINDOW_MS;
  const recent = (adminLoginFailureBuckets.get(ipKey) ?? []).filter((ts) => ts > cutoff);
  recent.push(nowMs);
  adminLoginFailureBuckets.set(ipKey, recent.slice(-ADMIN_LOGIN_MAX_FAILURES));
}

export function clearAdminLoginFailures(ipKey: string): void {
  adminLoginFailureBuckets.delete(ipKey);
}

export function __testResetAdminLoginRateLimit(): void {
  adminLoginFailureBuckets.clear();
}

/**
 * Validates that an incoming URL string (Origin or Referer) strictly matches the expected Host,
 * including scheme and exact port validation.
 */
export function validateUrlMatchesHost(rawUrl: string, expectedHost: string): boolean {
  try {
    const parsed = new URL(rawUrl);

    // 1. Allowed protocols: http or https only
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      console.warn(`[CSRF Block]: Disallowed Origin scheme '${parsed.protocol}'`);
      return false;
    }

    // 2. Scheme enforcement in production: must be https:
    if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") {
      console.warn(`[CSRF Block]: Insecure HTTP scheme '${parsed.protocol}' in production`);
      return false;
    }

    // 3. Complete host & port validation (normalize default :443/:80 from reverse proxies)
    const defaultPort = parsed.protocol === "https:" ? "443" : "80";
    const normalizedExpectedHost = expectedHost
      .trim()
      .toLowerCase()
      .replace(new RegExp(`:${defaultPort}$`), "");
    if (parsed.host.toLowerCase() !== normalizedExpectedHost) {
      console.warn(`[CSRF Block]: Origin host '${parsed.host}' does not match expected host '${expectedHost}'`);
      return false;
    }

    // 4. Exact port resolution check
    const expectedPort = normalizedExpectedHost.includes(":") ? normalizedExpectedHost.split(":")[1] : defaultPort;
    const actualPort = parsed.port || defaultPort;

    if (actualPort !== expectedPort) {
      console.warn(`[CSRF Block]: Origin port '${actualPort}' does not match expected port '${expectedPort}'`);
      return false;
    }

    return true;
  } catch {
    console.warn(`[CSRF Block]: Malformed Origin URL '${rawUrl}'`);
    return false;
  }
}

/**
 * Strict CSRF & Origin Validation.
 * Separates browser cookie-authenticated requests from non-browser Bearer / custom token calls:
 * - If an `orva_admin_session` cookie is present on a mutating request (POST, PUT, DELETE, PATCH),
 *   CSRF / Origin validation is MANDATORY.
 * - Missing Origin on a cookie mutation is strictly REJECTED (unless matching Referer is present).
 * - Malformed Origin is strictly REJECTED.
 * - Cross-origin Origin is strictly REJECTED.
 * - HTTP/HTTPS scheme mismatch is strictly REJECTED.
 * - Port mismatch is strictly REJECTED.
 * - If request contains BOTH a cookie and Bearer/custom token, it CANNOT bypass Origin validation!
 * - Server-to-server calls with Bearer/custom tokens and NO cookies are permitted.
 */
export function verifyCsrfOrigin(request: NextRequest, extraCookieNames: string[] = []): boolean {
  // Safe read-only methods are exempt from CSRF validation
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    return true;
  }

  const hasCookie = [SESSION_COOKIE_NAME, ...extraCookieNames].some((name) =>
    Boolean(request.cookies.get(name)?.value),
  );
  const authHeader = request.headers.get("authorization");
  const customHeader = request.headers.get("x-admin-token");
  const hasExplicitHeader = Boolean(authHeader || customHeader);

  // Pure server-to-server call (explicit header, NO ambient browser cookie)
  if (hasExplicitHeader && !hasCookie) {
    return true;
  }

  // Cookie-authenticated mutations require strict Origin/Referer matching
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!host) {
    console.warn("[CSRF Block]: Missing Host header on mutating request");
    return false;
  }

  if (!origin) {
    const referer = request.headers.get("referer");
    if (!referer) {
      console.warn("[CSRF Block]: Mutating request with cookie missing both Origin and Referer headers");
      return false;
    }
    return validateUrlMatchesHost(referer, host);
  }

  return validateUrlMatchesHost(origin, host);
}

/**
 * Extracts session token from incoming request.
 * Strictly checks:
 * 1. HTTP-Only Cookie
 * 2. Authorization: Bearer <token>
 * 3. X-Admin-Token header
 * Query parameters are strictly rejected to prevent credential leakage in logs or URLs.
 */
export function extractSessionToken(request: NextRequest): string | null {
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (cookieToken) return cookieToken;

  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  const customHeader = request.headers.get("x-admin-token");
  if (customHeader) return customHeader.trim();

  return null;
}

/**
 * Master Authorization & CSRF Gate for Administrative Endpoints.
 * Enforces:
 * 1. CSRF origin matching on mutating methods
 * 2. Token extraction & cryptographic signature validation
 * 3. Cross-instance revocation check
 * Returns verified session payload or null.
 */
export async function getVerifiedAdminSession(request: NextRequest): Promise<AdminSessionPayload | null> {
  // 1. Verify CSRF first
  if (!verifyCsrfOrigin(request)) {
    return null;
  }

  // 2. Extract and verify token
  const token = extractSessionToken(request);
  if (token) {
    const payload = verifySessionTokenSync(token);
    if (payload) {
      const isRevoked = await isSessionRevokedDurable(payload.sid, payload.exp);
      if (!isRevoked) {
        return payload;
      }
    }
  }

  // 3. Explicit dev bypass only when explicitly enabled in non-production
  if (process.env.NODE_ENV !== "production" && process.env.DEV_BYPASS_ADMIN_AUTH === "true") {
    return {
      sub: "admin",
      role: "admin",
      sid: "dev-bypass-session",
      iat: Date.now(),
      exp: Date.now() + SESSION_DURATION_MS,
    };
  }

  return null;
}

/**
 * Convenience boolean check for administrative session validity.
 */
export async function verifyAdminSession(request: NextRequest): Promise<boolean> {
  return (await getVerifiedAdminSession(request)) !== null;
}

/**
 * Localhost demo-mode header bypass strictly scoped to `NODE_ENV === "development"` on `localhost`/`127.0.0.1`.
 * Never returns `true` in `production` or `test`. Independent of staff cookies so admin and confirmer desks can be tested side by side.
 */
export function isLocalDevDemoAdminRequest(request: NextRequest): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  if (request.headers.get("x-orva-demo-session") !== "1") return false;
  const host = (request.headers.get("host") || request.nextUrl?.hostname || "")
    .split(",")[0]
    .split(":")[0]
    .trim()
    .toLowerCase();
  return host === "localhost" || host === "127.0.0.1";
}

/**
 * Authorizes requests backed by either a verified admin session or the strictly local-dev demo header.
 * Never returns `true` for unauthenticated requests in `production` or `test`.
 */
export async function verifyAdminSessionOrLocalDevDemo(request: NextRequest): Promise<boolean> {
  return (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
}

type TestServerActionContext = {
  headers: Headers;
  cookies: Map<string, string>;
  method?: string;
} | null;

let testServerActionContext: TestServerActionContext = null;

/**
 * Test-only hook to simulate direct Next-Action / form-POST Server Action requests in CLI test suites.
 * Disabled in production (`NODE_ENV === "production"`).
 */
export function __testSetServerActionContext(
  ctx: { headers?: Record<string, string>; cookies?: Record<string, string>; method?: string } | null,
): void {
  if (process.env.NODE_ENV === "production" || !ctx) {
    testServerActionContext = null;
    return;
  }
  testServerActionContext = {
    headers: new Headers(ctx.headers ?? {}),
    cookies: new Map(Object.entries(ctx.cookies ?? {})),
    method: ctx.method,
  };
}

function isNextOutsideRequestScopeError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? "").toLowerCase();
  return (
    msg.includes("outside a request scope") ||
    msg.includes("was called outside a request") ||
    msg.includes("invariant: headers()")
  );
}

function isDirectActionOrFormPostRequest(hdrs: Headers, method?: string): boolean {
  if (hdrs.get("next-action") || hdrs.get("x-action")) {
    return true;
  }
  const contentType = (hdrs.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
    return true;
  }
  return method?.toUpperCase() === "POST";
}

/**
 * Guards `"use server"` functions against unauthenticated direct invocations (including Next-Action
 * headers and progressive-enhancement form POSTs without `next-action`), while allowing CLI tests
 * outside a Next.js request scope and SSR GET renders when `options.allowSsrGet` is true.
 */
export async function assertAdminOnDirectServerAction(options?: { allowSsrGet?: boolean }): Promise<void> {
  let hdrs: Headers;
  let getCookieValue: (name: string) => string | undefined;

  if (process.env.NODE_ENV !== "production" && testServerActionContext) {
    hdrs = testServerActionContext.headers;
    getCookieValue = (name) => testServerActionContext?.cookies.get(name);
    if (options?.allowSsrGet && !isDirectActionOrFormPostRequest(hdrs, testServerActionContext.method)) {
      return;
    }
  } else {
    let inRequestScope = false;
    try {
      const { cookies, headers } = await import("next/headers");
      hdrs = await headers();
      inRequestScope = true;
      if (options?.allowSsrGet && !isDirectActionOrFormPostRequest(hdrs)) {
        return;
      }
      const cookieStore = await cookies();
      getCookieValue = (name) => cookieStore.get(name)?.value;
    } catch (err: unknown) {
      if (!inRequestScope && isNextOutsideRequestScopeError(err)) {
        return;
      }
      throw new Error("Unauthorized: Admin session required");
    }
  }

  if (process.env.NODE_ENV !== "production" && process.env.DEV_BYPASS_ADMIN_AUTH === "true") {
    return;
  }

  const authHeader = hdrs.get("authorization");
  const token =
    getCookieValue(SESSION_COOKIE_NAME) ||
    (authHeader?.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : null) ||
    hdrs.get("x-admin-token")?.trim() ||
    null;

  if (!token || !(await verifySessionToken(token))) {
    throw new Error("Unauthorized: Admin session required");
  }
}

const SHARED_PRODUCTION_ROOT_HOST = "orva-store.com";

/**
 * Resolves the shared cookie domain (`.orva-store.com`) when the request arrives on
 * the apex domain or any subdomain (`www.orva-store.com`, etc.), so admin & OAuth
 * cookies remain synchronized across apex and `www`. Returns undefined for localhost/preview.
 */
export function resolveAdminCookieDomain(request?: NextRequest | null): string | undefined {
  if (!request) return undefined;
  const rawHost = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl?.hostname ||
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (!rawHost) return undefined;
  const hostname = rawHost.replace(/:\d+$/, "");
  if (hostname === SHARED_PRODUCTION_ROOT_HOST || hostname.endsWith(`.${SHARED_PRODUCTION_ROOT_HOST}`)) {
    return `.${SHARED_PRODUCTION_ROOT_HOST}`;
  }
  return undefined;
}

/**
 * Sets the hardened HTTP-Only `orva_admin_session` cookie using shared-domain scoping
 * when running on `orva-store.com` / `www.orva-store.com`.
 */
export function setAdminSessionCookie(
  response: NextResponse,
  request: NextRequest,
  token: string,
  maxAgeSeconds = Math.floor(SESSION_DURATION_MS / 1000),
): void {
  const domain = resolveAdminCookieDomain(request);
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(60, Math.floor(maxAgeSeconds)),
    ...(domain ? { domain } : {}),
  });
}

/**
 * Clears `orva_admin_session` across both shared domain (`.orva-store.com`)
 * and legacy host-only scope so no stale session cookie persists after logout.
 */
export function clearAdminSessionCookies(response: NextResponse, request: NextRequest): void {
  const domain = resolveAdminCookieDomain(request);
  const secure = process.env.NODE_ENV === "production";

  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    ...(domain ? { domain } : {}),
  });

  if (domain) {
    const secureFlag = secure ? "; Secure" : "";
    response.headers.append(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secureFlag}`,
    );
  }
}
