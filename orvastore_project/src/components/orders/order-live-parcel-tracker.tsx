"use client";

import * as React from "react";

import { Check, Clock, ExternalLink, Map as MapIcon, Printer, RefreshCw, Sparkles, Truck } from "lucide-react";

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
import { AnimatedCopyIcon, AnimatedStageContainer } from "@/components/orders/animated-stage-container";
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

function formatNodeStamp(iso?: string): string {
  const d = parseSafeTrackingDate(iso);
  if (!d) return "—";
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "Africa/Algiers" }).toUpperCase();
  const day = d.toLocaleString("en-US", { day: "2-digit", timeZone: "Africa/Algiers" });
  const hm = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Algiers",
  });
  return `${mon} ${day} ${hm}`;
}

function formatEtaHeadlineAr(etaIso: string, stage: ParcelLocationStage): { title: string; subtitle: string } {
  const target = parseSafeTrackingDate(etaIso);
  const formattedDate = target
    ? target.toLocaleDateString("ar-DZ", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "Africa/Algiers",
      })
    : "";

  if (stage === "delivered") {
    return {
      title: "تم التسليم بنجاح",
      subtitle: formattedDate ? `اكتمل التسليم — ${formattedDate}` : "تم تحصيل مبلغ الطلبية",
    };
  }
  if (stage === "returned") {
    return {
      title: "طرد مرتجع إلى المستودع",
      subtitle: "في مسار الإرجاع نحو مركز بسكرة",
    };
  }
  if (stage === "cancelled") {
    return {
      title: "شحنة ملغاة",
      subtitle: "توقف مسار الشحن لدى شركة التوصيل",
    };
  }

  if (!target) {
    return { title: "الوصول خلال 3 أيام", subtitle: "تقدير التوصيل القياسي" };
  }

  const diffDays = Math.max(1, Math.ceil((target.getTime() - Date.now()) / DAY_MS));
  const title =
    diffDays === 1
      ? "الوصول خلال يوم واحد"
      : diffDays === 2
        ? "الوصول خلال يومين"
        : diffDays <= 10
          ? `الوصول خلال ${diffDays} أيام`
          : `الوصول خلال ${diffDays} يوماً`;

  return {
    title,
    subtitle: formattedDate ? `الموعد المتوقع: ${formattedDate}` : "حسب المسار اللوجستي المباشر",
  };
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
  const [viewMode, setViewMode] = React.useState<"stepper" | "map">(justPushed ? "map" : "stepper");

  React.useEffect(() => {
    if (justPushed) {
      setViewMode("map");
    }
  }, [justPushed]);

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

  const etaSummary = React.useMemo(() => formatEtaHeadlineAr(model.eta, model.stage), [model.eta, model.stage]);
  const progressPercent =
    model.stops.length > 1 ? Math.min(100, Math.max(0, (model.current / (model.stops.length - 1)) * 100)) : 0;
  const activeStop = model.stops[model.current] ?? model.stops[0];

  return (
    <div className="space-y-4 text-[#E8ECF4]" dir="rtl">
      {/* Tracking Code + Refresh + Bordereau + View Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#1E2538] bg-[#0A0E1A] px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/35 bg-[#10B981]/12 px-2.5 py-0.5 font-medium text-[11px] text-[#10B981]">
            <Truck className="size-3" />
            <span>{model.courierDisplayName}</span>
          </span>
          {justPushed ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#F97316]/40 bg-[#F97316]/15 px-2 py-0.5 font-medium text-[10px] text-[#F97316]">
              <Sparkles className="size-2.5" />
              <span>تم الدفع للتو</span>
            </span>
          ) : null}
          <button
            type="button"
            onClick={handleCopyTracking}
            className="orva-dispatch-btn inline-flex items-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 py-1 font-mono text-[#E8ECF4] text-[12px] hover:border-[#2C3650] hover:bg-[#1B2236]"
            dir="ltr"
            title="نسخ رقم التتبع"
          >
            <span className="truncate font-semibold">{trackingCode}</span>
            <AnimatedCopyIcon copied={copiedTracking} className="size-3 text-[#8B95A8]" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode((prev) => (prev === "stepper" ? "map" : "stepper"))}
            className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2 font-medium text-[11px] text-[#8B95A8] hover:border-[#2C3650] hover:bg-[#1B2236] hover:text-[#E8ECF4]"
            title="تبديل عرض المسار"
          >
            <MapIcon className="size-3" />
            <span>{viewMode === "stepper" ? "خريطة المسار" : "المخطط الأفقي"}</span>
          </button>
          <button
            type="button"
            onClick={() => window.open(labelPdfUrl, "_blank", "noopener,noreferrer")}
            className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2 font-medium text-[11px] text-[#E8ECF4] hover:border-[#2C3650] hover:bg-[#1B2236]"
          >
            <Printer className="size-3 text-[#8B95A8]" />
            <span>البوردورو</span>
            <ExternalLink className="size-2.5 text-[#8B95A8]" />
          </button>
          {onRefreshTracking ? (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void onRefreshTracking()}
              title="تحديث حالة التتبع من شركة التوصيل"
              aria-label="تحديث حالة التتبع من شركة التوصيل"
              className="orva-dispatch-btn grid size-7 place-items-center rounded-[4px] border border-[#1E2538] bg-[#141929] text-[#8B95A8] hover:border-[#2C3650] hover:bg-[#1B2236] hover:text-[#E8ECF4] disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${syncing ? "animate-spin text-[#F97316]" : ""}`} />
            </button>
          ) : null}
        </div>
      </div>

      <AnimatedStageContainer stageKey={viewMode}>
        {viewMode === "stepper" ? (
          <div className="space-y-4">
            {/* Horizontal 5-Node Timeline Stepper */}
            <div className="rounded-[8px] border border-[#1E2538] bg-[#0A0E1A] px-3 py-4">
              <div className="relative">
                {/* Base Rail + Active Progress Bar (RTL right-to-left) */}
                <div className="pointer-events-none absolute top-3.5 right-[10%] left-[10%] h-[2px] bg-[#1E2538]">
                  <div
                    className="h-full bg-[#F97316] transition-[width] duration-300 ease-out"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <ol className="relative z-10 grid grid-cols-5 gap-1">
                  {model.stops.map((stop, idx) => {
                    const isCompleted = idx < model.current;
                    const isCurrent = idx === model.current;
                    const stamp = formatNodeStamp(stop.at);
                    return (
                      <li key={stop.label} className="flex flex-col items-center text-center">
                        <span
                          className={`grid size-7 place-items-center rounded-full border text-[11px] font-semibold transition-[background-color,border-color,color] duration-200 ${
                            isCurrent
                              ? "border-[#F97316] bg-[#F97316] text-[#0A0E1A] ring-4 ring-[#F97316]/20"
                              : isCompleted
                                ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                                : "border-[#1E2538] bg-[#141929] text-[#8B95A8]"
                          }`}
                        >
                          {isCompleted ? <Check className="size-3.5" /> : idx + 1}
                        </span>
                        <span
                          className={`mt-2 line-clamp-1 font-medium text-[11px] ${
                            isCurrent ? "text-[#F97316]" : isCompleted ? "text-[#E8ECF4]" : "text-[#8B95A8]"
                          }`}
                        >
                          {stop.label}
                        </span>
                        <span
                          className={`mt-1 font-mono text-[10px] tabular-nums ${
                            isCurrent ? "text-[#E8ECF4]" : "text-[#8B95A8]"
                          }`}
                          dir="ltr"
                        >
                          {stamp}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {activeStop?.detail ? (
                <div className="mt-3 border-t border-[#1E2538] pt-2.5 text-center text-[12px] text-[#8B95A8]">
                  {activeStop.detail}
                </div>
              ) : null}
            </div>

            {/* Prominent Bordered ETA Box */}
            <div
              className={`flex items-center justify-between gap-3 rounded-[8px] border px-4 py-3 ${
                model.statusOverride?.tone === "danger"
                  ? "border-[#EF4444]/45 bg-[#EF4444]/10"
                  : model.statusOverride?.tone === "warning"
                    ? "border-[#F59E0B]/45 bg-[#F59E0B]/10"
                    : model.stage === "delivered"
                      ? "border-[#10B981]/45 bg-[#10B981]/10"
                      : "border-[#F97316]/45 bg-[#0A0E1A]"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-[6px] border ${
                    model.stage === "delivered"
                      ? "border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]"
                      : "border-[#F97316]/40 bg-[#F97316]/15 text-[#F97316]"
                  }`}
                >
                  <Clock className="size-4" />
                </span>
                <div>
                  <div className="font-semibold text-[14px] text-[#E8ECF4]">
                    {model.statusOverride ? model.statusOverride.headline : etaSummary.title}
                  </div>
                  <div className="text-[12px] text-[#8B95A8]">{etaSummary.subtitle}</div>
                </div>
              </div>
              {distanceKm !== null ? (
                <span className="shrink-0 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 py-1 font-mono text-[11px] text-[#8B95A8] tabular-nums">
                  {distanceKm} كم
                </span>
              ) : null}
            </div>
          </div>
        ) : (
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
        )}
      </AnimatedStageContainer>
    </div>
  );
}
