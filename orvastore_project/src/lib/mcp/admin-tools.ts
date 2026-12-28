/**
 * ORVA Store — Protected read-only MCP tools for ChatGPT & Claude.
 *
 * Security invariants:
 * - Every tool is read-only and requires an explicit OAuth 2.1 scope.
 * - Every returned list is capped at 50 items max.
 * - Order summaries strictly exclude PII (no customer names, phones, emails, or street addresses).
 */

import { z } from "zod";

import { listPublishedProducts } from "@/lib/catalog/server";
import { getDeliveryFees } from "@/lib/delivery-fees";
import { loadOperationalOrders } from "@/lib/reports/load-order-money";
import type { ReportOrder } from "@/lib/reports/order-money";
import { ALGERIA_69_WILAYAS } from "@/lib/types/checkout";

import type { McpScope, McpServerConfig } from "./config";
import { assertMcpScope, type VerifiedMcpAuth } from "./oauth-resource-server";

export const MAX_MCP_LIST_ITEMS = 50;

const RecentOrdersInputSchema = z
  .object({
    limit: z.number().int().min(1).max(MAX_MCP_LIST_ITEMS).optional().default(20),
    status: z.string().trim().max(40).optional(),
  })
  .strict();

const ListProductsInputSchema = z
  .object({
    query: z.string().trim().max(100).optional(),
    limit: z.number().int().min(1).max(MAX_MCP_LIST_ITEMS).optional().default(25),
  })
  .strict();

const DeliveryMetricsInputSchema = z
  .object({
    wilayaCode: z.number().int().min(1).max(69).optional(),
    limit: z.number().int().min(1).max(MAX_MCP_LIST_ITEMS).optional().default(MAX_MCP_LIST_ITEMS),
  })
  .strict();

export const ADMIN_MCP_TOOLS = [
  {
    name: "get_recent_orders_summary",
    description:
      "Read-only aggregate order summary (counts, status buckets, recent order IDs, wilayas, and DZD totals). Strictly excludes customer names, phone numbers, and street addresses.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_MCP_LIST_ITEMS,
          description: "Maximum recent orders to return (capped at 50).",
        },
        status: {
          type: "string",
          description: "Optional status filter (e.g., pending, confirmed, shipped, delivered, cancelled, returned).",
        },
      },
      additionalProperties: false,
    },
    _meta: { requiredScope: "orva:orders:read" as McpScope },
  },
  {
    name: "list_store_products",
    description: "List published ORVA Store catalog products with prices in DZD and stock availability (max 50 items).",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional keyword filter across product title, slug, or description.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_MCP_LIST_ITEMS,
          description: "Maximum products to return (capped at 50).",
        },
      },
      additionalProperties: false,
    },
    _meta: { requiredScope: "orva:products:read" as McpScope },
  },
  {
    name: "get_delivery_metrics",
    description:
      "Retrieve Algerian wilaya delivery fee metrics (home Domicile and Stop Desk in DZD) plus summary averages (max 50 wilayas).",
    inputSchema: {
      type: "object",
      properties: {
        wilayaCode: {
          type: "integer",
          minimum: 1,
          maximum: 69,
          description: "Optional wilaya code (1-69) to inspect a single wilaya.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_MCP_LIST_ITEMS,
          description: "Maximum wilaya rows to return (capped at 50).",
        },
      },
      additionalProperties: false,
    },
    _meta: { requiredScope: "orva:analytics:read" as McpScope },
  },
] as const;

const TOOL_REQUIRED_SCOPE: Record<string, McpScope> = {
  get_recent_orders_summary: "orva:orders:read",
  list_store_products: "orva:products:read",
  get_delivery_metrics: "orva:analytics:read",
};

export interface AdminToolLoaders {
  loadOrders?: () => Promise<ReportOrder[]>;
  loadProducts?: typeof listPublishedProducts;
  loadFees?: typeof getDeliveryFees;
}

export type ToolExecutionResult =
  | { ok: true; structuredContent: Record<string, unknown> }
  | { ok: false; status: 403; wwwAuthenticate: string; error: string }
  | { ok: false; status: 400; code: -32602; error: string };

