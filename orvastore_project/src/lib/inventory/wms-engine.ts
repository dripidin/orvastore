/**
 * ORVA Store — Warehouse Management System (WMS) & E-Commerce Growth Engine
 *
 * Combines pure, auditable inventory transitions inspired by ModernWMS, AureusERP,
 * GreaterWMS, OpenSourcePOS, and Fleetbase with e-commerce unit-economics helpers
 * (reorder velocity, bundle margins, return-rate erosion, COD checkout friction audit).
 *
 * Scoped cleanly with `storeId` so proven logic ports cleanly to EcoDrip SaaS
 * while ORVA remains 100% unlocked with zero tier limits.
 */

import type {
  BundleComponentSpec,
  InventorySummaryItem,
  InventoryValuationKpis,
  Product,
  ProductWmsProfile,
  StockMovementRecord,
  WmsMovementType,
} from "@/lib/repository/product-types";

export const DEFAULT_STORE_ID = "orva_flagship";

export interface StockBucketSnapshot {
  productId: string;
  sku: string;
  productTitle: string;
  availableQuantity: number;
  reservedQuantity: number;
  frozenQuantity: number;
  asnIncomingQuantity: number;
}

export interface StockTransitionResult {
  next: StockBucketSnapshot;
  movement: StockMovementRecord;
  shortfall?: number;
}

export class InsufficientStockError extends Error {
  readonly code = "INSUFFICIENT_STOCK" as const;
  readonly productId: string;
  readonly availableQuantity: number;
  readonly requestedQuantity: number;

  constructor(productId: string, availableQuantity: number, requestedQuantity: number, message?: string) {
    super(
      message ||
        `الكمية المتوفرة غير كافية (${availableQuantity} متاح، المطلوب ${requestedQuantity}). لا يمكن أن يصبح المخزون سالباً.`,
    );
    this.name = "InsufficientStockError";
    this.productId = productId;
    this.availableQuantity = availableQuantity;
    this.requestedQuantity = requestedQuantity;
  }
}

function nonNegInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num));
}

function clampPct(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, num));
}

function nextMovementId(prefix = "mov"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function sanitizeBundleComponents(raw: unknown): BundleComponentSpec[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BundleComponentSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const componentProductId = String(obj.componentProductId ?? "").trim();
    if (!componentProductId || seen.has(componentProductId)) continue;
    seen.add(componentProductId);
    out.push({
      componentProductId,
      componentSku: obj.componentSku ? String(obj.componentSku).trim() : undefined,
      componentTitle: obj.componentTitle ? String(obj.componentTitle).trim() : undefined,
      qtyPerBundle: Math.max(1, nonNegInt(obj.qtyPerBundle, 1)),
    });
  }
  return out;
}

export function sanitizeProductWmsProfile(raw: unknown, skuFallback = ""): ProductWmsProfile {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const cleanSku = skuFallback.trim();
  const rawBarcode = typeof obj.barcodeValue === "string" ? obj.barcodeValue.trim() : "";
  return {
    storeId: typeof obj.storeId === "string" && obj.storeId.trim() ? obj.storeId.trim() : DEFAULT_STORE_ID,
    reservedQuantity: nonNegInt(obj.reservedQuantity, 0),
    frozenQuantity: nonNegInt(obj.frozenQuantity, 0),
    asnIncomingQuantity: nonNegInt(obj.asnIncomingQuantity, 0),
    leadTimeDays: Math.max(1, Math.min(90, nonNegInt(obj.leadTimeDays, 7))),
    safetyStockDays: Math.max(1, Math.min(60, nonNegInt(obj.safetyStockDays, 3))),
    barcodeValue: rawBarcode || cleanSku || "",
    supplierName: typeof obj.supplierName === "string" ? obj.supplierName.trim() : undefined,
    lastCycleCountAt: typeof obj.lastCycleCountAt === "string" ? obj.lastCycleCountAt : null,
    bundleComponents: sanitizeBundleComponents(obj.bundleComponents),
  };
}

