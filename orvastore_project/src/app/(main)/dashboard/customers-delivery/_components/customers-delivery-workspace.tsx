"use client";

import * as React from "react";

import { AlertTriangle, CheckCircle2, Info, RefreshCw, RotateCcw, Truck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeliveryTracking } from "@/lib/delivery/use-delivery-tracking";
import type { OrvaOrder } from "@/lib/repository/types";

import { CustomerDetailsDialog } from "./customer-details-dialog";
import { CustomersOrdersTable } from "./customers-orders-table";
import { DeliveryFilters } from "./delivery-filters";
import { DeliveryKpiCards } from "./delivery-kpi-cards";
import { DeliveryTimelineDrawer } from "./delivery-timeline-drawer";

export function CustomersDeliveryWorkspace() {
  const {
    orders,
    filteredOrders,
    trackingMap,
    filters,
    setFilters,
    kpiMetrics,
    getCustomerOrders,
    isLoading,
    isSyncing,
    syncingOrderId,
    syncFeedback,
    refreshOrderTracking,
    refreshAllTracking,
    resetTrackingCache,
  } = useDeliveryTracking();

  const [selectedTimelineOrder, setSelectedTimelineOrder] = React.useState<OrvaOrder | null>(null);
  const [selectedCustomerOrders, setSelectedCustomerOrders] = React.useState<OrvaOrder[] | null>(null);

  const handleOpenTimeline = (order: OrvaOrder) => {
    setSelectedTimelineOrder(order);
  };

  const handleOpenCustomerDetails = (order: OrvaOrder) => {
    const rawPhone = (order.phone ?? "").replace(/[^\d]/g, "");
    const rawName = (order.customer ?? "").trim();
    const key = rawPhone || rawName || order.id;
    const allForCustomer = getCustomerOrders(key);
    setSelectedCustomerOrders(allForCustomer.length > 0 ? allForCustomer : [order]);
  };

  return (
    <div className="flex flex-col gap-5" dir="rtl">
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Truck className="size-4" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">الزبائن والتوصيل</h1>
          </div>
          <p className="mt-1 max-w-xl text-xs text-muted-foreground">
            متابعة استلام الزبائن ومزامنة شحنات شركات التوصيل عبر 69 ولاية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={resetTrackingCache}
            disabled={isSyncing || isLoading}
            className="h-9 cursor-pointer gap-1.5 text-xs"
            title="إعادة ضبط بيانات التتبع التجريبية إلى الإعدادات الأولية"
          >
            <RotateCcw className="size-3.5 text-muted-foreground" />
            إعادة الضبط
          </Button>

          <Button
            variant="default"
            size="sm"
            onClick={refreshAllTracking}
            disabled={isSyncing || isLoading}
            className="h-9 cursor-pointer gap-2 text-xs font-semibold shadow-xs"
          >
            <RefreshCw className={`size-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            مزامنة الشحنات
          </Button>
        </div>
      </div>

      {syncFeedback && (
        <Alert
          variant={syncFeedback.type === "error" ? "destructive" : "default"}
          className={`py-2.5 text-xs ${
            syncFeedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
              : syncFeedback.type === "info"
                ? "border-blue-500/30 bg-blue-500/10 text-blue-800 dark:text-blue-300"
                : ""
          }`}
        >
          {syncFeedback.type === "success" ? (
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
          ) : syncFeedback.type === "error" ? (
            <AlertTriangle className="size-4" />
          ) : (
            <Info className="size-4 text-blue-600 dark:text-blue-400" />
          )}
          <AlertTitle className="text-xs font-bold">
            {syncFeedback.type === "success"
              ? "اكتملت المزامنة بنجاح"
              : syncFeedback.type === "error"
                ? "تنبيه مزامنة التتبع"
                : "معلومات الشحنة"}
          </AlertTitle>
          <AlertDescription className="text-xs">{syncFeedback.message}</AlertDescription>
        </Alert>
      )}

      {isLoading && orders.length === 0 ? (
        <div data-testid="orva-skeleton" aria-busy="true" className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(["cd-kpi-1", "cd-kpi-2", "cd-kpi-3", "cd-kpi-4"] as const).map((key) => (
              <div key={key} className="space-y-2 rounded-xl border bg-card p-4">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-7 w-20" />
                <Skeleton className="h-3 w-36" />
              </div>
            ))}
          </div>
          <Skeleton className="h-14 w-full rounded-xl" />
          <div className="space-y-2.5 rounded-xl border bg-card p-4">
            {(["cd-row-1", "cd-row-2", "cd-row-3", "cd-row-4", "cd-row-5", "cd-row-6"] as const).map((key) => (
              <Skeleton key={key} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <DeliveryKpiCards metrics={kpiMetrics} />

          <DeliveryFilters
            filters={filters}
            onFiltersChange={setFilters}
            onResetFilters={() =>
              setFilters({
                searchTerm: "",
                wilayaCode: "all",
                courierId: "all",
                orvaStatus: "all",
                courierStatus: "all",
                receiptStatus: "all",
                dateRange: "all",
              })
            }
            totalFilteredCount={filteredOrders.length}
            totalOrdersCount={orders.length}
          />

          <CustomersOrdersTable
            orders={filteredOrders}
            trackingMap={trackingMap}
            onSelectOrderTimeline={handleOpenTimeline}
            onSelectCustomerDetails={handleOpenCustomerDetails}
            onRefreshTracking={refreshOrderTracking}
            syncingOrderId={syncingOrderId}
            isSyncingBulk={isSyncing}
          />
        </div>
      )}

      <DeliveryTimelineDrawer
        order={selectedTimelineOrder}
        tracking={selectedTimelineOrder ? (trackingMap.get(selectedTimelineOrder.id) ?? null) : null}
        isOpen={Boolean(selectedTimelineOrder)}
        onClose={() => setSelectedTimelineOrder(null)}
        onRefreshTracking={refreshOrderTracking}
        isSyncing={isSyncing}
      />

      <CustomerDetailsDialog
        customerOrders={selectedCustomerOrders ?? []}
        trackingMap={trackingMap}
        isOpen={Boolean(selectedCustomerOrders)}
        onClose={() => setSelectedCustomerOrders(null)}
        onSelectOrderForTimeline={handleOpenTimeline}
      />
    </div>
  );
}
