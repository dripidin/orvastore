"use client";

import { ExternalLink, MapPin, Package, Truck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ChatOrderMentionSummary } from "@/lib/team/order-mentions";

interface ChatOrderMentionCardProps {
  order: ChatOrderMentionSummary;
  onSelect?: (order: ChatOrderMentionSummary) => void;
}

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  PENDING: { label: "قيد الانتظار", className: "border-amber-200 bg-amber-50 text-amber-800" },
  CONFIRMED: { label: "مؤكدة", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  SHIPPED: { label: "مرسلة", className: "border-sky-200 bg-sky-50 text-sky-700" },
  DELIVERED: { label: "تم التسليم", className: "border-emerald-300 bg-emerald-100 text-emerald-800" },
  CANCELLED: { label: "ملغاة", className: "border-rose-200 bg-rose-50 text-rose-700" },
  RETURNED: { label: "مسترجعة", className: "border-rose-200 bg-rose-50 text-rose-700" },
};

export function ChatOrderMentionCard({ order, onSelect }: ChatOrderMentionCardProps) {
  const statusInfo = STATUS_BADGES[order.status.toUpperCase()] ?? {
    label: order.status,
    className: "border-border bg-muted text-foreground",
  };

  return (
    <div
      dir="rtl"
      className="mt-1.5 w-full min-w-0 max-w-sm rounded-xl border bg-background/95 p-2.5 text-foreground shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Package className="size-3.5 shrink-0 text-primary" />
          <span dir="ltr" className="truncate font-bold font-mono text-foreground text-xs">
            {order.orderNumber}
          </span>
        </div>
        <Badge variant="outline" className={`shrink-0 font-semibold text-[10px] ${statusInfo.className}`}>
          {order.carrierStatusAr ?? statusInfo.label}
        </Badge>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-2.5 gap-y-1 text-[11px]">
        <div className="min-w-0 truncate font-semibold text-foreground">{order.customerName}</div>
        <div className="flex min-w-0 items-center gap-1 text-muted-foreground">
          <MapPin className="size-3 shrink-0" />
          <span className="truncate">{order.wilaya}</span>
        </div>
        <div className="min-w-0 truncate text-muted-foreground">
          {order.productName} ({order.quantity}×)
        </div>
        <div className="font-bold text-primary tabular-nums">{order.totalPayable.toLocaleString("en-US")} دج</div>
      </div>

      {(Boolean(order.trackingCode) || onSelect !== undefined) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-1.5">
          {order.trackingCode ? (
            <span dir="ltr" className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-700">
              <Truck className="size-3" />
              {order.trackingCode}
            </span>
          ) : (
            <span dir="ltr" className="font-mono text-[10px] text-muted-foreground">
              {order.phone}
            </span>
          )}

          {onSelect ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => onSelect(order)}
              className="h-6 gap-1 font-semibold text-[11px]"
            >
              <ExternalLink className="size-3" />
              <span>فتح الطلبية</span>
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
