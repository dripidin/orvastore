import { NextRequest } from "next/server";

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import { GET as getPrmMcp } from "../../src/app/.well-known/oauth-protected-resource/mcp/route";
import { GET as getPrmRoot } from "../../src/app/.well-known/oauth-protected-resource/route";
import { DELETE as mcpDelete, GET as mcpGet, OPTIONS as mcpOptions, POST as mcpPost } from "../../src/app/mcp/route";
import { ADMIN_MCP_TOOLS, executeAdminMcpTool, MAX_MCP_LIST_ITEMS } from "../../src/lib/mcp/admin-tools";
import { buildProtectedResourceMetadata, getMcpServerConfig } from "../../src/lib/mcp/config";
import {
  __testClearMcpRevocations,
  buildWwwAuthenticateHeader,
  revokeMcpTokenJti,
  verifyMcpBearerToken,
} from "../../src/lib/mcp/oauth-resource-server";
import type { ReportOrder } from "../../src/lib/reports/order-money";
import assert from "node:assert/strict";

const TEST_ISSUER = "https://orva-test.us.auth0.com/";
const TEST_JWKS_URI = "https://orva-test.us.auth0.com/.well-known/jwks.json";
const CANONICAL_MCP_URL = "https://orva-store.com/mcp/";
const CANONICAL_PRM_URL = "https://orva-store.com/.well-known/oauth-protected-resource/mcp/";

