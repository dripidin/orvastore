/**
 * ORVA Store — Safe Liquid-Lite Template Renderer
 *
 * Inspired by Shopify Liquid's strict data/presentation boundary without arbitrary code execution.
 * Supports safe placeholders (`{{ product.title }}`, `{{ product.price }}`, `{{ product.savings }}`,
 * `{{ shipping.badge }}`, `{{ shop.name }}`, `{{ order.id }}`, `{{ customer.name }}`)
 * and conditional blocks (`{% if free_shipping %}...{% endif %}`, `{% if savings %}...{% endif %}`).
 * Strips HTML tags from interpolated values to prevent XSS injection.
 */

export interface LiquidLiteContext {
  productTitle?: string;
  productPriceDzd?: number;
  savingsDzd?: number;
  shippingBadgeAr?: string;
  hasFreeShipping?: boolean;
  shopName?: string;
  customerName?: string;
  orderId?: string;
}

function stripUnsafeMarkup(value: string): string {
  return value.replace(/[<>]/g, "").trim();
}

function formatDzdNumber(amount: number | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return "0";
  }
  return new Intl.NumberFormat("fr-DZ").format(Math.round(amount));
}

export function renderLiquidLite(template: string | undefined | null, ctx: LiquidLiteContext = {}): string {
  if (typeof template !== "string" || !template) return "";

  const hasFreeShipping = Boolean(
    ctx.hasFreeShipping ?? (ctx.shippingBadgeAr && ctx.shippingBadgeAr.includes("مجاني")),
  );
  const hasSavings = typeof ctx.savingsDzd === "number" && ctx.savingsDzd > 0;

  const conditionFlags: Record<string, boolean> = {
    free_shipping: hasFreeShipping,
    savings: hasSavings,
    customer: Boolean(ctx.customerName?.trim()),
    order: Boolean(ctx.orderId?.trim()),
  };

  let output = template.replace(
    /\{%\s*if\s+([a-zA-Z0-9_]+)\s*%\}([\s\S]*?)\{%\s*endif\s*%\}/g,
    (_match, flagKey: string, inner: string) => {
      return conditionFlags[flagKey] ? inner : "";
    },
  );

  const tokens: Record<string, string> = {
    "product.title": stripUnsafeMarkup(ctx.productTitle ?? "منتج ORVA"),
    "product.price": `${formatDzdNumber(ctx.productPriceDzd)} د.ج`,
    "product.price_number": formatDzdNumber(ctx.productPriceDzd),
    "product.savings": `${formatDzdNumber(ctx.savingsDzd)} د.ج`,
    "shipping.badge": stripUnsafeMarkup(ctx.shippingBadgeAr ?? "توصيل سريع لـ 69 ولاية"),
    "shop.name": stripUnsafeMarkup(ctx.shopName ?? "ORVA Store"),
    "customer.name": stripUnsafeMarkup(ctx.customerName ?? "عميلنا الكريم"),
    "order.id": stripUnsafeMarkup(ctx.orderId ?? ""),
  };

  output = output.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, expr: string) => {
    return tokens[expr] ?? "";
  });

  return output.replace(/[<>]/g, "");
}
