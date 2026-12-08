"use client";

import { CheckCircle2, RefreshCw, RotateCcw, Truck, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { OrderRow } from "./schema";
import { getAvailableTransitions } from "./status-transitions";

type OperateOrder = Pick<OrderRow, "id" | "status" | "in_redex" | "redex_tracking_code">;

export function OrderOperateCluster({
  order,
  pending = false,
  onUpdateStatus,
  onSwitchOrder,
  onPushOrder,
}: {
  order: OperateOrder;
  pending?: boolean;
  onUpdateStatus?: (orderId: string, newStatus: string) => void;
  onSwitchOrder?: (order: OperateOrder) => void;
  onPushOrder?: (order: OperateOrder) => void;
}) {
  const available = getAvailableTransitions(order);
  const isTerminal = ["delivered", "deleted", "reconciled"].includes((order.status || "").toLowerCase());
  const alreadyShipped = Boolean(order.in_redex || order.redex_tracking_code);

  return (
    <div className="flex max-w-full flex-wrap items-center gap-1" role="group" aria-label="تشغيل الطلبية">
      {onUpdateStatus && available.includes("confirmed") && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          className="h-8 gap-1 px-2 text-xs"
          title="تأكيد الطلبية"
          onClick={() => onUpdateStatus(order.id, "confirmed")}
        >
          <CheckCircle2 className="size-3.5" />
          <span>تأكيد</span>
        </Button>
      )}
      {onUpdateStatus && available.includes("delivered") && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          className="h-8 gap-1 px-2 text-xs"
          title="تصنيف الطلبية كمستلمة"
          onClick={() => onUpdateStatus(order.id, "delivered")}
        >
          <CheckCircle2 className="size-3.5" />
          <span>مستلمة</span>
        </Button>
      )}
      {onUpdateStatus && available.includes("returned") && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          className="h-8 gap-1 px-2 text-xs"
          title="تصنيف الطلبية كمرتجعة"
          onClick={() => onUpdateStatus(order.id, "returned")}
        >
          <RotateCcw className="size-3.5" />
          <span>مرتجعة</span>
        </Button>
      )}
      {onUpdateStatus && available.includes("cancelled") && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          className="h-8 gap-1 px-2 text-xs"
          title="إلغاء الطلبية"
          onClick={() => onUpdateStatus(order.id, "cancelled")}
        >
          <XCircle className="size-3.5" />
          <span>إلغاء</span>
        </Button>
      )}
      {onUpdateStatus && available.includes("pending") && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          className="h-8 gap-1 px-2 text-xs"
          title="إعادة لقيد الانتظار"
          onClick={() => onUpdateStatus(order.id, "pending")}
        >
          <RotateCcw className="size-3.5" />
          <span>انتظار</span>
        </Button>
      )}
      {onSwitchOrder && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isTerminal || pending}
          className="h-8 gap-1 px-2 text-xs"
          title={isTerminal ? "لا يمكن تحويل الطلبات المسلّمة نهائياً" : "تحويل مسار الطلبية"}
          onClick={() => onSwitchOrder(order)}
        >
          <RefreshCw className="size-3.5" />
          <span>تحويل</span>
        </Button>
      )}
      {onPushOrder && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isTerminal || pending}
          className="h-8 gap-1 px-2 text-xs"
          title={
            alreadyShipped
              ? `مرسل لشركة التوصيل (${order.redex_tracking_code || ""})`
              : isTerminal
                ? "لا يمكن إرسال الطلبات المنتهية"
                : "إرسال الطلبية لشركة التوصيل"
          }
          onClick={() => onPushOrder(order)}
        >
          <Truck className="size-3.5" />
          <span>{alreadyShipped ? "مُرسل" : "إرسال للشحن"}</span>
        </Button>
      )}
    </div>
  );
}
