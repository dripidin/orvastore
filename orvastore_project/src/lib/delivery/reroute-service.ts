import { STOREFRONT_PACKS } from "@/data/storefront-packs";
import { adminListProducts } from "@/lib/catalog/server";
import { getCourierProviderManager, loadCourierConfig } from "@/lib/couriers";
import { applyOrEquals, getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import { isSwitchableAtCourier } from "@/lib/delivery/courier-status-mapper";
import {
  calculateWeightSurcharge,
  DEFAULT_WEIGHT_PRICING,
  normalizeWeightPricing,
} from "@/lib/delivery/weight-surcharge";
import { normalizeOrderItemsPayload, recalculateOrderTotalsWithItems } from "@/lib/order-items";
import { type FallbackOrderRecord, fallbackOrdersStore, saveFallbackOrder } from "@/lib/orders-store";
import { calculateDeliveryTariff, normalizeAlgerianPhone, setLiveTariffs } from "@/lib/types/checkout";
import {
  generateCompactCourierSwitchMaj,
  generateCourierInstructionNote,
  isTerminalStatus,
  type OrderReRoutingPayload,
  type OrderReRoutingResult,
  orderReRoutingSchema,
} from "@/lib/types/re-routing";

import crypto from "node:crypto";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function orderIdPairs(...ids: (string | null | undefined)[]): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const seen = new Set<string>();
  const addPair = (col: string, val: string) => {
    const key = `${col}:${val}`;
    if (!seen.has(key)) {
      seen.add(key);
      pairs.push([col, val]);
    }
  };
  for (const raw of ids) {
    const clean = String(raw ?? "").trim();
    if (!clean) continue;
    if (UUID_PATTERN.test(clean)) addPair("id", clean);
    addPair("order_id", clean);
    addPair("order_number", clean);
  }
  return pairs;
}

function isDevMysqlConnectionFailure(err: unknown): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const errObj = typeof err === "object" && err !== null ? (err as { code?: string; message?: string }) : null;
  const code = String(errObj?.code ?? "");
  const msg = String(errObj?.message ?? err ?? "");
  return (
    code === "ER_ACCESS_DENIED_ERROR" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    code === "PROTOCOL_CONNECTION_LOST" ||
    msg.includes("Access denied for user") ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ETIMEDOUT")
  );
}

export async function resolveStaffAuthoritativeItems(
  items: NonNullable<OrderReRoutingPayload["items"]>,
  sourceOrder: { productName?: string; productPrice: number },
): Promise<NonNullable<OrderReRoutingPayload["items"]>> {
  const catalogProducts = await adminListProducts().catch(() => []);
  const packs = Object.values(STOREFRONT_PACKS);

  return items.map((item) => {
    const pidLower = (item.productId ?? "").trim().toLowerCase();
    const nameLower = item.productName.trim().toLowerCase();

    const matchedCatalog = catalogProducts.find((p) => {
      if (p.status === "archived" || !(p.sellingPrice > 0)) return false;
      if (
        pidLower &&
        (p.id.toLowerCase() === pidLower ||
          (p.slug ?? "").toLowerCase() === pidLower ||
          p.sku.toLowerCase() === pidLower)
      ) {
        return true;
      }
      return p.title.trim().toLowerCase() === nameLower;
    });
    if (matchedCatalog) {
      return {
        productId: matchedCatalog.id,
        productName: matchedCatalog.title,
        quantity: item.quantity,
        unitPrice: matchedCatalog.sellingPrice,
      };
    }

    const matchedPack = packs.find((pack) => {
      if (pidLower && (pack.id.toLowerCase() === pidLower || pack.slug.toLowerCase() === pidLower)) {
        return true;
      }
      return pack.nameAr.trim().toLowerCase() === nameLower || pack.nameFr.trim().toLowerCase() === nameLower;
    });
    if (matchedPack) {
      return {
        productId: matchedPack.id,
        productName: matchedPack.nameAr,
        quantity: item.quantity,
        unitPrice: matchedPack.priceDzd,
      };
    }

    if (
      items.length === 1 &&
      !pidLower &&
      item.quantity === 1 &&
      sourceOrder.productPrice > 0 &&
      nameLower === (sourceOrder.productName || "").trim().toLowerCase()
    ) {
      return {
        productId: null,
        productName: item.productName,
        quantity: 1,
        unitPrice: sourceOrder.productPrice,
      };
    }

    throw new Error(`المنتج "${item.productName}" غير مسجل في الكتالوج ولا يمكن تسعيره يدوياً.`);
  });
}

