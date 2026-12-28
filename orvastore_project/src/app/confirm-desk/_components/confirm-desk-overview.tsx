"use client";

import * as React from "react";

import Link from "next/link";

import { ChevronDown, ChevronLeft, Forklift, Package, PhoneCall, RefreshCw } from "lucide-react";

import type { MemberPayoutSummary } from "@/app/confirm-desk/_data/types";
import { OrderMoneyReports } from "@/components/reports/order-money-reports";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDzd } from "@/lib/orva-api";
import type { StaffOrderQueueItem } from "@/lib/team/confirmation-team";

import { ConfirmDeskPageSkeleton } from "./confirm-desk-page-skeleton";
import { ConfirmDeskPayout } from "./confirm-desk-payout";
import { ConfirmDeskProfile } from "./confirm-desk-profile";
import { useConfirmDeskSession } from "./confirm-desk-session";

const PENDING_PREVIEW_LIMIT = 6;

export function ConfirmDeskOverview() {
  const { member, state, handleUnauthorized } = useConfirmDeskSession();
  const [payout, setPayout] = React.useState<MemberPayoutSummary | null>(null);
  const [orders, setOrders] = React.useState<StaffOrderQueueItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/confirm-desk/orders/?scope=active", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (res.status === 401 || res.status === 403) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        setError("تعذر تحميل ملخص المستحقات.");
        return;
      }
      const json = (await res.json()) as {
        payout?: MemberPayoutSummary;
        orders?: StaffOrderQueueItem[];
      };
      if (json.payout) {
        setPayout({
          deliveredCount: Number(json.payout.deliveredCount) || 0,
          openCount: Number(json.payout.openCount) || 0,
          payoutDzd: Number(json.payout.payoutDzd) || 0,
          rateDzd: Number(json.payout.rateDzd) || 100,
        });
      }
      if (Array.isArray(json.orders)) {
        setOrders(json.orders);
      }
    } catch {
      setError("تعذر تحميل ملخص المستحقات.");
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized]);

  React.useEffect(() => {
    if (state !== "signed-in") return;
    void loadOverview();
  }, [loadOverview, state]);

  const pendingOrders = React.useMemo(
    () =>
      orders.filter(
        (order) =>
          !order.isSpam &&
          !order.archived &&
          !order.trackingCode &&
          order.status !== "CONFIRMED" &&
          order.status !== "DELIVERED" &&
          order.status !== "CANCELLED" &&
          order.status !== "RETURNED" &&
          order.myOutcome !== "confirmed" &&
          order.myOutcome !== "rejected",
      ),
    [orders],
  );

  const previewOrders = pendingOrders.slice(0, PENDING_PREVIEW_LIMIT);

  if (state !== "signed-in" || !member) {
    return <ConfirmDeskPageSkeleton />;
  }

  return (
    <div className="flex flex-col gap-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold tracking-tight">نظرة عامة</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            className="min-h-11 sm:min-h-9"
            nativeButton={false}
            render={<Link prefetch={false} href="/confirm-desk/orders" />}
          >
            <Package data-icon="inline-start" />
            الطلبيات
          </Button>
          <Button
            variant="outline"
            className="min-h-11 sm:min-h-9"
            nativeButton={false}
            render={<Link prefetch={false} href="/confirm-desk/logistics" />}
          >
            <Forklift data-icon="inline-start" />
            اللوجستيك
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <PhoneCall className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <CardTitle className="truncate text-base">قائمة الاتصال</CardTitle>
            {!loading && !error ? (
              <Badge variant="secondary" className="tabular-nums">
                {pendingOrders.length}
              </Badge>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-11 shrink-0 sm:size-9"
            disabled={loading}
            aria-label="تحديث قائمة الاتصال"
            onClick={() => void loadOverview()}
          >
            <RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {loading && orders.length === 0 ? (
            <div className="flex flex-col gap-2 p-4" role="status" aria-busy="true" aria-label="جارٍ تحميل قائمة الاتصال">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : error && orders.length === 0 ? (
            <div className="p-4">
              <Alert variant="destructive">
                <AlertTitle>تعذر تحميل قائمة الاتصال</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-2">
                  <p>{error}</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 sm:min-h-9"
                    onClick={() => void loadOverview()}
                  >
                    إعادة المحاولة
                  </Button>
                </AlertDescription>
              </Alert>
            </div>
          ) : previewOrders.length === 0 ? (
            <p className="p-6 text-center text-muted-foreground text-sm">لا توجد طلبيات بانتظار الاتصال حالياً.</p>
          ) : (
            <div className="divide-y divide-border">
              {previewOrders.map((order) => {
                const target = order.id || order.orderNumber;
                const isNoAnswer = order.myOutcome === "no_answer";
                return (
                  <Link
                    key={order.id}
                    prefetch={false}
                    href={`/confirm-desk/orders/${encodeURIComponent(target)}`}
                    className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-medium text-foreground text-sm">{order.customerName}</span>
                        <span dir="ltr" className="font-mono text-muted-foreground text-xs">
                          #{order.orderNumber}
                        </span>
                        <Badge variant={isNoAnswer ? "outline" : "secondary"}>
                          {isNoAnswer ? "دون رد" : "بانتظار التأكيد"}
                        </Badge>
                      </div>
                      <span className="truncate text-muted-foreground text-xs">
                        {order.wilaya} · {order.productName}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-semibold text-foreground text-sm tabular-nums">
                        {formatDzd(order.totalPayable)}
                      </span>
                      <ChevronLeft className="size-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
              {pendingOrders.length > PENDING_PREVIEW_LIMIT ? (
                <div className="p-3">
                  <Button
                    variant="outline"
                    className="min-h-11 w-full sm:min-h-9"
                    nativeButton={false}
                    render={<Link prefetch={false} href="/confirm-desk/orders" />}
                  >
                    عرض الكل ({pendingOrders.length})
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDeskProfile member={member} />
      <ConfirmDeskPayout payout={payout} loading={loading} error={error} onRetry={() => void loadOverview()} />

      <details className="group rounded-xl border border-border bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-4 py-3 font-medium text-foreground text-sm select-none hover:bg-muted/50 group-open:rounded-b-none group-open:border-b group-open:border-border">
          <span>التقارير المالية والمستحقات</span>
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="p-4">
          <OrderMoneyReports />
        </div>
      </details>
    </div>
  );
}
