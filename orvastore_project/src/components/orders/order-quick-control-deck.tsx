"use client";

import * as React from "react";

import {
  Check,
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  Minus,
  Package,
  Percent,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Truck,
  User,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";

import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { getAvailableTransitions } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/status-transitions";
import { confirmAction } from "@/components/confirm-action-host";
import { OrderWhatsAppButton } from "@/components/conversion/order-whatsapp-button";
import {
  AnimatedCopyIcon,
  AnimatedStageContainer,
  TAB_INDICATOR_SPRING,
} from "@/components/orders/animated-stage-container";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { extractEditableOrderItems, type OrderLineItem, recalculateOrderTotalsWithItems } from "@/lib/order-items";
import { formatDzd, orvaFetch } from "@/lib/orva-api";
import type { Product } from "@/lib/repository/product-types";
import { unsavedAttr } from "@/lib/ui/unsaved";
import { getWorkspaceOrdersRepository, workspaceOrdersActionUrl } from "@/lib/workspace/workspace-api";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

type ControlTabId = "contact" | "items" | "discount" | "actions";

const CONTROL_TABS: Array<{ id: ControlTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "contact", label: "العميل", icon: User },
  { id: "items", label: "المنتجات", icon: Package },
  { id: "discount", label: "الخصم", icon: Percent },
  { id: "actions", label: "الإجراء", icon: SlidersHorizontal },
];

