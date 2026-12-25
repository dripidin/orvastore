"use client";

import * as React from "react";

import { ExternalLink, Printer, RefreshCw, Sparkles, Truck } from "lucide-react";

import {
  type OrderRow,
  resolveOperationalOrderBucket,
} from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import type {
  TrackingActivityItem,
  TrackingPanelResult,
} from "@/app/(main)/dashboard/ecommerce/_components/shipment-tracking-panel";
import {
  OrderTracker,
  type OrderTrackerStatusOverride,
  parseSafeTrackingDate,
  type TrackingStop,
} from "@/components/affectui/xevrion-order-tracker";
import { AnimatedCopyIcon } from "@/components/orders/animated-stage-container";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { BISKRA_ORIGIN_HUB } from "@/data/geoalgeria/geo-helper";
import type { ParcelLocationStage } from "@/lib/couriers/types";
import { classifyParcelLocationStage } from "@/lib/delivery/courier-status-mapper";
import { orvaFetch } from "@/lib/orva-api";
import { workspaceOrdersActionUrl, workspaceOrdersApi } from "@/lib/workspace/workspace-api";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

const DAY_MS = 86_400_000;

export interface DerivedParcelTrackerModel {
  stops: TrackingStop[];
  current: number;
  eta: string;
  stage: ParcelLocationStage;
  statusOverride: OrderTrackerStatusOverride | null;
  isSwitchable: boolean;
  courierDisplayName: string;
}

function extractActivityIso(item?: TrackingActivityItem | null): string | undefined {
  if (!item) return undefined;
  const joined = [item.date, item.time].filter(Boolean).join(" ").trim();
  const parsed = parseSafeTrackingDate(joined);
  return parsed ? parsed.toISOString() : undefined;
}

export function estimateTransitDaysByDistance(distanceKm: number | null): number {
  if (distanceKm === null || !Number.isFinite(distanceKm)) return 2;
  if (distanceKm <= 260) return 1;
  if (distanceKm <= 650) return 2;
  return 3;
}

