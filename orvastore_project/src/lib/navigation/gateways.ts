export type GatewayId = "whatsapp" | "telegram" | "meta" | "tiktok" | "delivery" | "ai" | "apps";

export const GATEWAY_IDS: readonly GatewayId[] = ["whatsapp", "telegram", "meta", "tiktok", "delivery", "ai", "apps"];

const LEGACY_GATEWAY_QUERY_VALUES = new Set([
  "gateways",
  "meta",
  "tiktok",
  "telegram",
  "whatsapp",
  "wa",
  "couriers",
  "delivery",
  "analytics",
  "notifications",
  "gemini",
  "ai",
  "apps",
]);

export function resolveGatewayIdFromQuery(raw: string | null | undefined): GatewayId | null {
  if (!raw) return null;
  const val = raw.trim().toLowerCase();
  if (val === "whatsapp" || val === "wa") return "whatsapp";
  if (val === "telegram" || val === "notifications") return "telegram";
  if (val === "meta" || val === "analytics") return "meta";
  if (val === "tiktok") return "tiktok";
  if (val === "delivery" || val === "couriers") return "delivery";
  if (val === "ai" || val === "gemini") return "ai";
  if (val === "apps") return "apps";
  return null;
}

export function isLegacyGatewayRouteParam(tabParam: string | null, gwParam: string | null): boolean {
  if (gwParam) return true;
  if (!tabParam) return false;
  return LEGACY_GATEWAY_QUERY_VALUES.has(tabParam.trim().toLowerCase());
}

export function gatewayHref(id?: GatewayId | null): string {
  return id ? `/dashboard/gateways?gw=${id}` : "/dashboard/gateways";
}
