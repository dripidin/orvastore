"use client";

import { Suspense, useEffect, useState } from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { BarChart3, RefreshCw, Settings2, ShoppingBag, ShoppingCart } from "lucide-react";

import { AbandonedOrdersPanel } from "@/components/conversion/abandoned-orders-panel";
import { PendingReminderKick } from "@/components/telegram/pending-reminder-kick";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspaceAudienceProvider } from "@/lib/workspace/workspace-audience";

import {
  EcommerceOverviewProvider,
  useEcommerceOverview,
} from "../../ecommerce/_components/ecommerce-overview-context";
import { RecentOrders } from "../../ecommerce/_components/recent-orders";

function OrdersManagementContent({ workspace }: { workspace: "admin" | "member" }) {
  const { allOrders, isRefreshing, refreshAll, formattedToday } = useEcommerceOverview();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab") === "abandoned" ? "abandoned" : "orders";
  const [activeTab, setActiveTab] = useState<"orders" | "abandoned">(requestedTab);
  const showAdminLinks = workspace === "admin";

  useEffect(() => {
    setActiveTab(requestedTab);
  }, [requestedTab]);

  return (
    <div className="flex flex-col gap-4" dir="rtl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl sm:text-3xl font-bold leading-none">الطلبيات</h1>
          <p className="text-muted-foreground text-xs sm:text-sm tabular-nums">
            {formattedToday} • {allOrders.length.toLocaleString("en-US")} طلبية مسجلة
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
          {showAdminLinks ? (
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/ecommerce" />}
              size="sm"
              variant="outline"
              className="min-h-11 gap-1.5 md:min-h-8"
            >
              <BarChart3 className="size-3.5" />
              <span>الرئيسية</span>
            </Button>
          ) : null}

          {showAdminLinks ? <Separator orientation="vertical" className="h-6" /> : null}

          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            className="size-11 md:size-8"
            onClick={() => void refreshAll()}
            disabled={isRefreshing}
            title="تحديث البيانات"
            aria-label="تحديث الطلبيات"
          >
            <RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>

          {showAdminLinks ? (
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/settings" />}
              size="icon-sm"
              variant="outline"
              className="size-11 md:size-8"
              title="إعدادات المتجر"
              aria-label="إعدادات المتجر"
            >
              <Settings2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value === "orders" || value === "abandoned") setActiveTab(value);
        }}
        className="w-full"
      >
        <TabsList className="group-data-horizontal/tabs:h-auto md:group-data-horizontal/tabs:h-8">
          <TabsTrigger value="orders" className="min-h-11 gap-1.5 text-xs md:min-h-8">
            <ShoppingCart className="size-3.5" aria-hidden="true" />
            <span>الطلبيات المسجلة</span>
          </TabsTrigger>
          <TabsTrigger value="abandoned" className="min-h-11 gap-1.5 text-xs md:min-h-8">
            <ShoppingBag className="size-3.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            <span>الطلبيات المتروكة</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="orders" className="mt-4">
          <RecentOrders workspace={workspace} />
        </TabsContent>

        <TabsContent value="abandoned" className="mt-4">
          <AbandonedOrdersPanel mode={workspace} />
        </TabsContent>
      </Tabs>
      {workspace === "admin" ? <PendingReminderKick /> : null}
    </div>
  );
}

export function OrdersManagementShell({ workspace = "admin" }: { workspace?: "admin" | "member" } = {}) {
  return (
    <WorkspaceAudienceProvider audience={workspace}>
      <EcommerceOverviewProvider>
        <Suspense fallback={null}>
          <OrdersManagementContent workspace={workspace} />
        </Suspense>
      </EcommerceOverviewProvider>
    </WorkspaceAudienceProvider>
  );
}