function buildMovement(
  before: StockBucketSnapshot,
  after: StockBucketSnapshot,
  params: {
    storeId?: string;
    movementType: WmsMovementType;
    reason: string;
    operator: string;
    referenceId?: string | null;
    unitCostDzd?: number | null;
    createdAt?: string;
  },
): StockMovementRecord {
  return {
    id: nextMovementId(),
    storeId: params.storeId?.trim() || DEFAULT_STORE_ID,
    productId: before.productId,
    sku: before.sku,
    productTitle: before.productTitle,
    movementType: params.movementType,
    deltaAvailable: after.availableQuantity - before.availableQuantity,
    deltaReserved: after.reservedQuantity - before.reservedQuantity,
    deltaFrozen: after.frozenQuantity - before.frozenQuantity,
    availableBefore: before.availableQuantity,
    availableAfter: after.availableQuantity,
    reservedBefore: before.reservedQuantity,
    reservedAfter: after.reservedQuantity,
    frozenBefore: before.frozenQuantity,
    frozenAfter: after.frozenQuantity,
    unitCostDzd: params.unitCostDzd ?? null,
    reason: params.reason.trim() || "تحديث مخزون",
    referenceId: params.referenceId ?? null,
    operator: params.operator.trim() || "المسؤول",
    createdAt: params.createdAt || new Date().toISOString(),
  };
}

export function applyStockAdjustment(
  snapshot: StockBucketSnapshot,
  params: {
    delta: number;
    reason: string;
    operator: string;
    referenceId?: string | null;
    unitCostDzd?: number | null;
    storeId?: string;
  },
): StockTransitionResult {
  const delta = Math.round(Number(params.delta) || 0);
  const nextAvailable = snapshot.availableQuantity + delta;
  if (nextAvailable < 0) {
    throw new InsufficientStockError(snapshot.productId, snapshot.availableQuantity, Math.abs(delta));
  }
  const next: StockBucketSnapshot = { ...snapshot, availableQuantity: nextAvailable };
  return {
    next,
    movement: buildMovement(snapshot, next, {
      storeId: params.storeId,
      movementType: "ADJUSTMENT",
      reason: params.reason || (delta >= 0 ? "إضافة مخزون يدوي" : "سحب مخزون يدوي"),
      operator: params.operator,
      referenceId: params.referenceId,
      unitCostDzd: params.unitCostDzd,
    }),
  };
}

export function applyCycleCount(
  snapshot: StockBucketSnapshot,
  params: {
    countedAvailable: number;
    reason?: string;
    operator: string;
    storeId?: string;
  },
): StockTransitionResult {
  const counted = nonNegInt(params.countedAvailable, -1);
  if (!Number.isFinite(params.countedAvailable) || params.countedAvailable < 0) {
    throw new Error("قيمة الجرد الفعلي يجب أن تكون صفراً أو أكبر.");
  }
  const next: StockBucketSnapshot = { ...snapshot, availableQuantity: counted };
  const variance = counted - snapshot.availableQuantity;
  const defaultReason =
    variance === 0 ? "جرد فعلي مطابق للرصيد المسجل" : `تسوية جرد فعلي (${variance > 0 ? `+${variance}` : variance})`;
  return {
    next,
    movement: buildMovement(snapshot, next, {
      storeId: params.storeId,
      movementType: "CYCLE_COUNT",
      reason: params.reason?.trim() || defaultReason,
      operator: params.operator,
    }),
  };
}

