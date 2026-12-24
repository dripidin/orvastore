import { type NextRequest, NextResponse } from "next/server";

import { resolveAdminCookieDomain } from "@/lib/auth/admin-auth";
import {
  completeMetaOAuthExchange,
  META_OAUTH_CALLBACK_PATH,
  META_OAUTH_STATE_COOKIE_NAME,
  MetaOAuthDiagnosticError,
  type MetaOAuthTarget,
  verifySignedMetaOAuthState,
} from "@/lib/integrations/meta/oauth";

import { NO_STORE_HEADERS, requireAdminRouteSession, resolveCanonicalAppOrigin } from "../../tiktok/_lib/route-helpers";

export const dynamic = "force-dynamic";

function clearMetaOAuthCookie(response: NextResponse, request: NextRequest): void {
  const domain = resolveAdminCookieDomain(request);
  response.cookies.set({
    name: META_OAUTH_STATE_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    ...(domain ? { domain } : {}),
  });
}

function redirectToSettings(
  request: NextRequest,
  params: { target: MetaOAuthTarget; status: "connected" | "error"; reason?: string },
): NextResponse {
  const origin = resolveCanonicalAppOrigin(request);
  const url = new URL("/dashboard/gateways/", origin);
  url.searchParams.set("gw", params.target === "whatsapp" ? "whatsapp" : "meta");
  url.searchParams.set("meta_oauth", params.status === "connected" ? `${params.target}_connected` : "error");
  if (params.reason) {
    url.searchParams.set("meta_oauth_reason", params.reason);
  }
  const response = NextResponse.redirect(url, { status: 302, headers: NO_STORE_HEADERS });
  clearMetaOAuthCookie(response, request);
  return response;
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRouteSession(request);
  if (!auth.ok) {
    return redirectToSettings(request, { target: "whatsapp", status: "error", reason: "admin_session_required" });
  }

  const sp = request.nextUrl.searchParams;
  const upstreamError = (sp.get("error") ?? "").trim();
  const code = (sp.get("code") ?? "").trim();
  const state = (sp.get("state") ?? "").trim();
  const cookieState = request.cookies.get(META_OAUTH_STATE_COOKIE_NAME)?.value ?? null;

  const verified = verifySignedMetaOAuthState(state, cookieState);
  const target: MetaOAuthTarget = verified.valid ? verified.target : "whatsapp";

  if (upstreamError) {
    return redirectToSettings(request, { target, status: "error", reason: "oauth_denied" });
  }
  if (!code || !verified.valid) {
    return redirectToSettings(request, {
      target,
      status: "error",
      reason: verified.valid ? "missing_code" : verified.reason,
    });
  }

  try {
    const redirectUri = `${resolveCanonicalAppOrigin(request)}${META_OAUTH_CALLBACK_PATH}`;
    const completed = await completeMetaOAuthExchange({
      target: verified.target,
      code,
      redirectUri,
    });
    return redirectToSettings(request, {
      target: completed.target,
      status: "connected",
      ...(completed.warning ? { reason: completed.warning } : {}),
    });
  } catch (err: unknown) {
    let reason = "token_exchange_failed";
    if (err instanceof MetaOAuthDiagnosticError) {
      reason = err.reasonCode;
    } else if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      reason = "meta_network_timeout";
    }
    console.warn("[meta-oauth/callback] exchange error:", {
      target: verified.target,
      reason,
      errName: err instanceof Error ? err.name : "unknown",
    });
    return redirectToSettings(request, {
      target: verified.target,
      status: "error",
      reason,
    });
  }
}
