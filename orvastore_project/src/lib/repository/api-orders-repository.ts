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

export class ApiOrdersRepository implements IOrdersRepository {
  private mode: RepositoryMode = "live";
  private inflightOrdersPromise: Promise<OrvaOrder[]> | null = null;

  getMode(): RepositoryMode {
    return this.mode;
  }

  setMode(mode: RepositoryMode): void {
    this.mode = mode;
  }

  private async requestJson<T>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
    // biome-ignore lint/suspicious/noImportCycles: Deferred runtime import avoids circular initialization with orva-api
    const { orvaFetch } = await import("@/lib/orva-api");
    const response = await orvaFetch(input, init);

    const payload = (await response.json().catch(() => null)) as (ApiEnvelope<T> & T) | null;
    if (!response.ok || !payload || payload.success === false) {
      const msg = payload?.message && payload.message.length > 0 ? payload.message : payload?.error;
      throw new Error(msg && msg.length > 0 ? msg : `HTTP ${response.status}`);
    }
    return payload;
  }

  async getOrders(): Promise<OrvaOrder[]> {
    if (this.inflightOrdersPromise !== null) {
      return this.inflightOrdersPromise;
    }

    this.inflightOrdersPromise = (async () => {
      const res = await this.requestJson<ApiEnvelope<any[]>>("/api/delivery?action=get_all_orders");
      if (!Array.isArray(res.data)) return [];
      // biome-ignore lint/suspicious/noImportCycles: Deferred runtime import avoids circular initialization with orva-api
      const { normalizeOrvaOrder } = await import("@/lib/orva-api");
      return res.data.map(normalizeOrvaOrder).filter((o): o is OrvaOrder => o !== null);
    })().finally(() => {
      this.inflightOrdersPromise = null;
    });

    return this.inflightOrdersPromise;
  }

  async getOrderById(id: string): Promise<OrvaOrder | null> {
    const orders = await this.getOrders();
    const cleanId = id.trim().toLowerCase();
    return orders.find((o) => o.id.toLowerCase() === cleanId) || null;
  }

  async updateOrderStatus(orderId: string, status: OrderStatus | string, actor?: string): Promise<OrvaOrder> {
    const norm = String(status).toLowerCase();
    await this.requestJson(`/api/delivery?action=update_status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, status: norm, actor }),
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
    const res = await this.requestJson<any>("/api/delivery?action=bulk_update_status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderIds, status, actor }),
    });

    return {
      success: true,
      updatedCount: res.updatedCount || orderIds.length,
      failedCount: res.failedCount || 0,
      updatedOrderIds: res.updatedOrderIds || orderIds,
    };
  }

  async switchOrder(payload: SwitchOrderPayload): Promise<SwitchOrderResult> {
    const res = await this.requestJson<any>("/api/delivery?action=switch_order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const updated = await this.getOrderById(payload.orderId);
    return {
      success: true,
      orderId: payload.orderId,
      updatedOrder: updated as OrvaOrder,
      redexComment: res.redexComment || "",
      message: res.message || "تم تحويل الطلبية بنجاح عبر الخادم.",
    };
  }

  async pushOrder(payload: PushOrderPayload): Promise<PushOrderResult> {
    const res = await this.requestJson<any>("/api/delivery?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const tracking = res.trackingCode || res.trackingNumber || res.data?.tracking_code || res.data?.trackingCode || "";

    let sentToStation = false;
    let stationError: string | undefined;
    if (payload.sendToStation && tracking) {
      try {
        const validation = await this.validateOrder(tracking, 0);
        sentToStation = validation.success && validation.carrierStatus === "vers_station";
        if (!sentToStation) {
          stationError =
            validation.message && validation.message.length > 0
              ? validation.message
              : "تعذر تحويل الطرد إلى Vers Station.";
        }
      } catch (err) {
        stationError = err instanceof Error ? err.message : "تعذر تحويل الطرد إلى Vers Station.";
      }
    }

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
      courierName:
        [payload.courierName, res.courierName, res.courier, payload.courierId].find(
          (v) => typeof v === "string" && v.length > 0,
        ) ?? payload.courierId,
      labelUrl:
        res.labelUrl ||
        (tracking ? `/api/delivery?action=label_pdf&tracking=${encodeURIComponent(tracking)}` : undefined),
      updatedOrder: updated as OrvaOrder,
      sentToStation,
      stationError,
      message: res.message || "تم إرسال الطلبية بنجاح إلى شركة التوصيل.",
    };
  }

  async validateOrder(trackingOrOrderId: string, askCollection = 0): Promise<ValidateOrderResult> {
    const isTracking = String(trackingOrOrderId).startsWith("EC") || String(trackingOrOrderId).startsWith("TRK");
    const body: Record<string, unknown> = {
      askCollection,
    };
    if (isTracking) {
      body.tracking = trackingOrOrderId;
    } else {
      body.orderId = trackingOrOrderId;
    }

    const res = await this.requestJson<any>("/api/delivery?action=validate_order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    return {
      success: res.success === true,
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
    const res = await this.requestJson<any>("/api/delivery?action=delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId }),
    });
    return res.success === true;
  }

  /** Permanently deletes several orders in one request; returns the ids actually deleted. */
  async bulkDeleteOrders(
    orderIds: string[],
  ): Promise<{ deletedIds: string[]; failed: { orderId: string; error: string }[] }> {
    const res = await this.requestJson<any>("/api/delivery?action=bulk_delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderIds }),
    });
    return { deletedIds: res.deletedIds ?? [], failed: res.failed ?? [] };
  }

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    try {
      const res = await this.requestJson<ApiEnvelope<AuditLogEntry[]>>("/api/delivery?action=audit_logs");
      return Array.isArray(res.data) ? res.data : [];
    } catch (_) {
      return [];
    }
  }

  async resetToDefaultMockData(): Promise<void> {
    // No-op for remote API
  }
}