export function applyFreezeStock(
  snapshot: StockBucketSnapshot,
  params: {
    quantity: number;
    freeze: boolean;
    reason: string;
    operator: string;
    storeId?: string;
  },
): StockTransitionResult {
  const qty = nonNegInt(params.quantity, 0);
  if (qty <= 0) {
    throw new Error("الكمية المطلوبة للتجميد أو الفك يجب أن تكون أكبر من صفر.");
  }

  if (params.freeze) {
    if (qty > snapshot.availableQuantity) {
      throw new InsufficientStockError(
        snapshot.productId,
        snapshot.availableQuantity,
        qty,
        `الكمية المتاحة للتجميد (${snapshot.availableQuantity}) أقل من المطلوب (${qty}).`,
      );
    }
    const next: StockBucketSnapshot = {
      ...snapshot,
      availableQuantity: snapshot.availableQuantity - qty,
      frozenQuantity: snapshot.frozenQuantity + qty,
    };
    return {
      next,
      movement: buildMovement(snapshot, next, {
        storeId: params.storeId,
        movementType: "FREEZE",
        reason: params.reason || "تجميد وحدات للفحص أو التلف",
        operator: params.operator,
      }),
    };
  }

  if (qty > snapshot.frozenQuantity) {
    throw new InsufficientStockError(
      snapshot.productId,
      snapshot.frozenQuantity,
      qty,
      `الرصيد المجمّد (${snapshot.frozenQuantity}) أقل من الكمية المطلوب إرجاعها (${qty}).`,
    );
  }
  const next: StockBucketSnapshot = {
    ...snapshot,
    availableQuantity: snapshot.availableQuantity + qty,
    frozenQuantity: snapshot.frozenQuantity - qty,
  };
  return {
    next,
    movement: buildMovement(snapshot, next, {
      storeId: params.storeId,
      movementType: "UNFREEZE",
      reason: params.reason || "فك تجميد وحدات صالحة للبيع",
      operator: params.operator,
    }),
  };
}

export function computeMovingAverageCost(params: {
  existingUnits: number;
  currentUnitCostDzd: number;
  receivedUnits: number;
  receivedUnitCostDzd: number;
}): number {
  const existing = nonNegInt(params.existingUnits, 0);
  const currentCost = Math.max(0, Number(params.currentUnitCostDzd) || 0);
  const incoming = nonNegInt(params.receivedUnits, 0);
  const incomingCost = Math.max(0, Number(params.receivedUnitCostDzd) || 0);
  if (incoming <= 0) return Math.round(currentCost);
  if (incomingCost <= 0) return Math.round(currentCost);
  if (existing <= 0 || currentCost <= 0) return Math.round(incomingCost);
  const totalCost = existing * currentCost + incoming * incomingCost;
  return Math.round(totalCost / (existing + incoming));
}

export function applySupplierAsnReceive(
  snapshot: StockBucketSnapshot,
  params: {
    currentPurchaseCostDzd: number;
    receiveQty: number;
    unitCostDzd: number;
    asnReference: string;
    operator: string;
    storeId?: string;
  },
): StockTransitionResult & { newPurchaseCostDzd: number } {
  const receiveQty = nonNegInt(params.receiveQty, 0);
  if (receiveQty <= 0) {
    throw new Error("يجب أن تكون الكمية المستلمة من المورد أكبر من صفر.");
  }
  const existingPhysical = snapshot.availableQuantity + snapshot.reservedQuantity;
  const newPurchaseCostDzd = computeMovingAverageCost({
    existingUnits: existingPhysical,
    currentUnitCostDzd: params.currentPurchaseCostDzd,
    receivedUnits: receiveQty,
    receivedUnitCostDzd: params.unitCostDzd,
  });
  const next: StockBucketSnapshot = {
    ...snapshot,
    availableQuantity: snapshot.availableQuantity + receiveQty,
    asnIncomingQuantity: Math.max(0, snapshot.asnIncomingQuantity - receiveQty),
  };
  return {
    next,
    newPurchaseCostDzd,
    movement: buildMovement(snapshot, next, {
      storeId: params.storeId,
      movementType: "ASN_RECEIVE",
      reason: `استلام شحنة مورد (${params.asnReference})`,
      referenceId: params.asnReference,
      unitCostDzd: Math.max(0, Math.round(params.unitCostDzd || 0)),
      operator: params.operator,
    }),
  };
}

