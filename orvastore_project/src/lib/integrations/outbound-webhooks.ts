/**
 * ORVA Store — SSRF-Safe Outbound Webhooks, Google Sheets Sync & Low-Stock Telegram Dispatch
 */

import type { AppsExtensionsConfig } from "@/lib/integrations/apps-extensions";
import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";

import crypto from "node:crypto";

export interface OutboundOrderWebhookPayload {
  event: "order.created";
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  wilayaCode: number;
  wilayaName: string;
  communeName: string;
  deliveryType: string;
  packId: string;
  productName: string;
  quantity: number;
  productPriceDzd: number;
  shippingFeeDzd: number;
  totalPayableDzd: number;
  createdAt: string;
}

export async function dispatchSafeWebhookPost(params: {
  url: string;
  payload: Record<string, unknown>;
  hmacSecret?: string;
}): Promise<{ success: boolean; status?: number; error?: string }> {
  const safeUrl = await assertSafeExternalHttpsUrl(params.url);
  const bodyString = JSON.stringify(params.payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "ORVA-Store-Webhook/1.0",
  };
  if (params.hmacSecret?.trim()) {
    const signature = crypto.createHmac("sha256", params.hmacSecret.trim()).update(bodyString, "utf8").digest("hex");
    headers["X-Orva-Signature"] = `sha256=${signature}`;
  }

  try {
    const res = await fetch(safeUrl, {
      method: "POST",
      headers,
      body: bodyString,
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    return { success: res.ok, status: res.status };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : "Webhook delivery failed" };
  }
}

export async function dispatchOrderWebhooksAndSync(
  order: OutboundOrderWebhookPayload,
  config: AppsExtensionsConfig,
): Promise<void> {
  const tasks: Array<Promise<unknown>> = [];

  if (config.outgoingWebhookEnabled && config.outgoingWebhookUrl) {
    tasks.push(
      dispatchSafeWebhookPost({
        url: config.outgoingWebhookUrl,
        payload: { ...order },
        hmacSecret: config.outgoingWebhookSecret,
      }).catch(() => undefined),
    );
  }

  if (config.googleSheetsSyncEnabled && config.googleSheetsWebhookUrl) {
    tasks.push(
      dispatchSafeWebhookPost({
        url: config.googleSheetsWebhookUrl,
        payload: {
          source: "orva_store",
          order_number: order.orderNumber,
          created_at: order.createdAt,
          customer_name: order.customerName,
          customer_phone: order.customerPhone,
          wilaya: `${order.wilayaCode} - ${order.wilayaName}`,
          commune: order.communeName,
          delivery_type: order.deliveryType,
          pack_id: order.packId,
          product_name: order.productName,
          quantity: order.quantity,
          product_price_dzd: order.productPriceDzd,
          shipping_fee_dzd: order.shippingFeeDzd,
          total_payable_dzd: order.totalPayableDzd,
        },
      }).catch(() => undefined),
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

const LOW_STOCK_COOLDOWN_MS = 30 * 60 * 1000;
const lowStockAlertCache = new Map<string, { sentAtMs: number; stock: number }>();

function escapeTelegramHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function sendTelegramHtmlAlert(botToken: string, chatId: string, html: string): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken.trim()}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId.trim(),
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyLowStockIfNeeded(params: {
  packId: string;
  productName: string;
  remainingStock: number;
  threshold: number;
  telegramEnabled: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
}): Promise<boolean> {
  if (!params.telegramEnabled || !params.telegramBotToken?.trim() || !params.telegramChatId?.trim()) {
    return false;
  }
  if (params.remainingStock > params.threshold) {
    return false;
  }

  const normalizedStock = Math.max(0, Math.round(params.remainingStock));
  const cacheKey = `${params.packId.trim().toLowerCase()}`;
  const cached = lowStockAlertCache.get(cacheKey);
  const now = Date.now();
  const isOutOfStockTransition = normalizedStock === 0 && (cached?.stock ?? 1) > 0;

  if (cached && now - cached.sentAtMs < LOW_STOCK_COOLDOWN_MS && !isOutOfStockTransition) {
    return false;
  }

  const title = normalizedStock <= 0 ? "🚨 <b>تنبيه عاجل: نفاد المخزون بالكامل</b>" : "⚠️ <b>تنبيه انخفاض المخزون</b>";

  const html = [
    title,
    `📦 المنتج: <b>${escapeTelegramHtml(params.productName)}</b> (<code>${escapeTelegramHtml(params.packId)}</code>)`,
    `📉 الكمية المتبقية: <b>${normalizedStock}</b> قطعة (الحد الأدنى: ${params.threshold})`,
  ].join("\n");

  const sent = await sendTelegramHtmlAlert(params.telegramBotToken, params.telegramChatId, html);
  if (sent) {
    lowStockAlertCache.set(cacheKey, { sentAtMs: now, stock: normalizedStock });
  }
  return sent;
}

export interface LowStockDigestItem {
  id: string;
  title: string;
  sku?: string | null;
  stockQuantity: number;
  threshold: number;
}

export async function sendLowStockDigestToTelegram(params: {
  items: LowStockDigestItem[];
  defaultThreshold: number;
  telegramEnabled: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
}): Promise<{ sent: boolean; lowCount: number; outOfStockCount: number; reason?: string }> {
  const lowItems = params.items.filter((item) => item.stockQuantity <= item.threshold);
  const outOfStockCount = lowItems.filter((item) => item.stockQuantity <= 0).length;

  if (!params.telegramEnabled || !params.telegramBotToken?.trim() || !params.telegramChatId?.trim()) {
    return {
      sent: false,
      lowCount: lowItems.length,
      outOfStockCount,
      reason: "يرجى تفعيل وضبط توكن بوت تيليجرام ومعرّف القناة أولاً.",
    };
  }

  if (lowItems.length === 0) {
    const okHtml = [
      "✅ <b>فحص المخزون: جميع المنتجات فوق الحد الأدنى</b>",
      `📊 الحد المعتمد: <b>${params.defaultThreshold}</b> قطعة لكل منتج.`,
    ].join("\n");
    const sent = await sendTelegramHtmlAlert(params.telegramBotToken, params.telegramChatId, okHtml);
    return { sent, lowCount: 0, outOfStockCount: 0 };
  }

  const lines = lowItems.slice(0, 20).map((item) => {
    const icon = item.stockQuantity <= 0 ? "🚨" : "⚠️";
    const skuLabel = item.sku ? ` (${escapeTelegramHtml(item.sku)})` : "";
    return `${icon} <b>${escapeTelegramHtml(item.title)}</b>${skuLabel}: <b>${Math.max(0, item.stockQuantity)}</b> / حد ${item.threshold}`;
  });

  const digestHtml = [
    "📋 <b>تقرير المخزون المنخفض — متجر أورفا ORVA</b>",
    `• إجمالي المنتجات المنخفضة: <b>${lowItems.length}</b> (منها <b>${outOfStockCount}</b> نافد)`,
    "",
    ...lines,
  ].join("\n");

  const sent = await sendTelegramHtmlAlert(params.telegramBotToken, params.telegramChatId, digestHtml);
  return { sent, lowCount: lowItems.length, outOfStockCount };
}
