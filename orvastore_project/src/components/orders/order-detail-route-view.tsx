"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { format, parseISO } from "date-fns";
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  History,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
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
import { OrderLiveParcelTracker, useOrderLiveCourierTracking } from "@/components/orders/order-live-parcel-tracker";
import { OrderQuickControlDeck } from "@/components/orders/order-quick-control-deck";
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
  { id: "section-route-map", label: "مسار الإرسال والخريطة" },
  { id: "section-tracking-customer", label: "التتبع والعميل" },
  { id: "section-items-history", label: "المنتجات والتسعير" },
];

const EASE_OUT_CINEMATIC = [0.22, 1, 0.36, 1] as const;

function formatHeaderDate(dateStr?: string): string {
  if (!dateStr) return "—";
  try {
    const d = parseISO(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return format(d, "MMM dd, yyyy - HH:mm");
  } catch {
    return String(dateStr);
  }
}

function resolveStatusPill(order: OrderRow): {
  label: string;
  pillClass: string;
  dotClass: string;
} {
  const bucket = resolveOperationalOrderBucket(order);

  if (bucket === "Cancelled") {
    return {
      label: "ملغاة",
      pillClass: "border-[#EF4444]/40 bg-[#EF4444]/12 text-[#EF4444]",
      dotClass: "bg-[#EF4444]",
    };
  }
  if (bucket === "Delivered") {
    return {
      label: "مستلمة",
      pillClass: "border-[#10B981]/40 bg-[#10B981]/12 text-[#10B981]",
      dotClass: "bg-[#10B981]",
    };
  }
  if (bucket === "Returned") {
    return {
      label: "مرتجعة",
      pillClass: "border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]",
      dotClass: "bg-[#F59E0B]",
    };
  }
  if (bucket === "Shipped") {
    return {
      label: "قيد الشحن",
      pillClass: "border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]",
      dotClass: "bg-[#F59E0B]",
    };
  }
  if (bucket === "Pushed to Redex") {
    return {
      label: "مرحّلة للتوصيل",
      pillClass: "border-[#3B82F6]/40 bg-[#3B82F6]/12 text-[#3B82F6]",
      dotClass: "bg-[#3B82F6]",
    };
  }
  if (bucket === "Confirmed") {
    return {
      label: "مؤكدة",
      pillClass: "border-[#3B82F6]/40 bg-[#3B82F6]/12 text-[#3B82F6]",
      dotClass: "bg-[#3B82F6]",
    };
  }
  return {
    label: "قيد الانتظار",
    pillClass: "border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]",
    dotClass: "bg-[#F59E0B]",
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
        /* fallback order rendering remains active */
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
    return (
      <div
        data-content-padding="false"
        className="orva-dispatch-dark flex min-h-[calc(100dvh-3rem)] w-full flex-col items-center justify-center gap-3 px-6 py-24 text-center"
        dir="rtl"
      >
        <Loader2 className="size-7 animate-spin text-[#F97316]" />
        <p className="text-[14px] text-[#8B95A8]">جارٍ تحميل بيانات الطلبية ومسار الإرسال...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div
        data-content-padding="false"
        className="orva-dispatch-dark flex min-h-[calc(100dvh-3rem)] w-full flex-col items-center justify-center gap-4 px-6 py-20 text-center"
        dir="rtl"
      >
        <div className="grid size-12 place-items-center rounded-[8px] border border-[#1E2538] bg-[#141929]">
          <Package className="size-6 text-[#8B95A8]" />
        </div>
        <div className="space-y-1">
          <h1 className="font-bold text-[20px] text-[#E8ECF4]">الطلبية غير موجودة</h1>
          <p className="text-[14px] text-[#8B95A8]">
            لم يتم العثور على سجل بالمعرّف{" "}
            <span className="font-mono text-[#E8ECF4]" dir="ltr">
              {orderId}
            </span>{" "}
            أو تم حذفه.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={handleBackNavigation}
            className="orva-dispatch-btn inline-flex h-9 items-center gap-2 rounded-[4px] bg-[#F97316] px-4 font-semibold text-[#0A0E1A] text-[13px]"
          >
            <ArrowRight className="size-4" />
            <span>العودة إلى جدول الطلبيات</span>
          </button>
          <button
            type="button"
            onClick={() => navigateWithOrderTransition(router, overviewHref)}
            className="orva-dispatch-btn inline-flex h-9 items-center rounded-[4px] border border-[#1E2538] bg-[#141929] px-4 font-medium text-[#E8ECF4] text-[13px] hover:bg-[#1B2236]"
          >
            الرئيسية
          </button>
        </div>
      </div>
    );
  }

  const statusPill = resolveStatusPill(order);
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
  const riskScore = order.riskScore ?? 0;
  const strengthText = `${order.strengthLabelAr ?? "جيدة (طلبية جديدة)"} (المخاطرة: ${riskScore})`;
  const previewUnpushedNodes = [
    "تأكيد الطلب",
    "تسجيل الطرد",
    "مركز التوزيع",
    order.deliveryType?.includes("مكتب") ? "مكتب الاستلام" : "قيد التوصيل",
    "تم التسليم",
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-content-padding="false"
        className="orva-dispatch-dark min-h-[calc(100dvh-3rem)] w-full px-4 py-6 md:px-6 md:py-8"
        dir="rtl"
      >
        <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-8">
          {/* Compact Top Navigation Bar (8px radius, solid #141929 surface, 1px #1E2538 border) */}
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT_CINEMATIC }}
            className="orva-dispatch-card sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 px-4 py-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleBackNavigation}
                className="orva-dispatch-btn inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] px-3 font-medium text-[12px] text-[#E8ECF4] hover:border-[#2C3650] hover:bg-[#1B2236]"
              >
                <ArrowRight className="size-3.5 text-[#F97316]" />
                <span>العودة للطلبيات</span>
              </button>
              <button
                type="button"
                onClick={() => navigateWithOrderTransition(router, overviewHref)}
                className="orva-dispatch-btn inline-flex h-8 items-center rounded-[4px] px-2.5 font-medium text-[12px] text-[#8B95A8] hover:bg-[#1B2236] hover:text-[#E8ECF4]"
              >
                الرئيسية
              </button>
            </div>

            <nav className="flex flex-wrap items-center gap-1" aria-label="التنقل الذكي داخل الطلبية">
              {SMART_SECTIONS.map((sec) => {
                const isActive = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => scrollToSection(sec.id)}
                    className={`relative rounded-[4px] px-3 py-1.5 text-[12px] transition-colors duration-150 ${
                      isActive
                        ? "font-semibold text-[#0A0E1A]"
                        : "text-[#8B95A8] hover:bg-[#1B2236] hover:text-[#E8ECF4]"
                    }`}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="order-detail-active-section-pill"
                        transition={TAB_INDICATOR_SPRING}
                        className="absolute inset-0 rounded-[4px] bg-[#F97316]"
                      />
                    ) : null}
                    <span className="relative z-10">{sec.label}</span>
                  </button>
                );
              })}
            </nav>
          </motion.div>

          {/* 1. Header Section (Full Width — 24px padding, 8px radius, strict hierarchy) */}
          <motion.section
            id="section-summary"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE_OUT_CINEMATIC }}
            className="orva-dispatch-card scroll-mt-20 p-6"
          >
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              {/* Order ID + Customer Name + Status Pill Badges */}
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <h1
                      className="font-bold text-[24px] leading-tight tracking-tight text-[#E8ECF4] tabular-nums"
                      dir="ltr"
                    >
                      {order.id}
                    </h1>
                    <button
                      type="button"
                      onClick={() => copyValue("orderId", order.id)}
                      aria-label="نسخ رقم الطلبية"
                      title="نسخ رقم الطلبية"
                      className="orva-dispatch-btn grid size-8 place-items-center rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] text-[#8B95A8] hover:border-[#2C3650] hover:bg-[#1B2236] hover:text-[#E8ECF4]"
                    >
                      <AnimatedCopyIcon copied={copiedKey === "orderId"} className="size-4" />
                    </button>

                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        key={statusPill.label}
                        initial={{ opacity: 0, scale: 0.96 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
                        transition={{ duration: 0.2, ease: ACTION_EASE_OUT }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium text-[12px] ${statusPill.pillClass}`}
                      >
                        <span className={`size-1.5 rounded-full ${statusPill.dotClass}`} />
                        <span>{statusPill.label}</span>
                      </motion.span>
                    </AnimatePresence>

                    {order.isSwitched ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-3 py-1 font-medium text-[12px] text-[#F59E0B]">
                        <RefreshCw className="size-3" />
                        <span>محوّلة</span>
                      </span>
                    ) : null}
                  </div>

                  <p className="font-medium text-[16px] text-[#E8ECF4]">{order.customer || "عميل"}</p>
                </div>

                {/* Pill-Shaped Status Action Badges Row: [مستلمة ✓] [مرحّلة / مرتجعة ⟳] [إلغاء ✗] */}
                <div className="flex flex-wrap items-center gap-2">
                  {transitions.includes("confirmed") ? (
                    <button
                      type="button"
                      disabled={statusBusy}
                      onClick={() => void handleUpdateStatus("confirmed")}
                      className="orva-dispatch-btn inline-flex h-7 items-center gap-1.5 rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/12 px-3 font-medium text-[12px] text-[#3B82F6] hover:bg-[#3B82F6]/20 disabled:opacity-50"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>تأكيد</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={statusBusy || !transitions.includes("delivered")}
                    onClick={() => void handleUpdateStatus("delivered")}
                    className={`orva-dispatch-btn inline-flex h-7 items-center gap-1.5 rounded-full border px-3 font-medium text-[12px] ${
                      bucket === "Delivered"
                        ? "border-[#10B981] bg-[#10B981]/20 text-[#10B981]"
                        : transitions.includes("delivered")
                          ? "border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981] hover:bg-[#10B981]/20"
                          : "border-[#1E2538] bg-[#0A0E1A] text-[#8B95A8] opacity-55"
                    }`}
                  >
                    <Check className="size-3.5" />
                    <span>مستلمة</span>
                  </button>

                  <button
                    type="button"
                    disabled={statusBusy || (!transitions.includes("returned") && sentToCourier)}
                    onClick={() => {
                      if (transitions.includes("returned")) {
                        void handleUpdateStatus("returned");
                      } else if (!sentToCourier && !isTerminal) {
                        setPushDialogOpen(true);
                      }
                    }}
                    className={`orva-dispatch-btn inline-flex h-7 items-center gap-1.5 rounded-full border px-3 font-medium text-[12px] ${
                      bucket === "Returned" || sentToCourier
                        ? "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#F59E0B]"
                        : "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B] hover:bg-[#F59E0B]/20"
                    }`}
                  >
                    <RotateCcw className="size-3.5" />
                    <span>{transitions.includes("returned") || bucket === "Returned" ? "مرتجعة" : "مرحّلة"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={statusBusy || !transitions.includes("cancelled")}
                    onClick={() => void handleUpdateStatus("cancelled")}
                    className={`orva-dispatch-btn inline-flex h-7 items-center gap-1.5 rounded-full border px-3 font-medium text-[12px] ${
                      bucket === "Cancelled"
                        ? "border-[#EF4444] bg-[#EF4444]/20 text-[#EF4444]"
                        : transitions.includes("cancelled")
                          ? "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444] hover:bg-[#EF4444]/20"
                          : "border-[#1E2538] bg-[#0A0E1A] text-[#8B95A8] opacity-55"
                    }`}
                  >
                    <XCircle className="size-3.5" />
                    <span>إلغاء</span>
                  </button>
                </div>
              </div>

              {/* Total COD (Orange Accent) + Date + Outlined Action Buttons */}
              <div className="flex flex-col justify-between gap-4 border-t border-[#1E2538] pt-4 lg:items-end lg:border-t-0 lg:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-4 lg:flex-col lg:items-end lg:gap-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[12px] text-[#8B95A8]">إجمالي COD:</span>
                    <span className="font-bold text-[24px] leading-none text-[#F97316] tabular-nums">
                      {order.total}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-[12px] text-[#8B95A8]" dir="ltr">
                    <Calendar className="size-3.5 text-[#8B95A8]" />
                    <span className="tabular-nums">{formatHeaderDate(order.date)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <OrderWhatsAppButton
                    orderId={order.id}
                    mode={workspace}
                    className="orva-dispatch-btn h-9 rounded-[4px] border-[#1E2538] bg-[#0A0E1A] px-3.5 font-medium text-[13px] text-[#E8ECF4] hover:border-[#10B981]/50 hover:bg-[#10B981]/12 hover:text-[#10B981]"
                  />
                  {!isTerminal ? (
                    <button
                      type="button"
                      onClick={() => setSwitchDialogOpen(true)}
                      className="orva-dispatch-btn inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] px-3.5 font-medium text-[13px] text-[#E8ECF4] hover:border-[#F97316]/50 hover:bg-[#1B2236]"
                    >
                      <RefreshCw className="size-4 text-[#F97316]" />
                      <span>تحويل</span>
                    </button>
                  ) : null}
                  {!sentToCourier && !isTerminal ? (
                    <button
                      type="button"
                      onClick={() => setPushDialogOpen(true)}
                      className="orva-dispatch-btn inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#F97316] px-4 font-semibold text-[#0A0E1A] text-[13px]"
                    >
                      <Truck className="size-4" />
                      <span>إرسال للتوصيل</span>
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </motion.section>

          {/* 2. Main Content Grid (60/40 Split: Visual Left 60% [Map + Customer], Visual Right 40% [Path + Live Tracking]) */}
          <motion.section
            id="section-route-map"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08, ease: EASE_OUT_CINEMATIC }}
            className="scroll-mt-20 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
          >
            {/* Visual Right Column in RTL (40% — 2fr): C. Shipment Path Card + D. Live Tracking Card */}
            <div className="flex flex-col gap-6">
              {/* C. Shipment Path & Control Card */}
              <div className="orva-dispatch-card space-y-4 p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Compass className="size-[18px] text-[#F97316]" aria-hidden="true" />
                    <h3 className="font-medium text-[16px] text-[#E8ECF4]">مسار الإرسال والتحكم</h3>
                  </div>
                  <span className="rounded-full border border-[#1E2538] bg-[#0A0E1A] px-2.5 py-0.5 font-medium text-[11px] text-[#8B95A8]">
                    تحكم فوري
                  </span>
                </div>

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

                {/* Origin & Destination Boxes */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#8B95A8]">
                      <Warehouse className="size-3.5 text-[#F97316]" />
                      <span>نقطة الانطلاق</span>
                    </div>
                    <div className="mt-1 font-medium text-[13px] text-[#E8ECF4]">{BISKRA_ORIGIN_HUB.label}</div>
                  </div>

                  <div className="rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#8B95A8]">
                      <MapPin className="size-3.5 text-[#3B82F6]" />
                      <span>وجهة التسليم</span>
                    </div>
                    <div className="mt-1 font-medium text-[13px] text-[#E8ECF4]">{order.wilaya || "—"}</div>
                    <div className="text-[11px] text-[#8B95A8]">{order.commune || "—"}</div>
                  </div>
                </div>

                {switchedRoute?.previousDestination ? (
                  <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-2 text-[12px]">
                    <span className="inline-flex items-center gap-1.5 text-[#F59E0B]">
                      <Navigation className="size-3.5" />
                      <span>الوجهة السابقة:</span>
                    </span>
                    <span className="font-medium text-[#E8ECF4]">
                      {switchedRoute.previousDestination.recipientName ?? "—"} (
                      {switchedRoute.previousDestination.wilayaName
                        ? switchedRoute.previousDestination.wilayaName
                        : "—"}
                      )
                    </span>
                  </div>
                ) : null}

                {/* Distance & Shipping Metrics */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] p-3">
                    <div className="text-[11px] text-[#8B95A8]">المسافة</div>
                    <div className="mt-1 font-semibold text-[14px] text-[#E8ECF4] tabular-nums">
                      {distanceKm !== null ? `${distanceKm.toLocaleString("en-US")} كم` : "غير محددة"}
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] p-3">
                    <div className="text-[11px] text-[#8B95A8]">رسوم التوصيل</div>
                    <div className="mt-1 font-semibold text-[14px] text-[#F97316] tabular-nums">
                      {order.shippingFee || "0 د.ج"}
                    </div>
                  </div>
                </div>

                {/* Delivery Type & Tracking Number Data Rows */}
                <div className="divide-y divide-[#1E2538] rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] px-3.5 text-[13px]">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[#8B95A8]">نوع التوصيل</span>
                    <span className="font-medium text-[#E8ECF4]">{order.deliveryType || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[#8B95A8]">رقم التتبع</span>
                    {trackingCode ? (
                      <button
                        type="button"
                        onClick={() => copyValue("tracking", trackingCode)}
                        className="orva-dispatch-btn inline-flex items-center gap-1.5 font-mono text-[13px] text-[#E8ECF4] hover:text-[#F97316]"
                        dir="ltr"
                      >
                        <span className="font-semibold">{trackingCode}</span>
                        <AnimatedCopyIcon copied={copiedKey === "tracking"} className="size-3.5 text-[#8B95A8]" />
                      </button>
                    ) : (
                      <span className="text-[12px] text-[#8B95A8]">لم يُصدر بعد</span>
                    )}
                  </div>
                </div>
              </div>

              {/* D. Live Tracking Card */}
              <div id="section-tracking-customer" className="orva-dispatch-card scroll-mt-20 space-y-4 p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Truck className="size-[18px] text-[#F97316]" aria-hidden="true" />
                    <h3 className="font-medium text-[16px] text-[#E8ECF4]">التتبع المباشر ومحطات الطرد</h3>
                  </div>
                  {trackingCode ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/40 bg-[#10B981]/12 px-2.5 py-0.5 font-medium text-[11px] text-[#10B981]">
                      <span className="size-1.5 rounded-full bg-[#10B981]" />
                      <span>تتبع حي مفعل</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-2.5 py-0.5 font-medium text-[11px] text-[#F59E0B]">
                      <Clock className="size-3" />
                      <span>بانتظار الإرسال</span>
                    </span>
                  )}
                </div>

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
                    <div className="space-y-4">
                      {/* Preview 5-Node Horizontal Stepper in Stage 0 */}
                      <div className="rounded-[8px] border border-[#1E2538] bg-[#0A0E1A] px-3 py-4">
                        <div className="relative">
                          <div className="pointer-events-none absolute top-3.5 right-[10%] left-[10%] h-[2px] bg-[#1E2538]" />
                          <ol className="relative z-10 grid grid-cols-5 gap-1">
                            {previewUnpushedNodes.map((label, idx) => (
                              <li key={label} className="flex flex-col items-center text-center">
                                <span
                                  className={`grid size-7 place-items-center rounded-full border font-semibold text-[11px] ${
                                    idx === 0
                                      ? "border-[#F97316] bg-[#F97316] text-[#0A0E1A] ring-4 ring-[#F97316]/20"
                                      : "border-[#1E2538] bg-[#141929] text-[#8B95A8]"
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <span
                                  className={`mt-2 line-clamp-1 font-medium text-[11px] ${
                                    idx === 0 ? "text-[#F97316]" : "text-[#8B95A8]"
                                  }`}
                                >
                                  {label}
                                </span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      </div>

                      {/* Subtle Empty State Action Box */}
                      <div className="flex flex-col items-center justify-center gap-3 rounded-[8px] border border-dashed border-[#1E2538] bg-[#0A0E1A] px-4 py-6 text-center">
                        <Truck className="size-5 text-[#8B95A8]" />
                        <div className="space-y-1">
                          <p className="font-medium text-[14px] text-[#E8ECF4]">لم يتم تسجيل الطرد لدى شركة التوصيل</p>
                          <p className="text-[12px] text-[#8B95A8]">
                            أرسل الطلبية لتوليد رقم التتبع وتفعيل محطات العبور من {BISKRA_ORIGIN_HUB.name_ar} إلى{" "}
                            {order.wilaya || "وجهة العميل"}.
                          </p>
                        </div>
                        {!isTerminal ? (
                          <button
                            type="button"
                            onClick={() => setPushDialogOpen(true)}
                            className="orva-dispatch-btn inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#F97316] px-3.5 font-semibold text-[#0A0E1A] text-[12px]"
                          >
                            <Send className="size-3.5" />
                            <span>إرسال إلى التوصيل الآن</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  )}
                </AnimatedStageContainer>
              </div>
            </div>

            {/* Visual Left Column in RTL (60% — 3fr): A. Compact Map Card + B. Customer Info Card */}
            <div className="flex flex-col gap-6">
              {/* A. Compact Algeria Delivery & Shipment Map (max 300px viewport) */}
              <AlgeriaMap
                variant="order-summary"
                orders={[mapSelectedOrder]}
                selectedWilayaCode={wilayaCode}
                onSelectWilaya={() => {
                  /* single-order summary keeps focus on the active order route */
                }}
                selectedOrder={mapSelectedOrder}
              />

              {/* B. Customer Info Card + Bottom Full-Width Outlined MAJ Actions */}
              <div className="orva-dispatch-card space-y-4 p-6">
                <div className="flex items-center gap-2.5">
                  <User className="size-[18px] text-[#3B82F6]" aria-hidden="true" />
                  <h3 className="font-medium text-[16px] text-[#E8ECF4]">بيانات العميل والمخاطرة والإسناد</h3>
                </div>

                <div className="divide-y divide-[#1E2538] rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] px-4 text-[14px]">
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="inline-flex items-center gap-2 text-[#8B95A8]">
                      <User className="size-4" />
                      <span>العميل</span>
                    </span>
                    <span className="font-medium text-[#E8ECF4]">{order.customer || "—"}</span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="inline-flex items-center gap-2 text-[#8B95A8]">
                      <Phone className="size-4" />
                      <span>رقم الهاتف</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {order.phone ? (
                        <a
                          href={`tel:${order.phone}`}
                          className="font-mono font-semibold text-[#3B82F6] hover:underline"
                          dir="ltr"
                        >
                          {order.phone}
                        </a>
                      ) : (
                        <span className="text-[#8B95A8]">—</span>
                      )}
                      {order.phone ? (
                        <button
                          type="button"
                          onClick={() => copyValue("phone", order.phone)}
                          aria-label="نسخ رقم الهاتف"
                          className="orva-dispatch-btn grid size-7 place-items-center rounded-[4px] border border-[#1E2538] bg-[#141929] text-[#8B95A8] hover:border-[#2C3650] hover:bg-[#1B2236] hover:text-[#E8ECF4]"
                        >
                          <AnimatedCopyIcon copied={copiedKey === "phone"} className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="inline-flex items-center gap-2 text-[#8B95A8]">
                      <ShieldCheck className="size-4" />
                      <span>موثوقية الطلبية</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-medium text-[12px] ${
                        riskScore >= 60
                          ? "border-[#EF4444]/40 bg-[#EF4444]/12 text-[#EF4444]"
                          : riskScore >= 30
                            ? "border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]"
                            : "border-[#10B981]/40 bg-[#10B981]/12 text-[#10B981]"
                      }`}
                    >
                      {strengthText}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="text-[#8B95A8]">مصدر الإحالة</span>
                    <span className="font-medium text-[#E8ECF4]">
                      {formatAttributionSourceLabel(order.attribution_source || "direct")}
                    </span>
                  </div>

                  {order.fb_campaign_id ? (
                    <div className="flex items-center justify-between gap-4 py-3">
                      <span className="text-[#8B95A8]">حملة Meta</span>
                      <span className="font-mono text-[12px] text-[#8B95A8]" dir="ltr">
                        {shortenLongToken(order.fb_campaign_id)}
                      </span>
                    </div>
                  ) : null}

                  {order.fbclid ? (
                    <div className="flex items-center justify-between gap-4 py-3">
                      <span className="text-[#8B95A8]">fbclid</span>
                      <span className="font-mono text-[12px] text-[#8B95A8]" dir="ltr">
                        {shortenLongToken(order.fbclid)}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* Full-Width Outlined MAJ Actions at Bottom of Customer Card */}
                <div>
                  <AnimatedStageContainer stageKey={trackingCode ? `maj:${trackingCode}` : "maj-unpushed"}>
                    {trackingCode ? (
                      <ShipmentTrackingPanel
                        variant="order-summary"
                        trackingCode={trackingCode}
                        courierId={order.courierId}
                        onSwitchOrder={() => setSwitchDialogOpen(true)}
                        externalData={liveTracking}
                        externalLoading={trackingSyncing}
                        onExternalRefresh={() => refreshTracking()}
                        defaultOpen
                      />
                    ) : (
                      <button
                        type="button"
                        disabled={isTerminal}
                        onClick={() => setPushDialogOpen(true)}
                        className="orva-dispatch-btn flex min-h-10 w-full items-center justify-between gap-2 rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] px-4 py-2.5 font-medium text-[13px] text-[#E8ECF4] hover:border-[#F97316]/50 hover:bg-[#1B2236] disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Truck className="size-4 text-[#F97316]" />
                          <span>إجراءات الشحنة وملاحظات التوصيل (MAJ)</span>
                        </span>
                        <span className="text-[12px] text-[#8B95A8]">تتفعّل بعد إرسال الطرد ←</span>
                      </button>
                    )}
                  </AnimatedStageContainer>
                </div>
              </div>
            </div>
          </motion.section>

          {/* 3. Products & Pricing Section (Full Width — 24px padding, 8px radius, orange total accent) */}
          <motion.section
            id="section-items-history"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.14, ease: EASE_OUT_CINEMATIC }}
            className="scroll-mt-20 grid grid-cols-1 gap-6 lg:grid-cols-12"
          >
            <div
              className={`orva-dispatch-card space-y-4 p-6 ${
                order.conversions && order.conversions.length > 0 ? "lg:col-span-8" : "lg:col-span-12"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Package className="size-[18px] text-[#F97316]" aria-hidden="true" />
                <h2 className="font-semibold text-[18px] text-[#E8ECF4]">المنتجات والتسعير</h2>
              </div>

              {lineItems.length > 0 ? (
                <div className="divide-y divide-[#1E2538] rounded-[6px] border border-[#1E2538] bg-[#0A0E1A]">
                  {lineItems.map((item, idx) => (
                    <div
                      key={`${item.productId || item.productName}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-[14px]"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-3">
                        <span className="font-medium text-[#E8ECF4]">{item.productName}</span>
                        <span className="text-[#1E2538]">|</span>
                        <span className="text-[13px] text-[#8B95A8]">الكمية: {item.quantity}</span>
                        {item.sku ? (
                          <span
                            className="rounded-[4px] border border-[#1E2538] bg-[#141929] px-2 py-0.5 font-mono text-[11px] text-[#8B95A8]"
                            dir="ltr"
                          >
                            {item.sku}
                          </span>
                        ) : null}
                      </div>
                      <div className="shrink-0 font-semibold text-[#E8ECF4] tabular-nums">
                        {formatDzd(item.lineTotal || item.unitPrice * item.quantity)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] px-4 py-3 text-[14px] text-[#E8ECF4]">
                  {order.items || "لا توجد منتجات مسجلة"}
                </div>
              )}

              <div className="border-t border-[#1E2538] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <span className="text-[14px] text-[#8B95A8]">
                    سعر المنتجات + التوصيل ({order.shippingFee || "0 د.ج"})
                  </span>
                  <span className="font-bold text-[24px] leading-none text-[#F97316] tabular-nums">{order.total}</span>
                </div>
              </div>
            </div>

            {order.conversions && order.conversions.length > 0 ? (
              <div className="orva-dispatch-card space-y-4 p-6 lg:col-span-4">
                <div className="flex items-center gap-2.5">
                  <History className="size-[18px] text-[#F59E0B]" aria-hidden="true" />
                  <h2 className="font-semibold text-[18px] text-[#E8ECF4]">
                    سجل التحويلات ({order.conversions.length})
                  </h2>
                </div>
                <div className="space-y-3 text-[13px]">
                  {order.conversions.map((c, idx) => (
                    <div
                      key={String(c.conversion_id ?? `${c.timestamp_utc ?? idx}-${idx}`)}
                      className="space-y-1 rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] p-3"
                    >
                      <div className="flex items-center justify-between text-[12px] text-[#8B95A8]">
                        <span>تحويل #{String(c.conversion_sequence ?? idx + 1)}</span>
                        <span dir="ltr">
                          {formatHeaderDate(typeof c.timestamp_utc === "string" ? c.timestamp_utc : undefined)}
                        </span>
                      </div>
                      {typeof c.reason === "string" && c.reason ? (
                        <div className="font-medium text-[#E8ECF4]">{c.reason}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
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
      </div>
    </MotionConfig>
  );
}
