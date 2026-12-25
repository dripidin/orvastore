import { runWithTrackedOrvaFetch, trackPendingRequest } from "@/lib/network/connection-monitor";
import { computeOrderStrength, type OrderStrengthBarsLevel } from "@/lib/risk/order-strength";

export type RawOrvaOrder = Record<string, unknown>;

export interface OrvaOrder {
  id: string;
  createdAt: string | null;
  customer: string | null;
  phone: string | null;
  phoneRevealed?: boolean;
  productName: string | null;
  status: string;
  wilaya: string | null;
  commune: string | null;
  deliveryType: string | null;
  priceDzd: number | null;
  shippingDzd: number | null;
  grandTotalDzd: number | null;
  quantity: number | null;
  inRedex: boolean;
  redexTrackingCode: string | null;
  redexTrackingId?: string | null;
  fbCampaignId?: string | null;
  fbAdsetId?: string | null;
  fbAdId?: string | null;
  adName?: string | null;
  fbclid?: string | null;
  utmCampaign?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  sessionId?: string | null;
  landingUrl?: string | null;
  attributionSource?: string | null;
  carrierStatus?: string | null;
  carrierStatusAr?: string | null;
  courierId?: string | null;
  courierName?: string | null;
  courierStatus?: string | null;
  courierStatusAr?: string | null;
  normalizedCourierStatus?: string | null;
  courierLocationStage?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  currentStation?: string | null;
  financialStatus?: string | null;
  returnFeeDzd?: number | null;
  deskInfo?: Record<string, unknown> | null;
  courierRemarks?: unknown[];
  manualStatusOverride?: boolean;
  remarks: unknown[];
  conversions?: any[];
  isSwitched?: boolean;
  conversionArchived?: boolean;
  conversionCount?: number;
  isSpam?: boolean;
  riskScore?: number;
  riskLevel?: string;
  riskDecision?: string;
  riskReasons?: string[];
  wilayaWarning?: boolean;
  wilayaDeliveryRate?: number | null;
  aiRiskVerdict?: string | null;
  customerTrustStatus?: string;
  customerDeliveredCount?: number;
  customerReturnedCount?: number;
  customerCancelledCount?: number;
  strengthBars?: OrderStrengthBarsLevel;
  strengthLabelAr?: string;
  deliveryVerifiedAt?: string | null;
  staffDiscountMaxPercent?: number;
  staffDiscountBaseDzd?: number;
  raw: RawOrvaOrder;
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  error_code?: string;
}

export class OrvaApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string) {
    super(getSafeApiMessage(status));
    this.name = "OrvaApiError";
    this.status = status;
    this.code = code;
  }
}

function getSafeApiMessage(status: number) {
  if (status === 401 || status === 403) return "انتهت جلسة الإدارة أو لا تملك صلاحية هذا الإجراء. سجّل الدخول مجددًا.";
  if (status === 404) return "خدمة الإدارة المطلوبة غير متاحة على هذا الخادم.";
  if (status === 409 || status === 422) return "تعذر تنفيذ الإجراء بسبب حالة الطلب الحالية.";
  if (status >= 500) return "تعذر إكمال الإجراء من الخادم. حاول مرة أخرى لاحقًا.";
  return "تعذر إكمال الإجراء. راجع البيانات وحاول مرة أخرى.";
}

export async function orvaFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  let demoActive = false;
  if (typeof window !== "undefined" && !headers.has("Authorization")) {
    try {
      demoActive = window.localStorage.getItem("orva_demo_session_active") === "true";
      if (demoActive) {
        headers.set("x-orva-demo-session", "1");
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const stopTracking = typeof window !== "undefined" ? trackPendingRequest(1500) : null;
  try {
    const response = await runWithTrackedOrvaFetch(() =>
      fetch(input, {
        ...init,
        headers,
        cache: "no-store",
        credentials: "same-origin",
      }),
    );

    if (
      response.status === 401 &&
      typeof window !== "undefined" &&
      !demoActive &&
      !String(input).includes("/api/auth")
    ) {
      window.dispatchEvent(new CustomEvent("orva:admin-session-expired"));
    }

    return response;
  } finally {
    stopTracking?.();
  }
}

export async function orvaRequestJson<T>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await orvaFetch(input, init);
  } catch {
    throw new OrvaApiError(0);
  }

  const payload = (await response.json().catch(() => null)) as (ApiEnvelope<T> & T) | null;
  if (!response.ok || !payload || payload.success === false) {
    throw new OrvaApiError(response.status, payload?.error_code ?? payload?.error);
  }

  return payload;
}

import { getOrdersRepository } from "./repository/orders-repository-factory";