export function applyOrderStockTransition(
  snapshot: StockBucketSnapshot,
  params: {
    action: "reserve" | "release" | "ship" | "return";
    quantity: number;
    orderId: string;
    operator: string;
    storeId?: string;
  },
): StockTransitionResult {
  const qty = Math.max(1, nonNegInt(params.quantity, 1));
  if (params.action === "reserve") {
    const reservable = Math.min(snapshot.availableQuantity, qty);
    const next: StockBucketSnapshot = {
      ...snapshot,
      availableQuantity: snapshot.availableQuantity - reservable,
      reservedQuantity: snapshot.reservedQuantity + reservable,
    };
    return {
      next,
      shortfall: qty - reservable,
      movement: buildMovement(snapshot, next, {
        storeId: params.storeId,
        movementType: "ORDER_RESERVE",
        reason: `حجز مخزون للطلبية ${params.orderId}`,
        referenceId: params.orderId,
        operator: params.operator,
      }),
    };
  }

  if (params.action === "release") {
    const releasable = Math.min(snapshot.reservedQuantity, qty);
    const next: StockBucketSnapshot = {
      ...snapshot,
      availableQuantity: snapshot.availableQuantity + releasable,
      reservedQuantity: snapshot.reservedQuantity - releasable,
    };
    return {
      next,
      movement: buildMovement(snapshot, next, {
        storeId: params.storeId,
        movementType: "ORDER_RELEASE",
        reason: `فك حجز مخزون من الطلبية ${params.orderId}`,
        referenceId: params.orderId,
        operator: params.operator,
      }),
    };
  }

  if (params.action === "ship") {
    const fromReserved = Math.min(snapshot.reservedQuantity, qty);
    const remainingNeeded = qty - fromReserved;
    const fromAvailable = Math.min(snapshot.availableQuantity, remainingNeeded);
    const next: StockBucketSnapshot = {
      ...snapshot,
      availableQuantity: snapshot.availableQuantity - fromAvailable,
      reservedQuantity: snapshot.reservedQuantity - fromReserved,
    };
    return {
      next,
      shortfall: qty - (fromReserved + fromAvailable),
      movement: buildMovement(snapshot, next, {
        storeId: params.storeId,
        movementType: "ORDER_SHIP",
        reason: `إخراج شحنة الطلبية ${params.orderId} لشركة التوصيل`,
        referenceId: params.orderId,
        operator: params.operator,
      }),
    };
  }

  const next: StockBucketSnapshot = {
    ...snapshot,
    availableQuantity: snapshot.availableQuantity + qty,
  };
  return {
    next,
    movement: buildMovement(snapshot, next, {
      storeId: params.storeId,
      movementType: "ORDER_RETURN",
      reason: `إرجاع طرد سليم للمخزون (${params.orderId})`,
      referenceId: params.orderId,
      operator: params.operator,
    }),
  };
}

export function computeBundleAvailableStock(
  bundleComponents: BundleComponentSpec[] | undefined,
  productsById: Map<string, Pick<Product, "id" | "sku" | "title" | "stockQuantity">>,
): { effectiveAvailable: number | null; limitingSku: string | null } {
  const list = bundleComponents ?? [];
  if (list.length === 0) return { effectiveAvailable: null, limitingSku: null };
  let minQty = Number.POSITIVE_INFINITY;
  let limitingSku: string | null = null;

  for (const comp of list) {
    const target = productsById.get(comp.componentProductId);
    const perBundle = Math.max(1, nonNegInt(comp.qtyPerBundle, 1));
    const available = target ? nonNegInt(target.stockQuantity, 0) : 0;
    const possible = Math.floor(available / perBundle);
    if (possible < minQty) {
      minQty = possible;
      limitingSku = target?.sku || target?.title || comp.componentSku || comp.componentProductId;
    }
  }
  return {
    effectiveAvailable: Number.isFinite(minQty) ? minQty : 0,
    limitingSku,
  };
}

