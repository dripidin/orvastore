"use client";

import * as React from "react";

import {
  Check,
  Loader2,
  MessageSquarePlus,
  Minus,
  Package,
  Percent,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Truck,
  User,
} from "lucide-react";
import { motion } from "motion/react";

import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { confirmAction } from "@/components/confirm-action-host";
import { OrderWhatsAppButton } from "@/components/conversion/order-whatsapp-button";
import {
  AnimatedCopyIcon,
  AnimatedStageContainer,
  TAB_INDICATOR_SPRING,
} from "@/components/orders/animated-stage-container";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  workspace,
  onOpenPushDialog,
  onOpenSwitchDialog,
  onOrderPatched,
  onOrderDeleted,
}: OrderQuickControlDeckProps) {
  const deckId = React.useId();
  const [activeTab, setActiveTab] = React.useState<ControlTabId>("contact");
  const [copiedSlip, setCopiedSlip] = React.useState(false);
  const tabRefs = React.useRef<Record<ControlTabId, HTMLButtonElement | null>>({
    contact: null,
    items: null,
    discount: null,
    actions: null,
  });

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
    if (activeTab !== "items" || catalogLoaded) return;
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
  }, [activeTab, catalogLoaded]);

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

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex = currentIndex;
    if (e.key === "ArrowLeft") {
      nextIndex = (currentIndex + 1) % CONTROL_TABS.length;
    } else if (e.key === "ArrowRight") {
      nextIndex = (currentIndex - 1 + CONTROL_TABS.length) % CONTROL_TABS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = CONTROL_TABS.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    const nextTab = CONTROL_TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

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

  return (
    <div
      ref={deckRef}
      data-unsaved={unsavedAttr(anyUnsaved)}
      className="rounded-2xl border border-border/80 bg-muted/25 p-2.5 space-y-2.5"
      dir="rtl"
    >
      {/* 1. Direct 1-Tap Contact & Dispatch Dock */}
      <div className="flex flex-wrap items-center gap-2">
        {order.phone ? (
          <a
            href={`tel:${order.phone}`}
            className="inline-flex min-h-10 sm:min-h-7 flex-1 items-center justify-center gap-1 rounded-xl border bg-background px-2.5 font-medium text-xs text-foreground shadow-2xs transition-[background-color,border-color,scale] duration-150 ease-out hover:bg-muted active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Phone className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>اتصال</span>
          </a>
        ) : null}

        <OrderWhatsAppButton orderId={order.id} mode={workspace} className="min-h-10 sm:min-h-7" />

        <button
          type="button"
          onClick={handleCopySlip}
          className="inline-flex min-h-10 sm:min-h-7 items-center justify-center gap-1 rounded-xl border bg-background px-2.5 font-medium text-xs text-foreground shadow-2xs transition-[background-color,border-color,scale] duration-150 ease-out hover:bg-muted enabled:active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-ring"
          title="نسخ ملخص الطلبية"
        >
          <AnimatedCopyIcon copied={copiedSlip} className="size-3.5" />
          <span>نسخ</span>
        </button>

        {!sentToCourier && !isTerminal ? (
          <button
            type="button"
            onClick={onOpenPushDialog}
            className="inline-flex min-h-10 sm:min-h-7 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 font-semibold text-xs text-white shadow-2xs transition-[background-color,scale] duration-150 ease-out hover:bg-emerald-700 enabled:active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Truck className="size-3.5" />
            <span>إرسال</span>
          </button>
        ) : !isTerminal ? (
          <button
            type="button"
            onClick={onOpenSwitchDialog}
            className="inline-flex min-h-10 sm:min-h-7 items-center justify-center gap-1 rounded-xl border bg-background px-2.5 font-medium text-xs text-foreground shadow-2xs transition-[background-color,scale] duration-150 ease-out hover:bg-muted enabled:active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <RefreshCw className="size-3.5 text-amber-600" />
            <span>تحويل</span>
          </button>
        ) : null}
      </div>

      {/* 2. Apple-Style WAI-ARIA Segmented Mode Switcher */}
      <div
        role="tablist"
        aria-label="تحكم سريع في الطلبية"
        className="grid grid-cols-4 gap-1 rounded-xl border border-border/60 bg-background/70 p-1 backdrop-blur-xs"
      >
        {CONTROL_TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const hasTabDot =
            (tab.id === "contact" && isContactDirty) ||
            (tab.id === "items" && isItemsDirty) ||
            (tab.id === "discount" && (isDiscountDirty || currentDiscountDzd > 0));
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`${deckId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${deckId}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`relative flex min-h-10 sm:min-h-7 items-center justify-center gap-1 rounded-lg px-1.5 font-medium text-xs sm:text-[11px] transition-colors duration-150 select-none focus-visible:outline-2 focus-visible:outline-ring ${
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="order-control-segment-indicator"
                  transition={TAB_INDICATOR_SPRING}
                  className="absolute inset-0 rounded-lg border border-border/70 bg-muted/90 shadow-2xs dark:bg-muted"
                />
              ) : null}
              <Icon className="relative z-10 size-3.5 sm:size-3 shrink-0" />
              <span className="relative z-10 truncate">{tab.label}</span>
              {hasTabDot ? (
                <span className="relative z-10 size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 3. Measured-Height Active Control Panel */}
      <div id={`${deckId}-panel`} role="tabpanel" aria-labelledby={`${deckId}-tab-${activeTab}`}>
        <AnimatedStageContainer stageKey={activeTab}>
          {activeTab === "contact" ? (
            <form onSubmit={(e) => void handleSaveContact(e)} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor={`${deckId}-name`} className="text-[11px] text-muted-foreground">
                    اسم العميل
                  </Label>
                  <Input
                    id={`${deckId}-name`}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="اسم العميل"
                    className="h-9 sm:h-8 bg-background text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${deckId}-phone`} className="text-[11px] text-muted-foreground">
                    الهاتف
                  </Label>
                  <Input
                    id={`${deckId}-phone`}
                    value={phoneDraft}
                    onChange={(e) => setPhoneDraft(e.target.value)}
                    placeholder="05 / 06 / 07"
                    inputMode="tel"
                    dir="ltr"
                    className="h-9 sm:h-8 bg-background font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${deckId}-phone2`} className="text-[11px] text-muted-foreground">
                    هاتف 2 (اختياري)
                  </Label>
                  <Input
                    id={`${deckId}-phone2`}
                    value={phone2Draft}
                    onChange={(e) => setPhone2Draft(e.target.value)}
                    placeholder="هاتف إضافي"
                    inputMode="tel"
                    dir="ltr"
                    className="h-9 sm:h-8 bg-background font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${deckId}-commune`} className="text-[11px] text-muted-foreground">
                    البلدية
                  </Label>
                  <Input
                    id={`${deckId}-commune`}
                    value={communeDraft}
                    onChange={(e) => setCommuneDraft(e.target.value)}
                    placeholder="البلدية"
                    className="h-9 sm:h-8 bg-background text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor={`${deckId}-address`} className="text-[11px] text-muted-foreground">
                  نوع التوصيل والعنوان
                </Label>
                <div className="flex items-center gap-2">
                  <div className="inline-flex shrink-0 rounded-lg border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setDeliveryModeDraft("home")}
                      className={`min-h-8 sm:min-h-6 rounded-md px-2.5 text-[11px] transition-colors ${
                        deliveryModeDraft === "home"
                          ? "bg-primary font-medium text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      منزل
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryModeDraft("desk")}
                      className={`min-h-8 sm:min-h-6 rounded-md px-2.5 text-[11px] transition-colors ${
                        deliveryModeDraft === "desk"
                          ? "bg-primary font-medium text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      مكتب
                    </button>
                  </div>
                  <Input
                    id={`${deckId}-address`}
                    value={addressDraft}
                    onChange={(e) => setAddressDraft(e.target.value)}
                    placeholder="العنوان أو المكتب..."
                    className="h-9 sm:h-8 flex-1 bg-background text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-muted-foreground">
                  {isContactDirty ? "تعديلات غير محفوظة (Ctrl+S)" : "البيانات محدّثة"}
                </span>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!isContactDirty || savingContact}
                  className="h-9 sm:h-7 gap-1 px-3 text-xs sm:text-[11px] enabled:active:scale-[0.97]"
                >
                  {savingContact ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  <span>حفظ</span>
                </Button>
              </div>
            </form>
          ) : activeTab === "items" ? (
            <div className="space-y-2.5 text-xs">
              <div className="max-h-36 space-y-1.5 overflow-y-auto overscroll-contain pe-0.5">
                {draftItems.map((item, idx) => (
                  <div
                    key={`${item.productId ?? item.productName}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border bg-background px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-xs text-foreground">{item.productName}</div>
                      <div className="text-[11px] text-muted-foreground tabular-nums">{formatDzd(item.lineTotal)}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(idx, -1)}
                        disabled={item.quantity <= 1}
                        aria-label="إنقاص الكمية"
                        className="grid size-9 sm:size-7 place-items-center rounded-md border bg-muted/40 text-foreground disabled:opacity-40 enabled:active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <Minus className="size-3.5 sm:size-3" />
                      </button>
                      <span className="w-6 text-center font-mono font-semibold text-xs tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(idx, 1)}
                        aria-label="زيادة الكمية"
                        className="grid size-9 sm:size-7 place-items-center rounded-md border bg-muted/40 text-foreground enabled:active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <Plus className="size-3.5 sm:size-3" />
                      </button>
                      {draftItems.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          aria-label="حذف المنتج"
                          className="grid size-9 sm:size-7 place-items-center rounded-md text-destructive hover:bg-destructive/10 enabled:active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <Trash2 className="size-3.5 sm:size-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {catalogProducts.length > 0 ? (
                <div className="space-y-1">
                  <Label htmlFor={`${deckId}-add-product`} className="text-[11px] text-muted-foreground">
                    إضافة منتج من الكتالوج
                  </Label>
                  <div className="flex items-center gap-2">
                    <Select
                      value={selectedAddProductId}
                      onValueChange={(val) => {
                        if (val) setSelectedAddProductId(val);
                      }}
                    >
                      <SelectTrigger id={`${deckId}-add-product`} className="h-9 sm:h-8 flex-1 bg-background text-xs">
                        <SelectValue placeholder="اختر منتجاً..." />
                      </SelectTrigger>
                      <SelectContent dir="rtl" className="text-xs">
                        {catalogProducts.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.title} ({formatDzd(Math.round(p.sellingPrice))})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAddCatalogProduct}
                      className="h-9 sm:h-8 shrink-0 gap-1 text-xs enabled:active:scale-[0.97]"
                    >
                      <Plus className="size-3.5" />
                      <span>إضافة</span>
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-2 border-t pt-2">
                <span className="font-semibold text-xs tabular-nums">
                  COD: {formatDzd(draftItemsTotals.finalTotalDzd)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  disabled={!isItemsDirty || savingItems}
                  onClick={() => void handleSaveItems()}
                  className="h-9 sm:h-7 gap-1 px-3 text-xs sm:text-[11px] enabled:active:scale-[0.97]"
                >
                  {savingItems ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  <span>حفظ</span>
                </Button>
              </div>
            </div>
          ) : activeTab === "discount" ? (
            <div className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {[200, 500, 1000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDiscountDraft(String(preset))}
                    className="min-h-8 sm:min-h-6 rounded-lg border bg-background px-2.5 py-1 font-mono text-[11px] hover:bg-muted enabled:active:scale-[0.96]"
                  >
                    -{preset}
                  </button>
                ))}
                {shippingFeeDzd > 0 ? (
                  <button
                    type="button"
                    onClick={() => setDiscountDraft(String(shippingFeeDzd))}
                    className="min-h-8 sm:min-h-6 rounded-lg border bg-background px-2.5 py-1 text-[11px] hover:bg-muted enabled:active:scale-[0.96]"
                  >
                    شحن مجاني
                  </button>
                ) : null}
                {currentDiscountDzd > 0 || discountDraft ? (
                  <button
                    type="button"
                    onClick={() => setDiscountDraft("0")}
                    className="min-h-8 sm:min-h-6 rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-1 text-[11px] text-destructive hover:bg-destructive/10 enabled:active:scale-[0.96]"
                  >
                    إلغاء (0)
                  </button>
                ) : null}
              </div>

              <div className="space-y-1">
                <Label htmlFor={`${deckId}-discount`} className="text-[11px] text-muted-foreground">
                  مبلغ الخصم (د.ج)
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id={`${deckId}-discount`}
                    value={discountDraft}
                    onChange={(e) => setDiscountDraft(e.target.value.replace(/[^\d]/g, ""))}
                    placeholder="قيمة الخصم بالدينار"
                    inputMode="numeric"
                    dir="ltr"
                    className="h-9 sm:h-8 flex-1 bg-background font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={!isDiscountDirty || savingDiscount || parsedDiscount === null}
                    onClick={() => void applyDiscountAmount(parsedDiscount)}
                    className="h-9 sm:h-8 gap-1 px-3 text-xs sm:text-[11px] enabled:active:scale-[0.97]"
                  >
                    {savingDiscount ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                    <span>تطبيق</span>
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border bg-background/80 px-3 py-2 text-xs tabular-nums">
                <span className="text-muted-foreground line-through">{formatDzd(originalTotalDzd)}</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {formatDzd(previewDiscountedTotal)}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              <form onSubmit={(e) => void handleSaveAdminNote(e)} className="space-y-1">
                <Label htmlFor={`${deckId}-note`} className="text-[11px] text-muted-foreground">
                  ملاحظة إدارية داخلية
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id={`${deckId}-note`}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="ملاحظة مختصرة للفريق..."
                    maxLength={240}
                    className="h-9 sm:h-8 flex-1 bg-background text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={!noteDraft.trim() || savingNote}
                    className="h-9 sm:h-8 shrink-0 gap-1 text-xs sm:text-[11px]"
                  >
                    {savingNote ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <MessageSquarePlus className="size-3" />
                    )}
                    <span>حفظ</span>
                  </Button>
                </div>
              </form>

              {lastAdminNote ? (
                <div className="truncate rounded-lg border bg-background/70 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                  آخر ملاحظة: <span className="font-medium text-foreground">{lastAdminNote}</span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                <div className="flex flex-wrap items-center gap-2">
                  {labelPdfUrl ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => window.open(labelPdfUrl, "_blank", "noopener,noreferrer")}
                      className="h-9 sm:h-7 gap-1 text-xs sm:text-[11px]"
                    >
                      <Printer className="size-3.5 sm:size-3" />
                      <span>البوردورو</span>
                    </Button>
                  ) : null}
                  {!isTerminal ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={onOpenSwitchDialog}
                      className="h-9 sm:h-7 gap-1 text-xs sm:text-[11px]"
                    >
                      <RefreshCw className="size-3.5 sm:size-3" />
                      <span>تحويل الزبون</span>
                    </Button>
                  ) : null}
                </div>

                {workspace === "admin" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={deletingOrder}
                    onClick={() => void handleDeleteOrder()}
                    className="h-9 sm:h-7 gap-1 text-xs sm:text-[11px]"
                  >
                    {deletingOrder ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Trash2 className="size-3.5 sm:size-3" />
                    )}
                    <span>حذف</span>
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </AnimatedStageContainer>
      </div>
    </div>
  );
}
