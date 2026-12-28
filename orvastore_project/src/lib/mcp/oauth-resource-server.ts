/**
 * ORVA Store — OAuth 2.1 Resource Server verification for `/mcp/`.
 *
 * Security invariants:
 * - Never mints tokens. Strictly verifies bearer JWTs issued by the configured IdP.
 * - Verifies signature, exact `iss === MCP_OAUTH_ISSUER`, exact `aud` containing `MCP_URL`
 *   (including trailing slash), `exp`, `nbf`, and local `jti` revocation list.
 * - Never logs raw tokens or forwards incoming bearer tokens to downstream APIs.
 */

import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

import type { McpScope, McpServerConfig } from "./config";

const DEFAULT_REVOCATION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_REVOCATION_ENTRIES = 10_000;

const revokedJtiMap = new Map<string, number>();
const remoteJwksCache = new Map<string, JWTVerifyGetKey>();

function pruneRevokedJtis(nowMs = Date.now()): void {
  for (const [jti, expMs] of revokedJtiMap.entries()) {
    if (nowMs >= expMs) {
      revokedJtiMap.delete(jti);
    }
  }
}

export function revokeMcpTokenJti(jti: string, expMs?: number): void {
  const clean = jti.trim();
  if (!clean) return;
  const nowMs = Date.now();
  pruneRevokedJtis(nowMs);
  if (!revokedJtiMap.has(clean) && revokedJtiMap.size >= MAX_REVOCATION_ENTRIES) {
    const oldest = revokedJtiMap.keys().next().value;
    if (oldest !== undefined) revokedJtiMap.delete(oldest);
  }
  const expiresAt = typeof expMs === "number" && Number.isFinite(expMs) ? expMs : nowMs + DEFAULT_REVOCATION_TTL_MS;
  revokedJtiMap.set(clean, Math.max(expiresAt, nowMs + 1000));
}

export function isMcpTokenJtiRevoked(jti: string, nowMs = Date.now()): boolean {
  const clean = jti.trim();
  if (!clean) return false;
  pruneRevokedJtis(nowMs);
  const expMs = revokedJtiMap.get(clean);
  return typeof expMs === "number" && nowMs < expMs;
}

export function __testClearMcpRevocations(): void {
  revokedJtiMap.clear();
}

export function buildWwwAuthenticateHeader(
  config: McpServerConfig,
  options: { error: "invalid_token" | "insufficient_scope"; scope?: McpScope },
): string {
  const parts = [
    'Bearer realm="orva-mcp"',
    `resource_metadata="${config.resourceMetadataUrl}"`,
    `error="${options.error}"`,
  ];
  if (options.error === "insufficient_scope" && options.scope) {
    parts.push(`scope="${options.scope}"`);
  }
  return parts.join(", ");
}

function getRemoteJwks(jwksUri: string): JWTVerifyGetKey {
  let resolver = remoteJwksCache.get(jwksUri);
  if (!resolver) {
    resolver = createRemoteJWKSet(new URL(jwksUri));
    remoteJwksCache.set(jwksUri, resolver);
  }
  return resolver;
}

function extractScopes(payload: Record<string, unknown>): Set<string> {
  const scopes = new Set<string>();
  if (typeof payload.scope === "string") {
    for (const part of payload.scope.split(/\s+/)) {
      const trimmed = part.trim();
      if (trimmed) scopes.add(trimmed);
    }
  }
  if (Array.isArray(payload.scp)) {
    for (const item of payload.scp) {
      if (typeof item === "string" && item.trim()) {
        scopes.add(item.trim());
      }
    }
  }
  return scopes;
}

function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

export interface VerifiedMcpAuth {
  ok: true;
  sub: string | null;
  jti: string | null;
  exp: number | null;
  scopes: Set<string>;
}

export interface FailedMcpAuth {
  ok: false;
  status: 401;
  wwwAuthenticate: string;
  error: string;
}

export async function verifyMcpBearerToken(params: {
  authHeader: string | null;
  config: McpServerConfig;
  keyResolver?: JWTVerifyGetKey;
  nowSec?: number;
}): Promise<VerifiedMcpAuth | FailedMcpAuth> {
  const { authHeader, config, keyResolver, nowSec } = params;
  const wwwAuthenticate = buildWwwAuthenticateHeader(config, { error: "invalid_token" });

  if (!config.issuer || (!keyResolver && !config.jwksUri)) {
    return {
      ok: false,
      status: 401,
      wwwAuthenticate,
      error: "OAuth authorization server is not configured.",
    };
  }

  const token = extractBearerToken(authHeader);
  if (!token) {
    return {
      ok: false,
      status: 401,
      wwwAuthenticate,
      error: "Missing or malformed Bearer token.",
    };
  }

  try {
    const resolver = keyResolver ?? getRemoteJwks(config.jwksUri as string);
    const currentDate = typeof nowSec === "number" ? new Date(nowSec * 1000) : new Date();

    const { payload } = await jwtVerify(token, resolver, {
      issuer: config.issuer,
      audience: config.mcpUrl,
      algorithms: ["RS256"],
      currentDate,
    });

    // Strict exact issuer check
    if (payload.iss !== config.issuer) {
      return {
        ok: false,
        status: 401,
        wwwAuthenticate,
        error: "Token issuer mismatch.",
      };
    }

    // Strict exact audience check (including trailing slash on canonical MCP_URL)
    const audList = Array.isArray(payload.aud) ? payload.aud : typeof payload.aud === "string" ? [payload.aud] : [];
    if (!audList.includes(config.mcpUrl)) {
      return {
        ok: false,
        status: 401,
        wwwAuthenticate,
        error: "Token audience mismatch.",
      };
    }

    const jti = typeof payload.jti === "string" && payload.jti.trim() ? payload.jti.trim() : null;
    if (jti && isMcpTokenJtiRevoked(jti, currentDate.getTime())) {
      return {
        ok: false,
        status: 401,
        wwwAuthenticate,
        error: "Token has been revoked.",
      };
    }

    return {
      ok: true,
      sub: typeof payload.sub === "string" ? payload.sub : null,
      jti,
      exp: typeof payload.exp === "number" ? payload.exp : null,
      scopes: extractScopes(payload as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      status: 401,
      wwwAuthenticate,
      error: "Invalid or expired Bearer token.",
    };
  }
}

export function assertMcpScope(
  auth: VerifiedMcpAuth,
  requiredScope: McpScope,
  config: McpServerConfig,
): { ok: true } | { ok: false; status: 403; wwwAuthenticate: string; error: string } {
  if (auth.scopes.has(requiredScope)) {
    return { ok: true };
  }
  return {
    ok: false,
    status: 403,
    wwwAuthenticate: buildWwwAuthenticateHeader(config, { error: "insufficient_scope", scope: requiredScope }),
    error: `Missing required scope: ${requiredScope}`,
  };
}
