import { isFakeOrderArchived, isQuarantinedOrder } from "@/lib/risk/order-list-visibility";
import { jsonContainsAdSourceKey, stripAdSourceFields } from "@/lib/team/confirmation-payout";

export type StaffManagementScope = "active" | "converted" | "all" | "spams";

export interface StaffManagementOrderInput {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  wilaya: string;
  commune: string;
  deliveryType: string;
  productName: string;
  quantity: number;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  status: string;
  createdAt: string;
  trackingCode: string | null;
  courierId: string | null;
  courierName: string | null;
  carrierStatus: string | null;
  carrierStatusAr: string | null;
  remarks: unknown[];
  isSpam: boolean;
  archived: boolean;
  phoneRevealed?: boolean;
}

export function toStaffManagementRawOrder(input: StaffManagementOrderInput): Record<string, unknown> {
  return stripAdSourceFields({
    orderId: input.orderNumber || input.id,
    id: input.id,
    fullName: input.customerName,
    phone: input.phone,
    wilaya: input.wilaya,
    commune: input.commune,
    deliveryType: input.deliveryType,
    productName: input.productName,
    quantity: input.quantity,
    priceNum: input.productPrice,
    shippingFee: `${input.shippingFee} د.ج`,
    grandTotal: `${input.totalPayable} د.ج`,
    totalPayable: input.totalPayable,
    status: String(input.status || "pending").toLowerCase(),
    in_redex: Boolean(input.trackingCode),
    redex_tracking_id: input.trackingCode,
    redex_tracking_code: input.trackingCode,
    tracking_code: input.trackingCode,
    courier_id: input.courierId,
    courier_name: input.courierName,
    carrier_status: input.carrierStatus,
    carrier_status_ar: input.carrierStatusAr,
    remarks: input.remarks,
    is_spam: input.isSpam,
    conversionArchived: input.archived,
    created_at: input.createdAt,
    phoneRevealed: Boolean(input.phoneRevealed),
  });
}

export function filterManagementScope<
  T extends { is_spam?: boolean; isSpam?: boolean; conversionArchived?: boolean; metadata?: unknown },
>(orders: T[], scope: StaffManagementScope): T[] {
  const visible = orders.filter((order) => !isFakeOrderArchived(order));
  if (scope === "spams") return visible.filter((order) => isQuarantinedOrder(order));
  const operational = visible.filter((order) => !isQuarantinedOrder(order));
  if (scope === "all") return operational;
  if (scope === "converted") return operational.filter((order) => Boolean(order.conversionArchived));
  return operational.filter((order) => !order.conversionArchived);
}

export function assertStaffPayloadHasNoAdSource(value: unknown): void {
  if (jsonContainsAdSourceKey(value)) {
    throw new Error("staff payload still contains ad source keys");
  }
}