export function computeSkuVelocityAndReorder(params: {
  availableQuantity: number;
  asnIncomingQuantity: number;
  recentOrdersCount: number;
  lookbackDays?: number;
  leadTimeDays?: number;
  safetyStockDays?: number;
  reorderCadenceDays?: number;
  lowStockThreshold?: number;
}) {
  const lookbackDays = Math.max(1, nonNegInt(params.lookbackDays, 30));
  const leadTimeDays = Math.max(1, nonNegInt(params.leadTimeDays, 7));
  const safetyStockDays = Math.max(1, nonNegInt(params.safetyStockDays, 3));
  const reorderCadenceDays = Math.max(1, nonNegInt(params.reorderCadenceDays, 14));
  const available = nonNegInt(params.availableQuantity, 0);
  const asnIncoming = nonNegInt(params.asnIncomingQuantity, 0);
  const threshold = nonNegInt(params.lowStockThreshold, 5);
  const ordersCount = nonNegInt(params.recentOrdersCount, 0);

  const dailyVelocity = Number((ordersCount / lookbackDays).toFixed(2));
  const daysOfCover = dailyVelocity > 0 ? Number((available / dailyVelocity).toFixed(1)) : available > 0 ? 999 : 0;
  const leadTimeDemand = Math.ceil(dailyVelocity * leadTimeDays);
  const safetyStock = Math.max(threshold, Math.ceil(dailyVelocity * safetyStockDays));
  const reorderPoint = leadTimeDemand + safetyStock;
  const targetCycleStock = Math.ceil(dailyVelocity * (leadTimeDays + reorderCadenceDays)) + safetyStock;
  const recommendedReorderQty = Math.max(0, targetCycleStock - (available + asnIncoming));

  let riskStatus: InventorySummaryItem["riskStatus"] = "healthy";
  if (available <= 0) {
    riskStatus = "out";
  } else if (daysOfCover <= 5 || available <= threshold) {
    riskStatus = "critical";
  } else if (available + asnIncoming <= reorderPoint) {
    riskStatus = "reorder_now";
  }

  return {
    dailyVelocity,
    daysOfCover,
    leadTimeDemand,
    safetyStock,
    reorderPoint,
    recommendedReorderQty,
    riskStatus,
  };
}

export interface BundleMarginScenarioInput {
  items: Array<{
    title: string;
    standalonePriceDzd: number;
    unitCostDzd: number;
    qty: number;
  }>;
  bundlePriceDzd: number;
  extraPackagingCostDzd?: number;
  shippingCostDiffDzd?: number; // extra shipping cost (+) or savings (-) vs standalone
  marketingCostPerOrderDzd?: number;
  expectedAttachRatePct?: number; // 0..100
  cannibalizationPct?: number; // 0..100
}

export interface BundleMarginScenarioResult {
  standaloneTotalDzd: number;
  bundlePriceDzd: number;
  discountPct: number;
  bundleCogsDzd: number;
  bundleGrossMarginDzd: number;
  bundleGrossMarginPct: number;
  bundleNetContributionDzd: number;
  standaloneNetContributionDzd: number;
  marginDeltaPerOrderDzd: number;
  effectiveContributionAfterCannibalizationDzd: number;
  verdict: "go" | "watch" | "avoid";
  verdictAr: string;
}

