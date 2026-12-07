import { type NextRequest, NextResponse } from "next/server";

import {
  checkAdminLoginRateLimit,
  clearAdminLoginFailures,
  clearAdminSessionCookies,
  extractSessionToken,
  generateSessionToken,
  invalidateSession,
  isValidPassword,
  recordAdminLoginFailure,
  resolveAdminCookieDomain,
  SESSION_COOKIE_NAME,
  setAdminSessionCookie,
  verifyCsrfOrigin,
  verifySessionToken,
  verifySessionTokenSync,
} from "@/lib/auth/admin-auth";
import { extractTrustedClientIp } from "@/lib/security/client-ip";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
} as const;

function jsonNoStore(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE_HEADERS, ...(extraHeaders ?? {}) } });
}

export async function GET(request: NextRequest) {
  const token = extractSessionToken(request);
  const isValid = await verifySessionToken(token);

  if (isValid) {
    return jsonNoStore({ success: true, authenticated: true });
  }

  return jsonNoStore({ success: false, authenticated: false, error: "Unauthorized session" }, 401);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = body?.action;

    // 1. Check Session
    if (action === "session") {
      const token = extractSessionToken(request);
      const isValid = await verifySessionToken(token);

      if (isValid && token) {
        const response = jsonNoStore({ success: true, authenticated: true });
        const hasCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);
        const sharedDomain = resolveAdminCookieDomain(request);
        if ((!hasCookie || sharedDomain) && verifyCsrfOrigin(request)) {
          const payload = verifySessionTokenSync(token);
          const remainingSec = payload ? Math.max(60, Math.floor((payload.exp - Date.now()) / 1000)) : 24 * 60 * 60;
          setAdminSessionCookie(response, request, token, remainingSec);
        }
        return response;
      }

      return jsonNoStore({ success: false, authenticated: false, error: "No active session" }, 401);
    }

    // 2. Login
    if (action === "login") {
      const clientIp = extractTrustedClientIp(request);
      const rate = checkAdminLoginRateLimit(clientIp);
      if (!rate.allowed) {
        return jsonNoStore(
          {
            success: false,
            error: `تم تجاوز عدد محاولات الدخول. يرجى المحاولة بعد ${rate.retryAfterSec} ثانية.`,
          },
          429,
          { "Retry-After": String(rate.retryAfterSec) },
        );
      }

      const password = typeof body?.password === "string" ? body.password.trim() : "";

      if (!password) {
        return jsonNoStore({ success: false, error: "يرجى إدخال كلمة المرور." }, 400);
      }

      if (isValidPassword(password)) {
        clearAdminLoginFailures(clientIp);
        const token = generateSessionToken();
        const response = jsonNoStore({
          success: true,
          message: "Authenticated successfully",
        });

        // Set strictly hardened HTTP-Only 24-hour cookie (shared across .orva-store.com in prod)
        setAdminSessionCookie(response, request, token);

        return response;
      }

      recordAdminLoginFailure(clientIp);
      return jsonNoStore({ success: false, error: "كلمة المرور غير صحيحة." }, 401);
    }

    // 3. Logout
    if (action === "logout") {
      const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (hasSessionCookie && !verifyCsrfOrigin(request)) {
        return jsonNoStore({ success: false, error: "Forbidden: CSRF origin mismatch" }, 403);
      }

      const token = extractSessionToken(request);
      if (token) {
        const revoked = await invalidateSession(token);
        if (!revoked) {
          return jsonNoStore({ success: false, error: "Database session revocation failed" }, 500);
        }
      }

      const response = jsonNoStore({
        success: true,
        message: "Logged out successfully",
      });

      clearAdminSessionCookies(response, request);

      return response;
    }

    return jsonNoStore({ success: false, error: "Invalid auth action" }, 400);
  } catch (error) {
    console.error("[API /api/auth] Auth handler error:", error);
    return jsonNoStore({ success: false, error: "Internal server error" }, 500);
  }
}
