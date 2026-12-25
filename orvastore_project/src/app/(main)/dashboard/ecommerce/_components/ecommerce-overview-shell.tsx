"use client";

import * as React from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Cable, RefreshCw, Settings2, ShoppingBag } from "lucide-react";

import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

import {
  type EcommerceChannel,
  EcommerceOverviewProvider,
  type EcommercePeriod,
  useEcommerceOverview,
} from "./ecommerce-overview-context";
import { Inventory } from "./inventory";
import { KpiStrip } from "./kpi-strip";
import { NewOrdersSpiralCard } from "./new-orders-spiral-card";
import { TopProducts } from "./top-products";
import { TrafficSources } from "./traffic-sources";

const PERIOD_ITEMS: Array<{ value: EcommercePeriod; label: string }> = [
  { value: "all-time", label: "كل الأوقات" },
  { value: "this-month", label: "هذا الشهر" },
  { value: "last-30-days", label: "آخر 30 يوماً" },
  { value: "last-7-days", label: "آخر 7 أيام" },
  { value: "last-month", label: "الشهر الماضي" },
  { value: "year-to-date", label: "منذ بداية العام" },
];

const CHANNEL_ITEMS: Array<{ value: EcommerceChannel; label: string }> = [
  { value: "all-channels", label: "كل القنوات" },
  { value: "meta", label: "إعلانات Meta" },
  { value: "direct", label: "المتجر المباشر" },
  { value: "tiktok", label: "TikTok" },
  { value: "google", label: "Google" },
  { value: "manual", label: "واتساب / هاتف" },
];

function EcommerceOverviewContent() {
  const router = useRouter();
  const {
    period,
    setPeriod,
    channel,
    setChannel,
    filteredOrders,
    allOrders,
    isRefreshing,
    refreshAll,
    formattedToday,
  } = useEcommerceOverview();

  // Preserve compatibility with legacy bookmarks / Telegram messages linking to #orders or ?orderId=...
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("orderId");
    const hash = window.location.hash;
    if (orderId) {
      router.replace(`/dashboard/orders?orderId=${encodeURIComponent(orderId)}`);
    } else if (hash === "#orders" || hash === "#switched" || hash === "#risk") {
      router.replace(`/dashboard/orders${hash}`);
    }
  }, [router]);

  return (
    <div className="flex flex-col gap-4" dir="rtl">
      {/* المنطقة الحارة: مؤشر المتجر الحي + إجراء التنفيذ الأساسي الوحيد + أدوات التصفية */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 className="font-bold text-2xl sm:text-3xl leading-none tracking-tight">الرئيسية</h1>
            <Badge variant="success-light" size="sm">
              بث حي
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs sm:text-sm tabular-nums">
            {formattedToday} • عرض {filteredOrders.length.toLocaleString("en-US")} من أصل{" "}
            {allOrders.length.toLocaleString("en-US")} طلبية
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-start gap-2 lg:w-fit lg:justify-end">
          <Button
            nativeButton={false}
            render={<Link href="/dashboard/orders" />}
            size="sm"
            variant="default"
            className="gap-1.5"
          >
            <ShoppingBag className="size-3.5" />
            <span>الطلبيات</span>
          </Button>
          <Button
            nativeButton={false}
            render={<Link href="/dashboard/gateways" />}
            size="sm"
            variant="outline"
            className="gap-1.5"
          >
            <Cable className="size-3.5" />
            <span>البوابات</span>
          </Button>
          <Select
            items={PERIOD_ITEMS}
            value={period}
            onValueChange={(value) => {
              if (value) setPeriod(value as EcommercePeriod);
            }}
          >
            <SelectTrigger className="w-36" id="ecommerce-period" size="sm">
              <SelectValue placeholder="كل الأوقات" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {PERIOD_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            items={CHANNEL_ITEMS}
            value={channel}
            onValueChange={(value) => {
              if (value) setChannel(value as EcommerceChannel);
            }}
          >
            <SelectTrigger className="w-40" id="ecommerce-channel" size="sm">
              <SelectValue placeholder="كل القنوات" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {CHANNEL_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Separator orientation="vertical" className="hidden h-6 sm:block" />

          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={() => void refreshAll()}
            disabled={isRefreshing}
            title="تحديث البيانات"
            aria-label="تحديث البيانات"
          >
            <RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>

          <Button
            nativeButton={false}
            render={<Link href="/dashboard/settings" />}
            size="icon-sm"
            variant="outline"
            title="إعدادات المتجر"
            aria-label="إعدادات المتجر"
          >
            <Settings2 className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <KpiStrip />
        <div className="min-w-0 xl:col-span-7">
          <TrafficSources />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <NewOrdersSpiralCard />
        </div>
        <div className="min-w-0 xl:col-span-6">
          <TopProducts />
        </div>
        <div className="min-w-0 xl:col-span-6">
          <Inventory />
        </div>
      </div>
    </div>
  );
}

export function EcommerceOverviewShell() {
  return (
    <EcommerceOverviewProvider>
      <EcommerceOverviewContent />
    </EcommerceOverviewProvider>
  );
}
