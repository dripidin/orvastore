export type OrderStatus =
  | "pending"
  | "confirmed"
  | "pushed"
  | "redex_station"
  | "shipped"
  | "out_for_delivery"
  | "delivered"
  | "returned"
  | "cancelled"
  | "deleted";

export type DeliveryType = "توصيل للمنزل" | "استلام من المكتب (Stop Desk)" | string;

export interface OrderConversionRecord {
  event: "ORDER_CONVERSION";
  switch_status: "switched";
  conversion_sequence: number;
  timestamp_utc: string;
  operator: string;
  reason: string;
  override_applied?: boolean;
  redex_tracking_code?: string | null;
  previous_product?: string;
  new_product?: string;
  previous_wilaya?: string;
  new_wilaya?: string;
  previous_total?: string;
  new_total?: string;
  financial_difference?: string;
  diff?: Record<string, { from: any; to: any }>;
}

export interface RawOrvaOrder extends Record<string, unknown> {
  orderId?: string;
  order_id?: string;
  id?: string;
  fullName?: string;
  full_name?: string;
  customer?: string;
  phone?: string;
  phone_number?: string;
  wilaya?: string;
  commune?: string;
  deliveryType?: string;
  delivery_type?: string;
  productName?: string;
  product_name?: string;
  priceNum?: number | string;
  price_num?: number | string;
  shippingFee?: string;
  shipping_fee?: string;
  grandTotal?: string;
  grand_total?: string;
  status?: string;
  in_redex?: boolean;
  inRedex?: boolean;
  redex_tracking_code?: string | null;
  redexTrackingCode?: string | null;
  redex_tracking_id?: string | null;
  redexTrackingId?: string | null;
  fb_campaign_id?: string | null;
  fbCampaignId?: string | null;
  fb_adset_id?: string | null;
  fbAdsetId?: string | null;
  fb_ad_id?: string | null;
  fbAdId?: string | null;
  fbclid?: string | null;
  utm_campaign?: string | null;
  utmCampaign?: string | null;
  attribution_source?: string | null;
  attributionSource?: string | null;
  carrier_status?: string | null;
  carrier_status_ar?: string | null;
  remarks?: unknown[];
  created_at?: string;
  createdAt?: string;
  date?: string;
}

export interface OrvaOrder {
  id: string;
  createdAt: string | null;
  customer: string | null;
  phone: string | null;
  phoneRevealed?: boolean;
  productName: string | null;
  status: OrderStatus | string;
  wilaya: string | null;
  commune: string | null;
  deliveryType: DeliveryType | null;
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
  fbclid?: string | null;
  utmCampaign?: string | null;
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
  conversions?: OrderConversionRecord[];
  isSwitched?: boolean;
  conversionCount?: number;
  isSpam?: boolean;
  riskScore?: number;
  riskLevel?: string;
  riskDecision?: string;
  riskReasons?: string[];
  wilayaWarning?: boolean;
  wilayaDeliveryRate?: number | null;
  aiRiskVerdict?: string | null;
  deliveryVerifiedAt?: string | null;
  raw: RawOrvaOrder;
}

export interface SwitchOrderPayload {
  orderId: string;
  fullName: string;
  phone: string;
  wilaya: string;
  commune: string;
  deliveryType: string;
  reason: string;
  productName?: string;
  priceNum?: number;
  shippingFee: string;
  grandTotal: string;
  claimedOperatorName?: string;
  operatorOverride?: boolean;
  idempotencyKey?: string;
  originHub?: string;
}

export interface SwitchOrderResult {
  success: boolean;
  orderId: string;
  updatedOrder: OrvaOrder;
  redexComment: string;
  message?: string;
}

export interface PushOrderPayload {
  orderId: string;
  sendToStation?: boolean;
  courierId: string;
  courierName?: string;
  deliveryType?: "home" | "desk";
  shippingFeeDzd?: number;
  codAmountDzd?: number;
  notes?: string;
  freeShipping?: boolean;
  operatorName?: string;
  phone?: string;
  fullName?: string;
  wilayaCode?: number;
  commune?: string;
  address?: string;
  productName?: string;
  phone2?: string;
  price?: number;
  token?: string;
  baseUrl?: string;
  wilaya?: string;
}

export interface PushOrderResult {
  success: boolean;
  orderId: string;
  trackingCode: string;
  courierId: string;
  courierName: string;
  labelUrl?: string;
  updatedOrder?: OrvaOrder | null;
  sentToStation?: boolean;
  stationError?: string;
  message?: string;
}

export interface ValidateOrderResult {
  success: boolean;
  trackingCode: string;
  status: string;
  carrierStatus: string;
  carrierStatusAr: string;
  askCollection?: number;
  validation?: unknown;
  message?: string;
}

export interface BulkStatusUpdateResult {
  success: boolean;
  updatedCount: number;
  failedCount: number;
  updatedOrderIds: string[];
}

export interface AuditLogEntry {
  id: string;
  action: string;
  orderId: string;
  timestamp: string;
  actor: string;
  details: Record<string, unknown>;
}

export type RepositoryMode = "mock" | "live";

export interface IOrdersRepository {
  getMode(): RepositoryMode;
  setMode(mode: RepositoryMode): void;
  getOrders(): Promise<OrvaOrder[]>;
  getOrderById(id: string): Promise<OrvaOrder | null>;
  updateOrderStatus(orderId: string, status: OrderStatus | string, actor?: string): Promise<OrvaOrder>;
  bulkUpdateStatus(orderIds: string[], status: OrderStatus | string, actor?: string): Promise<BulkStatusUpdateResult>;
  switchOrder(payload: SwitchOrderPayload): Promise<SwitchOrderResult>;
  pushOrder(payload: PushOrderPayload): Promise<PushOrderResult>;
  validateOrder?(trackingOrOrderId: string, askCollection?: number): Promise<ValidateOrderResult>;
  deleteOrder(orderId: string): Promise<boolean>;
  getAuditLogs(): Promise<AuditLogEntry[]>;
  resetToDefaultMockData(): Promise<void>;
}

export * from "./product-types";