export {
  getAppRepositoryMode,
  getOrdersRepository,
  setAppRepositoryMode,
} from "./repository/orders-repository-factory";
export type {
  AuditLogEntry,
  BulkStatusUpdateResult,
  IOrdersRepository,
  PushOrderPayload,
  PushOrderResult,
  RepositoryMode,
  SwitchOrderPayload,
  SwitchOrderResult,
} from "./repository/types";

export async function fetchOrvaOrders(): Promise<OrvaOrder[]> {
  try {
    const repo = getOrdersRepository();
    const orders = await repo.getOrders();
    return orders;
  } catch (err) {
    throw new OrvaApiError(500, err instanceof Error ? err.message : undefined);
  }
}

export function normalizeOrvaOrder(value: unknown): OrvaOrder | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as RawOrvaOrder;
  const id = readString(raw, "orderId", "order_id", "id");
  if (!id) return null;

  const remarks = readRemarks(raw.remarks);
  const conversions: any[] = [];
  for (const r of remarks) {
    if (typeof r === "object" && r !== null) {
      const rec = r as any;
      if (rec.event === "ORDER_CONVERSION" || rec.switch_status === "switched") {
        conversions.push(rec);
      }
    } else if (typeof r === "string" && (r.includes("تحويل") || r.includes("ORDER_CONVERSION"))) {
      conversions.push({ event: "ORDER_CONVERSION", switch_status: "switched", reason: r });
    }
  }

  const rawMeta =
    raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
      ? (raw.metadata as Record<string, unknown>)
      : null;
  const attrMeta =
    rawMeta?.attribution && typeof rawMeta.attribution === "object" && !Array.isArray(rawMeta.attribution)
      ? (rawMeta.attribution as RawOrvaOrder)
      : ({} as RawOrvaOrder);

  const resolvedTracking = readOptionalString(
    raw,
    "redex_tracking_id",
    "redexTrackingId",
    "redex_tracking_code",
    "redexTrackingCode",
    "tracking_code",
    "trackingCode",
    "tracking_number",
    "trackingNumber",
  );

  return {
    id,
    createdAt: readOptionalString(raw, "created_at", "createdAt", "date"),
    customer: readOptionalString(raw, "fullName", "full_name", "customer", "customer_name", "customerName"),
    phone: readOptionalString(raw, "phone", "phone_number", "customer_phone", "customerPhone"),
    phoneRevealed: raw.phoneRevealed === true || raw.phone_revealed === true,
    productName: readOptionalString(raw, "productName", "product_name", "product", "product_title", "productTitle"),
    status: readString(raw, "status").toLowerCase() || "unknown",
    wilaya:
      readOptionalString(raw, "wilaya", "wilaya_name", "wilayaName") ||
      (raw.wilaya_code || raw.wilayaCode ? String(raw.wilaya_code ?? raw.wilayaCode) : null),
    commune: readOptionalString(raw, "commune", "commune_name", "communeName"),
    deliveryType: readOptionalString(raw, "deliveryType", "delivery_type"),
    ...(() => {
      const rawGrandTotal = readDzdAmount(
        raw.grandTotal ?? raw.grand_total ?? raw.total_payable ?? raw.totalPayable ?? raw.total,
      );
      const rawPriceNum = readDzdAmount(raw.priceNum ?? raw.price_num ?? raw.total_payable ?? raw.totalPayable);
      const shippingDzd =
        readDzdAmount(raw.shippingFee ?? raw.shipping_fee ?? raw.delivery_fee ?? raw.deliveryFee) ??
        (rawGrandTotal && rawPriceNum && rawGrandTotal > rawPriceNum ? rawGrandTotal - rawPriceNum : 0);
      const rawProductTotal = readDzdAmount(raw.productTotal ?? raw.product_total ?? raw.subtotal);

      let priceDzd = rawProductTotal;
      let grandTotalDzd = rawGrandTotal;

      if (priceDzd === null) {
        if (rawGrandTotal !== null && shippingDzd > 0 && rawGrandTotal > shippingDzd && rawPriceNum === rawGrandTotal) {
          priceDzd = rawGrandTotal - shippingDzd;
        } else {
          priceDzd = rawPriceNum;
        }
      }

      if (grandTotalDzd === null && priceDzd !== null) {
        grandTotalDzd = priceDzd + shippingDzd;
      }

      return {
        priceDzd,
        shippingDzd,
        grandTotalDzd,
      };
    })(),
    quantity: readQuantity(raw.quantity ?? raw.qty),
    inRedex: raw.in_redex === true || raw.inRedex === true,
    redexTrackingCode: resolvedTracking,
    redexTrackingId: resolvedTracking,
    fbCampaignId:
      readOptionalString(raw, "fb_campaign_id", "fbCampaignId") ||
      readOptionalString(attrMeta, "fb_campaign_id", "fbCampaignId"),
    fbAdsetId:
      readOptionalString(raw, "fb_adset_id", "fbAdsetId") || readOptionalString(attrMeta, "fb_adset_id", "fbAdsetId"),
    fbAdId:
      readOptionalString(raw, "fb_ad_id", "fbAdId", "ad_id") ||
      readOptionalString(attrMeta, "fb_ad_id", "fbAdId", "ad_id"),
    adName:
      readOptionalString(raw, "ad_name", "adName") ||
      readOptionalString(attrMeta, "ad_name", "adName", "utm_content", "utmContent"),
    fbclid: readOptionalString(raw, "fbclid") || readOptionalString(attrMeta, "fbclid"),
    utmCampaign:
      readOptionalString(raw, "utm_campaign", "utmCampaign") ||
      readOptionalString(attrMeta, "utm_campaign", "utmCampaign"),
    utmSource:
      readOptionalString(raw, "utm_source", "utmSource") ||
      readOptionalString(attrMeta, "utm_source", "utmSource"),
    utmMedium:
      readOptionalString(raw, "utm_medium", "utmMedium") ||
      readOptionalString(attrMeta, "utm_medium", "utmMedium"),
    utmContent:
      readOptionalString(raw, "utm_content", "utmContent") ||
      readOptionalString(attrMeta, "utm_content", "utmContent"),
    utmTerm:
      readOptionalString(raw, "utm_term", "utmTerm") ||
      readOptionalString(attrMeta, "utm_term", "utmTerm"),
    sessionId:
      readOptionalString(raw, "session_id", "sessionId") ||
      readOptionalString(attrMeta, "session_id", "sessionId"),
    landingUrl:
      readOptionalString(raw, "landing_url", "landingUrl", "event_source_url") ||
      readOptionalString(attrMeta, "landing_url", "landingUrl"),
    attributionSource:
      readOptionalString(raw, "attribution_source", "attributionSource") ||
      readOptionalString(attrMeta, "attribution_source", "attributionSource") ||
      "direct",
    carrierStatus:
      readOptionalString(raw, "carrier_status", "carrierStatus") ||
      (raw.in_redex === true || raw.inRedex === true ? "prete_a_expedier" : null),
    carrierStatusAr:
      readOptionalString(raw, "carrier_status_ar", "carrierStatusAr") ||
      (raw.in_redex === true || raw.inRedex === true ? "جاهز للإرسال" : null),
    courierId: readOptionalString(raw, "courier_id", "courierId", "courier_provider", "courier"),
    courierName: readOptionalString(raw, "courier_name", "courierName", "courier"),
    courierStatus: readOptionalString(raw, "courier_status", "courierStatus", "carrier_status", "carrierStatus"),
    courierStatusAr: readOptionalString(
      raw,
      "courier_status_ar",
      "courierStatusAr",
      "carrier_status_ar",
      "carrierStatusAr",
    ),
    normalizedCourierStatus: readOptionalString(raw, "normalized_courier_status", "normalizedCourierStatus"),
    courierLocationStage: readOptionalString(raw, "courier_location_stage", "courierLocationStage"),
    driverName: readOptionalString(raw, "driver_name", "driverName"),
    driverPhone: readOptionalString(raw, "driver_phone", "driverPhone"),
    currentStation: readOptionalString(raw, "current_station", "currentStation"),
    financialStatus: readOptionalString(raw, "financial_status", "financialStatus"),
    returnFeeDzd: readDzdAmount(raw.return_fee_dzd ?? raw.returnFeeDzd),
    deskInfo: raw.desk_info && typeof raw.desk_info === "object" ? (raw.desk_info as Record<string, unknown>) : null,
    courierRemarks: readRemarks(raw.courier_remarks ?? raw.courierRemarks),
    manualStatusOverride: raw.manual_status_override === true || raw.manualStatusOverride === true,
    remarks,
    conversions,
    isSwitched: conversions.length > 0,
    conversionArchived: Boolean(
      raw.conversionArchived === true ||
        raw.conversion_archived === true ||
        (rawMeta && (rawMeta as { conversionArchived?: boolean }).conversionArchived === true),
    ),
    conversionCount: conversions.length,
    isSpam:
      raw.isSpam === true ||
      raw.is_spam === true ||
      raw.is_spam === 1 ||
      String(raw.riskDecision ?? raw.risk_decision ?? "").toUpperCase() === "SPAM" ||
      String(raw.riskDecision ?? raw.risk_decision ?? "").toUpperCase() === "BLOCK",
    riskScore: (() => {
      const n = Number(raw.riskScore ?? raw.risk_score ?? 0);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
    })(),
    riskLevel: readString(raw, "riskLevel", "risk_level") || "LOW",
    riskDecision: readString(raw, "riskDecision", "risk_decision") || "ALLOW",
    riskReasons: (() => {
      const v = raw.riskReasons ?? raw.risk_reasons;
      if (Array.isArray(v)) return v.map(String).filter(Boolean);
      if (typeof v === "string" && v.trim()) {
        try {
          const parsed = JSON.parse(v);
          if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
        } catch {
          // Not JSON, split on pipe
        }
        return v
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      return [];
    })(),
    wilayaWarning: raw.wilayaWarning === true || raw.wilaya_warning === true || raw.wilaya_warning === 1,
    customerTrustStatus: readOptionalString(raw, "customerTrustStatus", "customer_trust_status") ?? "NEUTRAL",
    customerDeliveredCount: Number(raw.customerDeliveredCount ?? raw.customer_delivered_count ?? 0) || 0,
    customerReturnedCount: Number(raw.customerReturnedCount ?? raw.customer_returned_count ?? 0) || 0,
    customerCancelledCount: Number(raw.customerCancelledCount ?? raw.customer_cancelled_count ?? 0) || 0,
    ...(() => {
      const explicitBars = Number(raw.strengthBars ?? raw.strength_bars ?? 0);
      const customerDeliv = Number(raw.customerDeliveredCount ?? raw.customer_delivered_count ?? 0) || 0;
      const customerRet = Number(raw.customerReturnedCount ?? raw.customer_returned_count ?? 0) || 0;
      const customerCanc = Number(raw.customerCancelledCount ?? raw.customer_cancelled_count ?? 0) || 0;
      const trust = readOptionalString(raw, "customerTrustStatus", "customer_trust_status") ?? "NEUTRAL";
      const computed = computeOrderStrength({
        riskScore: Number(raw.riskScore ?? raw.risk_score ?? 0) || 0,
        riskLevel: readString(raw, "riskLevel", "risk_level") || "LOW",
        riskDecision: readString(raw, "riskDecision", "risk_decision") || "ALLOW",
        status: readString(raw, "status").toLowerCase() || "unknown",
        isSpam:
          raw.isSpam === true ||
          raw.is_spam === true ||
          raw.is_spam === 1 ||
          String(raw.riskDecision ?? raw.risk_decision ?? "").toUpperCase() === "SPAM" ||
          String(raw.riskDecision ?? raw.risk_decision ?? "").toUpperCase() === "BLOCK",
        wilayaWarning: raw.wilayaWarning === true || raw.wilaya_warning === true || raw.wilaya_warning === 1,
        customerDeliveredCount: customerDeliv,
        customerReturnedCount: customerRet,
        customerCancelledCount: customerCanc,
        customerTrustStatus: trust,
      });
      return {
        strengthBars: explicitBars >= 1 && explicitBars <= 4 ? (explicitBars as OrderStrengthBarsLevel) : computed.bars,
        strengthLabelAr: readOptionalString(raw, "strengthLabelAr", "strength_label_ar") ?? computed.labelAr,
      };
    })(),
    wilayaDeliveryRate: (() => {
      const r = raw.wilayaDeliveryRate ?? raw.wilaya_delivery_rate;
      if (r == null || r === "") return null;
      const n = Number(r);
      return Number.isFinite(n) ? n : null;
    })(),
    aiRiskVerdict: readOptionalString(raw, "aiRiskVerdict", "ai_risk_verdict"),
    deliveryVerifiedAt: readOptionalString(raw, "deliveryVerifiedAt", "delivery_verified_at"),
    staffDiscountMaxPercent: (() => {
      const n = Number(raw.staffDiscountMaxPercent ?? raw.staff_discount_max_percent);
      return Number.isFinite(n) ? n : undefined;
    })(),
    staffDiscountBaseDzd: (() => {
      const n = Number(raw.staffDiscountBaseDzd ?? raw.staff_discount_base_dzd);
      return Number.isFinite(n) ? n : undefined;
    })(),
    raw,
  };
}

export function readString(record: RawOrvaOrder, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value).trim();
      if (text) return text;
    }
  }
  return "";
}

export function readOptionalString(record: RawOrvaOrder, ...keys: string[]): string | null {
  return readString(record, ...keys) || null;
}

export function readDzdAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;

  const cleaned = value.replace(/[\s\u00a0]/g, "").replace(/[.,](?=\d{3}(?:\D|$))/g, "");
  const digits = cleaned.replace(/[^\d]/g, "");
  if (!digits) return null;

  const amount = Number(digits);
  return Number.isSafeInteger(amount) ? amount : null;
}

export function formatDzd(amount: number | null | undefined) {
  return amount === null || amount === undefined ? "غير متوفر" : `${new Intl.NumberFormat("fr-DZ").format(amount)} د.ج`;
}

function readQuantity(value: unknown): number | null {
  const quantity = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

function readRemarks(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : value.trim() ? [value] : [];
    } catch {
      return value.trim() ? [value] : [];
    }
  }
  return [];
}
