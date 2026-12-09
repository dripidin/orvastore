/**
 * ORVA Store — Server-Side WMS Persistence & Operations Service
 *
 * Bridges real catalog products, 30-day order demand & return metrics,
 * `site_settings.integrations.wms_state` persistence (or dev memory fallback),
 * and atomic WMS stock transitions / ASN receiving / bundle configuration.
 */

import { adminGetProduct, adminListProducts, adminUpdateProduct } from "@/lib/catalog/server";
import { getDatabaseClient } from "@/lib/db";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import {
  type BundleComponentSpec,
  type InventorySummaryItem,
  type InventoryValuationKpis,
  matchOrderToProduct,
  type Product,
  type StockMovementRecord,
  type SupplierAsnItem,
  type SupplierAsnRecord,
} from "@/lib/repository/product-types";

import {
  applyCycleCount,
  applyFreezeStock,
  applyStockAdjustment,
  applySupplierAsnReceive,
  auditCodCheckoutFriction,
  type CodCheckoutFrictionFinding,
  computeBundleAvailableStock,
  computeInventoryValuationKpis,
  computeSkuVelocityAndReorder,
  DEFAULT_STORE_ID,
  InsufficientStockError,
  type StockBucketSnapshot,
  sanitizeBundleComponents,
  sanitizeProductWmsProfile,
} from "./wms-engine";

export interface WmsPersistedState {
  movements: StockMovementRecord[];
  asns: SupplierAsnRecord[];
}

export interface WmsWorkspacePayload {
  storeId: string;
  items: InventorySummaryItem[];
  kpis: InventoryValuationKpis;
  movements: StockMovementRecord[];
  asns: SupplierAsnRecord[];
  frictionFindings: CodCheckoutFrictionFinding[];
  avgReturnRatePct: number;
  recentOrdersCount30d: number;
}

export type WmsActionPayload =
  | {
      action: "adjust";
      storeId?: string;
      productId: string;
      delta: number;
      reason: string;
      referenceId?: string;
    }
  | {
      action: "cycle_count";
      storeId?: string;
      productId: string;
      countedAvailable: number;
      reason?: string;
    }
  | {
      action: "freeze" | "unfreeze";
      storeId?: string;
      productId: string;
      quantity: number;
      reason: string;
    }
  | {
      action: "create_asn";
      storeId?: string;
      referenceCode: string;
      supplierName: string;
      etaDate?: string;
      notes?: string;
      items: Array<{
        productId: string;
        expectedQty: number;
        unitCostDzd: number;
      }>;
    }
  | {
      action: "receive_asn";
      storeId?: string;
      asnId: string;
      receivedItems: Array<{
        productId: string;
        receiveQty: number;
        unitCostDzd?: number;
      }>;
    }
  | {
      action: "save_bundle";
      storeId?: string;
      productId: string;
      bundleComponents: BundleComponentSpec[];
    }
  | {
      action: "update_reorder_params";
      storeId?: string;
      productId: string;
      lowStockThreshold?: number;
      leadTimeDays?: number;
      safetyStockDays?: number;
      barcodeValue?: string;
      supplierName?: string;
    };

export interface WmsAdapters {
  listProducts: () => Promise<Product[]>;
  getProduct: (id: string) => Promise<Product | null>;
  updateProduct: (id: string, patch: Partial<Product>) => Promise<Product>;
  loadOrdersSummary: () => Promise<Array<{ packId: string; productName: string; status: string; createdAt: string }>>;
  readWmsState: (storeId: string) => Promise<WmsPersistedState>;
  writeWmsState: (storeId: string, next: WmsPersistedState) => Promise<void>;
}

const globalForWms = globalThis as unknown as {
  __orvaWmsStateByStore?: Record<string, WmsPersistedState>;
};

function getMemoryWmsState(storeId: string): WmsPersistedState {
  globalForWms.__orvaWmsStateByStore ??= {};
  if (!globalForWms.__orvaWmsStateByStore[storeId]) {
    globalForWms.__orvaWmsStateByStore[storeId] = { movements: [], asns: [] };
  }
  return globalForWms.__orvaWmsStateByStore[storeId];
}

function setMemoryWmsState(storeId: string, state: WmsPersistedState): void {
  globalForWms.__orvaWmsStateByStore ??= {};
  globalForWms.__orvaWmsStateByStore[storeId] = {
    movements: state.movements.slice(0, 300),
    asns: state.asns.slice(0, 100),
  };
}