export async function executeAdminMcpTool(params: {
  toolName: string;
  rawArgs: unknown;
  auth: VerifiedMcpAuth;
  config: McpServerConfig;
  loaders?: AdminToolLoaders;
}): Promise<ToolExecutionResult> {
  const { toolName, rawArgs, auth, config, loaders } = params;
  const requiredScope = TOOL_REQUIRED_SCOPE[toolName];

  if (!requiredScope) {
    return {
      ok: false,
      status: 400,
      code: -32602,
      error: `Unknown tool: ${toolName}`,
    };
  }

  const scopeCheck = assertMcpScope(auth, requiredScope, config);
  if (!scopeCheck.ok) {
    return {
      ok: false,
      status: 403,
      wwwAuthenticate: scopeCheck.wwwAuthenticate,
      error: scopeCheck.error,
    };
  }

  const safeArgs = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {};

  if (toolName === "get_recent_orders_summary") {
    const parsed = RecentOrdersInputSchema.safeParse(safeArgs);
    if (!parsed.success) {
      return { ok: false, status: 400, code: -32602, error: "Invalid arguments for get_recent_orders_summary." };
    }

    const loadOrders = loaders?.loadOrders ?? loadOperationalOrders;
    const allOrders = (await loadOrders()).filter((o) => !o.isSpam && !o.conversionArchived);

    const statusBuckets: Record<string, number> = {};
    for (const order of allOrders) {
      const key = (order.status || "unknown").trim().toLowerCase();
      statusBuckets[key] = (statusBuckets[key] ?? 0) + 1;
    }

    const filterStatus = parsed.data.status?.toLowerCase();
    const filtered = filterStatus
      ? allOrders.filter((o) => (o.status || "").trim().toLowerCase() === filterStatus)
      : allOrders;

    const cap = Math.min(parsed.data.limit, MAX_MCP_LIST_ITEMS);
    const recentOrders = filtered.slice(0, cap).map((o) => ({
      orderId: o.orderId,
      status: o.status || "unknown",
      wilayaCode: o.wilayaCode ?? null,
      wilayaLabel: o.wilayaLabel || null,
      totalDzd: o.grandTotalDzd,
      createdAt: o.createdAt ?? null,
    }));

    return {
      ok: true,
      structuredContent: {
        totalOrders: allOrders.length,
        matchedOrders: filtered.length,
        returnedCount: recentOrders.length,
        statusBuckets,
        orders: recentOrders,
      },
    };
  }

  if (toolName === "list_store_products") {
    const parsed = ListProductsInputSchema.safeParse(safeArgs);
    if (!parsed.success) {
      return { ok: false, status: 400, code: -32602, error: "Invalid arguments for list_store_products." };
    }

    const loadProducts = loaders?.loadProducts ?? listPublishedProducts;
    const allProducts = await loadProducts();
    const q = parsed.data.query?.toLowerCase() ?? "";
    const filtered = q
      ? allProducts.filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.slug.toLowerCase().includes(q),
        )
      : allProducts;

    const cap = Math.min(parsed.data.limit, MAX_MCP_LIST_ITEMS);
    const products = filtered.slice(0, cap).map((p) => ({
      id: p.packId,
      slug: p.slug,
      title: p.title,
      priceDzd: p.priceDzd,
      inStock: !p.showOutOfStock && p.stockQuantity > 0,
      route: p.route,
    }));

    return {
      ok: true,
      structuredContent: {
        totalPublished: allProducts.length,
        returnedCount: products.length,
        products,
      },
    };
  }

  const parsed = DeliveryMetricsInputSchema.safeParse(safeArgs);
  if (!parsed.success) {
    return { ok: false, status: 400, code: -32602, error: "Invalid arguments for get_delivery_metrics." };
  }

  const loadFees = loaders?.loadFees ?? getDeliveryFees;
  const feesResult = await loadFees(false);
  const feeEntries = Object.entries(feesResult.fees ?? {}).map(([codeStr, tariff]) => {
    const code = Number(codeStr);
    const info = ALGERIA_69_WILAYAS.find((w) => w.code === code);
    return {
      wilayaCode: code,
      wilayaNameAr: info?.nameAr ?? null,
      domicileDzd: tariff.domicile,
      stopDeskDzd: tariff.stopdesk,
    };
  });

  const filteredFees =
    typeof parsed.data.wilayaCode === "number"
      ? feeEntries.filter((entry) => entry.wilayaCode === parsed.data.wilayaCode)
      : feeEntries;

  const avgDomicileDzd =
    feeEntries.length > 0
      ? Math.round(feeEntries.reduce((sum, item) => sum + item.domicileDzd, 0) / feeEntries.length)
      : 0;
  const avgStopDeskDzd =
    feeEntries.length > 0
      ? Math.round(feeEntries.reduce((sum, item) => sum + item.stopDeskDzd, 0) / feeEntries.length)
      : 0;

  const cap = Math.min(parsed.data.limit, MAX_MCP_LIST_ITEMS);
  const wilayas = filteredFees.sort((a, b) => a.wilayaCode - b.wilayaCode).slice(0, cap);

  return {
    ok: true,
    structuredContent: {
      wilayaCount: feeEntries.length,
      returnedCount: wilayas.length,
      avgDomicileDzd,
      avgStopDeskDzd,
      currency: "DZD",
      source: feesResult.source,
      syncedAt: feesResult.syncedAt,
      wilayas,
    },
  };
}
