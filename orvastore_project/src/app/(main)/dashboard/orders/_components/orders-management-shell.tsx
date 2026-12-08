"use client";

import Link from "next/link";

import { BarChart3, FileSpreadsheet, RefreshCw, Settings2, Truck, Volume2, VolumeX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";
import { isMemberWorkspace, WorkspaceAudienceProvider, useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

import {
  EcommerceOverviewProvider,
  useEcommerceOverview,
} from "../../ecommerce/_components/ecommerce-overview-context";
import { RecentOrders } from "../../ecommerce/_components/recent-orders";
import { OrdersPageCommandsProvider, useOrdersPageCommands } from "./orders-page-commands";

function OrdersManagementContent() {
  const audience = useWorkspaceAudience();
  const memberWorkspace = isMemberWorkspace(audience);
  const { allOrders, isRefreshing, refreshAll, formattedToday } = useEcommerceOverview();
  const commands = useOrdersPageCommands();

  return (
    <div className="flex min-w-0 flex-col gap-4" dir="rtl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl sm:text-3xl font-bold leading-none">الطلبيات</h1>
          <p className="text-muted-foreground text-sm">
            {formattedToday} • {allOrders.length.toLocaleString("en-US")} total orders
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-2">
          {!memberWorkspace && (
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
          )}

          {!memberWorkspace && <Separator orientation="vertical" className="h-6" />}

          {commands && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={commands.onToggleSound}
                className="gap-1.5"
                title={commands.soundMuted ? "تفعيل التنبيه الصوتي" : "كتم التنبيه الصوتي"}
              >
                {commands.soundMuted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
                <span>{commands.soundMuted ? "الصوت مكتوم" : "تنبيه صوتي"}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={commands.onSyncRedex}
                disabled={commands.isSyncingRedex || commands.isLoading}
                className="gap-1.5"
                title="مزامنة حالات التتبع من Redex"
              >
                <Truck className={`size-3.5 ${commands.isSyncingRedex ? "animate-spin" : ""}`} />
                <span>مزامنة Redex</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={commands.onExport}
                className="gap-1.5"
                title="تصدير الطلبيات المعروضة"
              >
                <FileSpreadsheet className="size-3.5" />
                <span>تصدير</span>
              </Button>
            </>
          )}

          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={() => void refreshAll()}
            disabled={isRefreshing}
            title="تحديث البيانات الحية"
            aria-label="تحديث الطلبيات"
          >
            <RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>

          {!memberWorkspace && (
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
          )}
        </div>
      </div>

      <RecentOrders />
    </div>
  );
}

export function OrdersManagementShell({ workspace = "admin" }: { workspace?: WorkspaceAudience }) {
  return (
    <WorkspaceAudienceProvider audience={workspace}>
      <EcommerceOverviewProvider>
        <OrdersPageCommandsProvider>
          <OrdersManagementContent />
        </OrdersPageCommandsProvider>
      </EcommerceOverviewProvider>
    </WorkspaceAudienceProvider>
  );
}
