"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { format, parseISO } from "date-fns";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Compass,
  History,
  MapPin,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Truck,
  User,
  Warehouse,
  XCircle,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

import { OrderPushDialog } from "@/app/(main)/dashboard/ecommerce/_components/order-push-dialog";
import { OrderSwitchDialog } from "@/app/(main)/dashboard/ecommerce/_components/order-switch-dialog";
import {
  type OrderRow,
  resolveOperationalOrderBucket,
} from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import {
  getAvailableTransitions,
  STATUS_LABELS_AR,
} from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/status-transitions";
import { ShipmentTrackingPanel } from "@/app/(main)/dashboard/ecommerce/_components/shipment-tracking-panel";
import { AlgeriaMap } from "@/app/(main)/dashboard/logistics/_components/algeria-map";
import { confirmAction } from "@/components/confirm-action-host";
import { OrderWhatsAppButton } from "@/components/conversion/order-whatsapp-button";
import {
  ACTION_EASE_OUT,
  AnimatedCopyIcon,
  AnimatedStageContainer,
  TAB_INDICATOR_SPRING,
} from "@/components/orders/animated-stage-container";
import { OrderDetailSkeleton } from "@/components/orders/order-detail-skeleton";
import { OrderLiveParcelTracker, useOrderLiveCourierTracking } from "@/components/orders/order-live-parcel-tracker";
import { OrderQuickControlDeck } from "@/components/orders/order-quick-control-deck";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import {
  BISKRA_ORIGIN_HUB,
  calculateGeodesicDistance,
  extractSwitchedOrderDetails,
  extractWilayaCode,
  WILAYA_POINTS_MAP,
} from "@/data/geoalgeria/geo-helper";
import { formatAttributionSourceLabel } from "@/lib/analytics/campaign-profitability";
import {
  navigateWithOrderTransition,
  readOrderDetailSnapshot,
  seedOrderDetailSnapshot,
} from "@/lib/navigation/order-detail-navigation";
import { extractEditableOrderItems, shortenLongToken } from "@/lib/order-items";
import { mapOrvaOrderToOrderRow } from "@/lib/orders/order-row-mapper";
import { formatDzd, normalizeOrvaOrder, orvaRequestJson } from "@/lib/orva-api";
import { useOrvaOrders } from "@/lib/use-orva-orders";
import { getWorkspaceOrdersRepository, workspaceConvertedOrdersUrl } from "@/lib/workspace/workspace-api";

interface OrderDetailRouteViewProps {
  orderId: string;
  workspace: "admin" | "member";
}

type SectionId = "section-summary" | "section-route-map" | "section-tracking-customer" | "section-items-history";

const SMART_SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: "section-summary", label: "ملخص الطلبية" },
  { id: "section-route-map", label: "خريطة مسار الإرسال" },
  { id: "section-tracking-customer", label: "التتبع والعميل" },
  { id: "section-items-history", label: "المنتجات والسجل" },
];

const EASE_OUT_CINEMATIC = [0.22, 1, 0.36, 1] as const;

