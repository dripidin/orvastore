"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { format, parseISO } from "date-fns";
import {
  ArrowUpLeft,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  History,
  Loader2,
  MapPin,
  Minus,
  Package,
  Pencil,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
  Truck,
  User,
  X,
  XCircle,
} from "lucide-react";

import { OrderWhatsAppButton } from "@/components/conversion/order-whatsapp-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { formatAttributionSourceLabel } from "@/lib/analytics/campaign-profitability";
import { getOrderDetailHref, navigateWithOrderTransition } from "@/lib/navigation/order-detail-navigation";
import {
  extractEditableOrderItems,
  type OrderLineItem,
  recalculateOrderTotalsWithItems,
  shortenLongToken,
} from "@/lib/order-items";
import { formatDzd, orvaFetch } from "@/lib/orva-api";
import type { Product } from "@/lib/repository/product-types";
import { serializeUnsaved, unsavedAttr } from "@/lib/ui/unsaved";
import { workspaceOrdersActionUrl } from "@/lib/workspace/workspace-api";
import { useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

import { type OrderRow, resolveOperationalOrderBucket } from "./recent-orders-table/schema";
import { getAvailableTransitions } from "./recent-orders-table/status-transitions";
import { ShipmentTrackingPanel } from "./shipment-tracking-panel";

export interface OrderItemsUpdatedEvent {
  orderId: string;
  items: OrderLineItem[];
  productName: string;
  totalQuantity: number;
  subtotalDzd: number;
  shippingFeeDzd: number;
  discountDzd: number;
  originalTotalDzd: number;
  finalTotalDzd: number;
  metadata?: Record<string, unknown>;
}

interface OrderDetailsDrawerProps {
  order: OrderRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenSwitchDialog?: (order: OrderRow) => void;
  onOpenPushDialog?: (order: OrderRow) => void;
  onUpdateStatus?: (orderId: string, newStatus: string) => void;
  onDeleteOrder?: (orderId: string) => void;
  onDiscountUpdated?: (orderId: string, discountDzd: number, finalTotalDzd: number, originalTotalDzd: number) => void;
  onCustomerNameUpdated?: (orderId: string, newCustomerName: string, previousName: string) => void;
  onOrderItemsUpdated?: (payload: OrderItemsUpdatedEvent) => void;
}

function numericAmount(value: unknown) {
  const parsed = Number(String(value ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseStrictDiscountInput(value: string | null, fallbackValue: number): number | null {
  if (value === null) return fallbackValue;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function formatDate(dateStr?: string) {
  if (!dateStr) return "-";
  try {
    const d = parseISO(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return format(d, "dd MMM yyyy — HH:mm");
  } catch {
    return String(dateStr);
  }
}

function resolveStatusLabel(order: OrderRow): { label: string; className: string } {
  const bucket = resolveOperationalOrderBucket(order);

  if (bucket === "Cancelled") {
    return { label: "ملغاة", className: "border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-300" };
  }
  if (bucket === "Delivered") {
    return {
      label: "مسلّمة",
      className: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    };
  }
  if (bucket === "Returned") {
    return {
      label: "مرتجعة",
      className: "border-orange-600/30 bg-orange-500/10 text-orange-800 dark:text-orange-300",
    };
  }
  if (bucket === "Shipped") {
    return {
      label: "مشحونة",
      className: "border-purple-600/30 bg-purple-500/10 text-purple-700 dark:text-purple-300",
    };
  }
  if (bucket === "Pushed to Redex") {
    return {
      label: "في التوصيل",
      className: "border-cyan-600/30 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300",
    };
  }
  if (bucket === "Confirmed") {
    return {
      label: "مؤكدة",
      className: "border-blue-600/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    };
  }
  return {
    label: "قيد الانتظار",
    className: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  };
}

function InfoRow({ icon, label, children }: { icon?: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3 py-1.5">
      <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        {icon}
        {label}
      </span>
      <div className="min-w-0 max-w-full overflow-hidden text-left font-medium text-foreground">{children}</div>
    </div>
  );
}

export function OrderDetailsDrawer({
  order,
  open,
  onOpenChange,
  onOpenSwitchDialog,
  onOpenPushDialog,
  onUpdateStatus,
  onDiscountUpdated,
  onCustomerNameUpdated,
  onOrderItemsUpdated,
}: OrderDetailsDrawerProps) {
  const router = useRouter();
  const audience = useWorkspaceAudience();
  const [copied, setCopied] = React.useState<"id" | "tracking" | "fbclid" | null>(null);
  const [showHistory, setShowHistory] = React.useState(false);
  const [discountInput, setDiscountInput] = React.useState<string | null>(null);
  const [savingDiscount, setSavingDiscount] = React.useState(false);
  const [isEditingName, setIsEditingName] = React.useState(false);
  const [customerNameDraft, setCustomerNameDraft] = React.useState("");
  const [savingCustomerName, setSavingCustomerName] = React.useState(false);

  const [catalogProducts, setCatalogProducts] = React.useState<Product[]>([]);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [isEditingItems, setIsEditingItems] = React.useState(false);
  const [draftItems, setDraftItems] = React.useState<OrderLineItem[]>([]);
  const [addProductId, setAddProductId] = React.useState<string>("");
  const [addProductQty, setAddProductQty] = React.useState<number>(1);
  const [savingItems, setSavingItems] = React.useState(false);

  React.useEffect(() => {
    setShowHistory(false);
    setIsEditingName(false);
    setIsEditingItems(false);
    setAddProductQty(1);
    setCustomerNameDraft(order?.customer && order.customer !== "—" ? order.customer : "");
    if (open && order?.id) {
      router.prefetch(getOrderDetailHref(order.id, audience));
    }
  }, [open, order?.id, order?.customer, router, audience]);

  React.useEffect(() => {
    if (!open || catalogLoaded) return;
    let cancelled = false;
    orvaFetch("/api/store-products")
      .then((r) => r.json())
      .then((res: { success?: boolean; data?: Product[] }) => {
        if (cancelled || !res?.success || !Array.isArray(res.data)) return;
        const active = res.data.filter((p) => p.status !== "archived");
        setCatalogProducts(active);
        if (active.length > 0) setAddProductId(active[0].id);
        setCatalogLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, catalogLoaded]);

  React.useEffect(() => {
    const raw = order?.rawOrder as Record<string, unknown> | undefined;
    const metadata = raw?.metadata && typeof raw.metadata === "object" ? (raw.metadata as Record<string, unknown>) : {};
    const discount =
      metadata.orderDiscount && typeof metadata.orderDiscount === "object"
        ? (metadata.orderDiscount as Record<string, unknown>)
        : null;
    setDiscountInput(Number(discount?.amountDzd) > 0 ? String(discount?.amountDzd) : "");
  }, [open, order?.id]);

  if (!order) return null;

  const raw = order.rawOrder as Record<string, unknown> | undefined;
  const trackingCode =
    order.redex_tracking_id ||
    order.redex_tracking_code ||
    (typeof raw?.redex_tracking_id === "string" ? raw.redex_tracking_id : null) ||
    (typeof raw?.tracking_code === "string" ? raw.tracking_code : null) ||
    (typeof raw?.tracking_number === "string" ? raw.tracking_number : null);
  const address = typeof raw?.delivery_address === "string" ? raw.delivery_address : null;
  const attributionSource =
    order.attribution_source || (typeof raw?.attribution_source === "string" ? raw.attribution_source : "direct");
  const utmCampaign = order.utm_campaign || (typeof raw?.utm_campaign === "string" ? raw.utm_campaign : null);
  const fbCampaignId = order.fb_campaign_id || (typeof raw?.fb_campaign_id === "string" ? raw.fb_campaign_id : null);
  const fbAdsetId = order.fb_adset_id || (typeof raw?.fb_adset_id === "string" ? raw.fb_adset_id : null);
  const fbAdId = order.fb_ad_id || (typeof raw?.fb_ad_id === "string" ? raw.fb_ad_id : null);
  const fbclid = order.fbclid || (typeof raw?.fbclid === "string" ? raw.fbclid : null);

  const isTerminal = ["delivered", "deleted", "reconciled"].includes((order.status || "").toLowerCase());
  const statusInfo = resolveStatusLabel(order);
  const transitions = getAvailableTransitions(order);
  const sentToCourier = Boolean(order.in_redex || trackingCode);

  const copy = async (value: string, kind: "id" | "tracking" | "fbclid") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      toast.add({
        title:
          kind === "id"
            ? "تم نسخ رقم الطلبية"
            : kind === "fbclid"
              ? "تم نسخ معرف النقرة (fbclid)"
              : "تم نسخ كود التتبع",
        description: kind === "fbclid" ? shortenLongToken(value, 16, 10) : value,
        type: "success",
      });
      setTimeout(() => setCopied(null), 1600);
    } catch {
      toast.add({ title: "تعذر النسخ", type: "error" });
    }
  };

  const metadata = raw?.metadata && typeof raw.metadata === "object" ? (raw.metadata as Record<string, unknown>) : {};
  const discountMetadata =
    metadata.orderDiscount && typeof metadata.orderDiscount === "object"
      ? (metadata.orderDiscount as Record<string, unknown>)
      : null;
  const originalTotalDzd = numericAmount(discountMetadata?.originalTotalDzd) || numericAmount(order.total);
  const currentDiscountDzd = numericAmount(discountMetadata?.amountDzd);
  const parsedDraftDiscount = parseStrictDiscountInput(discountInput, currentDiscountDzd);
  const draftDiscountDzd = parsedDraftDiscount ?? currentDiscountDzd;
  const isDraftValid =
    parsedDraftDiscount !== null && parsedDraftDiscount >= 0 && parsedDraftDiscount < originalTotalDzd;
  const previewTotalDzd = isDraftValid
    ? Math.max(0, originalTotalDzd - parsedDraftDiscount)
    : Math.max(0, originalTotalDzd - currentDiscountDzd);
  const discountChanged =
    parsedDraftDiscount !== null
      ? parsedDraftDiscount !== currentDiscountDzd
      : discountInput !== null && discountInput.trim() !== (currentDiscountDzd ? String(currentDiscountDzd) : "");
  const saveDiscount = async () => {
    if (
      parsedDraftDiscount === null ||
      !Number.isInteger(parsedDraftDiscount) ||
      parsedDraftDiscount < 0 ||
      parsedDraftDiscount >= originalTotalDzd
    ) {
      toast.add({
        title: "قيمة الخصم غير صالحة",
        description: "أدخل خصماً صحيحاً بدون كسور أو رموز وأقل من إجمالي الطلبية (أو 0 لإلغاء الخصم).",
        type: "error",
      });
      return;
    }
    setSavingDiscount(true);
    try {
      const response = await orvaFetch(workspaceOrdersActionUrl(audience, "apply_discount"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, discountDzd: parsedDraftDiscount }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) throw new Error(result?.error || "تعذر حفظ الخصم.");
      const savedDiscount = Number(result.discountDzd) || 0;
      setDiscountInput(savedDiscount ? String(savedDiscount) : "");
      onDiscountUpdated?.(
        order.id,
        savedDiscount,
        Number(result.finalTotalDzd),
        Number(result.originalTotalDzd ?? originalTotalDzd),
      );
      toast.add({
        title: savedDiscount ? "تم حفظ الخصم" : "تم إلغاء الخصم",
        description: `المبلغ الجديد عند الاستلام: ${formatDzd(Number(result.finalTotalDzd))}`,
        type: "success",
      });
    } catch (error) {
      toast.add({
        title: "تعذر حفظ الخصم",
        description: error instanceof Error ? error.message : "حاول مرة أخرى.",
        type: "error",
      });
    } finally {
      setSavingDiscount(false);
    }
  };

  const runStatus = (status: string) => onUpdateStatus?.(order.id, status);

  const saveCustomerName = async () => {
    const clean = customerNameDraft.replace(/\s+/g, " ").trim();
    if (clean.length < 2 || clean.length > 120 || /[\u0000-\u001F\u007F<>]/.test(clean) || !/[\p{L}]/u.test(clean)) {
      toast.add({
        title: "اسم الزبون غير صالح",
        description: "يرجى إدخال اسم صحيح لا يقل عن حرفين ويحتوي على أحرف صالحة.",
        type: "error",
      });
      return;
    }
    if (clean === (order.customer || "").trim()) {
      setIsEditingName(false);
      return;
    }
    setSavingCustomerName(true);
    try {
      const response = await orvaFetch(workspaceOrdersActionUrl(audience, "update_customer_name"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, customerName: clean }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "تعذر تحديث اسم الزبون.");
      }
      const savedName = String(result.customerName || clean);
      const prevName = String(result.previousName || order.customer || "—");
      onCustomerNameUpdated?.(order.id, savedName, prevName);
      setIsEditingName(false);
      toast.add({
        title: "تم تحديث اسم الزبون",
        description: `"${prevName}" ← "${savedName}"`,
        type: "success",
      });
    } catch (error) {
      toast.add({
        title: "تعذر تحديث اسم الزبون",
        description: error instanceof Error ? error.message : "حاول مرة أخرى.",
        type: "error",
      });
    } finally {
      setSavingCustomerName(false);
    }
  };

  const currentItems = extractEditableOrderItems({
    itemsText: order.items,
    priceNum: order.priceNum,
    shippingFeeText: order.shippingFee,
    totalText: order.total,
    rawOrder: raw,
  });
  const shippingFeeDzd =
    numericAmount(raw?.delivery_fee) || numericAmount(raw?.shipping_fee) || numericAmount(order.shippingFee);

  const openItemsEditor = () => {
    setDraftItems(currentItems.map((it) => ({ ...it })));
    if (!addProductId && catalogProducts.length > 0) {
      setAddProductId(catalogProducts[0].id);
    }
    setIsEditingItems(true);
  };

  const findCatalogProductForItem = (item: OrderLineItem): string => {
    const match = catalogProducts.find(
      (p) =>
        (item.productId && p.id === item.productId) ||
        (item.packId && p.slug?.toLowerCase() === item.packId.toLowerCase()) ||
        (item.sku && p.sku?.toLowerCase() === item.sku.toLowerCase()) ||
        p.title.trim() === item.productName.trim(),
    );
    return match?.id ?? "__custom__";
  };

  const replaceDraftItemProduct = (index: number, productId: string) => {
    const picked = catalogProducts.find((p) => p.id === productId);
    if (!picked) return;
    setDraftItems((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
              productId: picked.id,
              packId: picked.slug ? picked.slug.toUpperCase() : picked.sku || null,
              sku: picked.sku || null,
              productName: picked.title,
              quantity: row.quantity,
              unitPrice: Math.round(picked.sellingPrice),
              lineTotal: Math.round(picked.sellingPrice) * row.quantity,
            }
          : row,
      ),
    );
  };

  const updateDraftItemQuantity = (index: number, nextQty: number) => {
    const clamped = Math.max(1, Math.min(99, nextQty));
    setDraftItems((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
              ...row,
              quantity: clamped,
              lineTotal: row.unitPrice * clamped,
            }
          : row,
      ),
    );
  };

  const removeDraftItem = (index: number) => {
    setDraftItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const addProductToDraft = () => {
    const picked = catalogProducts.find((p) => p.id === addProductId) ?? catalogProducts[0];
    if (!picked) return;
    const qtyToAdd = Math.max(1, Math.min(99, addProductQty));
    const unitPrice = Math.round(picked.sellingPrice);
    setDraftItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) => it.productId === picked.id || it.productName.trim() === picked.title.trim(),
      );
      if (existingIdx >= 0) {
        return prev.map((it, idx) => {
          if (idx !== existingIdx) return it;
          const nextQty = Math.min(99, it.quantity + qtyToAdd);
          return { ...it, quantity: nextQty, lineTotal: it.unitPrice * nextQty };
        });
      }
      return [
        ...prev,
        {
          productId: picked.id,
          packId: picked.slug ? picked.slug.toUpperCase() : picked.sku || null,
          sku: picked.sku || null,
          productName: picked.title,
          quantity: qtyToAdd,
          unitPrice,
          lineTotal: unitPrice * qtyToAdd,
        },
      ];
    });
    setAddProductQty(1);
  };

  const draftSubtotalDzd = draftItems.reduce((sum, it) => sum + it.lineTotal, 0);
  const draftTotals = recalculateOrderTotalsWithItems({
    subtotalDzd: draftSubtotalDzd,
    shippingFeeDzd,
    discountDzd: currentDiscountDzd,
  });

  const saveOrderItems = async () => {
    if (draftItems.length === 0) return;
    setSavingItems(true);
    try {
      const response = await orvaFetch(workspaceOrdersActionUrl(audience, "update_order_items"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, items: draftItems }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "تعذر حفظ تعديل المنتجات.");
      }
      onOrderItemsUpdated?.({
        orderId: order.id,
        items: result.items,
        productName: result.productName,
        totalQuantity: result.totalQuantity,
        subtotalDzd: Number(result.subtotalDzd),
        shippingFeeDzd: Number(result.shippingFeeDzd),
        discountDzd: Number(result.discountDzd),
        originalTotalDzd: Number(result.originalTotalDzd),
        finalTotalDzd: Number(result.finalTotalDzd),
        metadata: result.metadata,
      });
      setIsEditingItems(false);
      toast.add({
        title: "تم تحديث منتجات الطلبية",
        description: `الإجمالي الجديد عند الاستلام: ${formatDzd(Number(result.finalTotalDzd))}`,
        type: "success",
      });
    } catch (error) {
      toast.add({
        title: "تعذر تحديث منتجات الطلبية",
        description: error instanceof Error ? error.message : "حاول مرة أخرى.",
        type: "error",
      });
    } finally {
      setSavingItems(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="2xl" className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 text-right" dir="rtl">
        {/* Header */}
        <DialogHeader className="space-y-1 border-b bg-muted/40 px-6 py-4 text-right">
          <div className="flex flex-wrap items-center gap-2 pl-8">
            <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
              <Package className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex items-center gap-1.5 font-bold text-base">
                <span>تفاصيل الطلبية</span>
                <span className="font-mono text-primary" dir="ltr">
                  {order.id}
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => void copy(order.id, "id")}
                  className="size-6 text-muted-foreground"
                  aria-label="نسخ رقم الطلبية"
                >
                  {copied === "id" ? <Check className="size-3 text-green-600" /> : <Copy className="size-3" />}
                </Button>
              </DialogTitle>
              <DialogDescription className="flex items-center gap-1 text-muted-foreground text-xs">
                <Calendar className="size-3" />
                <span>{formatDate(order.date)}</span>
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className={`font-semibold text-[11px] ${statusInfo.className}`}>
                {statusInfo.label}
              </Badge>
              {order.isSwitched && (
                <Badge variant="outline" className="border-cyan-600/30 bg-cyan-500/10 text-[11px] text-cyan-700">
                  محوّلة (#{order.conversionCount})
                </Badge>
              )}
            </div>
          </div>
        </DialogHeader>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-4 sm:py-5 text-xs">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <section className="min-w-0 overflow-hidden rounded-xl border p-4">
              <h3 className="mb-2 font-bold text-foreground text-sm">الزبون والتوصيل</h3>
              <div className="divide-y">
                <InfoRow icon={<User className="size-3.5 text-primary" />} label="الاسم">
                  {isEditingName ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={customerNameDraft}
                        onChange={(e) => setCustomerNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void saveCustomerName();
                          } else if (e.key === "Escape") {
                            setIsEditingName(false);
                            setCustomerNameDraft(order.customer && order.customer !== "—" ? order.customer : "");
                          }
                        }}
                        className="h-7 w-40 text-xs"
                        placeholder="اسم الزبون..."
                        autoFocus
                        disabled={savingCustomerName}
                      />
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="default"
                        onClick={() => void saveCustomerName()}
                        disabled={savingCustomerName}
                        title="حفظ الاسم"
                        className="size-7"
                      >
                        {savingCustomerName ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Check className="size-3" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => {
                          setIsEditingName(false);
                          setCustomerNameDraft(order.customer && order.customer !== "—" ? order.customer : "");
                        }}
                        disabled={savingCustomerName}
                        title="إلغاء"
                        className="size-7"
                      >
                        <X className="size-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span>{order.customer}</span>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => {
                          setCustomerNameDraft(order.customer && order.customer !== "—" ? order.customer : "");
                          setIsEditingName(true);
                        }}
                        className="size-6 text-muted-foreground hover:text-primary"
                        title="تغيير اسم الزبون"
                        aria-label="تغيير اسم الزبون"
                      >
                        <Pencil className="size-3" />
                      </Button>
                    </div>
                  )}
                </InfoRow>
                <InfoRow icon={<Phone className="size-3.5 text-primary" />} label="الهاتف">
                  {order.phone ? (
                    <a href={`tel:${order.phone}`} className="font-mono text-primary hover:underline" dir="ltr">
                      {order.phone}
                    </a>
                  ) : (
                    "—"
                  )}
                </InfoRow>
                <InfoRow icon={<MapPin className="size-3.5 text-primary" />} label="الولاية / البلدية">
                  {order.wilaya} — {order.commune}
                </InfoRow>
                {address && <InfoRow label="العنوان">{address}</InfoRow>}
                <InfoRow icon={<Truck className="size-3.5 text-primary" />} label="نوع التوصيل">
                  {order.deliveryType}
                </InfoRow>
              </div>
            </section>

            <section className="min-w-0 overflow-hidden rounded-xl border p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="font-bold text-foreground text-sm">الطلب والمبلغ</h3>
                {!isEditingItems && !isTerminal && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={openItemsEditor}
                    disabled={sentToCourier}
                    title={sentToCourier ? "لا يمكن تعديل المنتجات بعد تسجيل الشحنة" : "إضافة أو استبدال أو حذف منتج"}
                    className="h-7 gap-1 text-[11px]"
                  >
                    <Pencil className="size-3" />
                    <span>تخصيص المنتجات</span>
                  </Button>
                )}
              </div>

              {isEditingItems ? (
                <div
                  data-unsaved={unsavedAttr(serializeUnsaved(draftItems) !== serializeUnsaved(currentItems))}
                  className="space-y-2.5 rounded-lg border border-dashed bg-muted/20 p-3"
                >
                  <div className="space-y-2">
                    {draftItems.map((item, idx) => {
                      const matchedId = findCatalogProductForItem(item);
                      return (
                        <div
                          key={`${item.productName}-${idx}`}
                          className="space-y-1.5 rounded-lg border bg-background p-2.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <select
                              value={matchedId}
                              onChange={(e) => replaceDraftItemProduct(idx, e.target.value)}
                              aria-label={`اختيار المنتج #${idx + 1}`}
                              className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
                            >
                              {matchedId === "__custom__" && (
                                <option value="__custom__">
                                  {item.productName} ({formatDzd(item.unitPrice)})
                                </option>
                              )}
                              {catalogProducts.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.title} ({formatDzd(p.sellingPrice)})
                                </option>
                              ))}
                            </select>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              disabled={draftItems.length <= 1 || savingItems}
                              onClick={() => removeDraftItem(idx)}
                              title="حذف المنتج"
                              aria-label="حذف المنتج"
                              className="size-7 shrink-0 text-destructive hover:bg-destructive/10 disabled:opacity-35"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                disabled={item.quantity <= 1 || savingItems}
                                onClick={() => updateDraftItemQuantity(idx, item.quantity - 1)}
                                className="size-6"
                                aria-label="إنقاص الكمية"
                              >
                                <Minus className="size-3" />
                              </Button>
                              <span className="min-w-6 text-center font-mono font-bold">{item.quantity}</span>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                disabled={item.quantity >= 99 || savingItems}
                                onClick={() => updateDraftItemQuantity(idx, item.quantity + 1)}
                                className="size-6"
                                aria-label="زيادة الكمية"
                              >
                                <Plus className="size-3" />
                              </Button>
                            </div>
                            <span className="font-mono font-bold text-foreground">{formatDzd(item.lineTotal)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {catalogProducts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-t pt-2">
                      <select
                        value={addProductId || catalogProducts[0]?.id || ""}
                        onChange={(e) => setAddProductId(e.target.value)}
                        aria-label="إضافة منتج جديد للطلبية"
                        className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs text-foreground"
                      >
                        {catalogProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            + {p.title} ({formatDzd(p.sellingPrice)})
                          </option>
                        ))}
                      </select>
                      <Input
                        type="number"
                        min={1}
                        max={99}
                        value={addProductQty}
                        onChange={(e) => setAddProductQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                        className="h-8 w-14 text-center font-mono text-xs"
                        aria-label="الكمية المضافة"
                      />
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={addProductToDraft}
                        disabled={savingItems}
                        className="h-8 gap-1"
                      >
                        <Plus className="size-3" />
                        <span>إضافة</span>
                      </Button>
                    </div>
                  )}

                  <div className="space-y-1 rounded-md bg-background/80 p-2 text-[11px] border">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">مجموع المنتجات الجديد:</span>
                      <span className="font-mono font-bold">{formatDzd(draftTotals.subtotalDzd)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">التوصيل:</span>
                      <span className="font-mono">{formatDzd(draftTotals.shippingFeeDzd)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-primary">
                      <span>الإجمالي النهائي:</span>
                      <span className="font-mono">{formatDzd(draftTotals.finalTotalDzd)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setIsEditingItems(false)}
                      disabled={savingItems}
                    >
                      إلغاء
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => void saveOrderItems()}
                      disabled={savingItems || draftItems.length === 0}
                      className="gap-1"
                    >
                      {savingItems ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                      <span>حفظ المنتجات</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="divide-y">
                  <InfoRow label="المنتج / العرض">
                    <div className="space-y-1 text-left">
                      {currentItems.length > 1 ? (
                        currentItems.map((it, idx) => (
                          <div key={`${it.productName}-${idx}`} className="text-[11px] leading-snug">
                            {it.productName} <span className="font-mono text-muted-foreground">×{it.quantity}</span>{" "}
                            <span className="font-mono font-semibold text-primary">({formatDzd(it.lineTotal)})</span>
                          </div>
                        ))
                      ) : (
                        <span className="break-words">{order.items}</span>
                      )}
                    </div>
                  </InfoRow>
                  <InfoRow label="سعر المنتج">{formatDzd(order.priceNum)}</InfoRow>
                  <InfoRow label="مصاريف الشحن">{order.shippingFee}</InfoRow>
                  {currentDiscountDzd > 0 && (
                    <InfoRow label="الإجمالي قبل الخصم">{formatDzd(originalTotalDzd)}</InfoRow>
                  )}
                  {(isDraftValid ? draftDiscountDzd : currentDiscountDzd) > 0 && (
                    <InfoRow label="الخصم الحالي">
                      − {formatDzd(isDraftValid ? draftDiscountDzd : currentDiscountDzd)}
                    </InfoRow>
                  )}
                </div>
              )}
              <div className="mt-3 space-y-2 rounded-lg border border-dashed p-3">
                <label htmlFor="order-discount" className="block font-semibold text-foreground">
                  خصم من إجمالي الطلبية (د.ج)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="order-discount"
                    type="number"
                    min="0"
                    max={Math.max(0, originalTotalDzd - 1)}
                    step="1"
                    value={discountInput ?? (currentDiscountDzd ? String(currentDiscountDzd) : "")}
                    onChange={(event) => setDiscountInput(event.target.value)}
                    className="h-9 min-w-0 flex-1"
                    placeholder="0"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void saveDiscount()}
                    disabled={savingDiscount || !discountChanged || sentToCourier}
                    className="shrink-0"
                  >
                    {savingDiscount
                      ? "جارٍ الحفظ..."
                      : currentDiscountDzd && parsedDraftDiscount === 0
                        ? "إلغاء الخصم"
                        : "حفظ الخصم"}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  الإجمالي بعد الخصم: <strong className="text-foreground">{formatDzd(previewTotalDzd)}</strong>
                  {sentToCourier
                    ? " · لا يمكن تعديل الخصم بعد تسجيل الشحنة لدى شركة التوصيل."
                    : audience === "member"
                      ? " · يطبَّق الخصم حسب سياسة الفريق المسموحة (0% / 5% / 10%)."
                      : " · بعد الحفظ يُرسل هذا المبلغ تلقائياً كمبلغ تحصيل في البوليصة."}
                </p>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-lg bg-primary/5 px-3 py-2.5">
                <span className="font-semibold text-muted-foreground">
                  {discountChanged ? "المبلغ بعد الخصم (معاينة)" : "المبلغ عند الاستلام"}
                </span>
                <span className="font-bold text-base text-primary tabular-nums">{formatDzd(previewTotalDzd)}</span>
              </div>
            </section>
          </div>

          {trackingCode && (
            <section className="space-y-3 rounded-xl border border-purple-500/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Truck className="size-4 text-purple-600" />
                  <span className="font-bold text-sm">الشحنة</span>
                  <span className="font-mono font-bold text-purple-700 dark:text-purple-300" dir="ltr">
                    {trackingCode}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => void copy(trackingCode, "tracking")}
                    className="size-6"
                    aria-label="نسخ كود التتبع"
                  >
                    {copied === "tracking" ? <Check className="size-3 text-green-600" /> : <Copy className="size-3" />}
                  </Button>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  className="h-7 gap-1 text-[11px]"
                  onClick={() =>
                    window.open(
                      workspaceOrdersActionUrl(
                        audience,
                        "label_pdf",
                        `tracking=${encodeURIComponent(trackingCode)}`,
                      ),
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  <Printer className="size-3" />
                  <span>طباعة البوليصة</span>
                </Button>
              </div>
              <ShipmentTrackingPanel
                trackingCode={trackingCode}
                courierId={order.courierId}
                onSwitchOrder={
                  !isTerminal && onOpenSwitchDialog
                    ? () => {
                        onOpenChange(false);
                        onOpenSwitchDialog(order);
                      }
                    : undefined
                }
              />
            </section>
          )}

          {audience === "admin" && (
          <section className="min-w-0 overflow-hidden rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <h3 className="mb-2 font-bold text-foreground text-sm">تتبع الحملة والمصدر (Attribution &amp; Redex)</h3>
            <div className="divide-y">
              <InfoRow label="مصدر الطلب (attribution_source)">
                <Badge variant="outline" className="text-[11px]">
                  {formatAttributionSourceLabel(attributionSource)} ({attributionSource})
                </Badge>
              </InfoRow>
              {utmCampaign && (
                <InfoRow label="الحملة (utm_campaign)">
                  <span className="block max-w-[180px] sm:max-w-[260px] truncate font-mono" title={utmCampaign}>
                    {utmCampaign}
                  </span>
                </InfoRow>
              )}
              {fbCampaignId && (
                <InfoRow label="معرف الحملة (fb_campaign_id)">
                  <span
                    className="block max-w-[180px] sm:max-w-[260px] truncate font-mono"
                    dir="ltr"
                    title={fbCampaignId}
                  >
                    {fbCampaignId}
                  </span>
                </InfoRow>
              )}
              {fbAdsetId && (
                <InfoRow label="المجموعة الإعلانية (fb_adset_id)">
                  <span className="block max-w-[180px] sm:max-w-[260px] truncate font-mono" dir="ltr" title={fbAdsetId}>
                    {fbAdsetId}
                  </span>
                </InfoRow>
              )}
              {fbAdId && (
                <InfoRow label="الإعلان (fb_ad_id)">
                  <span className="block max-w-[180px] sm:max-w-[260px] truncate font-mono" dir="ltr" title={fbAdId}>
                    {fbAdId}
                  </span>
                </InfoRow>
              )}
              {fbclid && (
                <InfoRow label="معرف النقرة (fbclid)">
                  <div className="flex min-w-0 max-w-full items-center justify-end gap-1">
                    <code
                      className="max-w-[140px] sm:max-w-[220px] truncate rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px]"
                      dir="ltr"
                      title={fbclid}
                    >
                      {shortenLongToken(fbclid, 10, 8)}
                    </code>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => void copy(fbclid, "fbclid")}
                      className="size-6 shrink-0 text-muted-foreground hover:text-primary"
                      aria-label="نسخ معرف النقرة"
                      title="نسخ القيمة الكاملة"
                    >
                      {copied === "fbclid" ? <Check className="size-3 text-green-600" /> : <Copy className="size-3" />}
                    </Button>
                  </div>
                </InfoRow>
              )}
              <InfoRow label="مطابقة التوصيل (redex_tracking_id)">
                <span className="block max-w-[180px] sm:max-w-[260px] truncate font-mono" dir="ltr">
                  {trackingCode || "لم يُربط بعد"}
                </span>
              </InfoRow>
            </div>
          </section>
          )}

          {order.conversions && order.conversions.length > 0 && (
            <section className="rounded-xl border p-3">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="flex w-full items-center justify-between text-muted-foreground"
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  <History className="size-3.5" />
                  سجل التحويلات ({order.conversions.length})
                </span>
                <span>{showHistory ? "إخفاء" : "عرض"}</span>
              </button>
              {showHistory && (
                <ol className="mt-2 space-y-2">
                  {order.conversions.map((c, i) => (
                    <li key={c.conversion_id ?? `${c.timestamp_utc}-${i}`} className="rounded-md bg-muted/30 p-2">
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>تحويل #{c.conversion_sequence || i + 1}</span>
                        <span>{formatDate(c.timestamp_utc)}</span>
                      </div>
                      {c.reason && <div className="mt-0.5 text-foreground">{c.reason}</div>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </div>

        {/* Footer: one row for outcome statuses, one group for routing actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-6 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {onUpdateStatus && transitions.includes("confirmed") && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1 text-blue-700 border-blue-500/40 hover:bg-blue-500/10"
                onClick={() => runStatus("confirmed")}
              >
                <CheckCircle2 className="size-3.5" />
                تأكيد
              </Button>
            )}
            {audience === "admin" && onUpdateStatus && transitions.includes("delivered") && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1 text-emerald-800 border-emerald-500/40 hover:bg-emerald-500/10 dark:text-emerald-300"
                onClick={() => runStatus("delivered")}
              >
                <CheckCircle2 className="size-3.5" />
                مستلمة
              </Button>
            )}
            {audience === "admin" && onUpdateStatus && transitions.includes("returned") && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1 text-orange-800 border-orange-500/40 hover:bg-orange-500/10 dark:text-orange-300"
                onClick={() => runStatus("returned")}
              >
                <RotateCcw className="size-3.5" />
                مرتجعة
              </Button>
            )}
            {onUpdateStatus && transitions.includes("cancelled") && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1 text-red-700 border-red-500/40 hover:bg-red-500/10"
                onClick={() => runStatus("cancelled")}
              >
                <XCircle className="size-3.5" />
                إلغاء
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <OrderWhatsAppButton orderId={order.id} mode={audience} />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="gap-1.5 border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15"
              onClick={() => {
                const href = getOrderDetailHref(order.id, audience);
                onOpenChange(false);
                navigateWithOrderTransition(router, href, order);
              }}
            >
              <span>المزيد من تفاصيل الطلبية</span>
              <ArrowUpLeft className="size-3.5" />
            </Button>
            {!isTerminal && onOpenSwitchDialog && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1"
                onClick={() => {
                  onOpenChange(false);
                  onOpenSwitchDialog(order);
                }}
              >
                <RefreshCw className="size-3.5" />
                تحويل
              </Button>
            )}
            {!sentToCourier && !isTerminal && onOpenPushDialog && (
              <Button
                size="sm"
                className="gap-1 bg-emerald-700 text-white hover:bg-emerald-800"
                onClick={() => {
                  onOpenChange(false);
                  onOpenPushDialog(order);
                }}
              >
                <Truck className="size-3.5" />
                إرسال للتوصيل
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
              إغلاق
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
