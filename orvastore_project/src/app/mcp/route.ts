/**
 * ORVA Store — Protected Remote HTTP MCP Server (`/mcp/`).
 *
 * Implements Streamable HTTP JSON-RPC 2.0 as an OAuth 2.1 Resource Server:
 * - Stateless (`GET` and `DELETE` return `405 Method Not Allowed`).
 * - Returns `503 Service Unavailable` when `MCP_OAUTH_ISSUER` / `MCP_OAUTH_JWKS_URI`
 *   are not configured (never returns a fake success).
 * - Validates `Origin` header (rejects unknown origins with `403`, allows requests without `Origin`).
 * - Enforces max 64 KB body limit (`413`).
 * - Negotiates MCP protocol version (`2025-06-18` and `2025-03-26`).
 * - Preserves canonical trailing-slash URI (`https://orva-store.com/mcp/`).
 */

import { type NextRequest, NextResponse } from "next/server";

import { ADMIN_MCP_TOOLS, executeAdminMcpTool } from "@/lib/mcp/admin-tools";
import { getMcpServerConfig, type McpServerConfig } from "@/lib/mcp/config";
import { verifyMcpBearerToken } from "@/lib/mcp/oauth-resource-server";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26"] as const;
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

async function readRequestBodyWithLimit(request: NextRequest, maxBytes: number): Promise<string | null> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!request.body) {
    const text = await request.text();
    return Buffer.byteLength(text, "utf8") > maxBytes ? null : text;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

const SERVER_INFO = {
  name: "orva-store-admin-mcp",
  title: "ORVA Store Protected Admin MCP Server",
  version: "1.0.0",
};

function isAllowedOrigin(origin: string | null, config: McpServerConfig): boolean {
  if (!origin) return true;
  try {
    const normalized = new URL(origin).origin;
    return config.allowedOrigins.includes(normalized);
  } catch {
    return false;
  }
}

function buildCorsHeaders(origin: string | null, config: McpServerConfig): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "WWW-Authenticate, MCP-Protocol-Version",
  };
  if (origin && isAllowedOrigin(origin, config)) {
    try {
      headers["Access-Control-Allow-Origin"] = new URL(origin).origin;
    } catch {
      // Skip malformed origin
    }
  }
  return headers;
}

function negotiateProtocolVersion(requested: unknown): string {
  if (
    typeof requested === "string" &&
    SUPPORTED_PROTOCOL_VERSIONS.includes(requested as (typeof SUPPORTED_PROTOCOL_VERSIONS)[number])
  ) {
    return requested;
  }
  return DEFAULT_PROTOCOL_VERSION;
}

export async function OPTIONS(request: NextRequest) {
  const config = getMcpServerConfig();
  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin, config)) {
    return NextResponse.json({ error: "forbidden_origin", message: "Origin is not allowed." }, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(origin, config) });
}

export async function GET() {
  return NextResponse.json(
    { error: "method_not_allowed", message: "This MCP server is stateless. Use POST /mcp/." },
    { status: 405, headers: { Allow: "POST, OPTIONS" } },
  );
}

export async function DELETE() {
  return NextResponse.json(
    { error: "method_not_allowed", message: "This MCP server is stateless. Use POST /mcp/." },
    { status: 405, headers: { Allow: "POST, OPTIONS" } },
  );
}

export async function POST(request: NextRequest) {
  const config = getMcpServerConfig();
  const origin = request.headers.get("origin");
  const corsHeaders = buildCorsHeaders(origin, config);

  // 1. Validate Origin header (reject unknown origins with 403; allow absent Origin)
  if (!isAllowedOrigin(origin, config)) {
    return NextResponse.json(
      { error: "forbidden_origin", message: "Origin is not allowed." },
      { status: 403, headers: { Vary: "Origin" } },
    );
  }

  // 2. Report 503 if OAuth authorization server is not yet configured
  if (!config.configured) {
    return NextResponse.json(
      {
        error: "mcp_oauth_not_configured",
        message:
          config.configError ??
          `MCP OAuth 2.1 authorization server is not configured. Missing: ${config.missing.join(", ")}.`,
        resource_metadata: config.resourceMetadataUrl,
      },
      { status: 503, headers: corsHeaders },
    );
  }

  // 3. Enforce OAuth 2.1 Bearer JWT verification
  const authResult = await verifyMcpBearerToken({
    authHeader: request.headers.get("authorization"),
    config,
  });

  if (!authResult.ok) {
    return NextResponse.json(
      { error: "invalid_token", message: authResult.error },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          "WWW-Authenticate": authResult.wwwAuthenticate,
        },
      },
    );
  }

  // 4. Reject bodies larger than 64 KB before buffering full text
  const rawBody = await readRequestBodyWithLimit(request, MAX_BODY_BYTES);
  if (rawBody === null) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body exceeds 64 KB limit." } },
      { status: 413, headers: corsHeaders },
    );
  }

  let body: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  try {
    body = JSON.parse(rawBody) as typeof body;
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: corsHeaders },
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request." } },
      { status: 400, headers: corsHeaders },
    );
  }

  const id = body.id ?? null;
  const method = typeof body.method === "string" ? body.method : "";
  const responseProtocol = negotiateProtocolVersion(
    body.params?.protocolVersion ?? request.headers.get("mcp-protocol-version"),
  );
  const rpcHeaders = {
    ...corsHeaders,
    "MCP-Protocol-Version": responseProtocol,
  };

  if (method === "initialize") {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: responseProtocol,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
        },
      },
      { headers: rpcHeaders },
    );
  }

  if (method === "notifications/initialized") {
    return new NextResponse(null, { status: 202, headers: rpcHeaders });
  }

  if (method === "ping") {
    return NextResponse.json({ jsonrpc: "2.0", id, result: {} }, { headers: rpcHeaders });
  }

  if (method === "tools/list") {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        result: { tools: ADMIN_MCP_TOOLS },
      },
      { headers: rpcHeaders },
    );
  }

  if (method === "tools/call") {
    const toolName = String(body.params?.name ?? "");
    const toolResult = await executeAdminMcpTool({
      toolName,
      rawArgs: body.params?.arguments,
      auth: authResult,
      config,
    });

    if (!toolResult.ok) {
      if (toolResult.status === 403) {
        return NextResponse.json(
          {
            jsonrpc: "2.0",
            id,
            error: { code: -32001, message: toolResult.error },
          },
          {
            status: 403,
            headers: {
              ...rpcHeaders,
              "WWW-Authenticate": toolResult.wwwAuthenticate,
            },
          },
        );
      }

      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          error: { code: toolResult.code, message: toolResult.error },
        },
        { status: 400, headers: rpcHeaders },
      );
    }

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(toolResult.structuredContent, null, 2) }],
          structuredContent: toolResult.structuredContent,
        },
      },
      { headers: rpcHeaders },
    );
  }

  return NextResponse.json(
    { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } },
    { status: 400, headers: rpcHeaders },
  );
}
