/**
 * ORVA Store — Admin-guarded MCP OAuth 2.1 Token Revocation Endpoint.
 *
 * - Requires a verified admin session (`verifyAdminSession`).
 * - Always adds the token's `jti` to the local revocation list until `exp`.
 * - If `MCP_OAUTH_REVOCATION_ENDPOINT` is configured and a `token` is supplied,
 *   calls the IdP's RFC 7009 revocation endpoint as well.
 * - Never logs raw tokens or client secrets.
 */

import { type NextRequest, NextResponse } from "next/server";

import { decodeJwt } from "jose";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import { getMcpServerConfig } from "@/lib/mcp/config";
import { revokeMcpTokenJti } from "@/lib/mcp/oauth-resource-server";
import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const authorized = await verifyAdminSession(request);
  if (!authorized) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { token?: unknown; jti?: unknown; exp?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const token = typeof body.token === "string" && body.token.trim() ? body.token.trim() : null;
  let jti = typeof body.jti === "string" && body.jti.trim() ? body.jti.trim() : null;
  let expMs: number | undefined =
    typeof body.exp === "number" && Number.isFinite(body.exp)
      ? body.exp > 10_000_000_000
        ? body.exp
        : body.exp * 1000
      : undefined;

  if (token && (!jti || expMs === undefined)) {
    try {
      const claims = decodeJwt(token);
      if (!jti && typeof claims.jti === "string" && claims.jti.trim()) {
        jti = claims.jti.trim();
      }
      if (expMs === undefined && typeof claims.exp === "number" && Number.isFinite(claims.exp)) {
        expMs = claims.exp * 1000;
      }
    } catch {
      // Token may be opaque; skip local JWT claim extraction
    }
  }

  let localRevoked = false;
  if (jti) {
    revokeMcpTokenJti(jti, expMs);
    localRevoked = true;
  }

  const config = getMcpServerConfig();
  let remoteRevoked = false;

  if (config.revocationEndpoint && token) {
    try {
      const safeRevocationUrl = await assertSafeExternalHttpsUrl(config.revocationEndpoint);
      const form = new URLSearchParams({ token });
      if (config.clientId) form.set("client_id", config.clientId);
      if (config.clientSecret) form.set("client_secret", config.clientSecret);

      const res = await fetch(safeRevocationUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      remoteRevoked = res.ok;
    } catch {
      remoteRevoked = false;
    }
  }

  return NextResponse.json({ ok: true, localRevoked, remoteRevoked });
}