export function deriveOrderParcelTrackerModel(params: {
  order: OrderRow;
  trackingCode: string;
  distanceKm: number | null;
  liveTracking?: TrackingPanelResult | null;
  pushedAtIso?: string | null;
  now?: Date;
}): DerivedParcelTrackerModel {
  const { order, trackingCode, distanceKm, liveTracking, pushedAtIso, now = new Date() } = params;
  const nowIso = now.toISOString();

  const bucket = resolveOperationalOrderBucket(order);
  const courierDisplayName =
    order.courierName?.trim() ||
    (liveTracking?.courierId ? liveTracking.courierId.toUpperCase() : "") ||
    (order.courierId ? order.courierId.toUpperCase() : "شركة التوصيل");

  // 1. Resolve authoritative ParcelLocationStage
  let stage: ParcelLocationStage = "ready";
  if (liveTracking?.success && liveTracking.locationStage) {
    stage = liveTracking.locationStage;
  } else if (liveTracking?.success && liveTracking.status) {
    stage = classifyParcelLocationStage(liveTracking.status, liveTracking.activity);
  } else if (bucket === "Delivered") {
    stage = "delivered";
  } else if (bucket === "Returned") {
    stage = "returned";
  } else if (bucket === "Cancelled") {
    stage = "cancelled";
  } else if (order.carrier_status) {
    stage = classifyParcelLocationStage(order.carrier_status);
  } else if (bucket === "Shipped") {
    stage = "in_transit";
  } else {
    stage = "ready";
  }

  // 2. Map stage -> stop index (0..4) + optional exception headline override
  let current = 1;
  let statusOverride: OrderTrackerStatusOverride | null = null;

  switch (stage) {
    case "ready":
      current = 1;
      break;
    case "at_hub_station":
    case "in_transit":
      current = 2;
      break;
    case "out_for_delivery_driver":
      current = 3;
      break;
    case "suspended_switchable":
      current = 3;
      statusOverride = {
        headline: "شحنة معلّقة — بانتظار المتابعة",
        tone: "warning",
      };
      break;
    case "delivered":
      current = 4;
      break;
    case "returned":
      current = 4;
      statusOverride = {
        headline: "طرد مرتجع إلى المستودع",
        tone: "warning",
      };
      break;
    case "cancelled":
      current = 1;
      statusOverride = {
        headline: "شحنة ملغاة",
        tone: "danger",
      };
      break;
  }

  // 3. Resolve timestamps per stop (chronological from oldest -> latest)
  const orderedDate = parseSafeTrackingDate(order.date);
  const orderedIso = orderedDate ? orderedDate.toISOString() : nowIso;

  const chronologicalActivities = [...(liveTracking?.activity ?? [])];
  const firstScanIso = extractActivityIso(chronologicalActivities[0]);
  const midScanIso =
    chronologicalActivities.length > 1
      ? extractActivityIso(chronologicalActivities[Math.floor(chronologicalActivities.length / 2)])
      : firstScanIso;
  const latestScanIso =
    chronologicalActivities.length > 0
      ? extractActivityIso(chronologicalActivities[chronologicalActivities.length - 1])
      : undefined;

  const pushedDateObj = parseSafeTrackingDate(pushedAtIso) ?? parseSafeTrackingDate(firstScanIso) ?? orderedDate ?? now;
  const pushedIso = pushedDateObj.toISOString();

  const transitIso = current >= 2 ? (midScanIso ?? latestScanIso ?? pushedIso) : undefined;
  const deliveryOutIso = current >= 3 ? (latestScanIso ?? transitIso ?? pushedIso) : undefined;
  const terminalIso = current >= 4 ? (latestScanIso ?? nowIso) : undefined;

  const destinationShort = (order.wilaya || "وجهة الزبون").replace(/^\d+\s*-\s*/, "").trim() || "وجهة الزبون";
  const isStopDesk = Boolean(
    order.deliveryType && (order.deliveryType.includes("مكتب") || order.deliveryType.toLowerCase().includes("desk")),
  );

  // 4. Construct localized 5-stop parcel journey
  const stops: TrackingStop[] = [
    {
      label: "تأكيد الطلب",
      detail: `تم تأكيد الطلبية وتجهيزها في مركز ${BISKRA_ORIGIN_HUB.name_ar}`,
      at: orderedIso,
    },
    {
      label: "تسجيل الطرد",
      detail: `صدرت البوليصة ${trackingCode} عبر ${courierDisplayName}`,
      at: current >= 1 ? pushedIso : undefined,
    },
    {
      label: "مركز التوزيع",
      detail: liveTracking?.currentStation
        ? `العبور عبر محطة ${liveTracking.currentStation} نحو ${destinationShort}`
        : `في المسار اللوجستي من بسكرة نحو ${destinationShort}`,
      at: current >= 2 ? transitIso : undefined,
    },
    {
      label: isStopDesk ? "مكتب الاستلام" : "قيد التوصيل",
      detail:
        stage === "suspended_switchable"
          ? liveTracking?.reasons?.[0]
            ? `معلّقة: ${liveTracking.reasons[0]}`
            : "تعذر التسليم مؤقتاً — الطرد جاهز للمتابعة أو التحويل"
          : liveTracking?.driverName
            ? `مع السائق ${liveTracking.driverName}${liveTracking.driverPhone ? ` (${liveTracking.driverPhone})` : ""}`
            : isStopDesk
              ? `وصل لمكتب الاستلام (Stop-Desk) — ${order.commune || destinationShort}`
              : `خرج الطرد للتوصيل في ${order.commune || destinationShort}`,
      at: current >= 3 ? deliveryOutIso : undefined,
    },
    stage === "returned"
      ? {
          label: "مرتجع للمركز",
          detail: liveTracking?.statusAr ?? "الطرد في مسار الإرجاع نحو المستودع الرئيسي",
          at: current >= 4 ? terminalIso : undefined,
        }
      : {
          label: "تم التسليم",
          detail: `تم التسليم لـ ${order.customer || "العميل"} وتحصيل ${order.total || "قيمة الطلب"}`,
          at: current >= 4 ? terminalIso : undefined,
        },
  ];

  // 5. Compute realistic carrier ETA in Africa/Algiers
  let etaIso: string;
  const postponedRaw =
    chronologicalActivities.find((a) => a.postponedTo || a.postponed_to)?.postponedTo ??
    chronologicalActivities.find((a) => a.postponedTo || a.postponed_to)?.postponed_to;
  const postponedDate = parseSafeTrackingDate(postponedRaw);

  if (stage === "delivered" && terminalIso) {
    etaIso = terminalIso;
  } else if (postponedDate) {
    etaIso = postponedDate.toISOString();
  } else {
    const transitDays = estimateTransitDaysByDistance(distanceKm);
    const baseAnchorMs = Math.max(pushedDateObj.getTime(), now.getTime() - DAY_MS);
    etaIso = new Date(baseAnchorMs + transitDays * DAY_MS).toISOString();
  }

  const isSwitchable = Boolean(liveTracking?.isSwitchable) || stage === "suspended_switchable";

  return {
    stops,
    current,
    eta: etaIso,
    stage,
    statusOverride,
    isSwitchable,
    courierDisplayName,
  };
}

