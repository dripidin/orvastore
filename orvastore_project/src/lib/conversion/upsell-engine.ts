/**
 * ORVA Store — 1-Click Post-Purchase Upsell Engine (HMAC-Signed)
 *
 * Issues short-lived cryptographic HMAC-SHA256 upsell tokens bound to an exact order number,
 * and atomically appends the accepted upsell offer item + amount to the existing order.
 */

import { getDatabaseClient, isUsingMockDatabaseClient, resolveMysqlConfig, withTransaction } from "@/lib/db";

import crypto from "node:crypto";

export {
  DEFAULT_UPSELL_SETTINGS,
  sanitizeUpsellSettings,
  type UpsellSettingsConfig,
} from "./upsell-config";

function resolveUpsellSecret(): string {
  const secret =
    process.env.UPSELL_HMAC_SECRET ||
    process.env.ADMIN_JWT_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_PASSWORD ||
    process.env.ORVA_ADMIN_PASSWORD;

  if (secret && secret.trim().length >= 16) {
    return `upsell:${secret.trim()}`;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("[Upsell Security]: Production secret required for HMAC upsell tokens.");
  }

  return "orva-dev-upsell-hmac-secret-key-32chars!!";
}

export interface UpsellTokenPayload {
  orderNumber: string;
  basePackId: string;
  offerPackId: string;
  offerProductName: string;
  offerPriceDzd: number;
  offerOriginalPriceDzd: number;
  offerImageUrl: string;
  headlineAr: string;
  subheadlineAr: string;
  ctaTextAr: string;
  expMs: number;
}