export function calculateBundleMarginScenario(input: BundleMarginScenarioInput): BundleMarginScenarioResult {
  let standaloneTotal = 0;
  let totalItemCost = 0;
  for (const item of input.items) {
    const qty = Math.max(1, nonNegInt(item.qty, 1));
    standaloneTotal += Math.max(0, Number(item.standalonePriceDzd) || 0) * qty;
    totalItemCost += Math.max(0, Number(item.unitCostDzd) || 0) * qty;
  }

  const bundlePrice = Math.max(0, Math.round(Number(input.bundlePriceDzd) || 0));
  const extraPkg = Math.max(0, Number(input.extraPackagingCostDzd) || 0);
  const shippingDiff = Number(input.shippingCostDiffDzd) || 0;
  const marketing = Math.max(0, Number(input.marketingCostPerOrderDzd) || 0);
  const attachRate = clampPct(input.expectedAttachRatePct ?? 35, 35) / 100;
  const cannibalization = clampPct(input.cannibalizationPct ?? 20, 20) / 100;

  const discountPct =
    standaloneTotal > 0 ? Number((((standaloneTotal - bundlePrice) / standaloneTotal) * 100).toFixed(1)) : 0;
  const bundleCogsDzd = Math.round(totalItemCost + extraPkg);
  const bundleGrossMarginDzd = Math.round(bundlePrice - bundleCogsDzd - shippingDiff);
  const bundleGrossMarginPct = bundlePrice > 0 ? Number(((bundleGrossMarginDzd / bundlePrice) * 100).toFixed(1)) : 0;
  const bundleNetContributionDzd = Math.round(bundleGrossMarginDzd - marketing);

  const standaloneLeadPrice = input.items[0] ? Math.max(0, Number(input.items[0].standalonePriceDzd) || 0) : 0;
  const standaloneLeadCost = input.items[0] ? Math.max(0, Number(input.items[0].unitCostDzd) || 0) : 0;
  const standaloneNetContributionDzd = Math.round(standaloneLeadPrice - standaloneLeadCost - marketing);

  const marginDeltaPerOrderDzd = bundleNetContributionDzd - standaloneNetContributionDzd;
  const effectiveContributionAfterCannibalizationDzd = Math.round(
    standaloneNetContributionDzd * (1 - attachRate) +
      bundleNetContributionDzd * attachRate -
      Math.max(0, -marginDeltaPerOrderDzd) * attachRate * cannibalization,
  );

  let verdict: "go" | "watch" | "avoid" = "go";
  let verdictAr = "عرض مربح وموصى بإطلاقه: يرفع متوسط السلة مع هامش صافي قوي.";
  if (bundleNetContributionDzd <= 0 || bundleGrossMarginPct < 15) {
    verdict = "avoid";
    verdictAr = "تحذير هامش حرج: خصم الباقة أو تكلفة الشحن يلتهم صافي الربح؛ ارفع سعر الباقة.";
  } else if (marginDeltaPerOrderDzd < 0 || bundleGrossMarginPct < 25) {
    verdict = "watch";
    verdictAr = "ربحية متوسطة: يفضّل إطلاقه مع تسويق أو توصيل موفّر لضمان التفوق على البيع الفردي.";
  }

  return {
    standaloneTotalDzd: Math.round(standaloneTotal),
    bundlePriceDzd: bundlePrice,
    discountPct,
    bundleCogsDzd,
    bundleGrossMarginDzd,
    bundleGrossMarginPct,
    bundleNetContributionDzd,
    standaloneNetContributionDzd,
    marginDeltaPerOrderDzd,
    effectiveContributionAfterCannibalizationDzd,
    verdict,
    verdictAr,
  };
}

export interface ReturnRateImpactInput {
  ordersCount: number;
  sellingPriceDzd: number;
  unitCostDzd: number;
  outboundShippingDzd?: number;
  reverseLogisticsDzd?: number;
  packagingCostDzd?: number;
  returnRatePct: number;
  resellableRecoveryPct?: number; // 0..100 of returned stock safely resold
  adSpendPerOrderDzd?: number;
}

export interface ReturnRateImpactResult {
  grossGmvDzd: number;
  retainedRevenueDzd: number;
  zeroReturnProfitDzd: number;
  returnAdjustedProfitDzd: number;
  revenueLossDzd: number;
  reverseLogisticsLossDzd: number;
  spoilageAndPackagingLossDzd: number;
  maxTolerableCacDzd: number;
  breakEvenReturnRatePct: number;
  riskTier: "safe" | "watch" | "danger";
}

