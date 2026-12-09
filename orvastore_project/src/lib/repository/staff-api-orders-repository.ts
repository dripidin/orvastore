import type {
  AuditLogEntry,
  BulkStatusUpdateResult,
  IOrdersRepository,
  OrderStatus,
  OrvaOrder,
  PushOrderPayload,
  PushOrderResult,
  RepositoryMode,
  SwitchOrderPayload,
  SwitchOrderResult,
  ValidateOrderResult,
} from "./types";

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  error_code?: string;
  message?: string;
}

const STAFF_ORDERS_API = "/api/confirm-desk/orders";

export class StaffApiOrdersRepository implements IOrdersRepository {
  private mode: RepositoryMode = "live";

  getMode(): RepositoryMode {
    return this.mode;
  }

  setMode(mode: RepositoryMode): void {
    this.mode = mode;
  }

  private async requestJson<T>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const response = await fetch(input, {
      ...init,
      headers,
      cache: "no-store",
      credentials: "same-origin",
    });
    const payload = (await response.json().catch(() => null)) as (ApiEnvelope<T> & T) | null;
    if (!response.ok || !payload || payload.success === false) {
      throw new Error(payload?.message || payload?.error || `HTTP ${response.status}`);
    }
    return payload;
  }

  async getOrders(): Promise<OrvaOrder[]> {
    const res = await this.requestJson<ApiEnvelope<unknown[]>>(
      `${STAFF_ORDERS_API}?action=get_all_orders&scope=all`,
    );
    if (!Array.isArray(res.data)) return [];
    const { normalizeOrvaOrder } = await import("@/lib/orva-api");
    return res.data.map(normalizeOrvaOrder).filter((order): order is OrvaOrder => order !== null);
  }

  async getOrderById(id: string): Promise<OrvaOrder | null> {
    const orders = await this.getOrders();
    const cleanId = id.trim().toLowerCase();
    return orders.find((order) => order.id.toLowerCase() === cleanId) || null;
  }

  async updateOrderStatus(orderId: string, status: OrderStatus | string, actor?: string): Promise<OrvaOrder> {
    const norm = String(status).toLowerCase();
    await this.requestJson(`${STAFF_ORDERS_API}?action=update_status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_status", orderId, status: norm, actor }),
    });
    const order = await this.getOrderById(orderId);
    if (!order) throw new Error("تعذر جلب تفاصيل الطلبية بعد التحديث.");
    return order;
  }

  async bulkUpdateStatus(
    orderIds: string[],
    status: OrderStatus | string,
    actor?: string,
  ): Promise<BulkStatusUpdateResult> {
    const res = await this.requestJson<{
      updatedCount?: number;
      failedCount?: number;
      updatedOrderIds?: string[];
    }>(`${STAFF_ORDERS_API}?action=bulk_update_status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "bulk_update_status", orderIds, status, actor }),
    });
    return {
      success: true,
      updatedCount: res.updatedCount || orderIds.length,
      failedCount: res.failedCount || 0,
      updatedOrderIds: res.updatedOrderIds || orderIds,
    };
  }

  async switchOrder(payload: SwitchOrderPayload): Promise<SwitchOrderResult> {
    const res = await this.requestJson<{ redexComment?: string; message?: string }>(STAFF_ORDERS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, action: "reroute" }),
    });
    const updated = await this.getOrderById(payload.orderId);
    return {
      success: true,
      orderId: payload.orderId,
      updatedOrder: updated as OrvaOrder,
      redexComment: res.redexComment || "",
      message: res.message || "تم تحويل الطلبية بنجاح.",
    };
  }

  async pushOrder(payload: PushOrderPayload): Promise<PushOrderResult> {
    const res = await this.requestJson<{
      trackingCode?: string;
      trackingNumber?: string;
      courierName?: string;
      courier?: string;
      message?: string;
    }>(STAFF_ORDERS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "push_courier",
        orderId: payload.orderId,
        courierId: payload.courierId,
        note: payload.notes,
      }),
    });
    const tracking = res.trackingCode || res.trackingNumber || "";
    let updated: OrvaOrder | null = null;
    try {
      updated = await this.getOrderById(payload.orderId);
    } catch {
      updated = null;
    }
    return {
      success: true,
      orderId: payload.orderId,
      trackingCode: tracking,
      courierId: payload.courierId,
      courierName: payload.courierName || res.courierName || res.courier || payload.courierId,
      labelUrl: tracking
        ? `${STAFF_ORDERS_API}?action=label_pdf&tracking=${encodeURIComponent(tracking)}`
        : undefined,
      updatedOrder: updated,
      message: res.message || "تم إرسال الطلبية بنجاح إلى شركة التوصيل.",
    };
  }

  async validateOrder(trackingOrOrderId: string, askCollection = 0): Promise<ValidateOrderResult> {
    const isTracking =
      String(trackingOrOrderId).startsWith("EC") || String(trackingOrOrderId).startsWith("TRK");
    const body: Record<string, unknown> = { action: "validate_order", askCollection };
    if (isTracking) body.tracking = trackingOrOrderId;
    else body.orderId = trackingOrOrderId;
    const res = await this.requestJson<{
      trackingCode?: string;
      status?: string;
      carrierStatus?: string;
      carrierStatusAr?: string;
      askCollection?: number;
      validation?: unknown;
      message?: string;
    }>(STAFF_ORDERS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return {
      success: true,
      trackingCode: res.trackingCode || (isTracking ? trackingOrOrderId : ""),
      status: res.status || "validee",
      carrierStatus: res.carrierStatus || "validee",
      carrierStatusAr: res.carrierStatusAr || "تم تأكيد الإرسال",
      askCollection: res.askCollection,
      validation: res.validation,
      message: res.message,
    };
  }

  async deleteOrder(orderId: string): Promise<boolean> {
    const res = await this.requestJson<{ success?: boolean }>(STAFF_ORDERS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", orderId, reason: "حذف من مكتب الفريق" }),
    });
    return res.success === true;
  }

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    return [];
  }

  async resetToDefaultMockData(): Promise<void> {
    // Staff workspace never resets mock data.
  }
}