function parseNumericAmount(value: unknown): number {
  const parsed = Number(String(value ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface OrderQuickControlDeckProps {
  order: OrderRow;
  trackingCode: string;
  sentToCourier: boolean;
  isTerminal: boolean;
  statusBusy: boolean;
  workspace: WorkspaceAudience;
  onOpenPushDialog: () => void;
  onOpenSwitchDialog: () => void;
  onUpdateStatus: (nextStatus: string) => Promise<void> | void;
  onOrderPatched: (patch: Partial<OrderRow>, rawPatch?: Record<string, unknown>) => void;
  onOrderDeleted: () => void;
}

export function OrderQuickControlDeck({
  order,
  trackingCode,
  sentToCourier,
  isTerminal,
  statusBusy,
  workspace,
  onOpenPushDialog,
  onOpenSwitchDialog,
  onUpdateStatus,
  onOrderPatched,
  onOrderDeleted,
}: OrderQuickControlDeckProps) {
  const [activeTab, setActiveTab] = React.useState<ControlTabId>("contact");
  const [copiedSlip, setCopiedSlip] = React.useState(false);

  const raw = React.useMemo(
    () => (order.rawOrder && typeof order.rawOrder === "object" ? (order.rawOrder as Record<string, unknown>) : {}),
    [order.rawOrder],
  );
  const metadata = React.useMemo(
    () => (raw.metadata && typeof raw.metadata === "object" ? (raw.metadata as Record<string, unknown>) : {}),
    [raw],
  );

  // ── 1. Contact & Destination State ──
  const initialPhone2 = String(raw.customer_phone2 ?? metadata.phone2 ?? "").trim();
  const initialAddress = String(raw.delivery_address ?? "").trim();
  const initialDeliveryMode: "home" | "desk" =
    order.deliveryType?.includes("مكتب") || order.deliveryType?.toLowerCase().includes("desk") ? "desk" : "home";

  const [nameDraft, setNameDraft] = React.useState(order.customer && order.customer !== "—" ? order.customer : "");
  const [phoneDraft, setPhoneDraft] = React.useState(order.phone || "");
  const [phone2Draft, setPhone2Draft] = React.useState(initialPhone2);
  const [communeDraft, setCommuneDraft] = React.useState(order.commune || "");
  const [addressDraft, setAddressDraft] = React.useState(initialAddress);
  const [deliveryModeDraft, setDeliveryModeDraft] = React.useState<"home" | "desk">(initialDeliveryMode);
  const [savingContact, setSavingContact] = React.useState(false);

  React.useEffect(() => {
    setNameDraft(order.customer && order.customer !== "—" ? order.customer : "");
    setPhoneDraft(order.phone || "");
    setPhone2Draft(initialPhone2);
    setCommuneDraft(order.commune || "");
    setAddressDraft(initialAddress);
    setDeliveryModeDraft(initialDeliveryMode);
  }, [order.customer, order.phone, order.commune, initialPhone2, initialAddress, initialDeliveryMode]);

  const isContactDirty =
    nameDraft.trim() !== (order.customer && order.customer !== "—" ? order.customer : "").trim() ||
    phoneDraft.trim() !== (order.phone || "").trim() ||
    phone2Draft.trim() !== initialPhone2 ||
    communeDraft.trim() !== (order.commune || "").trim() ||
    addressDraft.trim() !== initialAddress ||
    deliveryModeDraft !== initialDeliveryMode;

  // ── 2. Products / Line Items State ──
  const baseItems = React.useMemo(
    () =>
      extractEditableOrderItems({
        itemsText: order.items,
        priceNum: order.priceNum ?? 0,
        shippingFeeText: order.shippingFee,
        totalText: order.total,
        rawOrder: raw,
      }),
    [order.items, order.priceNum, order.shippingFee, order.total, raw],
  );
  const [draftItems, setDraftItems] = React.useState<OrderLineItem[]>(baseItems);
  const [catalogProducts, setCatalogProducts] = React.useState<Product[]>([]);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [selectedAddProductId, setSelectedAddProductId] = React.useState<string>("");
  const [savingItems, setSavingItems] = React.useState(false);

  React.useEffect(() => {
    setDraftItems(baseItems.map((it) => ({ ...it })));
  }, [baseItems]);

  React.useEffect(() => {
    if (catalogLoaded) return;
    let cancelled = false;
    orvaFetch("/api/store-products")
      .then((r) => r.json())
      .then((res: { success?: boolean; data?: Product[] }) => {
        if (cancelled || !res?.success || !Array.isArray(res.data)) return;
        const active = res.data.filter((p) => p.status !== "archived");
        setCatalogProducts(active);
        if (active.length > 0) setSelectedAddProductId(active[0].id);
        setCatalogLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [catalogLoaded]);

  const itemsSerializedBase = React.useMemo(
    () => baseItems.map((i) => `${i.productId ?? i.productName}:${i.quantity}:${i.unitPrice}`).join("|"),
    [baseItems],
  );
  const itemsSerializedDraft = React.useMemo(
    () => draftItems.map((i) => `${i.productId ?? i.productName}:${i.quantity}:${i.unitPrice}`).join("|"),
    [draftItems],
  );
  const isItemsDirty = draftItems.length > 0 && itemsSerializedDraft !== itemsSerializedBase;

  // ── 3. Discount State ──
  const discountMeta =
    metadata.orderDiscount && typeof metadata.orderDiscount === "object"
      ? (metadata.orderDiscount as Record<string, unknown>)
      : null;
  const currentDiscountDzd = parseNumericAmount(discountMeta?.amountDzd);
  const shippingFeeDzd =
    parseNumericAmount(raw.delivery_fee) ||
    parseNumericAmount(raw.shipping_fee) ||
    parseNumericAmount(order.shippingFee);
  const originalTotalDzd = parseNumericAmount(discountMeta?.originalTotalDzd) || parseNumericAmount(order.total);

  const [discountDraft, setDiscountDraft] = React.useState<string>(
    currentDiscountDzd > 0 ? String(currentDiscountDzd) : "",
  );
  const [savingDiscount, setSavingDiscount] = React.useState(false);

  React.useEffect(() => {
    setDiscountDraft(currentDiscountDzd > 0 ? String(currentDiscountDzd) : "");
  }, [currentDiscountDzd]);

  const parsedDiscount = React.useMemo(() => {
    const trimmed = discountDraft.trim();
    if (!trimmed) return 0;
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }, [discountDraft]);

  const isDiscountDirty = parsedDiscount !== null && parsedDiscount !== currentDiscountDzd;
  const previewDiscountedTotal =
    parsedDiscount !== null && parsedDiscount < originalTotalDzd
      ? Math.max(0, originalTotalDzd - parsedDiscount)
      : Math.max(0, originalTotalDzd - currentDiscountDzd);

  const draftSubtotalDzd = draftItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const draftItemsTotals = recalculateOrderTotalsWithItems({
    subtotalDzd: draftSubtotalDzd,
    shippingFeeDzd,
    discountDzd: currentDiscountDzd,
  });

  // ── 4. Actions & Admin Note State ──
  const [noteDraft, setNoteDraft] = React.useState("");
  const [savingNote, setSavingNote] = React.useState(false);
  const [deletingOrder, setDeletingOrder] = React.useState(false);

  const lastAdminNote = React.useMemo(() => {
    if (metadata.lastAdminNote && typeof metadata.lastAdminNote === "object") {
      const n = (metadata.lastAdminNote as Record<string, unknown>).note;
      if (typeof n === "string" && n.trim()) return n.trim();
    }
    return null;
  }, [metadata]);

  const anyUnsaved = isContactDirty || isItemsDirty || isDiscountDirty || noteDraft.trim().length > 0;
  const transitions = getAvailableTransitions(order);

  // ── Handlers ──
  const handleCopySlip = React.useCallback(() => {
    const slip = `${order.id} · ${order.customer || "عميل"} · ${order.phone || "—"} · ${order.wilaya || "—"}${order.commune ? ` (${order.commune})` : ""} · ${order.total}`;
    navigator.clipboard?.writeText(slip);
    setCopiedSlip(true);
    toast.add({ title: "تم نسخ ملخص الطلبية", description: slip, type: "success" });
    window.setTimeout(() => setCopiedSlip(false), 1600);
  }, [order.id, order.customer, order.phone, order.wilaya, order.commune, order.total]);

  const handleSaveContact = React.useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!isContactDirty || savingContact) return;
      setSavingContact(true);
      try {
        const res = await orvaFetch(workspaceOrdersActionUrl(workspace, "update_order_contact"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: order.id,
            customerName: nameDraft.trim(),
            phone: phoneDraft.trim(),
            phone2: phone2Draft.trim() || null,
            commune: communeDraft.trim(),
            deliveryAddress: addressDraft.trim() || null,
            deliveryType: deliveryModeDraft,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          customerName?: string;
          phone?: string;
          phone2?: string | null;
          commune?: string;
          deliveryAddress?: string | null;
          deliveryTypeLabel?: string;
          courierSynced?: boolean;
          error?: string;
        } | null;

        if (!res.ok || !data?.success) {
          throw new Error(data?.error ?? "تعذر حفظ تعديلات العميل.");
        }

        const nextDeliveryLabel =
          data.deliveryTypeLabel ?? (deliveryModeDraft === "desk" ? "استلام من المكتب (Stop Desk)" : "توصيل للمنزل");

        onOrderPatched(
          {
            customer: data.customerName ?? nameDraft.trim(),
            phone: data.phone ?? phoneDraft.trim(),
            commune: data.commune ?? communeDraft.trim(),
            deliveryType: nextDeliveryLabel,
          },
          {
            customer_phone2: data.phone2 ?? (phone2Draft.trim() || null),
            delivery_address: data.deliveryAddress ?? (addressDraft.trim() || null),
          },
        );
        toast.add({
          title: "تم حفظ بيانات العميل",
          description: data.courierSynced ? "تم التحديث ومزامنته مع شركة التوصيل." : "تم تحديث الطلبية فوراً.",
          type: "success",
        });
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      } catch (err) {
        toast.add({
          title: "تعذر الحفظ",
          description: err instanceof Error ? err.message : "تحقق من البيانات المدخلة.",
          type: "error",
        });
      } finally {
        setSavingContact(false);
      }
    },
    [
      isContactDirty,
      savingContact,
      workspace,
      order.id,
      nameDraft,
      phoneDraft,
      phone2Draft,
      communeDraft,
      addressDraft,
      deliveryModeDraft,
      onOrderPatched,
    ],
  );

  const handleUpdateQty = (idx: number, delta: number) => {
    setDraftItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const nextQty = Math.max(1, Math.min(99, row.quantity + delta));
        return { ...row, quantity: nextQty, lineTotal: row.unitPrice * nextQty };
      }),
    );
  };

  const handleRemoveItem = (idx: number) => {
    setDraftItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleAddCatalogProduct = () => {
    const picked = catalogProducts.find((p) => p.id === selectedAddProductId) ?? catalogProducts[0];
    if (!picked) return;
    const unitPrice = Math.round(picked.sellingPrice);
    setDraftItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) => it.productId === picked.id || it.productName.trim() === picked.title.trim(),
      );
      if (existingIdx >= 0) {
        return prev.map((it, i) => {
          if (i !== existingIdx) return it;
          const nextQty = Math.min(99, it.quantity + 1);
          return { ...it, quantity: nextQty, lineTotal: it.unitPrice * nextQty };
        });
      }
      return [
        ...prev,
        {
          productId: picked.id,
          packId: picked.slug ? picked.slug.toUpperCase() : (picked.sku ?? null),
          sku: picked.sku ?? null,
          productName: picked.title,
          quantity: 1,
          unitPrice,
          lineTotal: unitPrice,
        },
      ];
    });
  };

  const handleSaveItems = async () => {
    if (!isItemsDirty || draftItems.length === 0 || savingItems) return;
    setSavingItems(true);
    try {
      const res = await orvaFetch(workspaceOrdersActionUrl(workspace, "update_order_items"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, items: draftItems }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        items?: OrderLineItem[];
        productName?: string;
        subtotalDzd?: number;
        finalTotalDzd?: number;
        metadata?: Record<string, unknown>;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error ?? "تعذر تحديث منتجات الطلبية.");
      }
      const nextFinal = Number(data.finalTotalDzd ?? draftItemsTotals.finalTotalDzd);
      onOrderPatched(
        {
          items: data.productName ?? draftItems.map((i) => `${i.productName} ×${i.quantity}`).join(" + "),
          priceNum: Number(data.subtotalDzd ?? draftSubtotalDzd),
          total: formatDzd(nextFinal),
        },
        {
          items: data.items ?? draftItems,
          ...(data.metadata ? { metadata: data.metadata } : {}),
        },
      );
      toast.add({
        title: "تم تحديث المنتجات",
        description: `الإجمالي COD: ${formatDzd(nextFinal)}`,
        type: "success",
      });
      window.dispatchEvent(new CustomEvent("orva:orders-updated"));
    } catch (err) {
      toast.add({
        title: "تعذر تحديث المنتجات",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setSavingItems(false);
    }
  };

  const applyDiscountAmount = async (targetAmount: number | null) => {
    if (
      targetAmount === null ||
      !Number.isInteger(targetAmount) ||
      targetAmount < 0 ||
      targetAmount >= originalTotalDzd
    ) {
      toast.add({
        title: "قيمة خصم غير صالحة",
        description: "أدخل مبلغاً أقل من إجمالي الطلبية أو 0 للإلغاء.",
        type: "error",
      });
      return;
    }
    setSavingDiscount(true);
    try {
      const res = await orvaFetch(workspaceOrdersActionUrl(workspace, "apply_discount"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, discountDzd: targetAmount }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        discountDzd?: number;
        finalTotalDzd?: number;
        originalTotalDzd?: number;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error ?? "تعذر تطبيق الخصم.");
      }
      const savedDisc = Number(data.discountDzd ?? targetAmount);
      const savedFinal = Number(data.finalTotalDzd ?? Math.max(0, originalTotalDzd - savedDisc));
      const savedOrig = Number(data.originalTotalDzd ?? originalTotalDzd);
      setDiscountDraft(savedDisc > 0 ? String(savedDisc) : "");

      const nextMeta = { ...metadata };
      if (savedDisc > 0) {
        nextMeta.orderDiscount = {
          amountDzd: savedDisc,
          originalTotalDzd: savedOrig,
          finalTotalDzd: savedFinal,
        };
      } else {
        delete nextMeta.orderDiscount;
      }
      onOrderPatched({ total: formatDzd(savedFinal) }, { metadata: nextMeta });
      toast.add({
        title: savedDisc > 0 ? "تم تطبيق الخصم" : "تم إلغاء الخصم",
        description: `الإجمالي عند الاستلام: ${formatDzd(savedFinal)}`,
        type: "success",
      });
      window.dispatchEvent(new CustomEvent("orva:orders-updated"));
    } catch (err) {
      toast.add({
        title: "تعذر حفظ الخصم",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setSavingDiscount(false);
    }
  };

  const handleSaveAdminNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = noteDraft.trim();
    if (!clean || savingNote) return;
    setSavingNote(true);
    try {
      const res = await orvaFetch(workspaceOrdersActionUrl(workspace, "update_order_contact"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, adminNote: clean }),
      });
      const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error ?? "تعذر حفظ الملاحظة.");
      }
      setNoteDraft("");
      onOrderPatched(
        {},
        {
          metadata: {
            ...metadata,
            lastAdminNote: { note: clean, timestamp_utc: new Date().toISOString() },
          },
        },
      );
      toast.add({ title: "تم حفظ الملاحظة الإدارية", type: "success" });
      window.dispatchEvent(new CustomEvent("orva:orders-updated"));
    } catch (err) {
      toast.add({
        title: "تعذر حفظ الملاحظة",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteOrder = async () => {
    if (deletingOrder) return;
    const confirmed = await confirmAction({
      title: "حذف الطلبية نهائياً",
      description: `هل أنت متأكد من حذف الطلبية ${order.id}؟`,
      confirmLabel: "حذف الطلبية",
    });
    if (!confirmed) return;

    setDeletingOrder(true);
    try {
      const ok = await getWorkspaceOrdersRepository(workspace).deleteOrder(order.id);
      if (!ok) throw new Error("تعذر حذف الطلبية.");
      toast.add({ title: "تم حذف الطلبية", description: order.id, type: "success" });
      window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      onOrderDeleted();
    } catch (err) {
      toast.add({
        title: "تعذر الحذف",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setDeletingOrder(false);
    }
  };

  const deckRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const node = deckRef.current;
    if (!node) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (activeTab === "contact" && isContactDirty) void handleSaveContact();
        else if (activeTab === "items" && isItemsDirty) void handleSaveItems();
        else if (activeTab === "discount" && isDiscountDirty) void applyDiscountAmount(parsedDiscount);
      }
    };
    node.addEventListener("keydown", onKeyDown);
    return () => node.removeEventListener("keydown", onKeyDown);
  });

  const labelPdfUrl = trackingCode
    ? workspaceOrdersActionUrl(workspace, "label_pdf", `tracking=${encodeURIComponent(trackingCode)}`)
    : null;

  const handleSwapPrimaryCatalogProduct = (productId: string) => {
    const picked = catalogProducts.find((p) => p.id === productId);
    if (!picked) return;
    const unitPrice = Math.round(picked.sellingPrice);
    setDraftItems((prev) => {
      if (prev.length === 0) {
        return [
          {
            productId: picked.id,
            packId: picked.slug ? picked.slug.toUpperCase() : (picked.sku ?? null),
            sku: picked.sku ?? picked.slug ?? null,
            productName: picked.title,
            quantity: 1,
            unitPrice,
            lineTotal: unitPrice,
          },
        ];
      }
      return prev.map((it, idx) =>
        idx === 0
          ? {
              ...it,
              productId: picked.id,
              packId: picked.slug ? picked.slug.toUpperCase() : (picked.sku ?? it.packId ?? null),
              sku: picked.sku ?? picked.slug ?? it.sku ?? null,
              productName: picked.title,
              unitPrice,
              lineTotal: unitPrice * it.quantity,
            }
          : it,
      );
    });
  };

  const primaryItem = draftItems[0] ?? null;
  const primarySkuLabel =
    primaryItem?.sku?.trim() ||
    (primaryItem?.packId ? primaryItem.packId.toLowerCase() : "") ||
    (primaryItem?.productId ? primaryItem.productId.toLowerCase() : "legacy-pack1");

  return (
    <div
      ref={deckRef}
      data-unsaved={unsavedAttr(anyUnsaved)}
      className="space-y-4 rounded-[8px] border border-[#1E2538] bg-[#0A0E1A] p-4 text-[#E8ECF4]"
      dir="rtl"
    >
      {/* 1. Communication & Dispatch Row: [اتصال] [واتساب] [نسخ] [تحويل] */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {order.phone ? (
          <a
            href={`tel:${order.phone}`}
            className="orva-dispatch-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[12px] text-[#E8ECF4] hover:border-[#2C3650] hover:bg-[#1B2236]"
          >
            <Phone className="size-3.5 text-[#10B981]" aria-hidden="true" />
            <span>اتصال</span>
          </a>
        ) : (
          <span className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#141929]/50 px-2.5 text-[12px] text-[#8B95A8]">
            <Phone className="size-3.5" aria-hidden="true" />
            <span>بلا هاتف</span>
          </span>
        )}

        <OrderWhatsAppButton
          orderId={order.id}
          mode={workspace}
          className="orva-dispatch-btn h-8 w-full justify-center rounded-[4px] border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[12px] text-[#E8ECF4] hover:border-[#10B981]/50 hover:bg-[#10B981]/12 hover:text-[#10B981]"
        />

        <button
          type="button"
          onClick={handleCopySlip}
          className="orva-dispatch-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[12px] text-[#E8ECF4] hover:border-[#2C3650] hover:bg-[#1B2236]"
          title="نسخ ملخص الطلبية"
        >
          <AnimatedCopyIcon copied={copiedSlip} className="size-3.5 text-[#8B95A8]" />
          <span>نسخ</span>
        </button>

        {!isTerminal ? (
          <button
            type="button"
            onClick={onOpenSwitchDialog}
            className="orva-dispatch-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[12px] text-[#E8ECF4] hover:border-[#F97316]/50 hover:bg-[#F97316]/12 hover:text-[#F97316]"
          >
            <RefreshCw className="size-3.5 text-[#F97316]" aria-hidden="true" />
            <span>تحويل</span>
          </button>
        ) : (
          <button
            type="button"
            disabled
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] border border-[#1E2538] bg-[#141929]/50 px-2.5 font-medium text-[12px] text-[#8B95A8] opacity-60"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>مقفلة</span>
          </button>
        )}
      </div>

      {/* 2. Primary Product + Quantity [+ 1 -] + SKU Dropdown + Shipping COD Row */}
      <div className="space-y-2.5 rounded-[6px] border border-[#1E2538] bg-[#141929] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-[#8B95A8]">المنتج الأساسي</div>
            <div className="truncate font-medium text-[14px] text-[#E8ECF4]">
              {primaryItem?.productName || order.items || "—"}
            </div>
          </div>

          {primaryItem ? (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => handleUpdateQty(0, 1)}
                aria-label="زيادة الكمية"
                className="orva-dispatch-btn grid size-7 place-items-center rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] text-[#E8ECF4] hover:border-[#2C3650] hover:bg-[#1B2236]"
              >
                <Plus className="size-3.5" />
              </button>
              <span className="min-w-7 text-center font-mono font-semibold text-[13px] text-[#E8ECF4] tabular-nums">
                {primaryItem.quantity}
              </span>
              <button
                type="button"
                onClick={() => handleUpdateQty(0, -1)}
                disabled={primaryItem.quantity <= 1}
                aria-label="إنقاص الكمية"
                className="orva-dispatch-btn grid size-7 place-items-center rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] text-[#E8ECF4] hover:border-[#2C3650] hover:bg-[#1B2236] disabled:opacity-40"
              >
                <Minus className="size-3.5" />
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E2538] pt-2.5 text-[12px]">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-[#8B95A8]">SKU:</span>
            {catalogProducts.length > 0 ? (
              <Select
                value={primaryItem?.productId ?? ""}
                onValueChange={(val) => {
                  if (val) handleSwapPrimaryCatalogProduct(val);
                }}
              >
                <SelectTrigger className="h-7 min-w-[130px] flex-1 rounded-[4px] border-[#1E2538] bg-[#0A0E1A] px-2 font-mono text-[11px] text-[#E8ECF4]">
                  <SelectValue placeholder={primarySkuLabel}>{primarySkuLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent dir="rtl" className="border-[#1E2538] bg-[#141929] text-[12px] text-[#E8ECF4]">
                  {catalogProducts.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.sku || p.slug || p.id} — {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span
                className="truncate rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] px-2 py-0.5 font-mono text-[11px] text-[#E8ECF4]"
                dir="ltr"
              >
                {primarySkuLabel}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="text-[#8B95A8]">COD توصيل:</span>
            <span className="font-semibold text-[#F97316] tabular-nums">{order.shippingFee || "600 د.ج"}</span>
            {isItemsDirty ? (
              <button
                type="button"
                disabled={savingItems}
                onClick={() => void handleSaveItems()}
                className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#F97316] px-2.5 font-semibold text-[#0A0E1A] text-[11px]"
              >
                {savingItems ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>حفظ</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* 3. Segmented CRUD Mode Switcher */}
      <div
        role="tablist"
        aria-label="تحكم سريع في الطلبية"
        className="grid grid-cols-4 gap-1 rounded-[6px] border border-[#1E2538] bg-[#141929] p-1"
      >
        {CONTROL_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const hasTabDot =
            (tab.id === "contact" && isContactDirty) ||
            (tab.id === "items" && isItemsDirty) ||
            (tab.id === "discount" && (isDiscountDirty || currentDiscountDzd > 0));
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex h-7 items-center justify-center gap-1 rounded-[4px] px-1.5 font-medium text-[11px] transition-colors duration-150 select-none focus-visible:outline-2 focus-visible:outline-[#F97316] ${
                active ? "text-[#E8ECF4]" : "text-[#8B95A8] hover:text-[#E8ECF4]"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="order-control-segment-indicator"
                  transition={TAB_INDICATOR_SPRING}
                  className="absolute inset-0 rounded-[4px] border border-[#2C3650] bg-[#1B2236]"
                />
              ) : null}
              <Icon className="relative z-10 size-3 shrink-0" />
              <span className="relative z-10 truncate">{tab.label}</span>
              {hasTabDot ? (
                <span className="relative z-10 size-1.5 shrink-0 rounded-full bg-[#F97316]" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 3. Measured-Height Active Control Panel */}
      <AnimatedStageContainer stageKey={activeTab}>
        {activeTab === "contact" ? (
          <form onSubmit={(e) => void handleSaveContact(e)} className="space-y-2.5 text-[12px]">
            <div className="grid grid-cols-2 gap-2">
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder="اسم العميل"
                aria-label="اسم العميل"
                className="h-8 rounded-[4px] border-[#1E2538] bg-[#141929] text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
              <Input
                value={phoneDraft}
                onChange={(e) => setPhoneDraft(e.target.value)}
                placeholder="05 / 06 / 07"
                aria-label="رقم الهاتف"
                dir="ltr"
                className="h-8 rounded-[4px] border-[#1E2538] bg-[#141929] font-mono text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
              <Input
                value={phone2Draft}
                onChange={(e) => setPhone2Draft(e.target.value)}
                placeholder="هاتف 2 (اختياري)"
                aria-label="هاتف إضافي"
                dir="ltr"
                className="h-8 rounded-[4px] border-[#1E2538] bg-[#141929] font-mono text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
              <Input
                value={communeDraft}
                onChange={(e) => setCommuneDraft(e.target.value)}
                placeholder="البلدية"
                aria-label="البلدية"
                className="h-8 rounded-[4px] border-[#1E2538] bg-[#141929] text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex shrink-0 rounded-[4px] border border-[#1E2538] bg-[#141929] p-0.5">
                <button
                  type="button"
                  onClick={() => setDeliveryModeDraft("home")}
                  className={`rounded-[3px] px-2.5 py-1 text-[11px] transition-colors ${
                    deliveryModeDraft === "home"
                      ? "bg-[#F97316] font-semibold text-[#0A0E1A]"
                      : "text-[#8B95A8] hover:text-[#E8ECF4]"
                  }`}
                >
                  منزل
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryModeDraft("desk")}
                  className={`rounded-[3px] px-2.5 py-1 text-[11px] transition-colors ${
                    deliveryModeDraft === "desk"
                      ? "bg-[#F97316] font-semibold text-[#0A0E1A]"
                      : "text-[#8B95A8] hover:text-[#E8ECF4]"
                  }`}
                >
                  مكتب
                </button>
              </div>
              <Input
                value={addressDraft}
                onChange={(e) => setAddressDraft(e.target.value)}
                placeholder="العنوان أو المكتب..."
                aria-label="عنوان التسليم"
                className="h-8 flex-1 rounded-[4px] border-[#1E2538] bg-[#141929] text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-[#8B95A8]">
                {isContactDirty ? "تعديلات غير محفوظة (Ctrl+S)" : "بيانات المستلم محدّثة"}
              </span>
              <button
                type="submit"
                disabled={!isContactDirty || savingContact}
                className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#F97316] px-3 font-semibold text-[#0A0E1A] text-[11px] disabled:opacity-45"
              >
                {savingContact ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>حفظ</span>
              </button>
            </div>
          </form>
        ) : activeTab === "items" ? (
          <div className="space-y-2.5 text-[12px]">
            <div className="max-h-36 space-y-1.5 overflow-y-auto overscroll-contain pe-0.5">
              {draftItems.map((item, idx) => (
                <div
                  key={`${item.productId ?? item.productName}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-[6px] border border-[#1E2538] bg-[#141929] px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[12px] text-[#E8ECF4]">{item.productName}</div>
                    <div className="text-[11px] text-[#8B95A8] tabular-nums">{formatDzd(item.lineTotal)}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleUpdateQty(idx, -1)}
                      disabled={item.quantity <= 1}
                      aria-label="إنقاص الكمية"
                      className="orva-dispatch-btn grid size-6 place-items-center rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] text-[#E8ECF4] disabled:opacity-40"
                    >
                      <Minus className="size-3" />
                    </button>
                    <span className="w-5 text-center font-mono font-semibold text-[11px] text-[#E8ECF4] tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateQty(idx, 1)}
                      aria-label="زيادة الكمية"
                      className="orva-dispatch-btn grid size-6 place-items-center rounded-[4px] border border-[#1E2538] bg-[#0A0E1A] text-[#E8ECF4]"
                    >
                      <Plus className="size-3" />
                    </button>
                    {draftItems.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        aria-label="حذف المنتج"
                        className="orva-dispatch-btn grid size-6 place-items-center rounded-[4px] text-[#EF4444] hover:bg-[#EF4444]/15"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {catalogProducts.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <Select
                  value={selectedAddProductId}
                  onValueChange={(val) => {
                    if (val) setSelectedAddProductId(val);
                  }}
                >
                  <SelectTrigger className="h-8 flex-1 rounded-[4px] border-[#1E2538] bg-[#141929] text-[11px] text-[#E8ECF4]">
                    <SelectValue placeholder="اختر منتجاً..." />
                  </SelectTrigger>
                  <SelectContent dir="rtl" className="border-[#1E2538] bg-[#141929] text-xs text-[#E8ECF4]">
                    {catalogProducts.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.title} ({formatDzd(Math.round(p.sellingPrice))})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <button
                  type="button"
                  onClick={handleAddCatalogProduct}
                  className="orva-dispatch-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[11px] text-[#E8ECF4] hover:bg-[#1B2236]"
                >
                  <Plus className="size-3" />
                  <span>إضافة</span>
                </button>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2 border-t border-[#1E2538] pt-2">
              <span className="font-semibold text-[12px] text-[#F97316] tabular-nums">
                COD: {formatDzd(draftItemsTotals.finalTotalDzd)}
              </span>
              <button
                type="button"
                disabled={!isItemsDirty || savingItems}
                onClick={() => void handleSaveItems()}
                className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#F97316] px-3 font-semibold text-[#0A0E1A] text-[11px] disabled:opacity-45"
              >
                {savingItems ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>حفظ</span>
              </button>
            </div>
          </div>
        ) : activeTab === "discount" ? (
          <div className="space-y-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-1.5">
              {[200, 500, 1000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDiscountDraft(String(preset))}
                  className="orva-dispatch-btn rounded-[4px] border border-[#1E2538] bg-[#141929] px-2 py-1 font-mono text-[11px] text-[#E8ECF4] hover:bg-[#1B2236]"
                >
                  -{preset}
                </button>
              ))}
              {shippingFeeDzd > 0 ? (
                <button
                  type="button"
                  onClick={() => setDiscountDraft(String(shippingFeeDzd))}
                  className="orva-dispatch-btn rounded-[4px] border border-[#1E2538] bg-[#141929] px-2 py-1 text-[11px] text-[#E8ECF4] hover:bg-[#1B2236]"
                >
                  شحن مجاني
                </button>
              ) : null}
              {currentDiscountDzd > 0 || discountDraft ? (
                <button
                  type="button"
                  onClick={() => setDiscountDraft("0")}
                  className="orva-dispatch-btn rounded-[4px] border border-[#EF4444]/40 bg-[#EF4444]/10 px-2 py-1 text-[11px] text-[#EF4444] hover:bg-[#EF4444]/20"
                >
                  إلغاء (0)
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              <Input
                value={discountDraft}
                onChange={(e) => setDiscountDraft(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="قيمة الخصم بالدينار (د.ج)"
                aria-label="قيمة الخصم بالدينار"
                inputMode="numeric"
                dir="ltr"
                className="h-8 flex-1 rounded-[4px] border-[#1E2538] bg-[#141929] font-mono text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
              <button
                type="button"
                disabled={!isDiscountDirty || savingDiscount || parsedDiscount === null}
                onClick={() => void applyDiscountAmount(parsedDiscount)}
                className="orva-dispatch-btn inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#F97316] px-3 font-semibold text-[#0A0E1A] text-[11px] disabled:opacity-45"
              >
                {savingDiscount ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>تطبيق</span>
              </button>
            </div>

            <div className="flex items-center justify-between rounded-[6px] border border-[#1E2538] bg-[#141929] px-3 py-1.5 text-[12px] tabular-nums">
              <span className="text-[#8B95A8] line-through">{formatDzd(originalTotalDzd)}</span>
              <span className="font-bold text-[#10B981]">{formatDzd(previewDiscountedTotal)}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 text-[12px]">
            {transitions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {transitions.includes("confirmed") ? (
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void onUpdateStatus("confirmed")}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/12 px-2.5 text-[11px] text-[#3B82F6]"
                  >
                    <CheckCircle2 className="size-3" />
                    <span>تأكيد</span>
                  </button>
                ) : null}
                {transitions.includes("delivered") ? (
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void onUpdateStatus("delivered")}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#10B981]/40 bg-[#10B981]/12 px-2.5 text-[11px] text-[#10B981]"
                  >
                    <CheckCircle2 className="size-3" />
                    <span>مستلمة</span>
                  </button>
                ) : null}
                {transitions.includes("returned") ? (
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void onUpdateStatus("returned")}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-2.5 text-[11px] text-[#F59E0B]"
                  >
                    <RotateCcw className="size-3" />
                    <span>مرتجعة</span>
                  </button>
                ) : null}
                {transitions.includes("cancelled") ? (
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void onUpdateStatus("cancelled")}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-full border border-[#EF4444]/40 bg-[#EF4444]/12 px-2.5 text-[11px] text-[#EF4444]"
                  >
                    <XCircle className="size-3" />
                    <span>إلغاء</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSaveAdminNote(e)} className="flex items-center gap-1.5">
              <Input
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="ملاحظة إدارية مختصرة..."
                aria-label="ملاحظة إدارية"
                maxLength={240}
                className="h-8 flex-1 rounded-[4px] border-[#1E2538] bg-[#141929] text-[12px] text-[#E8ECF4] placeholder:text-[#8B95A8]"
              />
              <button
                type="submit"
                disabled={!noteDraft.trim() || savingNote}
                className="orva-dispatch-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[11px] text-[#E8ECF4] hover:bg-[#1B2236] disabled:opacity-45"
              >
                {savingNote ? <Loader2 className="size-3 animate-spin" /> : <MessageSquarePlus className="size-3" />}
                <span>حفظ</span>
              </button>
            </form>

            {lastAdminNote ? (
              <div className="truncate rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 py-1.5 text-[11px] text-[#8B95A8]">
                ملاحظة: <span className="font-medium text-[#E8ECF4]">{lastAdminNote}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#1E2538] pt-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {!sentToCourier && !isTerminal ? (
                  <button
                    type="button"
                    onClick={onOpenPushDialog}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#F97316] px-2.5 font-semibold text-[#0A0E1A] text-[11px]"
                  >
                    <Truck className="size-3" />
                    <span>إرسال للتوصيل</span>
                  </button>
                ) : null}
                {labelPdfUrl ? (
                  <button
                    type="button"
                    onClick={() => window.open(labelPdfUrl, "_blank", "noopener,noreferrer")}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[11px] text-[#E8ECF4] hover:bg-[#1B2236]"
                  >
                    <Printer className="size-3" />
                    <span>البوردورو</span>
                  </button>
                ) : null}
                {!isTerminal ? (
                  <button
                    type="button"
                    onClick={onOpenSwitchDialog}
                    className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#1E2538] bg-[#141929] px-2.5 font-medium text-[11px] text-[#E8ECF4] hover:bg-[#1B2236]"
                  >
                    <RefreshCw className="size-3" />
                    <span>تحويل الزبون</span>
                  </button>
                ) : null}
              </div>

              {workspace === "admin" ? (
                <button
                  type="button"
                  disabled={deletingOrder}
                  onClick={() => void handleDeleteOrder()}
                  className="orva-dispatch-btn inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#EF4444]/40 bg-[#EF4444]/12 px-2.5 font-medium text-[11px] text-[#EF4444] hover:bg-[#EF4444]/20"
                >
                  {deletingOrder ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                  <span>حذف</span>
                </button>
              ) : null}
            </div>
          </div>
        )}
      </AnimatedStageContainer>
    </div>
  );
}