async function readWmsStateFromDb(storeId: string): Promise<WmsPersistedState> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = getDatabaseClient() as any;
    const { data, error } = await db.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
    if (error || !data?.integrations || typeof data.integrations !== "object") {
      return getMemoryWmsState(storeId);
    }
    const integrations = data.integrations as Record<string, unknown>;
    const wmsMap = integrations.wms_state as Record<string, unknown> | undefined;
    const scoped =
      wmsMap && typeof wmsMap === "object" ? (wmsMap[storeId] as Record<string, unknown> | undefined) : undefined;
    if (!scoped) return getMemoryWmsState(storeId);

    const state: WmsPersistedState = {
      movements: Array.isArray(scoped.movements) ? (scoped.movements as StockMovementRecord[]) : [],
      asns: Array.isArray(scoped.asns) ? (scoped.asns as SupplierAsnRecord[]) : [],
    };
    setMemoryWmsState(storeId, state);
    return state;
  } catch {
    return getMemoryWmsState(storeId);
  }
}

async function writeWmsStateToDb(storeId: string, next: WmsPersistedState): Promise<void> {
  const trimmed: WmsPersistedState = {
    movements: next.movements.slice(0, 300),
    asns: next.asns.slice(0, 100),
  };
  setMemoryWmsState(storeId, trimmed);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = getDatabaseClient() as any;
    const { data } = await db.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
    const existing =
      data?.integrations && typeof data.integrations === "object" ? (data.integrations as Record<string, unknown>) : {};
    const prevWmsMap =
      existing.wms_state && typeof existing.wms_state === "object"
        ? (existing.wms_state as Record<string, unknown>)
        : {};
    const mergedIntegrations = {
      ...existing,
      wms_state: {
        ...prevWmsMap,
        [storeId]: trimmed,
      },
    };
    const payload = { integrations: mergedIntegrations, updated_at: new Date().toISOString() };
    if (data) {
      await db.from("site_settings").update(payload).eq("id", 1);
    } else {
      await db.from("site_settings").upsert({ id: 1, ...payload }, { onConflict: "id" });
    }
  } catch (err) {
    console.warn("[WMS] site_settings persistence fallback active:", err);
  }
}

async function loadOrdersFromDbOrFallback(): Promise<
  Array<{ packId: string; productName: string; status: string; createdAt: string }>
> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = getDatabaseClient() as any;
    const { data, error } = await db
      .from("orders")
      .select("pack_id, product_name, status, created_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (!error && Array.isArray(data)) {
      return data.map((row: Record<string, unknown>) => ({
        packId: String(row.pack_id ?? ""),
        productName: String(row.product_name ?? ""),
        status: String(row.status ?? ""),
        createdAt: String(row.created_at ?? ""),
      }));
    }
  } catch {
    // fallback below
  }
  return getStoredFallbackOrders().map((o) => ({
    packId: o.packId || "",
    productName: o.productName || "",
    status: o.status || "",
    createdAt: o.createdAt || "",
  }));
}

const DEFAULT_ADAPTERS: WmsAdapters = {
  listProducts: adminListProducts,
  getProduct: adminGetProduct,
  updateProduct: (id, patch) => adminUpdateProduct(id, patch as Parameters<typeof adminUpdateProduct>[1]),
  loadOrdersSummary: loadOrdersFromDbOrFallback,
  readWmsState: readWmsStateFromDb,
  writeWmsState: writeWmsStateToDb,
};

let activeAdapters: WmsAdapters = DEFAULT_ADAPTERS;

export function __testSetWmsAdapters(custom?: Partial<WmsAdapters> | null): void {
  activeAdapters = custom ? { ...DEFAULT_ADAPTERS, ...custom } : DEFAULT_ADAPTERS;
}

function toSnapshot(product: Product): StockBucketSnapshot {
  const wms = sanitizeProductWmsProfile(product.wms, product.sku);
  return {
    productId: product.id,
    sku: product.sku || product.slug || product.id,
    productTitle: product.title,
    availableQuantity: Math.max(0, Math.round(product.stockQuantity || 0)),
    reservedQuantity: wms.reservedQuantity,
    frozenQuantity: wms.frozenQuantity,
    asnIncomingQuantity: wms.asnIncomingQuantity,
  };
}