export async function executeRerouteOrder(
  payload: OrderReRoutingPayload,
  options?: { callerRole?: "admin" | "staff" },
): Promise<OrderReRoutingResult> {
  const callerRole = options?.callerRole ?? "admin";
  const resolvedStoreId = (process.env.STORE_ID || "orva").trim() || "orva";

  // 1. Validate payload with Zod
  const parseResult = orderReRoutingSchema.safeParse(payload);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues[0]?.message ?? "Invalid re-routing payload";
    throw new Error(errorMsg);
  }

  const validated = parseResult.data;

  if (callerRole === "staff" && validated.targetOrderId?.trim()) {
    throw new Error("تحويل الطلبيات لربطها بطلبية موجودة متاح للإدارة فقط.");
  }

  // 2. Locate source order (Fallback in-memory store or MySQL DB)
  let sourceOrder: {
    id: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    wilayaName: string;
    communeName: string;
    deliveryType: "DOMICILE" | "STOP_DESK";
    productPrice: number;
    shippingFee: number;
    totalPayable: number;
    status: string;
    packId?: string;
    productName?: string;
    trackingCode?: string | null;
    courierId?: string | null;
    courierStatus?: string | null;
    isSpam?: boolean;
    archived?: boolean;
    existingRemarks?: unknown[];
    existingCourierRemarks?: unknown[];
    existingMetadata?: Record<string, unknown>;
  } | null = null;

  const fallbackOrder = fallbackOrdersStore.find(
    (o) => o.id === validated.orderId || o.orderNumber === validated.orderId,
  );

  if (fallbackOrder) {
    const fbAny = fallbackOrder as any;
    sourceOrder = {
      id: fallbackOrder.id,
      orderNumber: fallbackOrder.orderNumber,
      customerName: fallbackOrder.customerName,
      customerPhone: fallbackOrder.customerPhone,
      wilayaName: fallbackOrder.wilayaName,
      communeName: fallbackOrder.communeName,
      deliveryType: fallbackOrder.deliveryType,
      productPrice: fallbackOrder.productPrice,
      shippingFee: fallbackOrder.shippingFee,
      totalPayable: fallbackOrder.totalPayable,
      status: fallbackOrder.status,
      packId: fallbackOrder.packId,
      productName: fallbackOrder.productName,
      trackingCode: fbAny.redex_tracking_code || fbAny.tracking_code || fallbackOrder.redexTrackingId || null,
      courierId: fbAny.courier_id || fbAny.courier || "redex",
      courierStatus: fbAny.courier_status || fbAny.carrier_status || null,
      isSpam: Boolean(
        fbAny.isSpam || fbAny.is_spam || fbAny.riskDecision === "QUARANTINE" || fbAny.riskDecision === "BLOCK",
      ),
      archived: Boolean(fbAny.conversionArchived || fbAny.metadata?.conversionArchived),
      existingRemarks: Array.isArray(fbAny.remarks) ? fbAny.remarks : [],
      existingCourierRemarks: Array.isArray(fbAny.courier_remarks) ? fbAny.courier_remarks : [],
      existingMetadata: fbAny.metadata && typeof fbAny.metadata === "object" ? fbAny.metadata : {},
    };
  }

  if (!sourceOrder && isDatabaseConfigured()) {
    try {
      const supabase = getDatabaseClient() as any;
      const { data, error } = await applyOrEquals(
        supabase.from("orders").select("*"),
        orderIdPairs(validated.orderId),
      ).maybeSingle();

      if (!error && data) {
        const parseAmount = (val: unknown): number => {
          if (typeof val === "number" && Number.isFinite(val)) return val;
          if (typeof val === "string") {
            const m = val.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
            return m ? Number(m[1]) : 0;
          }
          return 0;
        };
        const resolvedSubtotal =
          parseAmount(data.subtotal) ||
          parseAmount(data.product_total) ||
          parseAmount(data.unit_price) * Math.max(Number(data.quantity || 1), 1) ||
          parseAmount(data.price_num) ||
          4950;
        const resolvedShippingFee = parseAmount(data.delivery_fee) || parseAmount(data.shipping_fee) || 500;
        const resolvedTotalPayable =
          parseAmount(data.total_payable) ||
          parseAmount(data.total) ||
          parseAmount(data.grand_total) ||
          parseAmount(data.total_price) ||
          parseAmount(data.price_num) ||
          resolvedSubtotal + resolvedShippingFee;
        const meta = data.metadata && typeof data.metadata === "object" ? data.metadata : {};

        sourceOrder = {
          id: data.id,
          orderNumber: data.order_id || data.order_number || data.id,
          customerName: data.customer_name || data.full_name || "Client",
          customerPhone: data.customer_phone || data.phone || "",
          wilayaName: data.wilaya_name || data.wilaya || "",
          communeName: data.commune_name || data.commune || "",
          deliveryType: (data.delivery_method || data.delivery_type || "DOMICILE") as any,
          productPrice: resolvedSubtotal,
          shippingFee: resolvedShippingFee,
          totalPayable: resolvedTotalPayable,
          status: data.status || "PENDING",
          packId: data.pack_id || meta.packId || "PACK1",
          productName: data.product_title || data.product_name || meta.productName || "ORVA Pack",
          trackingCode: data.redex_tracking_code || data.tracking_code || data.redex_tracking_id || null,
          courierId: data.courier_id || data.courier_provider || data.courier || "redex",
          courierStatus: data.courier_status || data.carrier_status || null,
          isSpam: Boolean(data.is_spam || data.risk_decision === "QUARANTINE" || data.risk_decision === "BLOCK"),
          archived: Boolean(meta.conversionArchived),
          existingRemarks: Array.isArray(data.remarks) ? data.remarks : [],
          existingCourierRemarks: Array.isArray(data.courier_remarks) ? data.courier_remarks : [],
          existingMetadata: meta,
        };
      }
    } catch (err) {
      console.warn("[Reroute] Database lookup warning:", err);
    }
  }

  if (!sourceOrder) {
    if (callerRole === "staff") {
      throw new Error("الطلبية غير موجودة في المتجر.");
    }
    sourceOrder = {
      id: validated.orderId,
      orderNumber: validated.orderId.startsWith("ORV-")
        ? validated.orderId
        : `ORV-SRC-${validated.orderId.slice(0, 8)}`,
      customerName: "Client Antérieur",
      customerPhone: "0550000000",
      wilayaName: "Biskra",
      communeName: "Biskra",
      deliveryType: "DOMICILE",
      productPrice: 4950,
      shippingFee: 450,
      totalPayable: 5400,
      status: "CANCELLED",
      packId: "PACK1",
      productName: "Pack ORVA",
      trackingCode: null,
      courierId: "redex",
      courierStatus: null,
      existingRemarks: [],
      existingCourierRemarks: [],
    };
  }

  // 3. Staff scope & terminal status verification
  const normalizedStatus = (sourceOrder.status || "").toUpperCase();
  if (callerRole === "staff") {
    if (
      sourceOrder.isSpam ||
      sourceOrder.archived ||
      (normalizedStatus !== "PENDING" && normalizedStatus !== "CONFIRMED") ||
      (sourceOrder.trackingCode || "").trim() ||
      validated.shippedOverrideConfirmed
    ) {
      throw new Error("لا يمكن للمؤكد تحويل طلبية مشحونة أو منتهية أو مؤرشفة.");
    }
  }

  const courierSuspendedOrAbandoned = sourceOrder.courierStatus
    ? isSwitchableAtCourier(sourceOrder.courierStatus)
    : false;
  if (isTerminalStatus(normalizedStatus)) {
    throw new Error(
      `Cannot re-route order ${sourceOrder.orderNumber}: terminal status ${sourceOrder.status} prohibits modification.`,
    );
  }
  if (
    sourceOrder.courierStatus &&
    !courierSuspendedOrAbandoned &&
    ["RETURN_ASKED", "RETOUR_RECU"].includes(sourceOrder.courierStatus.toUpperCase())
  ) {
    throw new Error(
      `لا يمكن تحويل الطرد (${sourceOrder.trackingCode || sourceOrder.orderNumber}) لأنه قيد الإرجاع أو مسترجع لدى شركة التوصيل.`,
    );
  }

  // 4. Shipped override check
  if (
    (normalizedStatus === "SHIPPED" || normalizedStatus === "READY_TO_SHIP" || Boolean(sourceOrder.trackingCode)) &&
    !validated.shippedOverrideConfirmed
  ) {
    throw new Error("Confirmation requise pour les commandes déjà expédiées (shippedOverrideConfirmed).");
  }

  // 5. Dynamic Tariff, Authoritative Pricing & Total Calculation
  try {
    const { getDeliveryFees } = await import("@/lib/delivery-fees");
    const live = await getDeliveryFees(false);
    if (live.success) setLiveTariffs(live.fees);
  } catch {
    // fall back to the static tariff matrix
  }
  let weightPricing = DEFAULT_WEIGHT_PRICING;
  try {
    const courierForWeight = await loadCourierConfig(validated.courierId || sourceOrder.courierId || "redex");
    weightPricing = normalizeWeightPricing(courierForWeight?.config?.weightPricing ?? DEFAULT_WEIGHT_PRICING);
  } catch {
    weightPricing = DEFAULT_WEIGHT_PRICING;
  }

  const resolvedItems = validated.items?.length
    ? callerRole === "staff"
      ? await resolveStaffAuthoritativeItems(validated.items, sourceOrder)
      : validated.items
    : null;
  const itemSummary = resolvedItems ? normalizeOrderItemsPayload(resolvedItems) : null;
  const totalQuantity = itemSummary?.totalQuantity ?? validated.totalQuantity ?? 1;
  const weightResult = calculateWeightSurcharge({
    weightKg: validated.weightKg ?? null,
    deliveryType: validated.newDeliveryType,
    pricing: weightPricing,
    totalQuantity,
  });
  if (weightResult.requiresWeight && (validated.weightKg == null || !validated.weightConfirmed)) {
    throw new Error("يلزم إدخال الوزن وتأكيد التسعيرة عندما تتجاوز كمية المنتجات 2.");
  }

  const baseShippingFee = calculateDeliveryTariff(validated.newWilayaCode, validated.newDeliveryType);
  const newShippingFee = baseShippingFee + weightResult.surchargeDzd;
  const productSubtotal = itemSummary?.subtotalDzd ?? sourceOrder.productPrice;
  const rawDiscount = validated.discountDzd ?? 0;

  if (callerRole === "staff") {
    const maxStaffDiscount = Math.floor(productSubtotal * 0.3);
    if (rawDiscount < 0 || rawDiscount > maxStaffDiscount) {
      throw new Error("تجاوز الخصم الحد المسموح به لمؤكد الطلبيات (30% كحد أقصى).");
    }
  }

  const priced = recalculateOrderTotalsWithItems({
    subtotalDzd: productSubtotal,
    shippingFeeDzd: newShippingFee,
    discountDzd: rawDiscount,
  });
  const updatedTotal = priced.finalTotalDzd;
  const uniqueSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  const sequence = crypto.randomInt(100, 1000000);
  const timestampUtc = new Date().toISOString();
  const newOrderId = `REROUTE-${sourceOrder.orderNumber}-${uniqueSuffix}`;

  // 6. Generate Pre-formatted Courier Instruction Note
  const formattedCourierNote = generateCourierInstructionNote({
    originalOrderNumber: sourceOrder.orderNumber,
    originalCustomerName: sourceOrder.customerName,
    originalWilaya: sourceOrder.wilayaName,
    newCustomerName: validated.newCustomerName,
    newCustomerPhone: validated.newCustomerPhone,
    newWilayaCode: validated.newWilayaCode,
    newWilayaName: validated.newWilayaName,
    newCommuneName: validated.newCommuneName,
    newDeliveryType: validated.newDeliveryType,
    newAddress: validated.newDeliveryAddress,
    newDeliveryAddress: validated.newDeliveryAddress,
    updatedCodAmount: updatedTotal,
    operator: validated.operator,
    reason: validated.reason,
  });

  const compactCourierMaj = generateCompactCourierSwitchMaj({
    originalOrderNumber: sourceOrder.orderNumber,
    newCustomerName: validated.newCustomerName,
    newCustomerPhone: validated.newCustomerPhone,
    newWilayaCode: validated.newWilayaCode,
    newCommuneName: validated.newCommuneName,
    newDeliveryType: validated.newDeliveryType,
    updatedCodAmount: updatedTotal,
  });

  // 6b. Automatically push <=240 char Switch MAJ remark to carrier API when parcel has tracking code
  let majPushedToCourier = false;
  let majTrackingCode: string | undefined;
  let majError: string | undefined;
  const sourceTracking = (sourceOrder.trackingCode || "").trim();
  const resolvedCourierId =
    String(sourceOrder.courierId || "redex")
      .trim()
      .toLowerCase() || "redex";
  if (sourceTracking && !sourceTracking.startsWith("MOCK-")) {
    majTrackingCode = sourceTracking;
    try {
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(resolvedCourierId);
      if (provider.addRemark) {
        const majRes = await provider.addRemark(sourceTracking, compactCourierMaj, credentials);
        majPushedToCourier = majRes.success;
        if (!majRes.success) {
          majError = majRes.error ?? "تعذر إرسال التحديث التلقائي لشركة التوصيل";
        }
      }
    } catch (majEx: any) {
      majError = majEx?.message || "تعذر الاتصال بشركة التوصيل لإرسال تعليق التحويل";
    }
  }

  // 7. Update source order history & remarks
  const sellerMajItem = {
    remarque: compactCourierMaj,
    createdAt: timestampUtc,
    authorRole: "seller",
    station: resolvedCourierId,
  };
  const conversionLog = {
    event: "ORDER_CONVERSION",
    switch_status: "switched",
    conversion_sequence: sequence,
    timestamp_utc: timestampUtc,
    operator: validated.operator,
    reason: validated.reason,
    childOrderId: validated.targetOrderId?.trim() || newOrderId,
    redex_tracking_code: sourceTracking || null,
    maj_pushed: majPushedToCourier,
    compact_maj: compactCourierMaj,
    override_applied: validated.shippedOverrideConfirmed,
    diff: {
      customer: { from: sourceOrder.customerName, to: validated.newCustomerName },
      phone: { from: sourceOrder.customerPhone, to: validated.newCustomerPhone },
      wilaya: { from: sourceOrder.wilayaName, to: validated.newWilayaName },
      commune: { from: sourceOrder.communeName, to: validated.newCommuneName },
      shippingFee: { from: sourceOrder.shippingFee, to: newShippingFee },
      total: { from: sourceOrder.totalPayable, to: updatedTotal },
    },
  };

  const targetId = validated.targetOrderId?.trim() || "";
  const sourceTrackingClean = (sourceOrder.trackingCode || "").trim();
  let liveOrderId = newOrderId;
  let targetFallbackOrder: FallbackOrderRecord | undefined;
  let resolvedDbTarget: {
    id: string;
    orderNumber: string;
    status: string;
    trackingCode: string;
    existingRemarks: unknown[];
    existingMetadata: Record<string, unknown>;
  } | null = null;

  if (targetId) {
    if (targetId === sourceOrder.id || targetId === sourceOrder.orderNumber) {
      throw new Error("لا يمكن اختيار الطلبية الأصلية كطلبية جديدة.");
    }
    targetFallbackOrder = fallbackOrdersStore.find((o) => o.id === targetId || o.orderNumber === targetId);
    if (!targetFallbackOrder && isDatabaseConfigured()) {
      try {
        const supabase = getDatabaseClient() as any;
        const { data: targetRow, error: targetErr } = await applyOrEquals(
          supabase.from("orders").select("*"),
          orderIdPairs(targetId),
        ).maybeSingle();
        if (!targetErr && targetRow) {
          resolvedDbTarget = {
            id: String(targetRow.id || targetId),
            orderNumber: String(targetRow.order_id || targetRow.order_number || targetRow.id || targetId),
            status: String(targetRow.status || "PENDING"),
            trackingCode: String(
              targetRow.redex_tracking_code || targetRow.tracking_code || targetRow.redex_tracking_id || "",
            ).trim(),
            existingRemarks: Array.isArray(targetRow.remarks) ? targetRow.remarks : [],
            existingMetadata: targetRow.metadata && typeof targetRow.metadata === "object" ? targetRow.metadata : {},
          };
        }
      } catch (targetLookupErr) {
        console.warn("[Reroute] Target order DB lookup warning:", targetLookupErr);
      }
    }

    if (!targetFallbackOrder && !resolvedDbTarget) {
      throw new Error("الطلبية المختارة غير موجودة في المتجر.");
    }

    const targetTracking = targetFallbackOrder
      ? String(
          (targetFallbackOrder as any).redex_tracking_code ||
            (targetFallbackOrder as any).tracking_code ||
            targetFallbackOrder.redexTrackingId ||
            "",
        ).trim()
      : resolvedDbTarget?.trackingCode;
    const targetStatus = (targetFallbackOrder ? targetFallbackOrder.status : resolvedDbTarget?.status) ?? "";

    if (
      resolvedDbTarget &&
      (resolvedDbTarget.id === sourceOrder.id || resolvedDbTarget.orderNumber === sourceOrder.orderNumber)
    ) {
      throw new Error("لا يمكن اختيار الطلبية الأصلية كطلبية جديدة.");
    }
    if (targetTracking && sourceTrackingClean && targetTracking !== sourceTrackingClean) {
      throw new Error("الطلبية المختارة لها رقم تتبع مختلف.");
    }
    if (isTerminalStatus(targetStatus)) {
      throw new Error("لا يمكن تحويل الشحنة إلى طلبية مسلّمة.");
    }

    if (targetFallbackOrder) {
      liveOrderId = targetFallbackOrder.orderNumber;
    } else if (resolvedDbTarget) {
      liveOrderId = resolvedDbTarget.orderNumber;
    }
  }

  // 8. Database Persistence (fail explicitly on primary mutation errors)
  if (isDatabaseConfigured()) {
    try {
      const supabase = getDatabaseClient() as any;

      const { error: srcUpdateErr } = await applyOrEquals(
        supabase.from("orders").update({
          remarks: [...(sourceOrder.existingRemarks ?? []), conversionLog],
          metadata: {
            ...(sourceOrder.existingMetadata ?? {}),
            reroutedTo: liveOrderId,
            reroutedAt: timestampUtc,
            lastConversion: conversionLog,
            conversionArchived: Boolean(targetId),
            storeId: resolvedStoreId,
          },
        }),
        orderIdPairs(sourceOrder.id, sourceOrder.orderNumber),
      );
      if (srcUpdateErr) {
        throw new Error(`فشل تحديث الطلبية الأصلية في قاعدة البيانات: ${srcUpdateErr.message}`);
      }

      if (majTrackingCode) {
        try {
          await applyOrEquals(
            supabase.from("orders").update({
              courier_remarks: [...(sourceOrder.existingCourierRemarks ?? []), sellerMajItem],
            }),
            orderIdPairs(sourceOrder.id, sourceOrder.orderNumber),
          );
        } catch {
          // Ignore when courier_remarks column is absent
        }
        try {
          await supabase.from("order_timeline_events").insert({
            order_id: sourceOrder.orderNumber,
            event_type: "ORDER_SWITCH_MAJ",
            title: majPushedToCourier ? "إرسال تحويل (MAJ) تلقائياً للناقل" : "تحضير تعليق تحويل الطلبية (MAJ)",
            description: compactCourierMaj,
            actor: validated.operator,
            metadata: { majTrackingCode, majPushedToCourier, majError, childOrderId: newOrderId },
          });
        } catch {
          // Ignore timeline errors
        }
      }

      if (targetId) {
        const mergedTargetRemarks = resolvedDbTarget
          ? [...resolvedDbTarget.existingRemarks, conversionLog]
          : [conversionLog];
        const { error: targetUpdateErr } = await applyOrEquals(
          supabase.from("orders").update({
            customer_name: validated.newCustomerName,
            customer_phone: normalizeAlgerianPhone(validated.newCustomerPhone),
            wilaya_code: validated.newWilayaCode,
            wilaya_name: validated.newWilayaName,
            commune_name: validated.newCommuneName,
            delivery_wilaya: validated.newWilayaName,
            delivery_commune: validated.newCommuneName,
            delivery_method: validated.newDeliveryType,
            delivery_type: validated.newDeliveryType,
            delivery_address: validated.newDeliveryAddress || "",
            subtotal: productSubtotal,
            delivery_fee: newShippingFee,
            total: updatedTotal,
            remarks: mergedTargetRemarks,
            ...(sourceTracking ? { redex_tracking_code: sourceTracking, tracking_code: sourceTracking } : {}),
            metadata: {
              ...(resolvedDbTarget?.existingMetadata ?? {}),
              orderItems: itemSummary?.items ?? null,
              orderDiscount: priced.discountDzd,
              inheritedTrackingFrom: sourceOrder.orderNumber,
              weightKg: validated.weightKg ?? null,
              storeId: resolvedStoreId,
            },
          }),
          orderIdPairs(resolvedDbTarget?.id || targetId, resolvedDbTarget?.orderNumber || targetId),
        );
        if (targetUpdateErr) {
          throw new Error(`فشل تحديث الطلبية المستهدفة في قاعدة البيانات: ${targetUpdateErr.message}`);
        }

        if (sourceTracking) {
          const { error: clearErr } = await applyOrEquals(
            supabase.from("orders").update({ redex_tracking_code: null, tracking_code: null }),
            orderIdPairs(sourceOrder.id, sourceOrder.orderNumber),
          );
          if (clearErr) {
            throw new Error(`فشل نقل رقم التتبع من الطلبية الأصلية: ${clearErr.message}`);
          }

          try {
            const { error: delivErr } = await supabase
              .from("deliveries")
              .update({ order_id: resolvedDbTarget?.orderNumber || targetId })
              .eq("tracking_number", sourceTracking);
            if (delivErr) {
              console.warn("[Reroute] deliveries update warning:", delivErr.message);
            }
          } catch (delivEx) {
            console.warn("[Reroute] deliveries update skipped:", delivEx);
          }
        }
      } else {
        const { error: insertErr } = await supabase.from("orders").insert({
          order_id: newOrderId,
          order_number: newOrderId,
          customer_name: validated.newCustomerName,
          customer_phone: normalizeAlgerianPhone(validated.newCustomerPhone),
          customer_phone2: validated.newCustomerPhone2 ? normalizeAlgerianPhone(validated.newCustomerPhone2) : null,
          wilaya_code: validated.newWilayaCode,
          wilaya_name: validated.newWilayaName,
          commune_name: validated.newCommuneName,
          delivery_wilaya: validated.newWilayaName,
          delivery_commune: validated.newCommuneName,
          delivery_method: validated.newDeliveryType,
          delivery_type: validated.newDeliveryType,
          delivery_address:
            validated.newDeliveryAddress || (validated.newDeliveryType === "STOP_DESK" ? "Bureau Stop-Desk" : ""),
          origin_hub: "BISKRA_07",
          subtotal: productSubtotal,
          delivery_fee: newShippingFee,
          total: updatedTotal,
          currency: "DZD",
          payment_method: "COD",
          payment_status: "UNPAID",
          status: "PENDING",
          courier_provider: "REDEX",
          risk_score: 0,
          risk_level: "LOW",
          risk_decision: "ACCEPT",
          metadata: {
            sourceOrderId: sourceOrder.id,
            sourceOrderNumber: sourceOrder.orderNumber,
            packId: sourceOrder.packId || "PACK1",
            source: "order_reroute_action",
            conversionLog,
          },
        });
        if (insertErr) {
          throw new Error(`فشل إنشاء الطلبية المحوّلة في قاعدة البيانات: ${insertErr.message}`);
        }
      }
    } catch (dbErr) {
      if (!isDevMysqlConnectionFailure(dbErr)) {
        throw dbErr;
      }
      console.warn("[Reroute] Local dev DB unreachable; using fallback store:", dbErr);
    }
  }

  // 9. Update fallback store only after DB persistence succeeds (or dev DB is unreachable)
  if (fallbackOrder) {
    const src = fallbackOrder as any;
    src.remarks = src.remarks || [];
    src.remarks.push(conversionLog);
    src.courier_remarks = [...(sourceOrder.existingCourierRemarks ?? []), sellerMajItem];
    src.isSwitched = true;
    src.conversionCount = (src.conversionCount || 0) + 1;
    if (targetId) {
      src.conversionArchived = true;
      src.metadata = {
        ...(src.metadata && typeof src.metadata === "object" ? src.metadata : {}),
        conversionArchived: true,
        transferredTracking: sourceTrackingClean || null,
        transferredTo: liveOrderId,
        storeId: resolvedStoreId,
      };
      src.redex_tracking_code = null;
      src.redexTrackingId = null;
      src.tracking_code = null;
    }
    saveFallbackOrder(fallbackOrder);
  }

  if (targetId && targetFallbackOrder) {
    const targetAny = targetFallbackOrder as any;
    targetFallbackOrder.customerName = validated.newCustomerName;
    targetFallbackOrder.customerPhone = normalizeAlgerianPhone(validated.newCustomerPhone);
    targetFallbackOrder.customerPhone2 = validated.newCustomerPhone2
      ? normalizeAlgerianPhone(validated.newCustomerPhone2)
      : null;
    targetFallbackOrder.wilayaCode = validated.newWilayaCode;
    targetFallbackOrder.wilayaName = validated.newWilayaName;
    targetFallbackOrder.communeName = validated.newCommuneName;
    targetFallbackOrder.deliveryType = validated.newDeliveryType;
    targetFallbackOrder.deliveryAddress = validated.newDeliveryAddress || "";
    targetFallbackOrder.productName = itemSummary?.productName ?? targetFallbackOrder.productName;
    targetFallbackOrder.productPrice = productSubtotal;
    targetFallbackOrder.shippingFee = newShippingFee;
    targetFallbackOrder.totalPayable = updatedTotal;
    if (sourceTrackingClean) {
      targetAny.redex_tracking_code = sourceTrackingClean;
      targetAny.redexTrackingId = sourceTrackingClean;
      targetAny.in_redex = true;
    }
    targetAny.metadata = {
      ...(targetAny.metadata && typeof targetAny.metadata === "object" ? targetAny.metadata : {}),
      orderItems: itemSummary?.items,
      orderDiscount: priced.discountDzd,
      inheritedTrackingFrom: sourceOrder.orderNumber,
      weightKg: validated.weightKg ?? null,
      storeId: resolvedStoreId,
    };
    targetAny.remarks = [...(Array.isArray(targetAny.remarks) ? targetAny.remarks : []), conversionLog];
    targetAny.isSwitched = true;
    saveFallbackOrder(targetFallbackOrder);
  }

  if (!targetId) {
    const newChildOrder: FallbackOrderRecord = {
      id: `fallback-${crypto.randomUUID()}`,
      orderNumber: newOrderId,
      customerName: validated.newCustomerName,
      customerPhone: normalizeAlgerianPhone(validated.newCustomerPhone),
      customerPhone2: validated.newCustomerPhone2 ? normalizeAlgerianPhone(validated.newCustomerPhone2) : null,
      wilayaCode: validated.newWilayaCode,
      wilayaName: validated.newWilayaName,
      communeName: validated.newCommuneName,
      deliveryType: validated.newDeliveryType,
      deliveryAddress: validated.newDeliveryAddress || "",
      packId: sourceOrder.packId || "PACK1",
      productName: itemSummary?.productName ?? sourceOrder.productName ?? "Pack ORVA",
      productPrice: productSubtotal,
      shippingFee: newShippingFee,
      totalPayable: updatedTotal,
      status: "PENDING",
      originHub: "BISKRA_07",
      createdAt: timestampUtc,
    };
    (newChildOrder as any).remarks = [conversionLog];
    (newChildOrder as any).isSwitched = true;
    (newChildOrder as any).sourceOrderId = sourceOrder.id;
    (newChildOrder as any).metadata = {
      sourceOrderId: sourceOrder.id,
      sourceOrderNumber: sourceOrder.orderNumber,
      packId: sourceOrder.packId || "PACK1",
      source: "order_reroute_action",
    };
    fallbackOrdersStore.push(newChildOrder);
  }

  return {
    success: true,
    orderId: liveOrderId,
    sequence,
    formattedCourierNote,
    compactCourierMaj,
    majPushedToCourier,
    majTrackingCode,
    majError,
    updatedShippingFee: newShippingFee,
    updatedTotal,
    timestampUtc,
  };
}