async function run() {
  let passed = 0;
  function check(cond: unknown, label: string) {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  }

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-key-1";
  publicJwk.use = "sig";
  publicJwk.alg = "RS256";
  const localJwks = createLocalJWKSet({ keys: [publicJwk] });

  const configuredEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    MCP_URL: CANONICAL_MCP_URL,
    MCP_OAUTH_ISSUER: TEST_ISSUER,
    MCP_OAUTH_JWKS_URI: TEST_JWKS_URI,
  };
  const config = getMcpServerConfig(configuredEnv);

  async function mintToken(options: {
    issuer?: string;
    audience?: string;
    scope?: string;
    jti?: string;
    expiresIn?: string | number;
    notBefore?: string | number;
  }) {
    const builder = new SignJWT({
      ...(options.scope !== undefined ? { scope: options.scope } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key-1" })
      .setSubject("auth0|admin-user-1")
      .setIssuer(options.issuer ?? TEST_ISSUER)
      .setAudience(options.audience ?? CANONICAL_MCP_URL)
      .setIssuedAt();

    if (options.jti) builder.setJti(options.jti);
    if (options.notBefore !== undefined) builder.setNotBefore(options.notBefore);
    builder.setExpirationTime(options.expiresIn ?? "15m");
    return builder.sign(privateKey);
  }

  console.log("── 1. Canonical Trailing-Slash Metadata & Header Consistency ──");
  const metadata = buildProtectedResourceMetadata(config);
  const wwwAuth401 = buildWwwAuthenticateHeader(config, { error: "invalid_token" });
  check(
    config.mcpUrl === CANONICAL_MCP_URL &&
      config.mcpUrl.endsWith("/") &&
      metadata.resource === config.mcpUrl &&
      metadata.resource === CANONICAL_MCP_URL &&
      config.resourceMetadataUrl === CANONICAL_PRM_URL &&
      wwwAuth401.includes(`resource_metadata="${CANONICAL_PRM_URL}"`),
    "RFC 9728 resource, canonical MCP_URL, and WWW-Authenticate resource_metadata match character-for-character with trailing slash",
  );

  // Also test PRM route handlers directly (root and /mcp/ path return identical JSON)
  const prmRootRes = await getPrmRoot();
  const prmMcpRes = await getPrmMcp();
  const prmRootJson = (await prmRootRes.json()) as Record<string, unknown>;
  const prmMcpJson = (await prmMcpRes.json()) as Record<string, unknown>;
  check(
    prmRootRes.status === 200 &&
      prmMcpRes.status === 200 &&
      JSON.stringify(prmRootJson) === JSON.stringify(prmMcpJson) &&
      String(prmMcpJson.resource).endsWith("/mcp/"),
    "Both RFC 9728 routes return identical 200 JSON with trailing-slash resource",
  );

  console.log("\n── 2. Unconfigured 503 Guard, Origin Check & Stateless 405 ──");
  const prevIssuer = process.env.MCP_OAUTH_ISSUER;
  const prevJwks = process.env.MCP_OAUTH_JWKS_URI;
  delete process.env.MCP_OAUTH_ISSUER;
  delete process.env.MCP_OAUTH_JWKS_URI;

  const unconfiguredRes = await mcpPost(
    new NextRequest("http://127.0.0.1:3000/mcp/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
  );
  const unconfiguredBody = (await unconfiguredRes.json()) as { error?: string };
  check(
    unconfiguredRes.status === 503 && unconfiguredBody.error === "mcp_oauth_not_configured",
    "POST /mcp/ returns 503 when MCP_OAUTH_ISSUER / MCP_OAUTH_JWKS_URI are unset (never fake success)",
  );

  const badOriginRes = await mcpPost(
    new NextRequest("http://127.0.0.1:3000/mcp/", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example.com" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    }),
  );
  check(badOriginRes.status === 403, "POST /mcp/ rejects unknown Origin header with 403");

  const optionsAllowedRes = await mcpOptions(
    new NextRequest("http://127.0.0.1:3000/mcp/", {
      method: "OPTIONS",
      headers: { Origin: "https://claude.ai" },
    }),
  );
  check(
    optionsAllowedRes.status === 204 &&
      optionsAllowedRes.headers.get("access-control-allow-origin") === "https://claude.ai",
    "OPTIONS /mcp/ returns 204 CORS preflight for allowed client origin (claude.ai)",
  );

  const getRes = await mcpGet();
  const deleteRes = await mcpDelete();
  check(getRes.status === 405 && deleteRes.status === 405, "GET and DELETE /mcp/ return 405 (stateless server)");

  if (prevIssuer !== undefined) process.env.MCP_OAUTH_ISSUER = prevIssuer;
  if (prevJwks !== undefined) process.env.MCP_OAUTH_JWKS_URI = prevJwks;

  console.log("\n── 3. OAuth 2.1 Token Verification (RS256 Local JWKS) ──");
  __testClearMcpRevocations();

  const missingToken = await verifyMcpBearerToken({
    authHeader: null,
    config,
    keyResolver: localJwks,
  });
  check(
    !missingToken.ok &&
      missingToken.status === 401 &&
      missingToken.wwwAuthenticate.includes(`resource_metadata="${CANONICAL_PRM_URL}"`),
    "Missing bearer token returns 401 with WWW-Authenticate resource_metadata",
  );

  const wrongIssuerToken = await mintToken({ issuer: "https://attacker.example.com/" });
  const wrongIssuerRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${wrongIssuerToken}`,
    config,
    keyResolver: localJwks,
  });
  check(!wrongIssuerRes.ok && wrongIssuerRes.status === 401, "Wrong issuer JWT is rejected with 401");

  const noSlashAudToken = await mintToken({ audience: "https://orva-store.com/mcp" });
  const noSlashAudRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${noSlashAudToken}`,
    config,
    keyResolver: localJwks,
  });
  check(
    !noSlashAudRes.ok && noSlashAudRes.status === 401,
    "Wrong audience (no-slash /mcp instead of canonical /mcp/) is rejected with 401",
  );

  const expiredToken = await mintToken({ expiresIn: Math.floor(Date.now() / 1000) - 60 });
  const expiredRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${expiredToken}`,
    config,
    keyResolver: localJwks,
  });
  check(!expiredRes.ok && expiredRes.status === 401, "Expired JWT is rejected with 401");

  const revokedJti = "jti-revoked-001";
  const revocableToken = await mintToken({ jti: revokedJti, scope: "orva:orders:read" });
  revokeMcpTokenJti(revokedJti, Date.now() + 60_000);
  const revokedRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${revocableToken}`,
    config,
    keyResolver: localJwks,
  });
  check(!revokedRes.ok && revokedRes.status === 401, "Revoked jti JWT is rejected with 401");

  const missingJtiToken = await mintToken({ scope: "orva:orders:read" });
  const missingJtiRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${missingJtiToken}`,
    config,
    keyResolver: localJwks,
  });
  check(
    missingJtiRes.ok && missingJtiRes.jti === null,
    "Valid RS256 JWT without jti is accepted cleanly with jti === null",
  );

  const noSlashIssuerToken = await mintToken({ issuer: "https://orva-test.us.auth0.com" });
  const noSlashIssuerRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${noSlashIssuerToken}`,
    config,
    keyResolver: localJwks,
  });
  check(!noSlashIssuerRes.ok && noSlashIssuerRes.status === 401, "Issuer without trailing slash is rejected with 401");

  const algNoneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const algNonePayload = Buffer.from(
    JSON.stringify({
      sub: "auth0|attacker",
      iss: TEST_ISSUER,
      aud: CANONICAL_MCP_URL,
      exp: Math.floor(Date.now() / 1000) + 900,
    }),
  ).toString("base64url");
  const algNoneRes = await verifyMcpBearerToken({
    authHeader: `Bearer ${algNoneHeader}.${algNonePayload}.`,
    config,
    keyResolver: localJwks,
  });
  check(!algNoneRes.ok && algNoneRes.status === 401, "Unsigned alg:none token is rejected with 401");

  const hs256Secret = new TextEncoder().encode("symmetric-hs256-secret-key-at-least-32-bytes!");
  const hs256Token = await new SignJWT({ scope: "orva:orders:read" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("auth0|attacker")
    .setIssuer(TEST_ISSUER)
    .setAudience(CANONICAL_MCP_URL)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(hs256Secret);
  const hs256Res = await verifyMcpBearerToken({
    authHeader: `Bearer ${hs256Token}`,
    config,
    keyResolver: localJwks,
  });
  check(!hs256Res.ok && hs256Res.status === 401, "HS256 symmetric-signed token is rejected with 401");

  console.log("\n── 4. Scoped Read-Only Tools, Zero-PII & 50-Item Cap ──");
  const limitedToken = await mintToken({ jti: "jti-limited", scope: "orva:products:read" });
  const limitedAuth = await verifyMcpBearerToken({
    authHeader: `Bearer ${limitedToken}`,
    config,
    keyResolver: localJwks,
  });
  assert.ok(limitedAuth.ok, "Expected limited token to verify");

  const insufficientScopeRes = await executeAdminMcpTool({
    toolName: "get_recent_orders_summary",
    rawArgs: {},
    auth: limitedAuth,
    config,
  });
  check(
    !insufficientScopeRes.ok &&
      insufficientScopeRes.status === 403 &&
      insufficientScopeRes.wwwAuthenticate.includes('error="insufficient_scope"') &&
      insufficientScopeRes.wwwAuthenticate.includes('scope="orva:orders:read"'),
    "Valid token missing required scope returns 403 insufficient_scope",
  );

  const fullToken = await mintToken({
    jti: "jti-full",
    scope: "orva:orders:read orva:products:read orva:analytics:read",
  });
  const fullAuth = await verifyMcpBearerToken({
    authHeader: `Bearer ${fullToken}`,
    config,
    keyResolver: localJwks,
  });
  assert.ok(fullAuth.ok, "Expected full token to verify");

  check(ADMIN_MCP_TOOLS.length === 3, "tools/list exposes exactly 3 read-only starter tools");

  const fakeOrders: ReportOrder[] = Array.from({ length: 65 }, (_, i) => ({
    orderId: `ORVA-${10000 + i}`,
    status: i % 2 === 0 ? "confirmed" : "delivered",
    carrierStatus: null,
    inRedex: false,
    trackingCode: null,
    isSpam: false,
    conversionArchived: false,
    grandTotalDzd: 12000 + i,
    courierId: "redex",
    wilayaCode: 16,
    wilayaLabel: "16 - الجزائر",
    createdAt: "2026-12-25T10:00:00.000Z",
  }));

  const ordersRes = await executeAdminMcpTool({
    toolName: "get_recent_orders_summary",
    rawArgs: { limit: 50 },
    auth: fullAuth,
    config,
    loaders: { loadOrders: async () => fakeOrders },
  });
  assert.ok(ordersRes.ok, "Expected orders summary tool call to succeed");
  const serializedOrders = JSON.stringify(ordersRes.structuredContent);
  check(
    ordersRes.structuredContent.totalOrders === 65 &&
      ordersRes.structuredContent.returnedCount === MAX_MCP_LIST_ITEMS &&
      !/customerName|customerPhone|phone|address|email/i.test(serializedOrders),
    "get_recent_orders_summary caps list at 50 items and contains zero PII fields",
  );

  const productsRes = await executeAdminMcpTool({
    toolName: "list_store_products",
    rawArgs: { limit: 10 },
    auth: fullAuth,
    config,
    loaders: {
      loadProducts: async () =>
        [
          {
            packId: "PACK1",
            slug: "pack1",
            title: "Pack 1 Pro",
            description: "Workshop kit",
            priceDzd: 4950,
            showOutOfStock: false,
            stockQuantity: 12,
            route: "/pack1/",
          },
        ] as unknown as Awaited<ReturnType<typeof import("../../src/lib/catalog/server").listPublishedProducts>>,
    },
  });
  check(
    productsRes.ok && productsRes.structuredContent.returnedCount === 1,
    "list_store_products executes cleanly with orva:products:read scope",
  );

  const deliveryRes = await executeAdminMcpTool({
    toolName: "get_delivery_metrics",
    rawArgs: { wilayaCode: 16 },
    auth: fullAuth,
    config,
    loaders: {
      loadFees: async () => ({
        success: true,
        source: "cache",
        syncedAt: "2026-12-25T10:00:00.000Z",
        fees: {
          16: { domicile: 600, stopdesk: 400 },
          31: { domicile: 700, stopdesk: 450 },
        },
      }),
    },
  });
  check(
    deliveryRes.ok &&
      deliveryRes.structuredContent.wilayaCount === 2 &&
      deliveryRes.structuredContent.returnedCount === 1 &&
      deliveryRes.structuredContent.avgDomicileDzd === 650,
    "get_delivery_metrics returns averages and filtered wilaya tariffs",
  );

  console.log(`\nALL ${passed} MCP OAUTH 2.1 RESOURCE SERVER CHECKS PASSED!`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
