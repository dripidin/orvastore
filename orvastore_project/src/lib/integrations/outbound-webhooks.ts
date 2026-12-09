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

  const text = [
    "⚠️ *تنبيه انخفاض المخزون*",
    `📦 المنتج: *${params.productName}* (\`${params.packId}\`)`,
    `📉 الكمية المتبقية: *${Math.max(0, params.remainingStock)}* قطعة (الحد الأدنى: ${params.threshold})`,
  ].join("\n");

  try {
    const res = await fetch(`https://api.telegram.org/bot${params.telegramBotToken.trim()}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: params.telegramChatId.trim(),
        text,
        parse_mode: "Markdown",
      }),
      signal: AbortSignal.timeout(3500),
    });
    return res.ok;
  } catch {
    return false;
  }
}
