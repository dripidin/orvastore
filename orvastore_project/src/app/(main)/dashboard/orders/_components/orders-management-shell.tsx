"use client";

import Link from "next/link";

import { BarChart3, RefreshCw, Settings2 } from "lucide-react";

import { PendingReminderKick } from "@/components/telegram/pending-reminder-kick";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

import {
  EcommerceOverviewProvider,
  useEcommerceOverview,
} from "../../ecommerce/_components/ecommerce-overview-context";
import { RecentOrders } from "../../ecommerce/_components/recent-orders";

function OrdersManagementContent() {
  const { allOrders, isRefreshing, refreshAll, formattedToday } = useEcommerceOverview();

  return (
    <div className="flex flex-col gap-4" dir="rtl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl sm:text-3xl font-bold leading-none">إدارة الطلبيات (Orders Management)</h1>
          <p className="text-muted-foreground text-sm">
            {formattedToday} • {allOrders.length.toLocaleString("en-US")} total orders
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-2">
          <Button
            nativeButton={false}
            render={<Link href="/dashboard/ecommerce" />}
            size="sm"
            variant="outline"
            className="gap-1.5"
          >
            <BarChart3 className="size-3.5" />
            <span>Store Overview</span>
          </Button>

          <Separator orientation="vertical" className="h-6" />

          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={() => void refreshAll()}
            disabled={isRefreshing}
            title="تحديث البيانات الحية"
            aria-label="Refresh Orders"
          >
            <RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>

          <Button
            nativeButton={false}
            render={<Link href="/dashboard/settings" />}
            size="icon-sm"
            variant="outline"
            title="إعدادات المتجر (Store Settings)"
            aria-label="Open Store Settings"
          >
            <Settings2 className="size-3.5" />
          </Button>
        </div>
      </div>

      <RecentOrders />
      <PendingReminderKick />
    </div>
  );
}

export function OrdersManagementShell() {
  return (
    <EcommerceOverviewProvider>
      <OrdersManagementContent />
    </EcommerceOverviewProvider>
  );
}
