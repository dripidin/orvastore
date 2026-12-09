"use client";

import * as React from "react";

import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Home,
  MapPin,
  Package,
  Phone,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  User,
  Warehouse,
} from "lucide-react";

import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { rerouteOrderAction } from "@/app/actions/reroute";
import { CommuneOfficeStatusBanner } from "@/components/storefront/checkout/delivery-illustrations";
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
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import communesRawData from "@/data/geoalgeria/communes.json";
import { calculateWeightSurcharge, DEFAULT_WEIGHT_PRICING, type WeightPricing } from "@/lib/delivery/weight-surcharge";
import { extractEditableOrderItems, type OrderLineItem, recalculateOrderTotalsWithItems } from "@/lib/order-items";
import { orvaFetch } from "@/lib/orva-api";
import { isMemberWorkspace, useWorkspaceAudience } from "@/lib/workspace/workspace-audience";
import {
  ALGERIA_69_WILAYAS,
  calculateDeliveryTariff,
  isValidAlgerianPhone,
  normalizeAlgerianPhone,
  setLiveTariffs,
} from "@/lib/types/checkout";
import { isTerminalStatus, type OrderReRoutingPayload, type OrderReRoutingResult } from "@/lib/types/re-routing";
import { useDeliveryOffices } from "@/lib/use-delivery-offices";

interface RawCommune {
  id: number;
  commune_name_fr: string;
  commune_name_ar: string;
  wilaya_code: number;
}

const communesData = communesRawData as RawCommune[];
const HUB_LABEL = "بسكرة (07)";

export interface OrderRerouteDialogProps {
  order: OrderRow | null;
  allOrders?: OrderRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (result: OrderReRoutingResult) => void;
  mode?: "admin" | "staff";
}

export function OrderRerouteDialog({
  order,
  allOrders,
  open,
  onOpenChange,
  onSuccess,
  mode,
}: OrderRerouteDialogProps) {
  const audience = useWorkspaceAudience();
  const resolvedMode = mode ?? (isMemberWorkspace(audience) ? "staff" : "admin");
  if (!order) return null;

  return (
    <OrderRerouteDialogInner
      order={order}
      allOrders={allOrders}
      open={open}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
      mode={resolvedMode}
    />
  );
}

function SectionTitle({ step, children }: { step: number; children: React.ReactNode }) {
  return (
    <h3 className="mb-3 flex items-center gap-2 font-bold text-foreground text-sm">
      <span className="grid size-5 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">
        {step}
      </span>
      {children}
    </h3>
  );
}