export async function getWmsInventoryWorkspace(storeId = DEFAULT_STORE_ID): Promise<WmsWorkspacePayload> {
  const [products, orders, state] = await Promise.all([
    activeAdapters.listProducts(),
    activeAdapters.loadOrdersSummary(),
    activeAdapters.readWmsState(storeId),
  ]);

  const nowMs = Date.now();
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const counts30d = new Map<string, number>();
  let totalOrders30d = 0;
  let returnedOrders30d = 0;

  const bySlugOrSku = new Map<string, Product>();
  const productsById = new Map<string, Product>();
  for (const p of products) {
    productsById.set(p.id, p);
    if (p.slug) bySlugOrSku.set(p.slug.toLowerCase(), p);
    if (p.sku) bySlugOrSku.set(p.sku.toLowerCase(), p);
  }

  for (const order of orders) {
    const ts = order.createdAt ? Date.parse(order.createdAt) : Number.NaN;
    if (Number.isFinite(ts) && ts < thirtyDaysAgoMs) continue;
    const statusUpper = order.status.toUpperCase();
    if (statusUpper === "CANCELLED" || statusUpper === "DELETED") continue;

    totalOrders30d += 1;
    if (statusUpper === "RETURNED") {
      returnedOrders30d += 1;
    }

    const packKey = order.packId.trim().toLowerCase();
    let matched = packKey ? bySlugOrSku.get(packKey) : undefined;
    if (!matched && order.productName) {
      const m = matchOrderToProduct(order.productName);
      if (m.matchedProductId) {
        matched = productsById.get(m.matchedProductId);
      }
      if (!matched && m.matchedSku) {
        matched = bySlugOrSku.get(m.matchedSku.toLowerCase());
      }
    }
    if (matched) {
      counts30d.set(matched.id, (counts30d.get(matched.id) ?? 0) + 1);
    }
  }

  const avgReturnRatePct = totalOrders30d > 0 ? Number(((returnedOrders30d / totalOrders30d) * 100).toFixed(1)) : 8.5;

  const items: InventorySummaryItem[] = products.map((product) => {
    const wms = sanitizeProductWmsProfile(product.wms, product.sku);
    const recentOrders30d = counts30d.get(product.id) ?? 0;
    const bundleInfo = computeBundleAvailableStock(wms.bundleComponents, productsById);
    const effectiveAvailable = bundleInfo.effectiveAvailable ?? product.stockQuantity;

    const velocity = computeSkuVelocityAndReorder({
      availableQuantity: effectiveAvailable,
      asnIncomingQuantity: wms.asnIncomingQuantity,
      recentOrdersCount: recentOrders30d,
      leadTimeDays: wms.leadTimeDays,
      safetyStockDays: wms.safetyStockDays,
      lowStockThreshold: product.lowStockThreshold,
    });

    const onHand = effectiveAvailable + wms.reservedQuantity + wms.frozenQuantity;
    const cost = Math.max(0, Math.round(product.purchaseCost || 0));
    const price = Math.max(0, Math.round(product.sellingPrice || 0));
    const unitMargin = Math.max(0, price - cost);

    return {
      productId: product.id,
      storeId: wms.storeId || storeId,
      sku: product.sku || product.slug || product.id,
      barcodeValue: wms.barcodeValue || product.sku || product.id,
      productTitle: product.title,
      imageUrl: product.images?.[0] ?? null,
      status: product.status,
      sellingPriceDzd: price,
      purchaseCostDzd: cost,
      marketingCostDzd: Math.max(0, Math.round(product.marketingCostPerOrder || 0)),
      availableQuantity: effectiveAvailable,
      reservedQuantity: wms.reservedQuantity,
      frozenQuantity: wms.frozenQuantity,
      asnIncomingQuantity: wms.asnIncomingQuantity,
      onHandQuantity: onHand,
      lowStockThreshold: product.lowStockThreshold ?? 5,
      leadTimeDays: wms.leadTimeDays,
      safetyStockDays: wms.safetyStockDays,
      recentOrders30d,
      dailyVelocity: velocity.dailyVelocity,
      daysOfCover: velocity.daysOfCover,
      reorderPoint: velocity.reorderPoint,
      recommendedReorderQty: velocity.recommendedReorderQty,
      riskStatus: velocity.riskStatus,
      inventoryCapitalDzd: onHand * cost,
      retailValueDzd: effectiveAvailable * price,
      potentialProfitDzd: effectiveAvailable * unitMargin,
      isBundle: wms.bundleComponents.length > 0,
      bundleEffectiveAvailable: bundleInfo.effectiveAvailable,
      bundleLimitingSku: bundleInfo.limitingSku,
      bundleComponents: wms.bundleComponents,
      lastCycleCountAt: wms.lastCycleCountAt ?? null,
    };
  });

  const kpis = computeInventoryValuationKpis(items);
  const frictionFindings = auditCodCheckoutFriction({
    products,
    avgReturnRatePct,
    hasStopDeskOption: true,
  });

  return {
    storeId,
    items,
    kpis,
    movements: state.movements,
    asns: state.asns,
    frictionFindings,
    avgReturnRatePct,
    recentOrdersCount30d: totalOrders30d,
  };
}

