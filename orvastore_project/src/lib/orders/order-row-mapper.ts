import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { formatDzd, type OrvaOrder } from "@/lib/orva-api";

export interface ExtractedConversionInfo {
  conversions: Record<string, unknown>[];
  isSwitched: boolean;
  count: number;
}

function nonEmpty(value: string | null | undefined, fallback: string): string {
  return value && value.trim().length > 0 ? value : fallback;
}

export function extractConversionsFromRemarks(remarks: unknown): ExtractedConversionInfo {
  const convList: Record<string, unknown>[] = [];
  if (!remarks) return { conversions: [], isSwitched: false, count: 0 };

  const list = Array.isArray(remarks) ? remarks : [remarks];
  for (const r of list) {
    if (typeof r === "object" && r !== null) {
      const obj = r as Record<string, unknown>;
      if (obj.event === "ORDER_CONVERSION" || obj.switch_status === "switched") {
        convList.push(obj);
      }
    } else if (typeof r === "string") {
      if (r.includes("تحويل") || r.includes("Modifié par") || r.includes("ORDER_CONVERSION")) {
        convList.push({
          event: "ORDER_CONVERSION",
          switch_status: "switched",
          summary: r,
          reason: r,
          conversion_sequence: convList.length + 1,
        });
      }
    }
  }

  return {
    conversions: convList,
    isSwitched: convList.length > 0,
    count: convList.length,
  };
}

export function mapOrvaOrderToOrderRow(order: OrvaOrder): OrderRow {
  const { conversions, isSwitched, count } = extractConversionsFromRemarks(order.remarks);

  const carrierStatus = nonEmpty(order.carrierStatus, order.inRedex ? "prete_a_expedier" : "");
  const carrierStatusAr = nonEmpty(order.carrierStatusAr, order.inRedex ? "جاهز للإرسال" : "");

  return {
    id: order.id,
    date: nonEmpty(order.createdAt, ""),
    customer: nonEmpty(order.customer, "—"),
    phone: nonEmpty(order.phone, ""),
    wilaya: nonEmpty(order.wilaya, "—"),
    commune: nonEmpty(order.commune, "—"),
    deliveryType: nonEmpty(order.deliveryType, "—"),
    status: order.status,
    total: formatDzd(order.grandTotalDzd),
    items: nonEmpty(order.productName, "تفاصيل المنتجات غير متوفرة"),
    priceNum: order.priceDzd,
    shippingFee: formatDzd(order.shippingDzd),
    in_redex: order.inRedex,
    redex_tracking_id: nonEmpty(order.redexTrackingId, order.redexTrackingCode ?? ""),
    redex_tracking_code: order.redexTrackingCode,
    fb_campaign_id: order.fbCampaignId ?? null,
    fb_adset_id: order.fbAdsetId ?? null,
    fb_ad_id: order.fbAdId ?? null,
    fbclid: order.fbclid ?? null,
    utm_campaign: order.utmCampaign ?? null,
    attribution_source: order.attributionSource ?? "direct",
    carrier_status: carrierStatus ? carrierStatus : null,
    carrier_status_ar: carrierStatusAr ? carrierStatusAr : null,
    courierId: order.courierId ?? null,
    courierName: order.courierName ?? null,
    courierStatus: order.courierStatus ?? null,
    courierStatusAr: order.courierStatusAr ?? null,
    normalizedCourierStatus: order.normalizedCourierStatus ?? null,
    courierLocationStage: order.courierLocationStage ?? null,
    driverName: order.driverName ?? null,
    driverPhone: order.driverPhone ?? null,
    currentStation: order.currentStation ?? null,
    financialStatus: order.financialStatus ?? null,
    returnFeeDzd: order.returnFeeDzd ?? null,
    deskInfo: order.deskInfo ?? null,
    courierRemarks: order.courierRemarks ?? [],
    manualStatusOverride: order.manualStatusOverride ?? false,
    remarks: order.remarks,
    conversions,
    isSwitched,
    conversionArchived: Boolean(order.conversionArchived),
    conversionCount: count,
    isSpam: Boolean(order.isSpam),
    riskScore: order.riskScore ?? 0,
    riskLevel: order.riskLevel ?? "LOW",
    riskDecision: order.riskDecision ?? "ALLOW",
    riskReasons: order.riskReasons ?? [],
    wilayaWarning: Boolean(order.wilayaWarning),
    wilayaDeliveryRate: order.wilayaDeliveryRate ?? null,
    aiRiskVerdict: order.aiRiskVerdict ?? null,
    customerTrustStatus: order.customerTrustStatus ?? "NEUTRAL",
    customerDeliveredCount: order.customerDeliveredCount ?? 0,
    customerReturnedCount: order.customerReturnedCount ?? 0,
    customerCancelledCount: order.customerCancelledCount ?? 0,
    strengthBars: order.strengthBars ?? 3,
    strengthLabelAr: order.strengthLabelAr ?? "جيدة (طلبية جديدة)",
    rawOrder: order.raw,
  };
}