export function calculateReturnRateImpact(input: ReturnRateImpactInput): ReturnRateImpactResult {
  const orders = Math.max(1, nonNegInt(input.ordersCount, 1));
  const price = Math.max(0, Number(input.sellingPriceDzd) || 0);
  const cost = Math.max(0, Number(input.unitCostDzd) || 0);
  const outbound = Math.max(0, Number(input.outboundShippingDzd) || 0);
  const reverseFee = Math.max(0, Number(input.reverseLogisticsDzd) || 0);
  const pkg = Math.max(0, Number(input.packagingCostDzd) || 0);
  const adCac = Math.max(0, Number(input.adSpendPerOrderDzd) || 0);
  const rRate = clampPct(input.returnRatePct, 0) / 100;
  const recovery = clampPct(input.resellableRecoveryPct ?? 85, 85) / 100;

  const deliveredUnits = orders * (1 - rRate);
  const returnedUnits = orders * rRate;

  const grossGmvDzd = Math.round(orders * price);
  const retainedRevenueDzd = Math.round(deliveredUnits * price);
  const zeroReturnProfitDzd = Math.round(orders * (price - cost - pkg - adCac));

  const deliveredContribution = deliveredUnits * (price - cost - pkg);
  const reverseLogisticsLossDzd = Math.round(returnedUnits * (outbound + reverseFee));
  const spoilageAndPackagingLossDzd = Math.round(returnedUnits * (pkg + cost * (1 - recovery)));
  const totalAdSpend = orders * adCac;
  const returnAdjustedProfitDzd = Math.round(
    deliveredContribution - reverseLogisticsLossDzd - spoilageAndPackagingLossDzd - totalAdSpend,
  );
  const revenueLossDzd = grossGmvDzd - retainedRevenueDzd;

  const maxTolerableCacDzd = Math.max(
    0,
    Math.round((deliveredContribution - reverseLogisticsLossDzd - spoilageAndPackagingLossDzd) / orders),
  );

  const unitContributionNoReturn = price - cost - pkg - adCac;
  const costPerReturnedUnit = price - cost - pkg + outbound + reverseFee + pkg + cost * (1 - recovery);
  const breakEvenReturnRatePct =
    unitContributionNoReturn <= 0 || costPerReturnedUnit <= 0
      ? 0
      : Number(Math.min(100, (unitContributionNoReturn / costPerReturnedUnit) * 100).toFixed(1));

  let riskTier: ReturnRateImpactResult["riskTier"] = "safe";
  if (returnAdjustedProfitDzd <= 0 || rRate * 100 >= 25) {
    riskTier = "danger";
  } else if (rRate * 100 >= 14 || returnAdjustedProfitDzd < zeroReturnProfitDzd * 0.65) {
    riskTier = "watch";
  }

  return {
    grossGmvDzd,
    retainedRevenueDzd,
    zeroReturnProfitDzd,
    returnAdjustedProfitDzd,
    revenueLossDzd,
    reverseLogisticsLossDzd,
    spoilageAndPackagingLossDzd,
    maxTolerableCacDzd,
    breakEvenReturnRatePct,
    riskTier,
  };
}

export interface CodCheckoutFrictionFinding {
  id: string;
  priority: "P0" | "P1" | "P2";
  titleAr: string;
  detailAr: string;
  estimatedImpactAr: string;
}

