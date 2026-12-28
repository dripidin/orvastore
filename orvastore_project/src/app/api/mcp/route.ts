import { type NextRequest, NextResponse } from "next/server";

import { listPublishedProducts } from "@/lib/catalog/server";
import { getDeliveryFees } from "@/lib/delivery-fees";
import { extractTrustedClientIp } from "@/lib/security/client-ip";
import {
  ORVA_CANONICAL_ORIGIN,
  ORVA_CONTACT_EMAIL,
  ORVA_CONTACT_PHONE,
  ORVA_WHATSAPP_URL,
} from "@/lib/seo/storefront-schema";
import { ALGERIA_69_WILAYAS } from "@/lib/types/checkout";

export const dynamic = "force-dynamic";

const MCP_MAX_BODY_BYTES = 64 * 1024;
const MCP_MAX_BUCKETS = 2000;
const MCP_WINDOW_MS = 60_000;
const MCP_MAX_REQ_PER_WINDOW = 60;

function getMcpRateMap(): Map<string, number[]> {
  const g = globalThis as { __orvaMcpApiRateMap?: Map<string, number[]> };
  g.__orvaMcpApiRateMap ??= new Map();
  return g.__orvaMcpApiRateMap;
}

function checkMcpRateLimit(ipKey: string): { limited: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - MCP_WINDOW_MS;
  const store = getMcpRateMap();
  for (const [key, timestamps] of store.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) store.delete(key);
    else if (fresh.length !== timestamps.length) store.set(key, fresh);
  }
  if (!store.has(ipKey) && store.size >= MCP_MAX_BUCKETS) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }
  const recent = (store.get(ipKey) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= MCP_MAX_REQ_PER_WINDOW) {
    store.set(ipKey, recent);
    const oldest = recent[0] ?? now;
    return { limited: true, retryAfterSec: Math.max(1, Math.ceil((oldest + MCP_WINDOW_MS - now) / 1000)) };
  }
  recent.push(now);
  store.set(ipKey, recent);
  return { limited: false, retryAfterSec: 0 };
}

async function readBoundedText(
  request: NextRequest,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false }> {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false };
  }
  if (!request.body) {
    return { ok: true, text: "" };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return { ok: true, text: Buffer.concat(chunks, total).toString("utf8") };
}

const MCP_SERVER_INFO = {
  name: "orva-store-mcp",
  title: "ORVA Store Algeria Catalog & Delivery MCP Server",
  version: "1.0.0",
};

const MCP_TOOLS = [
  {
    name: "list_orva_products",
    description:
      "List all published workshop tool packs and hardware kits on ORVA Store Algeria (orva-store.com) with prices in DZD and canonical URLs.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional keyword filter (e.g., CROWN, pack1, welding).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_wilaya_delivery_fees",
    description:
      "Look up Cash-on-Delivery (COD) home delivery (Domicile) and office pickup (Stop Desk) shipping fees in DZD for Algerian wilayas (01 to 69).",
    inputSchema: {
      type: "object",
      properties: {
        wilayaCode: {
          type: "integer",
          minimum: 1,
          maximum: 69,
          description: "Algerian wilaya number (1-69), e.g., 16 for Algiers.",
        },
      },
      required: ["wilayaCode"],
      additionalProperties: false,
    },
  },
  {
    name: "get_store_contact_info",
    description:
      "Retrieve official business contact details, customer support hours, and policy URLs for ORVA Store Algeria.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
] as const;

export async function GET() {
  return NextResponse.json({
    name: MCP_SERVER_INFO.name,
    version: MCP_SERVER_INFO.version,
    endpoint: `${ORVA_CANONICAL_ORIGIN}/api/mcp/`,
    transport: "streamable-http",
    authentication: { required: false },
    capabilities: { tools: { listChanged: false } },
    tools: MCP_TOOLS,
  });
}

export async function POST(request: NextRequest) {
  const clientIp = extractTrustedClientIp(request);
  const rate = checkMcpRateLimit(clientIp);
  if (rate.limited) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests" } },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const bounded = await readBoundedText(request, MCP_MAX_BODY_BYTES);
  if (!bounded.ok) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Request body too large (max 64 KB)" } },
      { status: 413 },
    );
  }

  let body: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  try {
    body = JSON.parse(bounded.text || "{}") as typeof body;
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 },
    );
  }

  const id = body.id ?? null;
  const method = body.method ?? "";

  if (method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: MCP_SERVER_INFO,
      },
    });
  }

  if (method === "notifications/initialized") {
    return new NextResponse(null, { status: 202 });
  }

  if (method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        tools: MCP_TOOLS,
      },
    });
  }

  if (method === "tools/call") {
    const toolName = String(body.params?.name ?? "");
    const args =
      body.params?.arguments && typeof body.params.arguments === "object"
        ? (body.params.arguments as Record<string, unknown>)
        : {};

    if (toolName === "list_orva_products") {
      const q = String(args.query ?? "")
        .trim()
        .toLowerCase();
      const all = await listPublishedProducts();
      const filtered = q
        ? all.filter(
            (p) =>
              p.title.toLowerCase().includes(q) ||
              p.description.toLowerCase().includes(q) ||
              p.slug.toLowerCase().includes(q),
          )
        : all;

      const items = filtered.map((p) => ({
        id: p.packId,
        slug: p.slug,
        title: p.title,
        priceDzd: p.priceDzd,
        inStock: !p.showOutOfStock && p.stockQuantity > 0,
        url: `${ORVA_CANONICAL_ORIGIN}${p.route}`,
      }));

      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify({ count: items.length, products: items }, null, 2) }],
          structuredContent: { count: items.length, products: items },
        },
      });
    }

    if (toolName === "get_wilaya_delivery_fees") {
      const codeNum = Number(args.wilayaCode);
      if (!Number.isInteger(codeNum) || codeNum < 1 || codeNum > 69) {
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "Invalid wilayaCode. Provide an integer from 1 to 69." }],
          },
        });
      }
      const feesResult = await getDeliveryFees(false);
      const wilayaInfo = ALGERIA_69_WILAYAS.find((w) => w.code === codeNum);
      const feeEntry = feesResult.fees?.[codeNum];
      const payload = {
        wilayaCode: codeNum,
        wilayaNameAr: wilayaInfo?.nameAr ?? null,
        domicileDzd: feeEntry?.domicile ?? 800,
        stopDeskDzd: feeEntry?.stopdesk ?? 450,
        currency: "DZD",
      };
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        },
      });
    }

    if (toolName === "get_store_contact_info") {
      const payload = {
        name: "ORVA Store Algeria | متجر أورفا",
        website: `${ORVA_CANONICAL_ORIGIN}/`,
        telephone: ORVA_CONTACT_PHONE,
        email: ORVA_CONTACT_EMAIL,
        whatsapp: ORVA_WHATSAPP_URL,
        pages: {
          about: `${ORVA_CANONICAL_ORIGIN}/about/`,
          contact: `${ORVA_CANONICAL_ORIGIN}/contact/`,
          terms: `${ORVA_CANONICAL_ORIGIN}/terms/`,
          shop: `${ORVA_CANONICAL_ORIGIN}/shop/`,
        },
      };
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32602, message: `Unknown tool: ${toolName}` },
    });
  }

  return NextResponse.json({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}