export function signUpsellToken(input: Omit<UpsellTokenPayload, "expMs"> & { expiresMinutes?: number }): string {
  const expMs = Date.now() + Math.max(5, Math.min(120, input.expiresMinutes ?? 15)) * 60_000;
  const payload: UpsellTokenPayload = {
    orderNumber: input.orderNumber,
    basePackId: input.basePackId,
    offerPackId: input.offerPackId,
    offerProductName: input.offerProductName,
    offerPriceDzd: input.offerPriceDzd,
    offerOriginalPriceDzd: input.offerOriginalPriceDzd,
    offerImageUrl: input.offerImageUrl,
    headlineAr: input.headlineAr,
    subheadlineAr: input.subheadlineAr,
    ctaTextAr: input.ctaTextAr,
    expMs,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", resolveUpsellSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyUpsellToken(token: string, expectedOrderNumber: string): UpsellTokenPayload | null {
  if (!token || !expectedOrderNumber) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", resolveUpsellSecret()).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) {
    crypto.timingSafeEqual(expBuf, expBuf);
    return null;
  }
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as UpsellTokenPayload;
    if (!parsed || typeof parsed.orderNumber !== "string" || parsed.orderNumber !== expectedOrderNumber) {
      return null;
    }
    if (!Number.isFinite(parsed.expMs) || parsed.expMs < Date.now()) {
      return null;
    }
    if (!Number.isFinite(parsed.offerPriceDzd) || parsed.offerPriceDzd <= 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface UpsellAcceptResult {
  success: boolean;
  alreadyAccepted?: boolean;
  orderNumber: string;
  newTotalDzd?: number;
  addedOfferName?: string;
  addedPriceDzd?: number;
  error?: string;
  statusCode?: number;
}

function getUpsellAcceptLocks(): Map<string, Promise<UpsellAcceptResult>> {
  const g = globalThis as { __orvaUpsellAcceptLocks?: Map<string, Promise<UpsellAcceptResult>> };
  g.__orvaUpsellAcceptLocks ??= new Map();
  return g.__orvaUpsellAcceptLocks;
}

function parseMetaObject(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

async function applyPostPurchaseUpsellInner(verified: UpsellTokenPayload): Promise<UpsellAcceptResult> {
  const db = getDatabaseClient();
  let orderIdForSecondary = "";
  let newTotalAmount = 0;

  if (resolveMysqlConfig() !== null && !isUsingMockDatabaseClient()) {
    const txOutcome = await withTransaction(async (conn) => {
      const [rows] = await conn.query(
        "SELECT id, product_name, product_price, total_amount, metadata FROM orders WHERE order_id = ? LIMIT 1 FOR UPDATE",
        [verified.orderNumber],
      );
      const orderRow = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
      if (!orderRow) {
        return { kind: "not_found" as const };
      }

      const existingMeta = parseMetaObject(orderRow.metadata);
      if (existingMeta.upsellAccepted === true) {
        return { kind: "already" as const, total: Number(orderRow.total_amount ?? 0) };
      }

      const oldProductPrice = Number(orderRow.product_price ?? 0);
      const oldTotal = Number(orderRow.total_amount ?? 0);
      const newProductPrice = oldProductPrice + verified.offerPriceDzd;
      const computedTotal = oldTotal + verified.offerPriceDzd;
      const updatedProductName = `${String(orderRow.product_name ?? "")} + ${verified.offerProductName}`.slice(0, 220);
      const nowIso = new Date().toISOString().slice(0, 23).replace("T", " ");
      const nextMeta = {
        ...existingMeta,
        upsellAccepted: true,
        upsellPackId: verified.offerPackId,
        upsellProductName: verified.offerProductName,
        upsellPriceDzd: verified.offerPriceDzd,
        upsellAcceptedAt: new Date().toISOString(),
      };

      const [res] = await conn.execute(
        "UPDATE orders SET product_name = ?, product_price = ?, total_amount = ?, metadata = ?, updated_at = ? WHERE id = ?",
        [updatedProductName, newProductPrice, computedTotal, JSON.stringify(nextMeta), nowIso, String(orderRow.id)],
      );
      const affected = Number((res as { affectedRows?: number } | undefined)?.affectedRows ?? 0);
      if (affected === 0) {
        return { kind: "update_failed" as const };
      }
      return { kind: "updated" as const, orderId: String(orderRow.id), total: computedTotal };
    });

    if (txOutcome.kind === "not_found") {
      return {
        success: false,
        orderNumber: verified.orderNumber,
        error: "تعذر العثور على الطلبية لتطبيق العرض الإضافي.",
        statusCode: 404,
      };
    }
    if (txOutcome.kind === "already") {
      return {
        success: true,
        alreadyAccepted: true,
        orderNumber: verified.orderNumber,
        newTotalDzd: txOutcome.total,
        addedOfferName: verified.offerProductName,
        addedPriceDzd: verified.offerPriceDzd,
      };
    }
    if (txOutcome.kind === "update_failed") {
      return {
        success: false,
        orderNumber: verified.orderNumber,
        error: "تعذر تحديث الطلبية بالعرض الإضافي حالياً.",
        statusCode: 500,
      };
    }
    orderIdForSecondary = txOutcome.orderId;
    newTotalAmount = txOutcome.total;
  } else {
    const { data: orderRow, error: lookupError } = await db
      .from("orders")
      .select("*")
      .eq("order_id", verified.orderNumber)
      .maybeSingle();

    if (lookupError || !orderRow) {
      return {
        success: false,
        orderNumber: verified.orderNumber,
        error: "تعذر العثور على الطلبية لتطبيق العرض الإضافي.",
        statusCode: 404,
      };
    }

    const existingMeta = parseMetaObject(orderRow.metadata);
    if (existingMeta.upsellAccepted === true) {
      return {
        success: true,
        alreadyAccepted: true,
        orderNumber: verified.orderNumber,
        newTotalDzd: Number(orderRow.total_amount ?? 0),
        addedOfferName: verified.offerProductName,
        addedPriceDzd: verified.offerPriceDzd,
      };
    }

    const oldProductPrice = Number(orderRow.product_price ?? 0);
    const oldTotal = Number(orderRow.total_amount ?? 0);
    const newProductPrice = oldProductPrice + verified.offerPriceDzd;
    newTotalAmount = oldTotal + verified.offerPriceDzd;
    const updatedProductName = `${String(orderRow.product_name ?? "")} + ${verified.offerProductName}`.slice(0, 220);

    const nextMeta = {
      ...existingMeta,
      upsellAccepted: true,
      upsellPackId: verified.offerPackId,
      upsellProductName: verified.offerProductName,
      upsellPriceDzd: verified.offerPriceDzd,
      upsellAcceptedAt: new Date().toISOString(),
    };

    const { error: updateErr } = await db
      .from("orders")
      .update({
        product_name: updatedProductName,
        product_price: newProductPrice,
        total_amount: newTotalAmount,
        metadata: nextMeta,
        updated_at: new Date().toISOString(),
      })
      .eq("id", String(orderRow.id));

    if (updateErr) {
      return {
        success: false,
        orderNumber: verified.orderNumber,
        error: "تعذر تحديث الطلبية بالعرض الإضافي حالياً.",
        statusCode: 500,
      };
    }
    orderIdForSecondary = String(orderRow.id);
  }

  try {
    await db.from("order_items").insert({
      order_id: orderIdForSecondary,
      pack_id: verified.offerPackId,
      product_name: verified.offerProductName,
      quantity: 1,
      unit_price: verified.offerPriceDzd,
      total_price: verified.offerPriceDzd,
    });
  } catch {
    // Secondary item snapshot failure shouldn't fail already-updated order total
  }

  try {
    await db.from("order_timeline_events").insert({
      order_id: orderIdForSecondary,
      event_type: "UPSELL_ADDED",
      description: `تمت إضافة عرض بعد الشراء (+${verified.offerPriceDzd} د.ج): ${verified.offerProductName}`,
      metadata: {
        offerPackId: verified.offerPackId,
        offerPriceDzd: verified.offerPriceDzd,
      },
    });
  } catch {
    // Best-effort timeline logging
  }

  return {
    success: true,
    alreadyAccepted: false,
    orderNumber: verified.orderNumber,
    newTotalDzd: newTotalAmount,
    addedOfferName: verified.offerProductName,
    addedPriceDzd: verified.offerPriceDzd,
  };
}

export async function acceptPostPurchaseUpsell(params: {
  token: string;
  orderNumber: string;
}): Promise<UpsellAcceptResult> {
  const verified = verifyUpsellToken(params.token, params.orderNumber);
  if (!verified) {
    return {
      success: false,
      orderNumber: params.orderNumber,
      error: "رابط العرض الإضافي منتهي الصلاحية أو غير صالح.",
      statusCode: 403,
    };
  }

  // Serialize concurrent requests for the same order inside the process as well as via MySQL FOR UPDATE above.
  const locks = getUpsellAcceptLocks();
  const lockKey = verified.orderNumber;
  const previous = locks.get(lockKey);
  if (previous) {
    await previous.catch(() => undefined);
  }
  const runPromise = applyPostPurchaseUpsellInner(verified);
  locks.set(lockKey, runPromise);
  try {
    return await runPromise;
  } finally {
    if (locks.get(lockKey) === runPromise) {
      locks.delete(lockKey);
    }
  }
}
