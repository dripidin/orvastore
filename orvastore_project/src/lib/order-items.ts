export interface OrderLineItem {
  productId?: string | null;
  packId?: string | null;
  sku?: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface NormalizedOrderItemsSummary {
  items: OrderLineItem[];
  productName: string;
  totalQuantity: number;
  subtotalDzd: number;
}

export interface RecalculatedOrderTotals {
  subtotalDzd: number;
  shippingFeeDzd: number;
  originalTotalDzd: number;
  discountDzd: number;
  finalTotalDzd: number;
}

function toIntAmount(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  return rounded >= 0 ? rounded : null;
}

/**
 * Validates and normalizes order line items from client/metadata payloads.
 * Throws descriptive errors for invalid items (used by /api/delivery).
 */
export function normalizeOrderItemsPayload(rawItems: unknown): NormalizedOrderItemsSummary {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error("يجب أن تحتوي الطلبية على منتج واحد على الأقل.");
  }
  if (rawItems.length > 25) {
    throw new Error("الحد الأقصى لعدد سطور المنتجات في الطلبية هو 25 منتجاً.");
  }

  const items: OrderLineItem[] = rawItems.map((entry, idx) => {
    const record = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const productName = String(record.productName ?? record.name ?? record.title ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!productName) {
      throw new Error(`اسم المنتج في السطر #${idx + 1} مطلوب.`);
    }

    const rawQty = Number(record.quantity ?? 1);
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > 99) {
      throw new Error(`الكمية في السطر #${idx + 1} يجب أن تكون بين 1 و 99.`);
    }

    const unitPrice = toIntAmount(record.unitPrice ?? record.price ?? 0);
    if (unitPrice === null || unitPrice < 0) {
      throw new Error(`سعر الوحدة في السطر #${idx + 1} غير صالح.`);
    }

    const lineTotal = unitPrice * rawQty;
    return {
      productId: record.productId ? String(record.productId).trim() : null,
      packId: record.packId ? String(record.packId).trim() : null,
      sku: record.sku ? String(record.sku).trim() : null,
      productName: productName.slice(0, 180),
      quantity: rawQty,
      unitPrice,
      lineTotal,
    };
  });

  const subtotalDzd = items.reduce((acc, item) => acc + item.lineTotal, 0);
  const totalQuantity = items.reduce((acc, item) => acc + item.quantity, 0);
  const productName =
    items.length === 1 && items[0].quantity === 1
      ? items[0].productName
      : items
          .map((it) => `${it.productName}${it.quantity > 1 ? ` (×${it.quantity})` : ""}`)
          .join(" + ")
          .slice(0, 480);

  return { items, productName, totalQuantity, subtotalDzd };
}

/**
 * Computes consistent order totals when product line items change while preserving shipping & clamping discount.
 */
export function recalculateOrderTotalsWithItems(params: {
  subtotalDzd: number;
  shippingFeeDzd: number;
  discountDzd?: number;
}): RecalculatedOrderTotals {
  const subtotalDzd = Math.max(0, Math.round(params.subtotalDzd));
  const shippingFeeDzd = Math.max(0, Math.round(params.shippingFeeDzd));
  const originalTotalDzd = subtotalDzd + shippingFeeDzd;
  const rawDiscount = Math.max(0, Math.round(params.discountDzd ?? 0));
  const discountDzd = originalTotalDzd > 1 ? Math.min(rawDiscount, originalTotalDzd - 1) : 0;
  const finalTotalDzd = Math.max(0, originalTotalDzd - discountDzd);

  return {
    subtotalDzd,
    shippingFeeDzd,
    originalTotalDzd,
    discountDzd,
    finalTotalDzd,
  };
}

/**
 * Extracts editable line items from an OrderRow, reading persisted metadata.orderItems or synthesizing the current item.
 */
export function extractEditableOrderItems(params: {
  itemsText: string;
  priceNum?: number | null;
  shippingFeeText?: string | null;
  totalText?: string | null;
  rawOrder?: Record<string, unknown>;
}): OrderLineItem[] {
  const raw = params.rawOrder;
  const metadata = raw?.metadata && typeof raw.metadata === "object" ? (raw.metadata as Record<string, unknown>) : {};
  const persisted = metadata.orderItems;

  if (Array.isArray(persisted) && persisted.length > 0) {
    try {
      return normalizeOrderItemsPayload(persisted).items;
    } catch {
      // Fall back to synthesized item below if malformed metadata exists
    }
  }

  const qtyRaw = Number(raw?.quantity ?? 1);
  const quantity = Number.isInteger(qtyRaw) && qtyRaw > 0 && qtyRaw <= 99 ? qtyRaw : 1;
  const subtotal = toIntAmount(raw?.subtotal) ?? toIntAmount(raw?.product_total) ?? Math.max(0, Math.round(params.priceNum || 0));
  const unitPrice = quantity > 1 && subtotal >= quantity ? Math.round(subtotal / quantity) : subtotal;

  return [
    {
      productId: null,
      packId: typeof metadata.packId === "string" ? metadata.packId : null,
      sku: null,
      productName: (params.itemsText || "منتج ORVA").trim(),
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
    },
  ];
}

/**
 * Formats long tokens (such as Meta fbclid click IDs) cleanly without overflowing UI containers.
 */
export function shortenLongToken(value: string, head = 12, tail = 8): string {
  const clean = value.trim();
  if (clean.length <= head + tail + 3) return clean;
  return `${clean.slice(0, head)}...${clean.slice(-tail)}`;
}