export function auditCodCheckoutFriction(params: {
  products: Product[];
  avgReturnRatePct?: number;
  hasStopDeskOption?: boolean;
}): CodCheckoutFrictionFinding[] {
  const findings: CodCheckoutFrictionFinding[] = [];
  const active = params.products.filter((p) => p.status === "active");

  const tooManyFields = active.filter((p) => (p.customFields?.length ?? 0) > 2);
  if (tooManyFields.length > 0) {
    findings.push({
      id: "excess_custom_fields",
      priority: "P0",
      titleAr: "حقول إضافية تطيل استمارة الدفع عند الاستلام",
      detailAr: `يوجد ${tooManyFields.length} منتجات بأكثر من حقلين إضافيين في نموذج COD، ما يرفع الانسحاب على الهاتف.`,
      estimatedImpactAr: "+8% إلى +14% إتمام للطلب",
    });
  }

  const paidShippingHighMargin = active.filter(
    (p) => (!p.shippingPolicy || p.shippingPolicy.mode === "standard") && p.sellingPrice - p.purchaseCost >= 2500,
  );
  if (paidShippingHighMargin.length > 0) {
    findings.push({
      id: "unlock_free_shipping",
      priority: "P1",
      titleAr: "منتجات بهامش مرتفع بدون توصيل مجاني أو عتبة شحن",
      detailAr: `${paidShippingHighMargin.length} منتج(ات) تملك هامشاً كافياً لتفعيل التوصيل المجاني أو من المكتب لتقليل تردد المشتري.`,
      estimatedImpactAr: "+11% تحويل لصفحة الهبوط",
    });
  }

  if (params.hasStopDeskOption === false) {
    findings.push({
      id: "missing_stop_desk",
      priority: "P1",
      titleAr: "خيار التوصيل للمكتب (Stop-Desk) غير مفعل",
      detailAr:
        "يفضل المتسوقون الجزائريون الاستلام من المكتب لتوفير 200-400 د.ج وخفض نسبة الإرجاع في المناطق الداخلية.",
      estimatedImpactAr: "-4% إلى -7% نسبة الروتور",
    });
  }

  if ((params.avgReturnRatePct ?? 0) >= 18) {
    findings.push({
      id: "high_rto_warning",
      priority: "P0",
      titleAr: "معدل روتور مرتفع يستدعي تأكيداً هاتفياً مزدوجاً أو إثبات جدية",
      detailAr: `معدل الإرجاع الحالي (${params.avgReturnRatePct}%) يضغط على صافي الربح في الولايات البعيدة.`,
      estimatedImpactAr: "حماية حتى 35% من ميزانية الإعلانات",
    });
  }

  if (findings.length === 0) {
    findings.push({
      id: "healthy_cod_funnel",
      priority: "P2",
      titleAr: "مسار الطلب عند الاستلام سليم ومتوازن",
      detailAr: "عدد الحقول المختصر وخيارات الشحن متوافقة مع سلوك الشراء السريع في السوق الجزائري.",
      estimatedImpactAr: "جاهز للتوسع الإعلاني",
    });
  }

  return findings;
}

export function computeInventoryValuationKpis(items: InventorySummaryItem[]): InventoryValuationKpis {
  let totalOnHandUnits = 0;
  let totalAvailableUnits = 0;
  let totalReservedUnits = 0;
  let totalFrozenUnits = 0;
  let totalAsnIncomingUnits = 0;
  let totalCapitalCostDzd = 0;
  let totalRetailValueDzd = 0;
  let totalPotentialProfitDzd = 0;
  let criticalCoverSkusCount = 0;
  let reorderNowSkusCount = 0;

  for (const item of items) {
    totalOnHandUnits += item.onHandQuantity;
    totalAvailableUnits += item.availableQuantity;
    totalReservedUnits += item.reservedQuantity;
    totalFrozenUnits += item.frozenQuantity;
    totalAsnIncomingUnits += item.asnIncomingQuantity;
    totalCapitalCostDzd += item.inventoryCapitalDzd;
    totalRetailValueDzd += item.retailValueDzd;
    totalPotentialProfitDzd += item.potentialProfitDzd;
    if (item.riskStatus === "critical" || item.riskStatus === "out") {
      criticalCoverSkusCount += 1;
    }
    if (item.riskStatus === "reorder_now" || item.riskStatus === "critical" || item.riskStatus === "out") {
      reorderNowSkusCount += 1;
    }
  }

  return {
    totalSkus: items.length,
    totalOnHandUnits,
    totalAvailableUnits,
    totalReservedUnits,
    totalFrozenUnits,
    totalAsnIncomingUnits,
    totalCapitalCostDzd,
    totalRetailValueDzd,
    totalPotentialProfitDzd,
    criticalCoverSkusCount,
    reorderNowSkusCount,
  };
}