/**
 * Shared single-source live tracking hook so OrderLiveParcelTracker (right card)
 * and ShipmentTrackingPanel MAJ (left card under customer details) share one network fetch.
 */
export function useOrderLiveCourierTracking(params: {
  trackingCode: string;
  courierId?: string | null;
  workspace: WorkspaceAudience;
  justPushed?: boolean;
}) {
  const { trackingCode, courierId, workspace, justPushed = false } = params;
  const ordersApi = workspaceOrdersApi(workspace);
  const [liveTracking, setLiveTracking] = React.useState<TrackingPanelResult | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [, startTransition] = React.useTransition();

  const refreshTracking = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!trackingCode) return;
      setSyncing(true);
      try {
        const qs = new URLSearchParams({
          action: "track",
          tracking: trackingCode,
        });
        if (courierId) qs.set("courierId", courierId);
        const res = await orvaFetch(`${ordersApi}?${qs.toString()}`, {
          cache: "no-store",
          credentials: "same-origin",
          signal,
        });
        const payload = ((await res.json().catch(() => null)) ?? {
          success: false,
          error: "استجابة غير صالحة",
        }) as TrackingPanelResult;
        if (!signal?.aborted) {
          startTransition(() => {
            setLiveTracking(payload);
          });
        }
      } catch {
        if (!signal?.aborted) {
          startTransition(() => {
            setLiveTracking((prev) => prev ?? { success: false, error: "تعذر الاتصال بخدمة التتبع" });
          });
        }
      } finally {
        if (!signal?.aborted) {
          setSyncing(false);
        }
      }
    },
    [trackingCode, courierId, ordersApi],
  );

  React.useEffect(() => {
    if (!trackingCode) {
      setLiveTracking(null);
      return;
    }
    const controller = new AbortController();
    const delayMs = justPushed ? 1250 : 60;
    const timer = window.setTimeout(() => {
      void refreshTracking(controller.signal);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trackingCode, refreshTracking, justPushed]);

  return { liveTracking, syncing, refreshTracking };
}

export interface OrderLiveParcelTrackerProps {
  order: OrderRow;
  trackingCode: string;
  distanceKm: number | null;
  workspace: WorkspaceAudience;
  justPushed?: boolean;
  pushedAtIso?: string | null;
  liveTracking?: TrackingPanelResult | null;
  syncing?: boolean;
  onRefreshTracking?: () => Promise<void> | void;
}

export function OrderLiveParcelTracker({
  order,
  trackingCode,
  distanceKm,
  workspace,
  justPushed = false,
  pushedAtIso = null,
  liveTracking = null,
  syncing = false,
  onRefreshTracking,
}: OrderLiveParcelTrackerProps) {
  const [copiedTracking, setCopiedTracking] = React.useState(false);

  const model = React.useMemo(
    () =>
      deriveOrderParcelTrackerModel({
        order,
        trackingCode,
        distanceKm,
        liveTracking,
        pushedAtIso,
      }),
    [order, trackingCode, distanceKm, liveTracking, pushedAtIso],
  );

  const labelPdfUrl = React.useMemo(
    () => workspaceOrdersActionUrl(workspace, "label_pdf", `tracking=${encodeURIComponent(trackingCode)}`),
    [workspace, trackingCode],
  );

  const handleCopyTracking = React.useCallback(() => {
    navigator.clipboard
      ?.writeText(trackingCode)
      .then(() => {
        setCopiedTracking(true);
        toast.add({ title: "تم نسخ رقم التتبع", description: trackingCode, type: "success" });
        window.setTimeout(() => setCopiedTracking(false), 1600);
      })
      .catch(() => {
        toast.add({ title: "تعذر النسخ", description: "تحقق من صلاحية الحافظة", type: "error" });
      });
  }, [trackingCode]);

  return (
    <div className="space-y-3" dir="rtl">
      {/* Compact Header Strip: Courier Badge + Copyable Tracking Pill + Label Print + Sync */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-muted/30 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          >
            <Truck className="size-3" />
            <span>{model.courierDisplayName}</span>
          </Badge>
          {justPushed ? (
            <Badge variant="outline" className="gap-1 border-primary/30 bg-primary/10 text-[10px] text-primary">
              <Sparkles className="size-2.5" />
              <span>تم الدفع للتو</span>
            </Badge>
          ) : null}
          <button
            type="button"
            onClick={handleCopyTracking}
            className="inline-flex min-h-9 sm:min-h-7 items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1 font-mono text-foreground text-xs shadow-2xs transition-[background-color,border-color,scale] duration-150 ease-out hover:bg-muted enabled:active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-ring"
            dir="ltr"
            title="نسخ رقم التتبع"
            aria-label={`نسخ رقم التتبع ${trackingCode}`}
          >
            <span className="truncate font-semibold">{trackingCode}</span>
            <AnimatedCopyIcon copied={copiedTracking} className="size-3" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => window.open(labelPdfUrl, "_blank", "noopener,noreferrer")}
            className="h-9 sm:h-7 gap-1 text-xs sm:text-[11px] transition-[background-color,scale] duration-150 ease-out enabled:active:scale-[0.96]"
          >
            <Printer className="size-3.5 sm:size-3" />
            <span>البوردورو</span>
            <ExternalLink className="size-2.5 opacity-60" />
          </Button>
          {onRefreshTracking ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              disabled={syncing}
              onClick={() => void onRefreshTracking()}
              title="تحديث حالة التتبع من شركة التوصيل"
              aria-label="تحديث حالة التتبع من شركة التوصيل"
              className="size-9 sm:size-7 transition-[background-color,scale] duration-150 ease-out enabled:active:scale-[0.96]"
            >
              <RefreshCw className={`size-4 sm:size-3.5 ${syncing ? "animate-spin text-primary" : ""}`} />
            </Button>
          ) : null}
        </div>
      </div>

      {/* Affective UI Animated Street-Map Order Tracker */}
      <OrderTracker
        orderId={order.id}
        stops={model.stops}
        current={model.current}
        eta={model.eta}
        timeZone="Africa/Algiers"
        locale="ar-DZ"
        direction="rtl"
        animateFromStart={justPushed}
        statusOverride={model.statusOverride}
        className="w-full max-w-none"
      />
    </div>
  );
}
