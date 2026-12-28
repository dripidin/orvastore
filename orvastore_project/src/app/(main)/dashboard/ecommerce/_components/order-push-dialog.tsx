"use client";

import * as React from "react";

import Link from "next/link";

import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Package,
  Phone,
  Printer,
  Send,
  Settings,
  Truck,
  User,
} from "lucide-react";

import { AnimatedDisclosure } from "@/components/orders/animated-stage-container";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import {
  type CourierPreTemplateSettings,
  loadCourierPreTemplate,
  saveCourierPreTemplate,
} from "@/lib/couriers/courier-catalog";
import { orvaFetch } from "@/lib/orva-api";
import { getWorkspaceOrdersRepository, workspaceOrdersActionUrl } from "@/lib/workspace/workspace-api";
import { useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

import type { OrderRow } from "./recent-orders-table/schema";

interface ConfiguredCourierItem {
  id: string;
  name: string;
  nameAr: string;
  family?: string;
  baseUrl?: string;
  isActive: boolean;
  isDefault: boolean;
  supportsStopDesk: boolean;
  hasApiKey?: boolean;
  hasApiToken?: boolean;
  hasApiSecret?: boolean;
  isExternalExcelOnly?: boolean;
}

interface OrderPushDialogProps {
  order: OrderRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOrderPushed?: (updatedOrder: OrderRow, trackingCode: string, courierName: string) => void;
  /** Smoothly closes the push modal right after dispatch so the underlying page can run its live tracker transition. */
  closeOnPushSuccess?: boolean;
}

export function OrderPushDialog({
  order,
  open,
  onOpenChange,
  onOrderPushed,
  closeOnPushSuccess = false,
}: OrderPushDialogProps) {
  if (!order) return null;
  return (
    <OrderPushDialogForm
      order={order}
      open={open}
      onOpenChange={onOpenChange}
      onOrderPushed={onOrderPushed}
      closeOnPushSuccess={closeOnPushSuccess}
    />
  );
}

interface ActiveOrderPushDialogProps extends Omit<OrderPushDialogProps, "order"> {
  order: OrderRow;
}

function OrderPushDialogForm({
  order,
  open,
  onOpenChange,
  onOrderPushed,
  closeOnPushSuccess = false,
}: ActiveOrderPushDialogProps) {
  const audience = useWorkspaceAudience();
  const [template] = React.useState<CourierPreTemplateSettings>(() => loadCourierPreTemplate());
  const [configuredCouriers, setConfiguredCouriers] = React.useState<ConfiguredCourierItem[]>([]);
  const [loadingCouriers, setLoadingCouriers] = React.useState<boolean>(true);
  const [couriersLoadError, setCouriersLoadError] = React.useState<string | null>(null);
  const [selectedCourierId, setSelectedCourierId] = React.useState<string>(template.defaultCourierId || "redex");

  const [deliveryType, setDeliveryType] = React.useState<"home" | "desk">(
    order.deliveryType?.includes("مكتب") || order.deliveryType?.includes("Desk")
      ? "desk"
      : template.defaultDeliveryType || "home",
  );
  const [notes, setNotes] = React.useState<string>(template.defaultNotes || "");
  const [saveAsDefault, setSaveAsDefault] = React.useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = React.useState<boolean>(false);
  const [askStationOpen, setAskStationOpen] = React.useState<boolean>(false);
  const [pushedResult, setPushedResult] = React.useState<{
    trackingCode: string;
    courierName: string;
    labelUrl?: string;
  } | null>(
    order.in_redex && order.redex_tracking_code
      ? {
          trackingCode: order.redex_tracking_code,
          courierName: order.courierName?.trim() ? order.courierName : "شركة التوصيل المعتمدة",
          labelUrl: workspaceOrdersActionUrl(
            audience,
            "label_pdf",
            `tracking=${encodeURIComponent(order.redex_tracking_code)}`,
          ),
        }
      : null,
  );

  React.useEffect(() => {
    setDeliveryType(
      order.deliveryType?.includes("مكتب") || order.deliveryType?.includes("Desk")
        ? "desk"
        : (template.defaultDeliveryType ?? "home"),
    );
    setPushedResult(
      order.in_redex && order.redex_tracking_code
        ? {
            trackingCode: order.redex_tracking_code,
            courierName: order.courierName?.trim() ? order.courierName : "شركة التوصيل المعتمدة",
            labelUrl: workspaceOrdersActionUrl(
              audience,
              "label_pdf",
              `tracking=${encodeURIComponent(order.redex_tracking_code)}`,
            ),
          }
        : null,
    );
  }, [
    audience,
    order.in_redex,
    order.redex_tracking_code,
    order.deliveryType,
    order.courierName,
    template.defaultDeliveryType,
  ]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const isMember = audience === "member";
    const couriersUrl = isMember ? "/api/confirm-desk/orders" : "/api/couriers";
    setLoadingCouriers(true);
    setCouriersLoadError(null);

    orvaFetch(couriersUrl)
      .then((res) => res.json())
      .then((data: { success?: boolean; couriers?: ConfiguredCourierItem[]; error?: string }) => {
        if (cancelled) return;
        if (!data?.success || !Array.isArray(data.couriers)) {
          throw new Error(data?.error ?? "تعذر جلب شركات التوصيل المهيأة.");
        }
        const ready = data.couriers.filter((c) =>
          isMember
            ? c.isActive && !c.isExternalExcelOnly
            : c.isActive && !c.isExternalExcelOnly && Boolean(c.hasApiToken || c.hasApiKey || c.hasApiSecret),
        );
        setConfiguredCouriers(ready);
        if (ready.length > 0) {
          const preferred =
            ready.find((c) => c.id === template.defaultCourierId) ?? ready.find((c) => c.isDefault) ?? ready[0];
          setSelectedCourierId(preferred.id);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCouriersLoadError(err instanceof Error ? err.message : "تعذر جلب شركات التوصيل المهيأة.");
          setConfiguredCouriers([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCouriers(false);
      });

    return () => {
      cancelled = true;
    };
  }, [audience, open, template.defaultCourierId]);

  const selectedCourier = configuredCouriers.find((c) => c.id === selectedCourierId) || configuredCouriers[0] || null;
  const isTerminal = order.status === "cancelled" || order.status === "deleted";

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.add({ title: "تم النسخ", description: `${label}: ${text}`, type: "success" });
    } catch {
      toast.add({ title: "تعذر النسخ", description: "اسمح للمتصفح بالوصول للحافظة", type: "error" });
    }
  };

  const handlePushOrder = async (sendToStation: boolean) => {
    if (isSubmitting || !selectedCourier) return;
    setAskStationOpen(false);

    if (saveAsDefault) {
      saveCourierPreTemplate({
        defaultCourierId: selectedCourier.id,
        defaultDeliveryType: deliveryType,
        defaultNotes: notes,
      });
    }

    setIsSubmitting(true);
    try {
      const repo = getWorkspaceOrdersRepository(audience);
      const wilayaMatch = (order.wilaya || "").match(/\b(\d{1,2})\b/);
      const wilayaCode = wilayaMatch ? parseInt(wilayaMatch[1], 10) : undefined;

      const parsedTotal = typeof order.total === "string" ? parseInt(order.total.replace(/[^\d]/g, ""), 10) : undefined;
      const rawOrder =
        order.rawOrder && typeof order.rawOrder === "object" ? (order.rawOrder as Record<string, unknown>) : {};
      const orderMetadata =
        rawOrder.metadata && typeof rawOrder.metadata === "object"
          ? (rawOrder.metadata as Record<string, unknown>)
          : {};
      const discountRecord =
        orderMetadata.orderDiscount && typeof orderMetadata.orderDiscount === "object"
          ? (orderMetadata.orderDiscount as Record<string, unknown>)
          : {};
      const hasSavedDiscount = Number(discountRecord.amountDzd) > 0;
      const discountedFinalTotal = Number(discountRecord.finalTotalDzd);
      const calculatedCod = hasSavedDiscount
        ? Number.isFinite(discountedFinalTotal) && discountedFinalTotal > 0
          ? discountedFinalTotal
          : parsedTotal
        : parsedTotal || (typeof order.priceNum === "number" ? order.priceNum + 500 : undefined);

      const savedAddress =
        typeof rawOrder.delivery_address === "string" && rawOrder.delivery_address.trim()
          ? rawOrder.delivery_address.trim()
          : order.commune || order.wilaya || "Centre Ville";

      const result = await repo.pushOrder({
        orderId: order.id,
        sendToStation,
        courierId: selectedCourier.id,
        courierName: selectedCourier.nameAr || selectedCourier.name,
        deliveryType,
        freeShipping: template.freeShipping,
        notes: notes.trim(),
        codAmountDzd: calculatedCod,
        fullName: order.customer,
        phone: order.phone,
        wilaya: order.wilaya,
        wilayaCode,
        commune: order.commune,
        address: savedAddress,
        productName: order.items,
        price: typeof order.priceNum === "number" ? order.priceNum : undefined,
      });

      setPushedResult({
        trackingCode: result.trackingCode,
        courierName: result.courierName,
        labelUrl: result.labelUrl,
      });

      const atStation = Boolean(result.sentToStation);
      const updatedRow: OrderRow = {
        ...order,
        status: atStation ? "redex_station" : "pushed",
        in_redex: true,
        redex_tracking_code: result.trackingCode,
        carrier_status: atStation ? "vers_station" : "prete_a_expedier",
        carrier_status_ar: atStation ? "في الطريق إلى مركز التوزيع" : "جاهز للإرسال",
        deliveryType: deliveryType === "desk" ? "استلام من المكتب (Stop Desk)" : "توصيل للمنزل",
        courierId: selectedCourier.id,
        courierName: result.courierName || selectedCourier.nameAr,
      };

      onOrderPushed?.(updatedRow, result.trackingCode, result.courierName);

      if (atStation) {
        toast.add({
          title: "تم الإرسال للمحطة (Vers Station)",
          description: `رقم التتبع: ${result.trackingCode}`,
          type: "success",
        });
      } else if (sendToStation) {
        toast.add({
          title: "تم إنشاء الطرد (جاهز للإرسال)",
          description: `رقم التتبع ${result.trackingCode} — تعذر التحويل التلقائي للمحطة: ${result.stationError ?? "حاول لاحقاً"}`,
          type: "error",
        });
      } else {
        toast.add({
          title: "تم إرسال الطلب لشركة التوصيل",
          description: `رقم التتبع: ${result.trackingCode}`,
          type: "success",
        });
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      }

      if (closeOnPushSuccess) {
        window.setTimeout(() => {
          onOpenChange(false);
        }, 260);
      }
    } catch (err) {
      toast.add({
        title: "تعذر إرسال الطلبية",
        description: err instanceof Error ? err.message : "تحقق من إعدادات الاتصال وحاول مجدداً",
        type: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        className="max-h-[92dvh] overflow-y-auto overflow-x-hidden p-5 sm:p-6 text-right"
        dir="rtl"
      >
        <DialogHeader className="gap-1 border-b pb-3 text-right">
          <div className="flex flex-wrap items-center justify-between gap-2 pl-7">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Truck className="size-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-sm sm:text-base font-bold truncate">إرسال الطلب لشركة التوصيل</DialogTitle>
                <DialogDescription className="text-[11px] sm:text-xs text-muted-foreground">
                  اختر إحدى الشركات المهيأة في النظام وأرسل الطرد مباشرة
                </DialogDescription>
              </div>
            </div>
            <Badge variant="outline" className="font-mono text-[11px] shrink-0" dir="ltr">
              {order.id}
            </Badge>
          </div>
        </DialogHeader>

        {/* 1. Compact Responsive Order Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border bg-muted/30 p-3 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <User className="size-3.5 text-muted-foreground shrink-0" />
            <div className="min-w-0">
              <span className="text-muted-foreground block text-[10px]">الزبون:</span>
              <span className="font-semibold text-foreground truncate block">{order.customer || "غير محدد"}</span>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <Phone className="size-3.5 text-muted-foreground shrink-0" />
            <div className="min-w-0">
              <span className="text-muted-foreground block text-[10px]">الهاتف:</span>
              <span className="font-mono font-medium text-foreground" dir="ltr">
                {order.phone || "—"}
              </span>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <Package className="size-3.5 text-muted-foreground shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-muted-foreground block text-[10px]">المنتج:</span>
              <span className="font-medium text-foreground truncate block" title={order.items}>
                {order.items || "طلب ORVA Store"}
              </span>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0 text-xs">COD</span>
            <div className="min-w-0">
              <span className="text-muted-foreground block text-[10px]">المبلغ عند الاستلام:</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">{order.total || "—"}</span>
            </div>
          </div>

          <div className="sm:col-span-2 rounded border bg-background/80 px-2.5 py-2">
            <p className="font-semibold text-foreground break-words">
              {order.wilaya || "—"}
              {order.commune ? ` — ${order.commune}` : ""}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              طريقة الاستلام المختارة: {order.deliveryType || "—"} · الشحن: {order.shippingFee || "—"}
            </p>
          </div>
        </div>

        {/* 2. Dispatched Parcel Result */}
        <AnimatedDisclosure open={Boolean(pushedResult)}>
          {pushedResult ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300 block">
                      تم تسجيل الطرد لدى شركة التوصيل
                    </span>
                    <span className="text-muted-foreground text-[11px]">
                      الناقل: <strong className="text-foreground">{pushedResult.courierName}</strong>
                    </span>
                  </div>
                </div>
                <Badge
                  variant="secondary"
                  className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px]"
                >
                  {order.status === "redex_station" || order.carrier_status === "vers_station"
                    ? "في المحطة"
                    : "جاهز للإرسال"}
                </Badge>
              </div>

              <div className="flex items-center justify-between gap-2 rounded border bg-background/80 px-2.5 py-1.5 font-mono text-xs">
                <span className="text-muted-foreground text-[11px] font-sans">رقم التتبع:</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-bold text-primary truncate" dir="ltr">
                    {pushedResult.trackingCode}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => handleCopy(pushedResult.trackingCode, "رقم التتبع")}
                    title="نسخ رقم التتبع"
                  >
                    <Copy className="size-3" />
                  </Button>
                </div>
              </div>

              {pushedResult.labelUrl ? (
                <div className="flex justify-end">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => window.open(pushedResult.labelUrl, "_blank", "noopener,noreferrer")}
                    className="gap-1.5 text-xs h-7"
                  >
                    <Printer className="size-3" />
                    <span>طباعة البوردورو (Label)</span>
                    <ExternalLink className="size-2.5 opacity-60" />
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </AnimatedDisclosure>

        {/* 3. Configured Active Couriers Only */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs font-bold">شركة التوصيل المهيأة:</Label>
            {!loadingCouriers && configuredCouriers.length > 0 && (
              <span className="text-[11px] text-emerald-600 font-medium">
                {configuredCouriers.length === 1 ? "شركة مهيأة وجاهزة" : `${configuredCouriers.length} شركات جاهزة`}
              </span>
            )}
          </div>

          {loadingCouriers ? (
            <div className="flex items-center justify-center gap-2 rounded-lg border bg-muted/20 p-4 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" />
              <span>جارٍ جلب شركات التوصيل المهيأة...</span>
            </div>
          ) : configuredCouriers.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <span>
                  {couriersLoadError ||
                    (audience === "member"
                      ? "لا توجد شركة توصيل مهيأة ومتاحة حالياً. تواصل مع المشرف."
                      : "لا توجد شركة توصيل مهيأة بمفاتيح API حالياً. قم بضبطها من صفحة الإعدادات.")}
                </span>
              </div>
              {audience !== "member" ? (
                <Button
                  nativeButton={false}
                  render={<Link href="/dashboard/settings" />}
                  size="xs"
                  variant="outline"
                  className="shrink-0 gap-1"
                >
                  <Settings className="size-3" />
                  <span>الإعدادات</span>
                </Button>
              ) : null}
            </div>
          ) : (
            <div
              className={`grid gap-2 ${configuredCouriers.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}
            >
              {configuredCouriers.map((c) => {
                const active = selectedCourier?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCourierId(c.id)}
                    className={`flex min-w-0 items-center justify-between gap-2 rounded-lg border p-2.5 text-right text-xs cursor-pointer transition-[border-color,background-color,box-shadow,scale] duration-150 ease-out enabled:active:scale-[0.98] ${
                      active
                        ? "border-primary bg-primary/5 ring-1 ring-primary shadow-2xs"
                        : "border-border hover:border-muted-foreground/40 bg-card"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-foreground truncate">{c.nameAr || c.name}</div>
                      {c.family ? (
                        <div className="text-[10px] text-muted-foreground font-mono uppercase">{c.family}</div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {c.isDefault && (
                        <Badge variant="secondary" className="text-[10px]">
                          افتراضية
                        </Badge>
                      )}
                      <span className="size-2 rounded-full bg-emerald-500" title="مفعلة وجاهزة" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* 4. Delivery Type & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div className="min-w-0">
              <Label className="text-[11px] mb-1 block">طريقة التسليم:</Label>
              <Select value={deliveryType} onValueChange={(val) => setDeliveryType(val as "home" | "desk")}>
                <SelectTrigger className="h-9 text-xs w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl" className="text-xs">
                  <SelectItem value="home">توصيل لباب المنزل</SelectItem>
                  {(selectedCourier?.supportsStopDesk ?? true) && (
                    <SelectItem value="desk">استلام من المكتب (Stop-Desk)</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="min-w-0">
              <Label className="text-[11px] mb-1 block">ملاحظة للشاحن (اختياري):</Label>
              <Input
                className="h-9 text-xs"
                placeholder="مثال: الاتصال قبل التسليم"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <Checkbox
              id="save-default-template"
              checked={saveAsDefault}
              onCheckedChange={(c) => setSaveAsDefault(Boolean(c))}
            />
            <Label htmlFor="save-default-template" className="text-xs cursor-pointer text-muted-foreground">
              اعتماد هذه الاختيارات كإعداد افتراضي للطلبات القادمة
            </Label>
          </div>
        </div>

        {/* Footer Actions */}
        <DialogFooter className="border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="text-xs"
            >
              إلغاء
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => setAskStationOpen(true)}
              disabled={isSubmitting || isTerminal || Boolean(pushedResult) || !selectedCourier}
              className="gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>جارٍ الإرسال...</span>
                </>
              ) : pushedResult ? (
                <>
                  <Truck className="size-3.5" />
                  <span>تم الإرسال</span>
                </>
              ) : (
                <>
                  <Send className="size-3.5" />
                  <span>تأكيد وإرسال الطرد</span>
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      <Dialog open={askStationOpen} onOpenChange={setAskStationOpen}>
        <DialogContent size="sm" className="text-right" dir="rtl">
          <DialogHeader className="text-right">
            <DialogTitle className="text-sm font-bold">هل تريد تحويل الشحنة للمحطة مباشرة؟</DialogTitle>
            <DialogDescription className="text-xs">
              اختر «جاهز للإرسال» لإنشاء البوليصة فقط، أو «إرسال للمحطة (Vers Station)» لتأكيدها للشحن فوراً.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setAskStationOpen(false)}
              className="text-xs"
            >
              رجوع
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handlePushOrder(false)}
              className="text-xs"
            >
              جاهز للإرسال (Prêt à expédier)
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handlePushOrder(true)}
              className="text-xs bg-primary text-primary-foreground hover:bg-primary/90"
            >
              إرسال للمحطة (Vers Station)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