export async function performWmsAction(payload: WmsActionPayload, operator = "المسؤول"): Promise<WmsWorkspacePayload> {
  const storeId = payload.storeId?.trim() || DEFAULT_STORE_ID;
  const state = await activeAdapters.readWmsState(storeId);
  const nextState: WmsPersistedState = {
    movements: [...state.movements],
    asns: [...state.asns],
  };

  if (payload.action === "adjust") {
    const product = await activeAdapters.getProduct(payload.productId);
    if (!product) throw new Error("المنتج غير موجود.");
    const { next, movement } = applyStockAdjustment(toSnapshot(product), {
      delta: payload.delta,
      reason: payload.reason,
      referenceId: payload.referenceId,
      operator,
      storeId,
    });
    await activeAdapters.updateProduct(product.id, { stockQuantity: next.availableQuantity });
    nextState.movements.unshift(movement);
    await activeAdapters.writeWmsState(storeId, nextState);
    return getWmsInventoryWorkspace(storeId);
  }

  if (payload.action === "cycle_count") {
    const product = await activeAdapters.getProduct(payload.productId);
    if (!product) throw new Error("المنتج غير موجود.");
    const wms = sanitizeProductWmsProfile(product.wms, product.sku);
    const { next, movement } = applyCycleCount(toSnapshot(product), {
      countedAvailable: payload.countedAvailable,
      reason: payload.reason,
      operator,
      storeId,
    });
    await activeAdapters.updateProduct(product.id, {
      stockQuantity: next.availableQuantity,
      wms: { ...wms, lastCycleCountAt: new Date().toISOString() },
    });
    nextState.movements.unshift(movement);
    await activeAdapters.writeWmsState(storeId, nextState);
    return getWmsInventoryWorkspace(storeId);
  }

  if (payload.action === "freeze" || payload.action === "unfreeze") {
    const product = await activeAdapters.getProduct(payload.productId);
    if (!product) throw new Error("المنتج غير موجود.");
    const wms = sanitizeProductWmsProfile(product.wms, product.sku);
    const { next, movement } = applyFreezeStock(toSnapshot(product), {
      quantity: payload.quantity,
      freeze: payload.action === "freeze",
      reason: payload.reason,
      operator,
      storeId,
    });
    await activeAdapters.updateProduct(product.id, {
      stockQuantity: next.availableQuantity,
      wms: { ...wms, frozenQuantity: next.frozenQuantity },
    });
    nextState.movements.unshift(movement);
    await activeAdapters.writeWmsState(storeId, nextState);
    return getWmsInventoryWorkspace(storeId);
  }

  if (payload.action === "save_bundle") {
    const product = await activeAdapters.getProduct(payload.productId);
    if (!product) throw new Error("المنتج غير موجود.");
    const wms = sanitizeProductWmsProfile(product.wms, product.sku);
    const cleanComponents = sanitizeBundleComponents(
      payload.bundleComponents.filter((c) => c.componentProductId !== product.id),
    );
    await activeAdapters.updateProduct(product.id, {
      wms: { ...wms, bundleComponents: cleanComponents },
    });
    return getWmsInventoryWorkspace(storeId);
  }

  if (payload.action === "update_reorder_params") {
    const product = await activeAdapters.getProduct(payload.productId);
    if (!product) throw new Error("المنتج غير موجود.");
    const wms = sanitizeProductWmsProfile(product.wms, product.sku);
    await activeAdapters.updateProduct(product.id, {
      ...(payload.lowStockThreshold !== undefined
        ? { lowStockThreshold: Math.max(0, Math.round(payload.lowStockThreshold)) }
        : {}),
      wms: sanitizeProductWmsProfile(
        {
          ...wms,
          ...(payload.leadTimeDays !== undefined ? { leadTimeDays: payload.leadTimeDays } : {}),
          ...(payload.safetyStockDays !== undefined ? { safetyStockDays: payload.safetyStockDays } : {}),
          ...(payload.barcodeValue !== undefined ? { barcodeValue: payload.barcodeValue } : {}),
          ...(payload.supplierName !== undefined ? { supplierName: payload.supplierName } : {}),
        },
        product.sku,
      ),
    });
    return getWmsInventoryWorkspace(storeId);
  }

  if (payload.action === "create_asn") {
    const products = await activeAdapters.listProducts();
    const map = new Map(products.map((p) => [p.id, p]));
    const items: SupplierAsnItem[] = [];

    for (const line of payload.items) {
      const target = map.get(line.productId);
      const expectedQty = Math.max(1, Math.round(Number(line.expectedQty) || 0));
      if (!target || expectedQty <= 0) continue;
      items.push({
        productId: target.id,
        sku: target.sku || target.slug || target.id,
        productTitle: target.title,
        expectedQty,
        receivedQty: 0,
        unitCostDzd: Math.max(0, Math.round(Number(line.unitCostDzd) || target.purchaseCost || 0)),
      });
    }

    if (items.length === 0) {
      throw new Error("أضف منتجاً واحداً على الأقل وبكمية صحيحة لإنشاء شحنة المورد (ASN).");
    }

    const now = new Date().toISOString();
    const asn: SupplierAsnRecord = {
      id: `asn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      storeId,
      referenceCode: payload.referenceCode.trim() || `ASN-${Date.now().toString().slice(-6)}`,
      supplierName: payload.supplierName.trim() || "مورد عام",
      etaDate: payload.etaDate || null,
      notes: payload.notes?.trim(),
      status: "IN_TRANSIT",
      items,
      createdAt: now,
      updatedAt: now,
    };

    for (const line of items) {
      const prod = map.get(line.productId);
      if (!prod) continue;
      const wms = sanitizeProductWmsProfile(prod.wms, prod.sku);
      await activeAdapters.updateProduct(prod.id, {
        wms: { ...wms, asnIncomingQuantity: wms.asnIncomingQuantity + line.expectedQty },
      });
    }

    nextState.asns.unshift(asn);
    await activeAdapters.writeWmsState(storeId, nextState);
    return getWmsInventoryWorkspace(storeId);
  }

  if (payload.action === "receive_asn") {
    const asnIdx = nextState.asns.findIndex((a) => a.id === payload.asnId);
    if (asnIdx < 0) throw new Error("شحنة المورد (ASN) غير موجودة.");
    const asn = {
      ...nextState.asns[asnIdx],
      items: nextState.asns[asnIdx].items.map((i) => ({ ...i })),
    };

    for (const rec of payload.receivedItems) {
      const line = asn.items.find((i) => i.productId === rec.productId);
      const qty = Math.max(0, Math.round(Number(rec.receiveQty) || 0));
      if (!line || qty <= 0) continue;

      const product = await activeAdapters.getProduct(line.productId);
      if (!product) continue;
      const unitCost =
        rec.unitCostDzd !== undefined && Number(rec.unitCostDzd) >= 0
          ? Math.round(Number(rec.unitCostDzd))
          : line.unitCostDzd;
      const wms = sanitizeProductWmsProfile(product.wms, product.sku);
      const result = applySupplierAsnReceive(toSnapshot(product), {
        currentPurchaseCostDzd: product.purchaseCost,
        receiveQty: qty,
        unitCostDzd: unitCost,
        asnReference: asn.referenceCode,
        operator,
        storeId,
      });

      await activeAdapters.updateProduct(product.id, {
        stockQuantity: result.next.availableQuantity,
        purchaseCost: result.newPurchaseCostDzd,
        wms: { ...wms, asnIncomingQuantity: result.next.asnIncomingQuantity },
      });
      line.receivedQty += qty;
      line.unitCostDzd = unitCost;
      nextState.movements.unshift(result.movement);
    }

    const allDone = asn.items.every((i) => i.receivedQty >= i.expectedQty);
    const anyDone = asn.items.some((i) => i.receivedQty > 0);
    asn.status = allDone ? "RECEIVED" : anyDone ? "PARTIAL" : asn.status;
    asn.updatedAt = new Date().toISOString();
    nextState.asns[asnIdx] = asn;

    await activeAdapters.writeWmsState(storeId, nextState);
    return getWmsInventoryWorkspace(storeId);
  }

  throw new Error("عملية مخزنية غير مدعومة.");
}

export { InsufficientStockError };