function OrderRerouteDialogInner({
  order: initialOrder,
  allOrders = [],
  open,
  onOpenChange,
  onSuccess,
  mode = "admin",
}: {
  order: OrderRow;
  allOrders?: OrderRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (result: OrderReRoutingResult) => void;
  mode?: "admin" | "staff";
}) {
  const order = initialOrder;
  const [targetOrderId, setTargetOrderId] = React.useState<string>("");

  const selectableOrders = React.useMemo(() => {
    const list = allOrders.length > 0 ? allOrders : [];
    return list.filter((o) => {
      if (o.id === initialOrder.id) return false;
      if (isTerminalStatus(o.status)) return false;
      const archived = Boolean(o.rawOrder?.metadata?.conversionArchived || o.rawOrder?.conversionArchived);
      if (archived) return false;
      const targetTracking = String(o.redex_tracking_code || o.redex_tracking_id || "").trim();
      const sourceTracking = String(initialOrder.redex_tracking_code || initialOrder.redex_tracking_id || "").trim();
      if (targetTracking && sourceTracking && targetTracking !== sourceTracking) return false;
      if (targetTracking && !sourceTracking) return false;
      return true;
    });
  }, [allOrders, initialOrder]);

  // Form state
  const [newCustomerName, setNewCustomerName] = React.useState("");
  const [newCustomerPhone, setNewCustomerPhone] = React.useState("");
  const [selectedWilayaCode, setSelectedWilayaCode] = React.useState<number>(16);
  const [newCommuneName, setNewCommuneName] = React.useState<string>("");
  const [newDeliveryType, setNewDeliveryType] = React.useState<"DOMICILE" | "STOP_DESK">("DOMICILE");
  const [newDeliveryAddress, setNewDeliveryAddress] = React.useState<string>("");
  const [reason, setReason] = React.useState<string>(
    "الزبون الأصلي ألغى/رفض الاستلام؛ تم إعادة توجيه الطرد لزبون جديد",
  );
  const [shippedOverrideConfirmed, setShippedOverrideConfirmed] = React.useState<boolean>(false);
  const [draftItems, setDraftItems] = React.useState<OrderLineItem[]>([]);
  const [discountDzd, setDiscountDzd] = React.useState(0);
  const [weightKg, setWeightKg] = React.useState("");
  const [weightConfirmed, setWeightConfirmed] = React.useState(false);
  const [weightPricing, setWeightPricing] = React.useState<WeightPricing>(DEFAULT_WEIGHT_PRICING);
  const [catalog, setCatalog] = React.useState<Array<{ id: string; title: string; priceDzd: number }>>([]);

  const [isSubmitting, setIsSubmitting] = React.useState<boolean>(false);
  const [phoneError, setPhoneError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const isDelivered = isTerminalStatus(order.status);
  const isShipped = order.status?.toLowerCase() === "shipped" || Boolean(order.in_redex);
  const locked = isDelivered || isSubmitting;

  const selectedWilaya = React.useMemo(
    () => ALGERIA_69_WILAYAS.find((w) => w.code === selectedWilayaCode) || ALGERIA_69_WILAYAS[15],
    [selectedWilayaCode],
  );

  const availableCommunes = React.useMemo(
    () => communesData.filter((c) => c.wilaya_code === selectedWilayaCode),
    [selectedWilayaCode],
  );

  React.useEffect(() => {
    if (availableCommunes.length > 0 && !availableCommunes.some((c) => c.commune_name_ar === newCommuneName)) {
      setNewCommuneName(availableCommunes[0].commune_name_ar);
    }
  }, [availableCommunes, newCommuneName]);

  // Delivery office (stop-desk) availability for the chosen commune (both options always selectable)
  const deliveryOffices = useDeliveryOffices(selectedWilayaCode);
  const communeHasOffice = deliveryOffices.hasOffice(newCommuneName);

  // Same tariffs as a fresh order shipped from the hub: live EcoTrack fees, static matrix as fallback
  const [tariffSource, setTariffSource] = React.useState<"live" | "fallback">("fallback");
  const [_tariffVersion, setTariffVersion] = React.useState(0);
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/delivery-fees", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d?.success || !d.fees) return;
        setLiveTariffs(d.fees);
        setTariffSource("live");
        setTariffVersion((v) => v + 1);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  const productPrice =
    draftItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) ||
    (order.priceNum && order.priceNum > 0 ? order.priceNum : 4950);
  const totalQuantity = draftItems.reduce((sum, item) => sum + item.quantity, 0) || 1;
  const parsedWeight = weightKg.trim() === "" ? null : Number(weightKg);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const reqFetch =
      mode === "staff"
        ? (url: string) => fetch(url, { cache: "no-store", credentials: "same-origin" })
        : (url: string) => orvaFetch(url);

    if (mode === "admin") {
      reqFetch("/api/couriers/")
        .then((r) => r.json())
        .then((data) => {
          if (cancelled || !data?.success || !Array.isArray(data.couriers)) return;
          const courierId = String(order.courierId || "redex");
          const match =
            data.couriers.find((c: { id: string; isDefault?: boolean }) => c.id === courierId) ||
            data.couriers.find((c: { isDefault?: boolean }) => c.isDefault) ||
            data.couriers[0];
          if (match?.weightPricing) setWeightPricing(match.weightPricing);
        })
        .catch(() => undefined);
    } else {
      reqFetch("/api/confirm-desk/orders/")
        .then((r) => r.json())
        .then((data) => {
          if (cancelled || !data?.success || !Array.isArray(data.couriers)) return;
          const courierId = String(order.courierId || "redex");
          const match =
            data.couriers.find((c: { id: string; isDefault?: boolean }) => c.id === courierId) ||
            data.couriers.find((c: { isDefault?: boolean }) => c.isDefault) ||
            data.couriers[0];
          if (match?.weightPricing) setWeightPricing(match.weightPricing);
        })
        .catch(() => undefined);
    }

    reqFetch("/api/store-products/")
      .then((r) => r.json())
      .then((data) => {
        if (cancelled || !data?.success || !Array.isArray(data.data)) return;
        setCatalog(
          data.data
            .filter((p: { status?: string }) => p.status !== "archived")
            .map(
              (p: {
                id: string;
                title?: string;
                name?: string;
                sellingPrice?: number;
                priceDzd?: number;
                price?: number;
              }) => ({
                id: p.id,
                title: p.title || p.name || "منتج",
                priceDzd: Number(p.sellingPrice ?? p.priceDzd ?? p.price ?? 0) || 0,
              }),
            ),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, order.courierId, mode]);

  const applyTarget = (id: string) => {
    if (id === "__new_child__") {
      setTargetOrderId("");
      setNewCustomerName("");
      setNewCustomerPhone("");
      setNewDeliveryAddress("");
      setDraftItems(
        extractEditableOrderItems({
          itemsText: order.items,
          priceNum: order.priceNum,
          shippingFeeText: order.shippingFee,
          totalText: order.total,
          rawOrder: order.rawOrder && typeof order.rawOrder === "object" ? order.rawOrder : {},
        }),
      );
      setPhoneError(null);
      setWeightConfirmed(false);
      return;
    }
    setTargetOrderId(id);
    const target = selectableOrders.find((o) => o.id === id);
    if (!target) return;
    setNewCustomerName(target.customer && target.customer !== "—" ? target.customer : "");
    setNewCustomerPhone(target.phone || "");
    const raw = target.rawOrder && typeof target.rawOrder === "object" ? target.rawOrder : {};
    const code = Number(raw.wilaya_code ?? raw.wilayaCode);
    const fromName = ALGERIA_69_WILAYAS.find(
      (w) => target.wilaya?.includes(w.nameAr) || target.wilaya?.includes(w.nameFr),
    );
    setSelectedWilayaCode(code >= 1 && code <= 69 ? code : fromName?.code || 16);
    setNewCommuneName(target.commune && target.commune !== "—" ? target.commune : "");
    const desk =
      String(target.deliveryType || raw.delivery_type || "")
        .toUpperCase()
        .includes("STOP") || String(target.deliveryType || "").includes("مكتب");
    setNewDeliveryType(desk ? "STOP_DESK" : "DOMICILE");
    setNewDeliveryAddress(String(raw.delivery_address || raw.deliveryAddress || ""));
    setDraftItems(
      extractEditableOrderItems({
        itemsText: target.items,
        priceNum: target.priceNum,
        shippingFeeText: target.shippingFee,
        totalText: target.total,
        rawOrder: raw,
      }),
    );
    setPhoneError(null);
    setWeightConfirmed(false);
  };

  React.useEffect(() => {
    if (!open) return;
    setTargetOrderId("");
    setNewCustomerName("");
    setNewCustomerPhone("");
    setNewDeliveryAddress("");
    setDiscountDzd(0);
    setWeightKg("");
    setWeightConfirmed(false);
    setShippedOverrideConfirmed(false);
    setFormError(null);
    setPhoneError(null);
    setDraftItems(
      extractEditableOrderItems({
        itemsText: initialOrder.items,
        priceNum: initialOrder.priceNum,
        shippingFeeText: initialOrder.shippingFee,
        totalText: initialOrder.total,
        rawOrder: initialOrder.rawOrder && typeof initialOrder.rawOrder === "object" ? initialOrder.rawOrder : {},
      }),
    );
  }, [
    open,
    initialOrder.priceNum,
    initialOrder.rawOrder,
    initialOrder.total,
    initialOrder.shippingFee,
    initialOrder.items,
  ]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tariffVersion re-reads the live tariff table
  const weightQuote = calculateWeightSurcharge({
    weightKg: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : null,
    deliveryType: newDeliveryType,
    pricing: weightPricing,
    totalQuantity,
  });
  const newShippingFee = React.useMemo(() => {
    try {
      return calculateDeliveryTariff(selectedWilayaCode, newDeliveryType) + weightQuote.surchargeDzd;
    } catch {
      return 500 + weightQuote.surchargeDzd;
    }
  }, [selectedWilayaCode, newDeliveryType, weightQuote.surchargeDzd]);

  const updatedTotal = recalculateOrderTotalsWithItems({
    subtotalDzd: productPrice,
    shippingFeeDzd: newShippingFee,
    discountDzd,
  }).finalTotalDzd;

  const handlePhoneChange = (val: string) => {
    setNewCustomerPhone(val);
    if (!val.trim()) setPhoneError("رقم الهاتف مطلوب");
    else if (!isValidAlgerianPhone(val)) setPhoneError("رقم هاتف غير صالح (05/06/07 — 10 أرقام)");
    else setPhoneError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (isDelivered) return setFormError("لا يمكن تحويل الطلبيات المسلّمة نهائياً.");
    if (newCustomerName.trim().length < 2) return setFormError("يرجى إدخال اسم الزبون الجديد");
    if (!isValidAlgerianPhone(newCustomerPhone)) return setFormError("رقم هاتف الزبون الجديد غير صالح");
    if (!newCommuneName.trim()) return setFormError("يرجى اختيار البلدية");
    if (newDeliveryType === "DOMICILE" && newDeliveryAddress.trim().length < 3) {
      return setFormError("يرجى كتابة عنوان التوصيل");
    }
    if (weightQuote.requiresWeight && (parsedWeight == null || !Number.isFinite(parsedWeight) || !weightConfirmed)) {
      return setFormError("الكمية أكثر من 2. أدخل الوزن وأكد التسعيرة النهائية.");
    }
    if (isShipped && !shippedOverrideConfirmed) return setFormError("يرجى تأكيد تحويل الطرد المشحون");
    if (reason.trim().length < 3) return setFormError("يرجى توضيح سبب التحويل");

    setIsSubmitting(true);
    try {
      const payload: OrderReRoutingPayload = {
        orderId: order.id,
        sourceOrderId: order.id,
        newCustomerName: newCustomerName.trim(),
        newCustomerPhone: normalizeAlgerianPhone(newCustomerPhone),
        newWilayaCode: selectedWilayaCode,
        newWilayaName: `${selectedWilaya.nameAr} (${selectedWilaya.nameFr})`,
        newCommuneName: newCommuneName.trim(),
        newDeliveryType,
        newDeliveryAddress:
          newDeliveryAddress.trim() || (newDeliveryType === "STOP_DESK" ? "Bureau Stop-Desk" : undefined),
        reason: reason.trim(),
        operator: mode === "staff" ? "Confirmer" : "Admin",
        shippedOverrideConfirmed,
        targetOrderId: targetOrderId.trim() || undefined,
        discountDzd,
        weightKg: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : null,
        weightConfirmed,
        totalQuantity,
        courierId: order.courierId || "redex",
        items: draftItems.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        })),
      };

      let result: OrderReRoutingResult;
      if (mode === "staff") {
        const res = await fetch("/api/confirm-desk/orders/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ action: "reroute", ...payload }),
        });
        result = (await res.json()) as OrderReRoutingResult;
      } else {
        try {
          result = await rerouteOrderAction(payload);
        } catch (actionErr) {
          const msg = actionErr instanceof Error ? actionErr.message : "";
          if (msg.includes("Unauthorized")) {
            const res = await orvaFetch("/api/delivery/?action=reroute_order", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            const json = await res.json();
            result = json.data || json;
          } else {
            throw actionErr;
          }
        }
      }
      if (result.success) {
        toast.add({
          title: result.majPushedToCourier
            ? "تم تحويل الطلبية وإرسال MAJ لشركة التوصيل تلقائياً"
            : "تم تحويل الطلبية بنجاح",
          description: result.majPushedToCourier
            ? `رقم الطلبية المحوّلة: ${result.orderId} — تم تحديث الطرد (${result.majTrackingCode}) تلقائياً لدى شركة التوصيل — التوصيل ${result.updatedShippingFee?.toLocaleString()} د.ج`
            : `رقم الطلبية المحوّلة: ${result.orderId} — التوصيل ${result.updatedShippingFee?.toLocaleString()} د.ج${result.majError ? ` (تنبيه: تعذر الدفع التلقائي للتعليق: ${result.majError})` : ""}`,
          type: "success",
        });
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
        onSuccess?.(result);
        onOpenChange(false);
      } else {
        setFormError(result.error || "تعذر إكمال عملية التحويل.");
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "حدث خطأ غير متوقع أثناء معالجة الطلب.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="3xl" className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 text-right" dir="rtl">
        <DialogHeader className="space-y-1 border-b bg-muted/40 px-6 py-4 text-right">
          <div className="flex flex-wrap items-center gap-3 pl-8">
            <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
              <RefreshCw className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="font-bold text-base">تحويل الطلبية إلى زبون آخر</DialogTitle>
              <DialogDescription className="text-muted-foreground text-xs">
                يُحتسب التوصيل كأن الطرد يخرج من المستودع ({HUB_LABEL}) بنفس تعريفة الطلب العادي.
              </DialogDescription>
            </div>
            <Badge variant="outline" className="font-mono text-[11px]" dir="ltr">
              {order.id}
            </Badge>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-6 py-5 text-xs">
            {isDelivered && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-red-700 dark:text-red-300">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <span>لا يمكن تحويل الطلبيات المسلّمة نهائياً.</span>
              </div>
            )}
            {formError && (
              <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 font-medium text-red-600 dark:text-red-400">
                <AlertCircle className="size-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-5">
              {/* Source order + price summary */}
              <div className="space-y-4 lg:col-span-2">
                <section className="rounded-xl border p-4">
                  <SectionTitle step={1}>الطلبية الأصلية</SectionTitle>
                  <dl className="space-y-2">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">الزبون الحالي</dt>
                      <dd className="font-semibold">{order.customer}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">الوجهة الحالية</dt>
                      <dd className="font-semibold">
                        {order.wilaya} — {order.commune}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">المنتج</dt>
                      <dd className="truncate font-semibold">{order.items}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">التتبع</dt>
                      <dd className="font-mono text-[11px]" dir="ltr">
                        {order.redex_tracking_code || order.redex_tracking_id || "بدون تتبع"}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-3 space-y-1.5">
                    <Label className="text-xs">الطلبية المستهدفة (اختياري)</Label>
                    <Select
                      value={targetOrderId || "__new_child__"}
                      onValueChange={(val) => {
                        if (val) applyTarget(val);
                      }}
                      disabled={isSubmitting}
                    >
                      <SelectTrigger className="h-9 w-full text-xs">
                        <SelectValue placeholder="اختر طلبية من المتجر أو أنشئ طلبية فرعية جديدة" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64" dir="rtl">
                        <SelectItem value="__new_child__" className="font-medium text-xs">
                          بدون طلبية مسبقة — إنشاء طلبية تحويل فرعية لزبون جديد
                        </SelectItem>
                        {selectableOrders.map((o) => (
                          <SelectItem key={o.id} value={o.id} className="text-xs">
                            {o.id} — {o.customer || "بدون اسم"} ({o.wilaya || "—"})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </section>

                <section className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                  <h3 className="mb-3 flex items-center gap-2 font-bold text-sm">
                    <Package className="size-4 text-primary" />
                    ملخص المبلغ الجديد
                  </h3>
                  <dl className="space-y-2">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">سعر المنتج</dt>
                      <dd className="font-semibold tabular-nums">{productPrice.toLocaleString()} د.ج</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="flex items-center gap-1 text-muted-foreground">
                        <Warehouse className="size-3" />
                        التوصيل {HUB_LABEL} ← {selectedWilaya.nameAr} (
                        {newDeliveryType === "STOP_DESK" ? "مكتب" : "منزل"})
                      </dt>
                      <dd className="font-semibold tabular-nums">
                        {(newShippingFee - weightQuote.surchargeDzd).toLocaleString()} د.ج
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">إضافة الوزن</dt>
                      <dd className="font-semibold tabular-nums">{weightQuote.surchargeDzd.toLocaleString()} د.ج</dd>
                    </div>
                    <div className="flex items-center justify-between border-t pt-2">
                      <dt className="font-bold">المبلغ عند الاستلام</dt>
                      <dd className="font-bold text-base text-primary tabular-nums">
                        {updatedTotal.toLocaleString()} د.ج
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    {tariffSource === "live"
                      ? "تعريفة EcoTrack الحية."
                      : "التعريفة الاحتياطية (تعذر جلب التعريفة الحية)."}
                  </p>
                </section>
              </div>

              {/* New recipient */}
              <section className="space-y-4 rounded-xl border p-4 lg:col-span-3">
                <SectionTitle step={2}>بيانات الزبون الجديد</SectionTitle>

                <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-xs">منتجات المتجر والخصم والوزن</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={locked || catalog.length === 0}
                      className="h-7 gap-1 text-[11px]"
                      onClick={() => {
                        const picked = catalog[0];
                        if (!picked) return;
                        setDraftItems((rows) => [
                          ...rows,
                          {
                            productName: picked.title,
                            quantity: 1,
                            unitPrice: picked.priceDzd,
                            productId: picked.id,
                            lineTotal: picked.priceDzd,
                          },
                        ]);
                      }}
                    >
                      <Plus className="size-3" />
                      <span>إضافة منتج</span>
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_72px_92px_32px] items-center gap-2 font-medium text-[11px] text-muted-foreground">
                      <span>المنتج</span>
                      <span className="text-center">الكمية</span>
                      <span className="text-center">السعر الرسمي</span>
                      <span className="sr-only">حذف</span>
                    </div>
                    {draftItems.map((item, index) => {
                      const matchedCatalog = catalog.find(
                        (c) => (item.productId && c.id === item.productId) || c.title === item.productName,
                      );
                      const selectVal = matchedCatalog ? matchedCatalog.id : `__custom__:${item.productName}`;

                      return (
                        <div
                          key={`${item.productId ?? item.productName}-${index}`}
                          className="grid grid-cols-[minmax(0,1fr)_72px_92px_32px] items-center gap-2"
                        >
                          <Select
                            value={selectVal}
                            disabled={locked}
                            onValueChange={(val) => {
                              if (!val || val.startsWith("__custom__:")) return;
                              const picked = catalog.find((c) => c.id === val);
                              if (!picked) return;
                              setDraftItems((rows) =>
                                rows.map((row, i) =>
                                  i === index
                                    ? {
                                        ...row,
                                        productId: picked.id,
                                        productName: picked.title,
                                        unitPrice: picked.priceDzd,
                                        lineTotal: picked.priceDzd * row.quantity,
                                      }
                                    : row,
                                ),
                              );
                            }}
                          >
                            <SelectTrigger className="h-8 w-full text-xs">
                              <SelectValue placeholder="اختر منتجاً من المتجر" />
                            </SelectTrigger>
                            <SelectContent className="max-h-64" dir="rtl">
                              {!matchedCatalog && item.productName && (
                                <SelectItem value={`__custom__:${item.productName}`} className="text-xs">
                                  {item.productName} ({item.unitPrice.toLocaleString()} د.ج)
                                </SelectItem>
                              )}
                              {catalog.map((prod) => (
                                <SelectItem key={prod.id} value={prod.id} className="text-xs">
                                  {prod.title} — {prod.priceDzd.toLocaleString()} د.ج
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Input
                            type="number"
                            aria-label="الكمية"
                            min={1}
                            value={item.quantity}
                            disabled={locked}
                            className="h-8 text-center text-xs tabular-nums"
                            onChange={(e) => {
                              const nextQty = Math.max(1, Number(e.target.value) || 1);
                              setDraftItems((rows) =>
                                rows.map((row, i) =>
                                  i === index ? { ...row, quantity: nextQty, lineTotal: row.unitPrice * nextQty } : row,
                                ),
                              );
                            }}
                          />

                          <div
                            className="flex h-8 items-center justify-center rounded-md border bg-background px-2 font-mono font-semibold text-[11px] text-foreground tabular-nums"
                            title="السعر الرسمي للمنتج (غير قابل للتعديل)"
                          >
                            {(item.unitPrice * item.quantity).toLocaleString()} د.ج
                          </div>

                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label="حذف المنتج"
                            disabled={locked || draftItems.length <= 1}
                            onClick={() =>
                              setDraftItems((rows) => (rows.length > 1 ? rows.filter((_, i) => i !== index) : rows))
                            }
                            className="size-8 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid gap-3 pt-1 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="reroute-discount" className="text-[11px]">
                        الخصم (د.ج)
                      </Label>
                      <Input
                        id="reroute-discount"
                        type="number"
                        min={0}
                        disabled={locked}
                        value={discountDzd}
                        onChange={(e) => setDiscountDzd(Math.max(0, Number(e.target.value) || 0))}
                        className="h-8 text-xs tabular-nums"
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="reroute-weight" className="text-[11px]">
                        الوزن الإجمالي (كلغ)
                      </Label>
                      <Input
                        id="reroute-weight"
                        type="number"
                        min={0}
                        step="0.1"
                        disabled={locked}
                        value={weightKg}
                        onChange={(e) => setWeightKg(e.target.value)}
                        className="h-8 text-xs tabular-nums"
                        placeholder="مثال: 1.5"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    بعد {weightPricing.thresholdKg} كلغ: {weightPricing.homePerKgDzd} د.ج/كلغ للمنزل و{" "}
                    {weightPricing.deskPerKgDzd} د.ج/كلغ للمكتب.
                  </p>
                  {weightQuote.requiresWeight && (
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="weightConfirmed"
                        checked={weightConfirmed}
                        onCheckedChange={(c) => setWeightConfirmed(Boolean(c))}
                      />
                      <Label htmlFor="weightConfirmed" className="text-[11px]">
                        أؤكد التسعيرة النهائية للطرد
                      </Label>
                    </div>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="newCustomerName" className="flex items-center gap-1 text-xs">
                      <User className="size-3 text-primary" /> الاسم الكامل *
                    </Label>
                    <Input
                      id="newCustomerName"
                      placeholder="مثال: يوسف بلقاسم"
                      value={newCustomerName}
                      onChange={(e) => setNewCustomerName(e.target.value)}
                      disabled={locked}
                      className="h-9 text-xs"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="newCustomerPhone" className="flex items-center gap-1 text-xs">
                      <Phone className="size-3 text-primary" /> رقم الهاتف *
                    </Label>
                    <Input
                      id="newCustomerPhone"
                      placeholder="0770123456"
                      value={newCustomerPhone}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      disabled={locked}
                      dir="ltr"
                      className={`h-9 text-right text-xs ${phoneError ? "border-red-500" : ""}`}
                      required
                    />
                    {phoneError && <p className="text-[10px] text-red-500">{phoneError}</p>}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="wilayaSelect" className="flex items-center gap-1 text-xs">
                      <MapPin className="size-3 text-primary" /> الولاية *
                    </Label>
                    <Select
                      value={String(selectedWilayaCode)}
                      onValueChange={(val) => {
                        if (val) setSelectedWilayaCode(Number(val));
                      }}
                      disabled={locked}
                    >
                      <SelectTrigger id="wilayaSelect" className="h-9 w-full text-xs">
                        <SelectValue placeholder="اختر الولاية" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64" dir="rtl">
                        {ALGERIA_69_WILAYAS.map((w) => (
                          <SelectItem key={w.code} value={String(w.code)} className="text-xs">
                            {w.code.toString().padStart(2, "0")} — {w.nameAr} ({w.nameFr})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="communeSelect" className="flex items-center gap-1 text-xs">
                      <Building2 className="size-3 text-primary" /> البلدية *
                    </Label>
                    <Select
                      value={newCommuneName}
                      onValueChange={(val) => {
                        if (val) setNewCommuneName(val);
                      }}
                      disabled={locked || availableCommunes.length === 0}
                    >
                      <SelectTrigger id="communeSelect" className="h-9 w-full text-xs">
                        <SelectValue placeholder="اختر البلدية" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64" dir="rtl">
                        {availableCommunes.map((c) => (
                          <SelectItem key={c.id} value={c.commune_name_ar} className="text-xs">
                            <span className="flex w-full items-center justify-between gap-2">
                              <span>
                                {c.commune_name_ar} ({c.commune_name_fr})
                              </span>
                              {deliveryOffices.hasOffice(c.commune_name_ar) && (
                                <span className="rounded-full bg-emerald-500/10 px-1.5 font-semibold text-[10px] text-emerald-700">
                                  مكتب التوصيل متوفر
                                </span>
                              )}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">طريقة التوصيل *</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewDeliveryType("DOMICILE")}
                      disabled={locked}
                      className={`flex items-center gap-2 rounded-lg border p-3 text-right transition ${
                        newDeliveryType === "DOMICILE"
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "hover:bg-muted/50"
                      }`}
                    >
                      <Home className="size-4 text-primary" />
                      <span className="font-semibold">توصيل للمنزل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewDeliveryType("STOP_DESK")}
                      disabled={locked}
                      className={`flex items-center gap-2 rounded-lg border p-3 text-right transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        newDeliveryType === "STOP_DESK"
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "hover:bg-muted/50"
                      }`}
                    >
                      <Building2 className="size-4 text-primary" />
                      <span className="font-semibold">استلام من المكتب</span>
                    </button>
                  </div>

                  <CommuneOfficeStatusBanner
                    communeName={newCommuneName}
                    wilayaName={selectedWilaya.nameAr}
                    communeHasOffice={communeHasOffice}
                    status={deliveryOffices.status}
                    offices={deliveryOffices.offices}
                    selectedDeliveryType={newDeliveryType}
                    onSelectDeliveryType={locked ? undefined : setNewDeliveryType}
                    compact
                  />
                </div>

                {newDeliveryType === "DOMICILE" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="newDeliveryAddress" className="text-xs">
                      عنوان التوصيل *
                    </Label>
                    <Input
                      id="newDeliveryAddress"
                      placeholder="الحي، الشارع، رقم المنزل"
                      value={newDeliveryAddress}
                      onChange={(e) => setNewDeliveryAddress(e.target.value)}
                      disabled={locked}
                      className="h-9 text-xs"
                      required
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="reason" className="text-xs">
                    سبب التحويل *
                  </Label>
                  <Textarea
                    id="reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={locked}
                    className="min-h-[56px] resize-none text-xs"
                    required
                  />
                </div>

                {isShipped && (
                  <div className="space-y-2 rounded-lg border border-purple-500/30 bg-purple-500/10 p-2.5">
                    {(order.courierLocationStage === "suspended_switchable" ||
                      String(order.carrier_status || "").toLowerCase() === "suspendu" ||
                      String(order.carrier_status || "").toLowerCase() === "en_station") && (
                      <div className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-semibold text-[11px] text-amber-900 dark:text-amber-200">
                        شحنة معلّقة/متوقفة في مركز الولاية — سيُرسل تعليق التحويل (Switch MAJ) تلقائياً لشركة التوصيل فور
                        التأكيد بدون إعادة الشحن من الصفر.
                      </div>
                    )}
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="shippedOverrideConfirmed"
                        checked={shippedOverrideConfirmed}
                        onCheckedChange={(c) => setShippedOverrideConfirmed(Boolean(c))}
                        disabled={locked}
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor="shippedOverrideConfirmed"
                        className="cursor-pointer font-medium text-[11px] text-purple-900 dark:text-purple-200"
                      >
                        أؤكد تحويل طرد مسجّل لدى شركة التوصيل (سيُرسل التحديث التلقائي MAJ للناقل)
                      </Label>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 flex flex-row items-center justify-between gap-2 rounded-none border-t bg-muted/30 px-6 py-3 sm:justify-between">
            <span className="hidden text-muted-foreground text-xs sm:inline">
              الإجمالي الجديد:{" "}
              <strong className="text-foreground tabular-nums">{updatedTotal.toLocaleString()} د.ج</strong>
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isDelivered || isSubmitting || (isShipped && !shippedOverrideConfirmed)}
                className="gap-1.5 font-bold"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="size-3.5 animate-spin" />
                    جارٍ التحويل...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5" />
                    تأكيد التحويل
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
