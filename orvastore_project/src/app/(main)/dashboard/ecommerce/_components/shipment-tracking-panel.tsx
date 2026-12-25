"use client";

import * as React from "react";

import {
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  Truck,
  User,
} from "lucide-react";

import { AnimatedDisclosure } from "@/components/orders/animated-stage-container";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import type { CourierRemarkItem, ParcelLocationStage } from "@/lib/couriers/types";
import { getLocationStageLabelAr } from "@/lib/delivery/courier-status-mapper";
import { orvaFetch } from "@/lib/orva-api";
import { workspaceOrdersApi } from "@/lib/workspace/workspace-api";
import { useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

export interface TrackingActivityItem {
  date?: string;
  time?: string;
  status?: string;
  statusAr?: string;
  station?: string;
  scanLocation?: string;
  details?: string;
  reason?: string;
  driver?: string;
  postponedTo?: string;
  postponed_to?: string;
}

export interface TrackingPanelResult {
  success: boolean;
  courierId?: string;
  status?: string;
  statusAr?: string;
  normalizedStatus?: string;
  locationStage?: ParcelLocationStage;
  isSwitchable?: boolean;
  financialStatus?: string;
  currentStation?: string;
  driverName?: string;
  driverPhone?: string;
  deskInfo?: {
    deskPhone?: string;
    deskCommune?: string;
    deskAddress?: string;
    deskMapLink?: string;
  };
  remarks?: CourierRemarkItem[];
  reasons?: string[];
  activity?: TrackingActivityItem[];
  error?: string;
}

export function ShipmentTrackingPanel({
  trackingCode,
  courierId,
  onSwitchOrder,
  externalData,
  externalLoading,
  onExternalRefresh,
  defaultOpen = false,
}: {
  trackingCode: string;
  courierId?: string | null;
  onSwitchOrder?: () => void;
  externalData?: TrackingPanelResult | null;
  externalLoading?: boolean;
  onExternalRefresh?: () => Promise<void> | void;
  defaultOpen?: boolean;
}) {
  const ordersApi = workspaceOrdersApi(useWorkspaceAudience());
  const [open, setOpen] = React.useState(defaultOpen);
  const [internalLoading, setInternalLoading] = React.useState(false);
  const [internalData, setInternalData] = React.useState<TrackingPanelResult | null>(null);
  const [remarkDraft, setRemarkDraft] = React.useState("");
  const [sendingRemark, setSendingRemark] = React.useState(false);
  const [actionBusy, setActionBusy] = React.useState<string | null>(null);

  const isControlledExternally = externalData !== undefined;
  const data = isControlledExternally ? externalData : internalData;
  const loading = Boolean(externalLoading) || internalLoading;

  const load = React.useCallback(async () => {
    if (onExternalRefresh) {
      await onExternalRefresh();
      return;
    }
    setInternalLoading(true);
    try {
      const qs = new URLSearchParams({
        action: "track",
        tracking: trackingCode,
      });
      if (courierId) qs.set("courierId", courierId);
      const res = await orvaFetch(`${ordersApi}?${qs.toString()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      setInternalData((await res.json().catch(() => null)) ?? { success: false, error: "استجابة غير صالحة" });
    } catch {
      setInternalData({ success: false, error: "تعذر الاتصال بخدمة التتبع" });
    } finally {
      setInternalLoading(false);
    }
  }, [trackingCode, courierId, ordersApi, onExternalRefresh]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !data && !loading) void load();
  };

  const handleSendRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = remarkDraft.trim();
    if (!content) return;
    setSendingRemark(true);
    try {
      const res = await orvaFetch(ordersApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_remark",
          tracking: trackingCode,
          courierId: (courierId?.trim() ? courierId : undefined) ?? data?.courierId ?? "redex",
          content,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error((json?.error as string | undefined) ?? "تعذر إرسال الملاحظة لشركة التوصيل");
      }
      setRemarkDraft("");
      toast.add({ title: "تم إرسال التحديث (MAJ) لشركة التوصيل", type: "success" });
      await load();
    } catch (err: unknown) {
      toast.add({ title: "خطأ", description: err instanceof Error ? err.message : undefined, type: "error" });
    } finally {
      setSendingRemark(false);
    }
  };

  const runCourierAction = async (action: "validate_order" | "ask_return" | "valid_returns") => {
    setActionBusy(action);
    try {
      const payload: Record<string, unknown> = {
        action,
        tracking: trackingCode,
        courierId: (courierId?.trim() ? courierId : undefined) ?? data?.courierId ?? "redex",
      };
      if (action === "validate_order") payload.askCollection = 0;

      const res = await orvaFetch(ordersApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error((json?.error as string | undefined) ?? "تعذر تنفيذ الإجراء لدى شركة التوصيل");
      }
      toast.add({ title: (json.message as string | undefined) ?? "تم تنفيذ الإجراء بنجاح", type: "success" });
      await load();
    } catch (err: unknown) {
      toast.add({ title: "فشل الإجراء", description: err instanceof Error ? err.message : undefined, type: "error" });
    } finally {
      setActionBusy(null);
    }
  };

  const activity = [...(data?.activity ?? [])].reverse();
  const remarks = data?.remarks ?? [];

  return (
    <div className="rounded-xl border border-border/80 bg-muted/20 p-2.5" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          size="xs"
          variant="outline"
          aria-expanded={open}
          className="min-h-9 sm:min-h-7 gap-1.5 text-xs sm:text-[11px] transition-[background-color,scale] duration-150 ease-out enabled:active:scale-[0.96]"
          onClick={toggle}
        >
          <Truck className="size-3.5 sm:size-3 text-primary" />
          <span>إجراءات الشحنة وملاحظات التوصيل (MAJ)</span>
          <ChevronDown
            className={`size-3 text-muted-foreground transition-transform duration-200 ease-out ${open ? "rotate-180" : ""}`}
          />
        </Button>
        {open ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="size-9 sm:size-6 transition-[background-color,scale] duration-150 ease-out enabled:active:scale-[0.96]"
            onClick={() => void load()}
            disabled={loading}
            aria-label="تحديث سجل الشحنة"
          >
            <RefreshCw className={`size-3.5 sm:size-3 ${loading ? "animate-spin" : ""}`} />
          </Button>
        ) : null}
      </div>

      <AnimatedDisclosure open={open}>
        <div className="mt-2.5 space-y-3 pt-0.5 text-xs">
          {loading && !data && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> جارٍ جلب حالة الشحنة وسجل التواصل…
            </div>
          )}
          {data && !data.success && <p className="text-red-600">{data.error ?? "لا تتوفر معلومات تتبع حالياً."}</p>}
          {data?.success && (
            <>
              {/* Status + Location Stage Banner */}
              <div className="rounded-lg bg-muted/40 p-2 space-y-1.5 border">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-purple-700 dark:text-purple-300">{data.statusAr ?? data.status}</span>
                  {data.locationStage && (
                    <Badge variant="outline" className="gap-1 text-[10px]">
                      <MapPin className="size-3 text-primary" aria-hidden="true" />
                      <span>{getLocationStageLabelAr(data.locationStage)}</span>
                    </Badge>
                  )}
                </div>
                {data.currentStation && (
                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <MapPin className="size-3" /> المحطة الحالية: {data.currentStation}
                  </div>
                )}
              </div>

              {/* Driver & Desk Cards */}
              {Boolean(
                data.driverName ?? data.driverPhone ?? data.deskInfo?.deskAddress ?? data.deskInfo?.deskPhone,
              ) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Boolean(data.driverName ?? data.driverPhone) && (
                    <div className="rounded-lg border bg-emerald-500/5 border-emerald-500/20 p-2 space-y-1">
                      <div className="font-semibold text-[11px] flex items-center gap-1">
                        <User className="size-3 text-emerald-600" />
                        رجل التوصيل
                      </div>
                      <div className="font-medium">{data.driverName ?? "غير محدد بعد"}</div>
                      {data.driverPhone && (
                        <a
                          href={`tel:${data.driverPhone}`}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                          dir="ltr"
                        >
                          <Phone className="size-3" />
                          {data.driverPhone}
                        </a>
                      )}
                    </div>
                  )}

                  {data.deskInfo && Boolean(data.deskInfo.deskAddress ?? data.deskInfo.deskPhone) && (
                    <div className="rounded-lg border bg-blue-500/5 border-blue-500/20 p-2 space-y-1">
                      <div className="font-semibold text-[11px] flex items-center gap-1">
                        <Building2 className="size-3 text-blue-600" />
                        مكتب التوصيل (Stop-Desk)
                      </div>
                      {data.deskInfo.deskAddress && (
                        <div className="text-[11px] text-muted-foreground">{data.deskInfo.deskAddress}</div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {data.deskInfo.deskPhone && (
                          <a
                            href={`tel:${data.deskInfo.deskPhone}`}
                            className="font-mono text-[11px] text-primary hover:underline"
                            dir="ltr"
                          >
                            {data.deskInfo.deskPhone}
                          </a>
                        )}
                        {data.deskInfo.deskMapLink && (
                          <a
                            href={data.deskInfo.deskMapLink}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-blue-600 hover:underline"
                          >
                            خريطة المكتب ↗
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Communication Failure / Reschedule Reasons */}
              {data.reasons && data.reasons.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2">
                  <div className="font-bold text-[11px] text-amber-800 dark:text-amber-300 mb-1">
                    تنبيهات التواصل مع الزبون:
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                    {data.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Courier Actions Toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                {data.isSwitchable && onSwitchOrder && (
                  <Button
                    type="button"
                    size="xs"
                    className="min-h-9 sm:min-h-7 gap-1 bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-[11px]"
                    onClick={onSwitchOrder}
                  >
                    <RefreshCw className="size-3" />
                    تحويل الطرد المعلق + MAJ
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="min-h-9 sm:min-h-7 gap-1 text-xs sm:text-[11px]"
                  disabled={Boolean(actionBusy)}
                  onClick={() => void runCourierAction("validate_order")}
                >
                  {actionBusy === "validate_order" ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <CheckCircle2 className="size-3" />
                  )}
                  تأكيد الشحنة
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="min-h-9 sm:min-h-7 gap-1 text-xs sm:text-[11px] text-orange-700 dark:text-orange-300"
                  disabled={Boolean(actionBusy)}
                  onClick={() => void runCourierAction("ask_return")}
                >
                  {actionBusy === "ask_return" ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RotateCcw className="size-3" />
                  )}
                  طلب إرجاع
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="min-h-9 sm:min-h-7 gap-1 text-xs sm:text-[11px]"
                  disabled={Boolean(actionBusy)}
                  onClick={() => void runCourierAction("valid_returns")}
                >
                  تأكيد استلام المرتجع
                </Button>
              </div>

              {/* Two-Way MAJ Remarks Feed & Composer */}
              <div className="rounded-lg border p-2 space-y-2">
                <div className="font-semibold text-[11px] flex items-center gap-1">
                  <MessageSquarePlus className="size-3.5 text-primary" />
                  ملاحظات التوصيل المتبادلة (رجل التوصيل ⇄ المتجر) ({remarks.length})
                </div>
                {remarks.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {remarks.map((r, idx) => (
                      <div key={idx} className="rounded bg-muted/40 p-1.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                          <Badge variant="secondary" className="text-[9px] px-1 py-0">
                            {r.authorRole === "driver"
                              ? `رجل التوصيل${r.livreur ? `: ${r.livreur}` : ""}`
                              : r.authorRole === "seller"
                                ? "المتجر (MAJ)"
                                : `المركز${r.station ? `: ${r.station}` : ""}`}
                          </Badge>
                          <span>{r.createdAt || ""}</span>
                        </div>
                        <div className="mt-0.5 font-medium">{r.remarque}</div>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleSendRemark} className="flex items-center gap-2">
                  <Input
                    value={remarkDraft}
                    onChange={(e) => setRemarkDraft(e.target.value)}
                    aria-label="ملاحظة التوصيل لشركة التوصيل أو السائق"
                    placeholder="أضف تعليمات أو ملاحظة لشركة التوصيل / السائق (حتى 240 حرف)..."
                    maxLength={240}
                    className="h-9 sm:h-7 text-xs sm:text-[11px]"
                  />
                  <Button
                    type="submit"
                    size="xs"
                    className="h-9 sm:h-7 gap-1 shrink-0"
                    disabled={sendingRemark || !remarkDraft.trim()}
                  >
                    {sendingRemark ? <Loader2 className="size-3 animate-spin" /> : <Send className="size-3" />}
                    إرسال MAJ
                  </Button>
                </form>
              </div>

              {/* Timeline */}
              {activity.length === 0 ? (
                <p className="text-muted-foreground">لا يوجد سجل حركة بعد.</p>
              ) : (
                <ol className="space-y-2 border-r-2 border-purple-500/30 pr-3">
                  {activity.map((a, i) => (
                    <li key={`${a.date}-${a.time}-${i}`} className="relative">
                      <span className="-right-[17px] absolute top-1 size-2 rounded-full bg-purple-500" />
                      <div className="font-semibold">{a.statusAr || a.status}</div>
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                        <span>{[a.date, a.time].filter(Boolean).join(" ")}</span>
                        {a.station || a.scanLocation ? <span>• {a.station || a.scanLocation}</span> : null}
                        {a.driver ? (
                          <span className="inline-flex items-center gap-1">
                            <span>•</span>
                            <Truck className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            <span>{a.driver}</span>
                          </span>
                        ) : null}
                      </div>
                      {(a.postponedTo || a.postponed_to) && (
                        <div className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
                          <Clock className="size-3 shrink-0" aria-hidden="true" />
                          <span>مؤجلة إلى: {a.postponedTo || a.postponed_to}</span>
                        </div>
                      )}
                      {(a.details || a.reason) && <div className="text-[11px]">{a.reason || a.details}</div>}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      </AnimatedDisclosure>
    </div>
  );
}
