import { stripAdSourceFields } from "@/lib/team/confirmation-payout";

export type StaffManagementScope = "active" | "converted" | "all" | "spams";

export interface StaffManagementOrderInput {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  wilaya: string;
  wilayaCode?: number | null;
  commune: string;
  deliveryType: string;
  deliveryAddress?: string;
  productName: string;
  quantity: number;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  status: string;
  createdAt: string;
  trackingCode?: string | null;
  courierId?: string | null;
  courierName?: string | null;
  carrierStatus?: string | null;
  carrierStatusAr?: string | null;
  remarks?: unknown[];
  isSpam?: boolean;
  archived?: boolean;
  phoneRevealed?: boolean;
  myOutcome?: string | null;
  metadata?: Record<string, unknown>;
}

export interface StaffManagementRawOrder {
  id: string;
  orderId: string;
  orderNumber: string;
  fullName: string;
  customerName: string;
  phone: string;
  phoneRevealed: boolean;
  wilaya: string;
  wilayaCode: number | null;
  commune: string;
  deliveryType: string;
  deliveryAddress: string;
  productName: string;
  quantity: number;
  priceNum: number;
  productPrice: number;
  shippingFee: number;
  grandTotal: number;
  totalPayable: number;
  status: string;
  created_at: string;
  createdAt: string;
  in_redex: boolean;
  redex_tracking_code: string | null;
  trackingCode: string | null;
  courierId: string | null;
  courierName: string | null;
  carrier_status: string | null;
  carrierStatus: string | null;
  carrier_status_ar: string | null;
  carrierStatusAr: string | null;
  myOutcome: string | null;
  remarks: unknown[];
  is_spam: boolean;
  isSpam: boolean;
  conversionArchived: boolean;
  metadata?: Record<string, unknown>;
}

export interface StaffManagementScopeRow {
  is_spam?: boolean;
  isSpam?: boolean;
  conversionArchived?: boolean;
  archived?: boolean;
}

export function toStaffManagementRawOrder(input: StaffManagementOrderInput): StaffManagementRawOrder {
  const canonicalOrderId = input.orderNumber || input.id;
  const trackingCode = input.trackingCode ?? null;
  const isSpam = Boolean(input.isSpam);
  const conversionArchived = Boolean(input.archived);
  const sanitizedRemarks = stripAdSourceFields(Array.isArray(input.remarks) ? input.remarks : []);
  const sanitizedMetadata =
    input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata)
      ? stripAdSourceFields(input.metadata)
      : undefined;

  return stripAdSourceFields({
    id: input.id || canonicalOrderId,
    orderId: canonicalOrderId,
    orderNumber: canonicalOrderId,
    fullName: input.customerName,
    customerName: input.customerName,
    phone: input.phone,
    phoneRevealed: Boolean(input.phoneRevealed),
    wilaya: input.wilaya,
    wilayaCode: input.wilayaCode ?? null,
    commune: input.commune,
    deliveryType: input.deliveryType,
    deliveryAddress: input.deliveryAddress ?? "",
    productName: input.productName,
    quantity: input.quantity,
    priceNum: input.productPrice,
    productPrice: input.productPrice,
    shippingFee: input.shippingFee,
    grandTotal: input.totalPayable,
    totalPayable: input.totalPayable,
    status: input.status,
    created_at: input.createdAt,
    createdAt: input.createdAt,
    in_redex: Boolean(trackingCode),
    redex_tracking_code: trackingCode,
    trackingCode,
    courierId: input.courierId ?? null,
    courierName: input.courierName ?? null,
    carrier_status: input.carrierStatus ?? null,
    carrierStatus: input.carrierStatus ?? null,
    carrier_status_ar: input.carrierStatusAr ?? null,
    carrierStatusAr: input.carrierStatusAr ?? null,
    myOutcome: input.myOutcome ?? null,
    remarks: sanitizedRemarks,
    is_spam: isSpam,
    isSpam,
    conversionArchived,
    ...(sanitizedMetadata ? { metadata: sanitizedMetadata } : {}),
  });
}

export function filterManagementScope<T extends StaffManagementScopeRow>(
  rows: ReadonlyArray<T>,
  scope: StaffManagementScope | "spam" = "active",
): T[] {
  return rows.filter((row) => {
    const isSpam = Boolean(row.is_spam ?? row.isSpam);
    const isConverted = Boolean(row.conversionArchived ?? row.archived);

    if (scope === "spams" || scope === "spam") {
      return isSpam && !isConverted;
    }
    if (scope === "converted") {
      return !isSpam && isConverted;
    }
    if (scope === "all") {
      return !isSpam;
    }
    return !isSpam && !isConverted;
  });
}
