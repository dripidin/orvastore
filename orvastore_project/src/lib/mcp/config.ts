/**
 * ORVA Store — Remote HTTP MCP Server & OAuth 2.1 Resource Server Configuration.
 *
 * Canonical URL rule:
 * Because Next.js runs with `trailingSlash: true`, the canonical MCP resource URI,
 * JWT `aud` claim, and RFC 9728 `resource_metadata` URL ALL include a trailing slash:
 *   - Production default: https://orva-store.com/mcp/
 *   - Development default: http://127.0.0.1:3000/mcp/
 *   - PRM metadata URL:   <origin>/.well-known/oauth-protected-resource/mcp/
 *
 * Never throws at module import time.
 */

export const MCP_SCOPES = ["orva:orders:read", "orva:products:read", "orva:analytics:read"] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export const DEFAULT_PROD_MCP_URL = "https://orva-store.com/mcp/";
export const DEFAULT_DEV_MCP_URL = "http://127.0.0.1:3000/mcp/";

const DEFAULT_CLIENT_ORIGINS = ["https://chatgpt.com", "https://claude.ai"] as const;

export interface McpServerConfig {
  configured: boolean;
  missing: string[];
  configError: string | null;
  mcpUrl: string;
  origin: string;
  resourceMetadataUrl: string;
  issuer: string | null;
  jwksUri: string | null;
  revocationEndpoint: string | null;
  clientId: string | null;
  clientSecret: string | null;
  scopes: readonly McpScope[];
  allowedOrigins: string[];
}

export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: ["header"];
  scopes_supported: McpScope[];
  resource_name: string;
}

export function ensureTrailingSlash(url: URL): string {
  const cleanPath = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  return `${url.origin}${cleanPath}`;
}

export function getMcpServerConfig(env: NodeJS.ProcessEnv = process.env): McpServerConfig {
  const isProd = env.NODE_ENV === "production";
  const defaultMcpUrl = isProd ? DEFAULT_PROD_MCP_URL : DEFAULT_DEV_MCP_URL;
  const rawMcpUrl = (env.MCP_URL || env.NEXT_PUBLIC_MCP_URL || defaultMcpUrl).trim();

  let mcpUrl = defaultMcpUrl;
  let origin = new URL(defaultMcpUrl).origin;
  let configError: string | null = null;

  try {
    const parsed = new URL(rawMcpUrl);
    if (isProd && parsed.protocol !== "https:") {
      configError = "MCP_URL must use https:// in production.";
    } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      configError = "MCP_URL must use http:// or https://.";
    } else {
      mcpUrl = ensureTrailingSlash(parsed);
      origin = parsed.origin;
    }
  } catch {
    configError = "MCP_URL is not a valid absolute URL.";
  }

  const issuer = env.MCP_OAUTH_ISSUER?.trim() || null;
  const jwksUri = env.MCP_OAUTH_JWKS_URI?.trim() || null;
  const revocationEndpoint = env.MCP_OAUTH_REVOCATION_ENDPOINT?.trim() || null;
  const clientId = env.MCP_OAUTH_CLIENT_ID?.trim() || null;
  const clientSecret = env.MCP_OAUTH_CLIENT_SECRET?.trim() || null;

  const rawScopes = env.MCP_SCOPES?.trim();
  const parsedScopes = rawScopes
    ? rawScopes
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter((s): s is McpScope => (MCP_SCOPES as readonly string[]).includes(s))
    : [];
  const scopes: readonly McpScope[] = parsedScopes.length > 0 ? parsedScopes : MCP_SCOPES;

  const missing: string[] = [];
  if (!issuer) missing.push("MCP_OAUTH_ISSUER");
  if (!jwksUri) missing.push("MCP_OAUTH_JWKS_URI");

  const oauthEndpoints: Array<{ name: string; value: string | null }> = [
    { name: "MCP_OAUTH_ISSUER", value: issuer },
    { name: "MCP_OAUTH_JWKS_URI", value: jwksUri },
    { name: "MCP_OAUTH_REVOCATION_ENDPOINT", value: revocationEndpoint },
  ];
  for (const endpoint of oauthEndpoints) {
    if (configError || !endpoint.value) continue;
    try {
      const parsedEndpoint = new URL(endpoint.value);
      if (isProd && parsedEndpoint.protocol !== "https:") {
        configError = `${endpoint.name} must use https:// in production.`;
      } else if (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") {
        configError = `${endpoint.name} must use http:// or https://.`;
      }
    } catch {
      configError = `${endpoint.name} is not a valid absolute URL.`;
    }
  }

  const configured = missing.length === 0 && configError === null;
  const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp/`;

  const allowedOriginsSet = new Set<string>([...DEFAULT_CLIENT_ORIGINS, origin]);
  const extraOrigins = env.MCP_ALLOWED_ORIGINS?.split(",") ?? [];
  for (const rawOrigin of extraOrigins) {
    const trimmed = rawOrigin.trim();
    if (!trimmed) continue;
    try {
      allowedOriginsSet.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed origin entries
    }
  }

  return {
    configured,
    missing,
    configError,
    mcpUrl,
    origin,
    resourceMetadataUrl,
    issuer,
    jwksUri,
    revocationEndpoint,
    clientId,
    clientSecret,
    scopes,
    allowedOrigins: [...allowedOriginsSet],
  };
}

export function buildProtectedResourceMetadata(config: McpServerConfig): ProtectedResourceMetadata {
  return {
    resource: config.mcpUrl,
    authorization_servers: config.issuer ? [config.issuer] : [],
    bearer_methods_supported: ["header"],
    scopes_supported: [...config.scopes],
    resource_name: "ORVA Store Admin MCP",
  };
}