function formatDateLabel(dateStr?: string): string {
  if (!dateStr) return "—";
  try {
    const d = parseISO(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return format(d, "dd MMM yyyy — HH:mm");
  } catch {
    return String(dateStr);
  }
}

function resolveStatusBadge(order: OrderRow): { label: string; className: string } {
  const bucket = resolveOperationalOrderBucket(order);

  if (bucket === "Cancelled") {
    return { label: "ملغاة (Cancelled)", className: "border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-300" };
  }
  if (bucket === "Delivered") {
    return {
      label: "مسلّمة (Delivered)",
      className: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    };
  }
  if (bucket === "Returned") {
    return {
      label: "مرتجعة (Returned)",
      className: "border-orange-600/30 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    };
  }
  if (bucket === "Shipped") {
    return {
      label: "مشحونة (Shipped)",
      className: "border-purple-600/30 bg-purple-500/10 text-purple-700 dark:text-purple-300",
    };
  }
  if (bucket === "Pushed to Redex") {
    return {
      label: "جاهز للإرسال (Courier)",
      className: "border-cyan-600/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
    };
  }
  if (bucket === "Confirmed") {
    return {
      label: "مؤكدة (Confirmed)",
      className: "border-blue-600/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    };
  }
  return {
    label: "قيد الانتظار (Pending)",
    className: "border-amber-600/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  };
}

export function OrderDetailRouteView({ orderId, workspace }: OrderDetailRouteViewProps) {
  const router = useRouter();
  const { orders, isLoading, refresh } = useOrvaOrders();
  const [snapshotOrder, setSnapshotOrder] = React.useState<OrderRow | null>(() => readOrderDetailSnapshot(orderId));
  const [convertedOrderFallback, setConvertedOrderFallback] = React.useState<OrderRow | null>(null);
  const [optimisticOrderPatch, setOptimisticOrderPatch] = React.useState<OrderRow | null>(null);
  const [justPushedMeta, setJustPushedMeta] = React.useState<{
    orderId: string;
    trackingCode: string;
    pushedAtIso: string;
  } | null>(null);
  const [statusBusy, setStatusBusy] = React.useState(false);
  const [pushDialogOpen, setPushDialogOpen] = React.useState(false);
  const [switchDialogOpen, setSwitchDialogOpen] = React.useState(false);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [activeSection, setActiveSection] = React.useState<SectionId>("section-summary");

  React.useEffect(() => {
    const snap = readOrderDetailSnapshot(orderId);
    if (snap) setSnapshotOrder(snap);
    setOptimisticOrderPatch(null);
  }, [orderId]);

  const allMappedOrders = React.useMemo(() => orders.map((item) => mapOrvaOrderToOrderRow(item)), [orders]);

  const liveMatchedOrder = React.useMemo(
    () => allMappedOrders.find((row) => row.id === orderId) ?? null,
    [allMappedOrders, orderId],
  );

  // Also check converted orders scope if not present in active orders list
  React.useEffect(() => {
    if (isLoading || liveMatchedOrder) return;
    let cancelled = false;
    orvaRequestJson<{ orders?: unknown[] }>(workspaceConvertedOrdersUrl(workspace))
      .then((res) => {
        if (cancelled || !Array.isArray(res?.orders)) return;
        for (const item of res.orders) {
          const normalized = normalizeOrvaOrder(item);
          if (normalized && normalized.id === orderId) {
            setConvertedOrderFallback(mapOrvaOrderToOrderRow(normalized));
            break;
          }
        }
      })
      .catch(() => {
        /* fallback order rendering remains active without product images */
      });
    return () => {
      cancelled = true;
    };
  }, [isLoading, liveMatchedOrder, orderId, workspace]);

  const baseOrder = liveMatchedOrder ?? convertedOrderFallback ?? snapshotOrder;
  const order = React.useMemo(() => {
    if (!baseOrder) return optimisticOrderPatch;
    if (!optimisticOrderPatch || optimisticOrderPatch.id !== baseOrder.id) return baseOrder;
    const baseRaw =
      baseOrder.rawOrder && typeof baseOrder.rawOrder === "object"
        ? (baseOrder.rawOrder as Record<string, unknown>)
        : {};
    const patchRaw =
      optimisticOrderPatch.rawOrder && typeof optimisticOrderPatch.rawOrder === "object"
        ? (optimisticOrderPatch.rawOrder as Record<string, unknown>)
        : {};
    return {
      ...baseOrder,
      ...optimisticOrderPatch,
      rawOrder: { ...baseRaw, ...patchRaw },
      redex_tracking_code: baseOrder.redex_tracking_code || optimisticOrderPatch.redex_tracking_code,
      in_redex: Boolean(baseOrder.in_redex || optimisticOrderPatch.in_redex),
      courierId: baseOrder.courierId || optimisticOrderPatch.courierId,
      courierName: baseOrder.courierName || optimisticOrderPatch.courierName,
      carrier_status: baseOrder.carrier_status || optimisticOrderPatch.carrier_status,
      carrier_status_ar: baseOrder.carrier_status_ar || optimisticOrderPatch.carrier_status_ar,
    };
  }, [baseOrder, optimisticOrderPatch]);

  const activeTrackingCode = order?.redex_tracking_code || order?.redex_tracking_id || "";
  const isJustPushedActive = Boolean(
    order && justPushedMeta?.orderId === order.id && justPushedMeta.trackingCode === activeTrackingCode,
  );
  const {
    liveTracking,
    syncing: trackingSyncing,
    refreshTracking,
  } = useOrderLiveCourierTracking({
    trackingCode: activeTrackingCode,
    courierId: order?.courierId,
    workspace,
    justPushed: isJustPushedActive,
  });

  const handleOrderPatched = React.useCallback(
    (patch: Partial<OrderRow>, rawPatch?: Record<string, unknown>) => {
      if (!order) return;
      React.startTransition(() => {
        const prevRaw =
          order.rawOrder && typeof order.rawOrder === "object" ? (order.rawOrder as Record<string, unknown>) : {};
        const nextRow: OrderRow = {
          ...order,
          ...patch,
          rawOrder: rawPatch ? { ...prevRaw, ...rawPatch } : prevRaw,
        };
        setOptimisticOrderPatch(nextRow);
        seedOrderDetailSnapshot(nextRow);
      });
      void refresh();
    },
    [order, refresh],
  );

  // Smart scroll section observer
  React.useEffect(() => {
    if (!order) return;
    const observers: IntersectionObserver[] = [];

    for (const section of SMART_SECTIONS) {
      const el = document.getElementById(section.id);
      if (!el) continue;
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setActiveSection(section.id);
            }
          }
        },
        { rootMargin: "-25% 0px -60% 0px", threshold: 0.05 },
      );
      observer.observe(el);
      observers.push(observer);
    }

    return () => {
      for (const observer of observers) {
        observer.disconnect();
      }
    };
  }, [order]);

  const scrollToSection = React.useCallback((id: SectionId) => {
    const el = document.getElementById(id);
    if (!el) return;
    setActiveSection(id);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const copyValue = React.useCallback((key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  }, []);

  const backHref = workspace === "member" ? "/confirm-desk/orders/" : "/dashboard/orders/";
  const overviewHref = workspace === "member" ? "/confirm-desk/" : "/dashboard/ecommerce/";

  const handleBackNavigation = React.useCallback(() => {
    navigateWithOrderTransition(router, backHref);
  }, [router, backHref]);

  const handleUpdateStatus = React.useCallback(
    async (nextStatus: string) => {
      if (!order || statusBusy) return;
      if (!getAvailableTransitions(order).includes(nextStatus)) {
        toast.add({
          title: "الحالة غير متاحة",
          description: "لا تسمح قواعد الطلبية الحالية بهذا الانتقال.",
          type: "error",
        });
        return;
      }

      if (nextStatus === "cancelled" || nextStatus === "returned") {
        const confirmed = await confirmAction({
          title: nextStatus === "cancelled" ? "إلغاء الطلبية" : "تسجيل مرتجع",
          description:
            nextStatus === "cancelled"
              ? `هل تريد إلغاء الطلبية ${order.id}؟`
              : `تأكيد تسجيل الطلبية ${order.id} كمرتجعة؟`,
          confirmLabel: nextStatus === "cancelled" ? "إلغاء الطلبية" : "تسجيل مرتجع",
        });
        if (!confirmed) return;
      }

      setStatusBusy(true);
      try {
        await getWorkspaceOrdersRepository(workspace).updateOrderStatus(order.id, nextStatus);
        React.startTransition(() => {
          const patched: OrderRow = { ...order, status: nextStatus };
          setOptimisticOrderPatch(patched);
          seedOrderDetailSnapshot(patched);
        });
        toast.add({
          title: "تم تحديث الحالة",
          description: `الحالة الجديدة: ${STATUS_LABELS_AR[nextStatus] ?? nextStatus}.`,
          type: "success",
        });
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
        await refresh();
      } catch (err) {
        toast.add({
          title: "تعذر تحديث الحالة",
          description: err instanceof Error ? err.message : "حاول مجدداً.",
          type: "error",
        });
      } finally {
        setStatusBusy(false);
      }
    },
    [order, statusBusy, workspace, refresh],
  );

  if (!order && isLoading) {
    return <OrderDetailSkeleton />;
  }

  if (!order) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 py-20 text-center" dir="rtl">
        <Package className="size-10 text-muted-foreground/50" />
        <div className="space-y-1">
          <h1 className="font-semibold text-xl">الطلبية غير موجودة</h1>
          <p className="text-muted-foreground text-sm">
            لم يتم العثور على سجل بالمعرّف <span dir="ltr">{orderId}</span> أو تم حذفه.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" onClick={handleBackNavigation} className="gap-1.5">
            <ArrowRight className="size-4" />
            <span>العودة إلى جدول الطلبيات</span>
          </Button>
          <Button type="button" variant="outline" onClick={() => navigateWithOrderTransition(router, overviewHref)}>
            الرئيسية
          </Button>
        </div>
      </div>
    );
  }

  const statusMeta = resolveStatusBadge(order);
  const trackingCode = order.redex_tracking_code || order.redex_tracking_id || "";
  const wilayaCode = extractWilayaCode(order.wilaya);
  const destinationPoint = wilayaCode ? (WILAYA_POINTS_MAP.get(wilayaCode) ?? null) : null;
  const distanceKm = destinationPoint
    ? Math.round(calculateGeodesicDistance(BISKRA_ORIGIN_HUB.coordinates, destinationPoint.coordinates))
    : null;
  const switchedRoute = extractSwitchedOrderDetails(order);
  const mapSelectedOrder = {
    ...order,
    redex_tracking_code: order.redex_tracking_code ?? undefined,
  };
  const lineItems = extractEditableOrderItems({
    itemsText: order.items,
    priceNum: order.priceNum ?? 0,
    shippingFeeText: order.shippingFee,
    totalText: order.total,
    rawOrder: order.rawOrder as Record<string, unknown> | undefined,
  });
  const transitions = getAvailableTransitions(order);
  const bucket = resolveOperationalOrderBucket(order);
  const isTerminal = bucket === "Delivered" || bucket === "Cancelled" || bucket === "Returned";
  const sentToCourier = Boolean(order.in_redex || trackingCode);

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-3 pb-14 md:px-6" dir="rtl">
        {/* Sticky Smart Scroll Anchor Bar (offsets cleanly below sticky dashboard header) */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: EASE_OUT_CINEMATIC }}
          className="sticky top-2 z-30 [html[data-navbar-style=sticky]_&]:top-14 flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-background/90 px-3 py-2 shadow-sm backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleBackNavigation}
              className="min-h-9 sm:min-h-7 gap-1.5 text-xs"
            >
              <ArrowRight className="size-3.5" />
              <span>العودة للطلبيات</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => navigateWithOrderTransition(router, overviewHref)}
              className="min-h-9 sm:min-h-7 text-muted-foreground text-xs"
            >
              الرئيسية
            </Button>
          </div>

          <nav
            className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0"
            aria-label="التنقل الذكي داخل الطلبية"
          >
            {SMART_SECTIONS.map((sec) => {
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-current={isActive ? "location" : undefined}
                  onClick={() => scrollToSection(sec.id)}
                  className={`relative min-h-9 sm:min-h-7 shrink-0 rounded-full px-3 py-1 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring ${
                    isActive
                      ? "font-medium text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {isActive ? (
                    <motion.span
                      layoutId="order-detail-active-section-pill"
                      transition={TAB_INDICATOR_SPRING}
                      className="absolute inset-0 rounded-full bg-primary shadow-xs"
                    />
                  ) : null}
                  <span className="relative z-10 whitespace-nowrap">{sec.label}</span>
                </button>
              );
            })}
          </nav>
        </motion.div>

        {/* Section 1: Hero Header & Quick Actions */}
        <motion.section
          id="section-summary"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE_OUT_CINEMATIC }}
          className="scroll-mt-28"
        >
          <Card className="overflow-hidden border-primary/15">
            <CardHeader className="gap-4 bg-muted/30">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-xl sm:text-2xl font-bold tracking-tight">
                      طلبية {order.customer || "عميل"}
                    </CardTitle>
                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        key={statusMeta.label}
                        initial={{ opacity: 0, scale: 0.96, y: 3 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.97, y: -3, transition: { duration: 0.12 } }}
                        transition={{ duration: 0.22, ease: ACTION_EASE_OUT }}
                        className="inline-flex"
                      >
                        <Badge variant="outline" className={statusMeta.className}>
                          {statusMeta.label}
                        </Badge>
                      </motion.span>
                    </AnimatePresence>
                    {order.isSwitched ? (
                      <Badge
                        variant="outline"
                        className="border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      >
                        طلبية محوّلة
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-muted-foreground text-xs">
                    <button
                      type="button"
                      onClick={() => copyValue("orderId", order.id)}
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 font-mono text-foreground transition-[background-color,scale] duration-150 ease-out hover:bg-muted enabled:active:scale-[0.96]"
                      dir="ltr"
                    >
                      <span>{order.id}</span>
                      <AnimatedCopyIcon copied={copiedKey === "orderId"} className="size-3" />
                    </button>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="size-3.5" />
                      <span>{formatDateLabel(order.date)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                      <span>الإجمالي COD:</span>
                      <span className="tabular-nums">{order.total}</span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <OrderWhatsAppButton orderId={order.id} mode={workspace} />
                  {!isTerminal ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSwitchDialogOpen(true)}
                      className="gap-1.5"
                    >
                      <RefreshCw className="size-3.5" />
                      <span>تحويل</span>
                    </Button>
                  ) : null}
                  {!sentToCourier && !isTerminal ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setPushDialogOpen(true)}
                      className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <Truck className="size-3.5" />
                      <span>إرسال للتوصيل</span>
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Outcome status transitions row */}
              {transitions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
                  <span className="ml-1 text-muted-foreground text-xs">تغيير الحالة:</span>
                  {transitions.includes("confirmed") ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={statusBusy}
                      onClick={() => void handleUpdateStatus("confirmed")}
                      className="gap-1 border-blue-500/40 text-blue-700 hover:bg-blue-500/10 dark:text-blue-300"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>تأكيد</span>
                    </Button>
                  ) : null}
                  {transitions.includes("delivered") ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={statusBusy}
                      onClick={() => void handleUpdateStatus("delivered")}
                      className="gap-1 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>مستلمة</span>
                    </Button>
                  ) : null}
                  {transitions.includes("returned") ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={statusBusy}
                      onClick={() => void handleUpdateStatus("returned")}
                      className="gap-1 border-orange-500/40 text-orange-700 hover:bg-orange-500/10 dark:text-orange-300"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>مرتجعة</span>
                    </Button>
                  ) : null}
                  {transitions.includes("cancelled") ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={statusBusy}
                      onClick={() => void handleUpdateStatus("cancelled")}
                      className="gap-1 border-red-500/40 text-red-700 hover:bg-red-500/10 dark:text-red-300"
                    >
                      <XCircle className="size-3.5" />
                      <span>إلغاء</span>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardHeader>
          </Card>
        </motion.section>

        {/* Section 2: Delivery Route Map + Origin-to-Destination Telemetry (Delayed Reveal) */}
        <motion.section
          id="section-route-map"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.58, delay: 0.14, ease: EASE_OUT_CINEMATIC }}
          className="scroll-mt-28 grid grid-cols-1 items-start gap-4 lg:grid-cols-12"
        >
          <Card className="lg:col-span-4 flex flex-col justify-start">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Compass className="size-4 text-primary" />
                  <CardTitle className="text-base">مسار الإرسال والتحكم</CardTitle>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  تحكم فوري
                </Badge>
              </div>
              <CardDescription className="text-xs">تواصل، تعديل العميل والمنتجات والخصم، ومسار التوصيل</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <OrderQuickControlDeck
                order={order}
                trackingCode={trackingCode}
                sentToCourier={sentToCourier}
                isTerminal={isTerminal}
                statusBusy={statusBusy}
                workspace={workspace}
                onOpenPushDialog={() => setPushDialogOpen(true)}
                onOpenSwitchDialog={() => setSwitchDialogOpen(true)}
                onUpdateStatus={handleUpdateStatus}
                onOrderPatched={handleOrderPatched}
                onOrderDeleted={handleBackNavigation}
              />

              <div className="rounded-xl border bg-muted/30 p-2.5 space-y-2">
                <div className="flex items-start gap-2.5">
                  <Warehouse className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <div>
                    <div className="text-muted-foreground">نقطة الانطلاق</div>
                    <div className="font-semibold text-foreground">{BISKRA_ORIGIN_HUB.label}</div>
                  </div>
                </div>

                {switchedRoute?.previousDestination ? (
                  <div className="flex items-start gap-2.5 border-r-2 border-amber-500/50 pr-2">
                    <Navigation className="mt-0.5 size-4 shrink-0 text-amber-600" />
                    <div>
                      <div className="text-muted-foreground">نقطة التحويل السابقة</div>
                      <div className="font-medium text-foreground">
                        {switchedRoute.previousDestination.recipientName
                          ? switchedRoute.previousDestination.recipientName
                          : "—"}
                      </div>
                      <div className="text-muted-foreground">
                        {switchedRoute.previousDestination.wilayaName
                          ? switchedRoute.previousDestination.wilayaName
                          : "—"}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div>
                    <div className="text-muted-foreground">وجهة التسليم الحالية</div>
                    <div className="font-semibold text-foreground">{order.wilaya || "—"}</div>
                    <div className="text-muted-foreground">{order.commune || "—"}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border p-2.5">
                  <div className="text-muted-foreground text-[11px]">المسافة المباشرة</div>
                  <div className="mt-0.5 font-semibold text-sm tabular-nums">
                    {distanceKm !== null ? `${distanceKm.toLocaleString("en-US")} كم` : "غير محددة"}
                  </div>
                </div>
                <div className="rounded-xl border p-2.5">
                  <div className="text-muted-foreground text-[11px]">رسوم الشحن</div>
                  <div className="mt-0.5 font-semibold text-sm tabular-nums">{order.shippingFee || "0 د.ج"}</div>
                </div>
              </div>

              <div className="rounded-xl border p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">نوع التسليم</span>
                  <span className="font-medium">{order.deliveryType || "—"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">شركة التوصيل</span>
                  <span className="font-medium">{order.courierName || (sentToCourier ? "متصل" : "لم يُرسل بعد")}</span>
                </div>
                {trackingCode ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-muted-foreground">رمز التتبع</span>
                    <button
                      type="button"
                      onClick={() => copyValue("tracking", trackingCode)}
                      className="inline-flex items-center gap-1 font-mono text-foreground transition-[color,scale] duration-150 ease-out hover:text-primary enabled:active:scale-[0.96]"
                      dir="ltr"
                    >
                      <span>{trackingCode}</span>
                      <AnimatedCopyIcon copied={copiedKey === "tracking"} className="size-3" />
                    </button>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <div className="lg:col-span-8">
            <AlgeriaMap
              compactRouteView
              orders={[mapSelectedOrder]}
              selectedWilayaCode={wilayaCode}
              onSelectWilaya={() => {
                /* route map intentionally focuses on this single order */
              }}
              selectedOrder={mapSelectedOrder}
            />
          </div>
        </motion.section>

        {/* Section 3: Live Tracking & Customer / Attribution Info (Delayed Reveal) */}
        <motion.section
          id="section-tracking-customer"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.58, delay: 0.24, ease: EASE_OUT_CINEMATIC }}
          className="scroll-mt-28 grid grid-cols-1 items-start gap-4 lg:grid-cols-12"
        >
          <Card className="lg:col-span-6 overflow-hidden">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Truck className="size-4 text-primary" />
                  <CardTitle className="text-base">التتبع المباشر ومحطات الطرد</CardTitle>
                </div>
                {trackingCode ? (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                  >
                    تتبع حي مفعل
                  </Badge>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              <AnimatedStageContainer stageKey={trackingCode ? `tracked:${trackingCode}` : "unpushed"}>
                {trackingCode ? (
                  <OrderLiveParcelTracker
                    order={order}
                    trackingCode={trackingCode}
                    distanceKm={distanceKm}
                    workspace={workspace}
                    justPushed={isJustPushedActive}
                    pushedAtIso={justPushedMeta?.orderId === order.id ? justPushedMeta.pushedAtIso : null}
                    liveTracking={liveTracking}
                    syncing={trackingSyncing}
                    onRefreshTracking={() => refreshTracking()}
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-muted/20 px-4 py-10 text-center text-muted-foreground text-xs">
                    <div className="flex size-11 items-center justify-center rounded-2xl border bg-background shadow-2xs">
                      <Truck className="size-5 text-muted-foreground/75" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-medium text-foreground text-sm">
                        لم يتم دفع هذه الطلبية إلى شركة التوصيل بعد.
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        بمجرد الإرسال، ستتحول البطاقة مباشرة إلى خريطة التتبع الحية ومحطات الطرد من مركز{" "}
                        {BISKRA_ORIGIN_HUB.name_ar} إلى {order.wilaya || "وجهة العميل"}.
                      </p>
                    </div>
                    {!isTerminal ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setPushDialogOpen(true)}
                        className="mt-0.5 gap-1.5 transition-[background-color,border-color,scale] duration-150 ease-out hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-700 enabled:active:scale-[0.96] dark:hover:text-emerald-300"
                      >
                        <Send className="size-3.5" />
                        <span>إرسال إلى التوصيل الآن</span>
                      </Button>
                    ) : null}
                  </div>
                )}
              </AnimatedStageContainer>
            </CardContent>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader>
              <div className="flex items-center gap-2">
                <User className="size-4 text-primary" />
                <CardTitle className="text-base">بيانات العميل والمخاطرة والإسناد</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between border-b pb-2.5">
                <span className="text-muted-foreground text-xs flex items-center gap-1.5">
                  <User className="size-3.5" />
                  العميل
                </span>
                <span className="font-semibold">{order.customer || "—"}</span>
              </div>
              <div className="flex items-center justify-between border-b pb-2.5">
                <span className="text-muted-foreground text-xs flex items-center gap-1.5">
                  <Phone className="size-3.5" />
                  رقم الهاتف
                </span>
                <div className="flex items-center gap-2">
                  {order.phone ? (
                    <a
                      href={`tel:${order.phone}`}
                      className="font-mono font-semibold text-primary hover:underline"
                      dir="ltr"
                    >
                      {order.phone}
                    </a>
                  ) : (
                    <span>—</span>
                  )}
                  {order.phone ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => copyValue("phone", order.phone)}
                      aria-label="نسخ رقم الهاتف"
                      className="size-9 sm:size-7 transition-[background-color,scale] duration-150 ease-out enabled:active:scale-[0.96]"
                    >
                      <AnimatedCopyIcon copied={copiedKey === "phone"} className="size-3.5 sm:size-3" />
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center justify-between border-b pb-2.5">
                <span className="text-muted-foreground text-xs flex items-center gap-1.5">
                  <ShieldAlert className="size-3.5" />
                  موثوقية الطلبية
                </span>
                <span className="font-medium text-xs sm:text-sm">
                  {order.strengthLabelAr ?? "جيدة"} (المخاطرة: {order.riskScore ?? 0})
                </span>
              </div>
              <div className="flex items-center justify-between border-b pb-2.5">
                <span className="text-muted-foreground text-xs">مصدر الإحالة</span>
                <span className="font-medium text-xs sm:text-sm">
                  {formatAttributionSourceLabel(order.attribution_source || "direct")}
                </span>
              </div>
              {order.fb_campaign_id ? (
                <div className="flex items-center justify-between gap-2 border-b pb-2.5">
                  <span className="text-muted-foreground text-xs">حملة Meta</span>
                  <span className="font-mono text-xs text-muted-foreground" dir="ltr">
                    {shortenLongToken(order.fb_campaign_id)}
                  </span>
                </div>
              ) : null}
              {order.fbclid ? (
                <div className="flex items-center justify-between gap-2 border-b pb-2.5">
                  <span className="text-muted-foreground text-xs">fbclid</span>
                  <span className="font-mono text-xs text-muted-foreground" dir="ltr">
                    {shortenLongToken(order.fbclid)}
                  </span>
                </div>
              ) : null}

              {/* Courier MAJ & Shipment Operations placed directly under Customer & Order Details */}
              <div className="pt-1">
                <AnimatedStageContainer stageKey={trackingCode ? `maj:${trackingCode}` : "maj-unpushed"}>
                  {trackingCode ? (
                    <ShipmentTrackingPanel
                      trackingCode={trackingCode}
                      courierId={order.courierId}
                      onSwitchOrder={() => setSwitchDialogOpen(true)}
                      externalData={liveTracking}
                      externalLoading={trackingSyncing}
                      onExternalRefresh={() => refreshTracking()}
                      defaultOpen
                    />
                  ) : (
                    <div className="flex items-center gap-2 rounded-xl border border-dashed bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
                      <Truck className="size-3.5 shrink-0 text-muted-foreground/75" />
                      <span>تتفعّل إجراءات الشحنة وملاحظات السائق (MAJ) هنا تلقائياً فور إرسال الطرد.</span>
                    </div>
                  )}
                </AnimatedStageContainer>
              </div>
            </CardContent>
          </Card>
        </motion.section>

        {/* Section 4: Line Items, Pricing Breakdown & Conversion History */}
        <motion.section
          id="section-items-history"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.58, delay: 0.32, ease: EASE_OUT_CINEMATIC }}
          className="scroll-mt-28 grid grid-cols-1 gap-4 lg:grid-cols-12"
        >
          <Card className={order.conversions && order.conversions.length > 0 ? "lg:col-span-7" : "lg:col-span-12"}>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Package className="size-4 text-primary" />
                <CardTitle className="text-base">المنتجات والتسعير</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {lineItems.length > 0 ? (
                <div className="divide-y rounded-xl border">
                  {lineItems.map((item, idx) => (
                    <div
                      key={`${item.productId || item.productName}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">{item.productName}</div>
                        <div className="text-xs text-muted-foreground">الكمية: {item.quantity}</div>
                      </div>
                      <div className="shrink-0 font-semibold tabular-nums">
                        {formatDzd(item.lineTotal || item.unitPrice * item.quantity)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border p-3 text-foreground">{order.items}</div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 px-3.5 py-2.5">
                <span className="text-xs sm:text-sm text-muted-foreground">
                  سعر المنتجات + التوصيل ({order.shippingFee || "0 د.ج"})
                </span>
                <span className="font-bold text-base tabular-nums">{order.total}</span>
              </div>
            </CardContent>
          </Card>

          {order.conversions && order.conversions.length > 0 ? (
            <Card className="lg:col-span-5">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <History className="size-4 text-amber-600" />
                  <CardTitle className="text-base">سجل التحويلات ({order.conversions.length})</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {order.conversions.map((c, idx) => (
                  <div
                    key={String(c.conversion_id ?? `${c.timestamp_utc ?? idx}-${idx}`)}
                    className="rounded-xl border bg-muted/30 p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>تحويل #{String(c.conversion_sequence ?? idx + 1)}</span>
                      <span>{formatDateLabel(typeof c.timestamp_utc === "string" ? c.timestamp_utc : undefined)}</span>
                    </div>
                    {typeof c.reason === "string" && c.reason ? (
                      <div className="font-medium text-foreground">{c.reason}</div>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </motion.section>

        <OrderPushDialog
          order={order}
          open={pushDialogOpen}
          onOpenChange={setPushDialogOpen}
          closeOnPushSuccess
          onOrderPushed={(updatedOrder, newTrackingCode) => {
            const pushedAtIso = new Date().toISOString();
            React.startTransition(() => {
              setOptimisticOrderPatch(updatedOrder);
              setJustPushedMeta({
                orderId: updatedOrder.id,
                trackingCode: newTrackingCode,
                pushedAtIso,
              });
              setActiveSection("section-tracking-customer");
              seedOrderDetailSnapshot(updatedOrder);
            });
            window.setTimeout(() => {
              document
                .getElementById("section-tracking-customer")
                ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }, 280);
            window.dispatchEvent(new CustomEvent("orva:orders-updated"));
            void refresh();
          }}
        />

        <OrderSwitchDialog
          order={order}
          allOrders={allMappedOrders}
          open={switchDialogOpen}
          onOpenChange={setSwitchDialogOpen}
          onOrderSwitched={() => {
            window.dispatchEvent(new CustomEvent("orva:orders-updated"));
            void refresh();
          }}
        />
      </div>
    </MotionConfig>
  );
}
