"use client";

import * as React from "react";

import { Check, Copy, MapPin, PackageCheck, RefreshCw, Search, Truck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { StaffOrderQueueItem } from "@/lib/team/confirmation-team";

interface ConfirmDeskTrackingTabProps {
  trackingOrders: StaffOrderQueueItem[];
  syncingOrderId: string | null;
  onSyncTracking: (orderId: string) => Promise<void>;
  onAddRemark: (orderId: string) => void;
}

function getCarrierBadgeStyle(carrierStatus?: string | null, status?: string): string {
  const s = String(carrierStatus ?? status ?? "").toLowerCase();
  if (s.includes("livred") || s.includes("livre") || s.includes("delivered")) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (s.includes("retour") || s.includes("return") || s.includes("cancel")) {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }
  if (s.includes("en_livraison") || s.includes("station") || s.includes("shipped")) {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  return "border-amber-200 bg-amber-50 text-amber-700";
}

export function ConfirmDeskTrackingTab({
  trackingOrders,
  syncingOrderId,
  onSyncTracking,
  onAddRemark,
}: ConfirmDeskTrackingTabProps) {
  const [query, setQuery] = React.useState("");
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return trackingOrders;
    return trackingOrders.filter((o) =>
      [o.orderNumber, o.trackingCode ?? "", o.customerName, o.wilaya, o.courierName ?? "", o.carrierStatusAr ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [trackingOrders, query]);

  const handleCopy = async (code: string, id: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="flex flex-col gap-3 border-b bg-muted/20 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 font-bold text-base">
            <Truck className="size-4 text-primary" />
            تتبع الشحنات والطرود ({filtered.length})
          </CardTitle>
          <CardDescription className="text-xs">
            مراقبة الطرود المرسلة لشركات التوصيل وتحديث حالتها الحية لمتابعة الزبائن.
          </CardDescription>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث برقم التتبع، الطلب، الولاية..."
            className="h-9 bg-background ps-8 text-xs"
          />
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-12 text-center">
            <PackageCheck className="mb-2 size-8 text-muted-foreground/60" />
            <p className="font-semibold text-foreground text-sm">لا توجد شحنات قيد التتبع مطابقة</p>
            <p className="mt-1 text-muted-foreground text-xs">
              ستظهر هنا الطلبيات بمجرد إرسالها إلى شركة التوصيل عبر زر «إرسال».
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {filtered.map((order) => {
              const isSyncing = syncingOrderId === order.id;
              const lastRemark =
                Array.isArray(order.remarks) && order.remarks.length > 0
                  ? String((order.remarks[order.remarks.length - 1] as { text?: string }).text ?? "")
                  : "";
              return (
                <div
                  key={order.id}
                  className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span dir="ltr" className="rounded bg-muted px-2 py-0.5 font-bold font-mono text-xs">
                          {order.orderNumber}
                        </span>
                        {order.trackingCode ? (
                          <button
                            type="button"
                            onClick={() => void handleCopy(order.trackingCode ?? "", order.id)}
                            className="inline-flex items-center gap-1 rounded border bg-primary/5 px-2 py-0.5 font-mono font-semibold text-primary text-xs hover:bg-primary/10"
                            title="نسخ رمز التتبع"
                          >
                            <span dir="ltr">{order.trackingCode}</span>
                            {copiedId === order.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                          </button>
                        ) : null}
                      </div>

                      <Badge
                        variant="outline"
                        className={`font-semibold text-[11px] ${getCarrierBadgeStyle(order.carrierStatus, order.status)}`}
                      >
                        {order.carrierStatusAr ?? order.status}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                      <div className="min-w-0 truncate font-semibold text-foreground">{order.customerName}</div>
                      <div className="flex min-w-0 items-center gap-1 text-muted-foreground">
                        <MapPin className="size-3 shrink-0" />
                        <span className="truncate">
                          {order.wilaya} — {order.commune}
                        </span>
                      </div>
                      <div className="min-w-0 truncate text-muted-foreground">
                        الناقل:{" "}
                        <span className="font-semibold text-foreground">{order.courierName ?? "Redex / EcoTrack"}</span>
                      </div>
                      <div className="min-w-0 font-bold text-primary">
                        {order.totalPayable.toLocaleString("en-US")} دج
                      </div>
                    </div>

                    {lastRemark ? (
                      <p className="line-clamp-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                        آخر ملاحظة: {lastRemark}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => onAddRemark(order.id)}
                    >
                      إضافة ملاحظة
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSyncing}
                      onClick={() => void onSyncTracking(order.id)}
                      className="h-8 gap-1.5 font-semibold text-xs"
                    >
                      <RefreshCw className={`size-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                      تحديث التتبع الحي
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
