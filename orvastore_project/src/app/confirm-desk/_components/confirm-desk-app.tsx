"use client";

import * as React from "react";

import {
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquareText,
  Package,
  PhoneMissed,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";

import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { OrderRerouteDialog } from "@/components/dashboard/orders/order-reroute-dialog";
import { Frame, FramePanel } from "@/components/reui/frame";
import { ConfirmDeskPushDialog, type StaffCourierOption } from "@/components/team/confirm-desk-push-dialog";
import { ConfirmDeskTrackingTab } from "@/components/team/confirm-desk-tracking-tab";
import { StaffDiscountChips } from "@/components/team/staff-discount-chips";
import { type TeamChatMessageItem, TeamChatThread } from "@/components/team/team-chat-thread";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import type { StaffOrderQueueItem } from "@/lib/team/confirmation-team";
import { STAFF_DISCOUNT_BASE_DZD } from "@/lib/team/staff-discount";

import type { StaffMemberSummary } from "../_data/types";
import { FIT_DIALOG_CLASS } from "./confirm-desk-fit-dialog";
import { ConfirmDeskOrdersGrid } from "./confirm-desk-orders-grid";
import { ConfirmDeskPageSkeleton } from "./confirm-desk-page-skeleton";
import { useConfirmDeskSession } from "./confirm-desk-session";

type OrderFilterTab = "all" | "pending" | "confirmed" | "shipped" | "no_answer" | "cancelled";

function toOrderRow(item: StaffOrderQueueItem): OrderRow {
  return {
    id: item.orderNumber || item.id,
    date: item.createdAt,
    customer: item.customerName,
    phone: item.phone,
    wilaya: item.wilaya,
    commune: item.commune,
    deliveryType: item.deliveryType === "STOP_DESK" ? "توصيل لمكتب البريد" : "توصيل للمنزل",
    status: item.status,
    total: `${item.totalPayable.toLocaleString("en-US")} دج`,
    items: item.productName,
    priceNum: item.productPrice,
    shippingFee: `${item.shippingFee} دج`,
    in_redex: Boolean(item.trackingCode),
    redex_tracking_id: item.trackingCode,
    redex_tracking_code: item.trackingCode,
    carrier_status: item.carrierStatus,
    carrier_status_ar: item.carrierStatusAr,
    courierId: item.courierId,
    courierName: item.courierName,
    remarks: item.remarks,
    conversions: [],
    isSwitched: false,
    conversionCount: 0,
    riskScore: 0,
    riskLevel: "low",
    riskDecision: "allow",
    riskReasons: [],
    rawOrder: {
      id: item.id,
      orderNumber: item.orderNumber,
      productName: item.productName,
      quantity: item.quantity,
      priceNum: item.productPrice,
      shippingFee: item.shippingFee,
      deliveryAddress: item.deliveryAddress,
    },
  };
}

function notifySuccess(title: string) {
  toast.add({ title, type: "success" });
}

function notifyError(title: string) {
  toast.add({ title, type: "error" });
}

export function ConfirmDeskApp({ view = "orders" }: { view?: "orders" | "delivery" }) {
  const { member, state: sessionState, handleUnauthorized } = useConfirmDeskSession();

  // Desk data
  const [orders, setOrders] = React.useState<StaffOrderQueueItem[]>([]);
  const [trackingOrders, setTrackingOrders] = React.useState<StaffOrderQueueItem[]>([]);
  const [couriers, setCouriers] = React.useState<StaffCourierOption[]>([]);
  const [messages, setMessages] = React.useState<TeamChatMessageItem[]>([]);
  const [refreshing, setRefreshing] = React.useState(false);

  // Filters & active tab
  const [activeTab, setActiveTab] = React.useState(view === "delivery" ? "tracking" : "orders");
  const [queueScope, setQueueScope] = React.useState<"active" | "spam">("active");
  const [discountOrder, setDiscountOrder] = React.useState<StaffOrderQueueItem | null>(null);
  const [itemsOrder, setItemsOrder] = React.useState<StaffOrderQueueItem | null>(null);
  const [itemQty, setItemQty] = React.useState("1");
  const [trackQuery, setTrackQuery] = React.useState("");
  const [tracked, setTracked] = React.useState<string>("");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<OrderFilterTab>("all");
  const [highlightedOrderNumber, setHighlightedOrderNumber] = React.useState<string | null>(null);

  // Action states & dialogs
  const [busyOrderAction, setBusyOrderAction] = React.useState<string | null>(null);
  const [syncingOrderId, setSyncingOrderId] = React.useState<string | null>(null);
  const [pushOrder, setPushOrder] = React.useState<StaffOrderQueueItem | null>(null);
  const [pushBusy, setPushBusy] = React.useState(false);
  const [rerouteOrder, setRerouteOrder] = React.useState<OrderRow | null>(null);

  const [remarkTargetOrderId, setRemarkTargetOrderId] = React.useState<string | null>(null);
  const [remarkText, setRemarkText] = React.useState("");
  const [remarkBusy, setRemarkBusy] = React.useState(false);

  const [cancelTargetOrder, setCancelTargetOrder] = React.useState<StaffOrderQueueItem | null>(null);
  const [cancelReason, setCancelReason] = React.useState("");
  const [cancelBusy, setCancelBusy] = React.useState(false);

  const loadChatMessages = React.useCallback(async () => {
    try {
      const res = await fetch("/api/team/confirmation/?actor=staff", { cache: "no-store" });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        member?: StaffMemberSummary | null;
        messages?: TeamChatMessageItem[];
      };
      if (Array.isArray(json.messages)) {
        setMessages(json.messages);
      }
    } catch {
      // Ignore transient network or 502 errors during polling
    }
  }, [handleUnauthorized]);

  const loadOrdersQueue = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/confirm-desk/orders/?scope=${queueScope}`, { cache: "no-store" });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        member?: StaffMemberSummary;
        orders?: StaffOrderQueueItem[];
        trackingOrders?: StaffOrderQueueItem[];
        couriers?: StaffCourierOption[];
        payout?: { deliveredCount: number; openCount: number; payoutDzd: number; rateDzd: number };
      };
      if (Array.isArray(json.orders)) setOrders(json.orders);
      if (Array.isArray(json.trackingOrders)) setTrackingOrders(json.trackingOrders);
      if (Array.isArray(json.couriers)) setCouriers(json.couriers);
    } catch {
      // Ignore transient network or 502 errors
    }
  }, [handleUnauthorized, queueScope]);

  const loadAll = React.useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        await Promise.all([loadOrdersQueue(), loadChatMessages()]);
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [loadOrdersQueue, loadChatMessages],
  );

  React.useEffect(() => {
    void loadOrdersQueue();
  }, [queueScope, loadOrdersQueue]);

  React.useEffect(() => {
    if (sessionState !== "signed-in") return;
    void loadAll(false);
  }, [loadAll, sessionState]);

  // 5-second visibility-gated live sync for two-way Admin <-> Member chat & queue
  React.useEffect(() => {
    if (!member) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadChatMessages().catch(() => undefined);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [member, loadChatMessages]);

  const callOrderApi = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/confirm-desk/orders/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as {
      success?: boolean;
      error?: string;
      phone?: string;
      trackingCode?: string;
      carrierStatusAr?: string;
    };
    if (res.status === 401) {
      handleUnauthorized();
      throw new Error(json.error ?? "انتهت الجلسة.");
    }
    if (!res.ok || !json.success) {
      throw new Error(json.error ?? "فشل تنفيذ الإجراء.");
    }
    return json;
  };

  const handleRevealPhone = async (orderId: string): Promise<string | null> => {
    setBusyOrderAction(`reveal:${orderId}`);
    try {
      const json = await callOrderApi({ action: "reveal", orderId });
      const revealedPhone = String(json.phone ?? "");
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, phone: revealedPhone, phoneRevealed: true } : o)),
      );
      return revealedPhone;
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر إظهار الرقم.");
      return null;
    } finally {
      setBusyOrderAction(null);
    }
  };

  const handleOutcome = async (orderId: string, outcome: "confirmed" | "no_answer" | "rejected") => {
    setBusyOrderAction(`${outcome}:${orderId}`);
    try {
      await callOrderApi({ action: "outcome", orderId, outcome });
      const labels = {
        confirmed: "تم تأكيد الطلبية بنجاح",
        no_answer: "تم تسجيل عدم الرد للطلبية",
        rejected: "تم تسجيل رفض الزبون",
      };
      notifySuccess(labels[outcome]);
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر تحديث حالة الطلبية.");
    } finally {
      setBusyOrderAction(null);
    }
  };

  const postDeskAction = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/confirm-desk/orders/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as {
      success?: boolean;
      error?: string;
      totalPayable?: number;
      finalTotalDzd?: number;
      order?: { carrierStatusAr?: string; status?: string; trackingCode?: string | null };
    };
    if (!res.ok || json.success === false) throw new Error(json.error || "تعذر تنفيذ العملية");
    return json;
  };

  const handleApplyDiscount = async (percent: number) => {
    if (!discountOrder) return;
    try {
      const json = await postDeskAction({
        action: "apply_discount",
        orderId: discountOrder.id,
        discountPercent: percent,
      });
      const due = Number(json.finalTotalDzd ?? json.totalPayable);
      notifySuccess(
        percent
          ? `تم تطبيق خصم ${percent}%`
          : `تم إلغاء الخصم${Number.isFinite(due) ? `. المبلغ عند الاستلام ${due} د.ج` : ""}`,
      );
      setDiscountOrder(null);
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر تطبيق الخصم");
    }
  };

  const handleUpdateItems = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!itemsOrder) return;
    try {
      await postDeskAction({
        action: "update_items",
        orderId: itemsOrder.id,
        items: [
          {
            productName: itemsOrder.productName,
            quantity: Math.max(1, Number(itemQty) || 1),
            unitPrice: Math.max(1, Math.round(itemsOrder.productPrice / Math.max(1, itemsOrder.quantity))),
          },
        ],
      });
      notifySuccess("تم تحديث الكمية");
      setItemsOrder(null);
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر تحديث المنتجات");
    }
  };

  const handleTrackAny = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const json = await postDeskAction({ action: "track_order", orderId: trackQuery.trim() });
      const order = json.order;
      setTracked(
        order ? `${order.status} · ${order.carrierStatusAr || "بدون حالة"} · ${order.trackingCode || "بدون تتبع"}` : "",
      );
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر التتبع");
    }
  };

  const handleOpenReroute = async (item: StaffOrderQueueItem) => {
    let resolvedItem = item;
    if (!item.phoneRevealed) {
      const phone = await handleRevealPhone(item.id);
      if (phone) {
        resolvedItem = { ...item, phone, phoneRevealed: true };
      }
    }
    setRerouteOrder(toOrderRow(resolvedItem));
  };

  const handlePushSubmit = async (payload: {
    orderId: string;
    courierId: string;
    deliveryType: "DOMICILE" | "STOP_DESK";
    address: string;
    note: string;
  }) => {
    setPushBusy(true);
    try {
      const json = await callOrderApi({ action: "push_courier", ...payload });
      notifySuccess(`تم إرسال الشحنة بنجاح — رقم التتبع: ${json.trackingCode}`);
      setPushOrder(null);
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر إرسال الطلبية للتوصيل.");
    } finally {
      setPushBusy(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetOrder) return;
    setCancelBusy(true);
    try {
      await callOrderApi({
        action: "cancel",
        orderId: cancelTargetOrder.id,
        reason: cancelReason.trim() || "إلغاء بواسطة مؤكد الطلبيات",
      });
      notifySuccess(`تم إلغاء الطلبية ${cancelTargetOrder.orderNumber}`);
      setCancelTargetOrder(null);
      setCancelReason("");
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر إلغاء الطلبية.");
    } finally {
      setCancelBusy(false);
    }
  };

  const handleSubmitRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remarkTargetOrderId || !remarkText.trim()) return;
    setRemarkBusy(true);
    try {
      await callOrderApi({
        action: "add_remark",
        orderId: remarkTargetOrderId,
        text: remarkText.trim(),
      });
      notifySuccess("تمت إضافة الملاحظة بنجاح.");
      setRemarkTargetOrderId(null);
      setRemarkText("");
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر حفظ الملاحظة.");
    } finally {
      setRemarkBusy(false);
    }
  };

  const handleSyncTracking = async (orderId: string) => {
    setSyncingOrderId(orderId);
    try {
      const json = await callOrderApi({ action: "sync_tracking", orderId });
      notifySuccess(`تم تحديث التتبع: ${json.carrierStatusAr}`);
      await loadOrdersQueue();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "تعذر تحديث التتبع.");
    } finally {
      setSyncingOrderId(null);
    }
  };

  const handleSendChat = async (body: string) => {
    const res = await fetch("/api/team/confirmation/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actor: "staff",
        action: "message",
        body,
      }),
    });
    const json = (await res.json()) as { success?: boolean; error?: string };
    if (res.status === 401) {
      handleUnauthorized();
      notifyError(json.error ?? "تم إنهاء جلسة الحساب.");
      throw new Error("unauthorized");
    }
    if (!res.ok || !json.success) {
      notifyError(json.error ?? "تعذر إرسال الرسالة.");
      throw new Error(json.error ?? "failed");
    }
    await loadChatMessages();
  };

  const stats = React.useMemo(() => {
    const pending = orders.filter(
      (o) => !o.trackingCode && o.status !== "CONFIRMED" && o.status !== "CANCELLED" && o.myOutcome !== "no_answer",
    ).length;
    const confirmed = orders.filter((o) => o.status === "CONFIRMED" || o.myOutcome === "confirmed").length;
    const noAnswer = orders.filter((o) => o.myOutcome === "no_answer").length;
    return {
      pending,
      confirmed,
      noAnswer,
      tracking: trackingOrders.length,
    };
  }, [orders, trackingOrders]);

  const filteredOrders = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter === "pending") {
        if (o.status === "CONFIRMED" || o.status === "CANCELLED" || o.trackingCode || o.myOutcome === "no_answer") {
          return false;
        }
      } else if (statusFilter === "confirmed") {
        if (o.status !== "CONFIRMED" && o.myOutcome !== "confirmed") return false;
      } else if (statusFilter === "shipped") {
        if (!o.trackingCode && o.status !== "SHIPPED") return false;
      } else if (statusFilter === "no_answer") {
        if (o.myOutcome !== "no_answer") return false;
      } else if (statusFilter === "cancelled") {
        if (o.status !== "CANCELLED" && o.myOutcome !== "rejected") return false;
      }

      if (!q) return true;
      return [o.orderNumber, o.customerName, o.wilaya, o.commune, o.productName, o.trackingCode ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [orders, searchQuery, statusFilter]);

  const allOrderRows = React.useMemo(() => orders.map(toOrderRow), [orders]);

  if (sessionState !== "signed-in" || !member) {
    return <ConfirmDeskPageSkeleton />;
  }

  return (
    <div dir="rtl" lang="ar" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-semibold tracking-tight">{view === "delivery" ? "التوصيل والتتبع" : "الطلبيات"}</h1>
          <p className="text-muted-foreground text-sm">ORVA Team</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={refreshing} onClick={() => void loadAll(false)}>
          <RefreshCw data-icon="inline-start" className={refreshing ? "animate-spin" : undefined} />
          تحديث البيانات
        </Button>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-border/80 shadow-xs">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-muted-foreground text-xs">بانتظار الاتصال</p>
              <p className="mt-1 font-bold text-2xl text-foreground tabular-nums">{stats.pending}</p>
            </div>
            <div className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-700">
              <Clock className="size-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-muted-foreground text-xs">طلبيات مؤكدة</p>
              <p className="mt-1 font-bold text-2xl text-emerald-600 tabular-nums">{stats.confirmed}</p>
            </div>
            <div className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="size-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-muted-foreground text-xs">دون رد (للمتابعة)</p>
              <p className="mt-1 font-bold text-2xl text-amber-600 tabular-nums">{stats.noAnswer}</p>
            </div>
            <div className="grid size-10 place-items-center rounded-xl bg-amber-50 text-amber-600">
              <PhoneMissed className="size-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-muted-foreground text-xs">شحنات قيد التتبع</p>
              <p className="mt-1 font-bold text-2xl text-sky-600 tabular-nums">{stats.tracking}</p>
            </div>
            <div className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-600">
              <Truck className="size-5" />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Main Workspace Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} dir="rtl" className="flex-1 space-y-4">
        <TabsList className="flex h-auto w-full max-w-full gap-1 overflow-x-auto rounded-xl border bg-card p-1.5 sm:w-fit">
          <TabsTrigger
            value="orders"
            className="shrink-0 gap-2 whitespace-nowrap rounded-lg px-4 py-2 font-bold text-xs"
          >
            <Package className="size-4" />
            الطلبيات ({orders.length})
          </TabsTrigger>
          <TabsTrigger
            value="tracking"
            className="shrink-0 gap-2 whitespace-nowrap rounded-lg px-4 py-2 font-bold text-xs"
          >
            <Truck className="size-4" />
            التتبع ({trackingOrders.length})
          </TabsTrigger>
          <TabsTrigger value="chat" className="shrink-0 gap-2 whitespace-nowrap rounded-lg px-4 py-2 font-bold text-xs">
            <MessageSquareText className="size-4" />
            المحادثة مع الإدارة ({messages.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Orders Queue & Controls */}
        <TabsContent value="orders" className="space-y-4">
          <Card className="border-border/80 shadow-xs">
            <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-sm">
                <Search className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث برقم الطلب، الزبون، الولاية، المنتج..."
                  className="h-9 ps-8 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={queueScope === "active" ? "default" : "outline"}
                  className="h-8 text-xs"
                  onClick={() => setQueueScope("active")}
                >
                  النشطة
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={queueScope === "spam" ? "default" : "outline"}
                  className="h-8 text-xs"
                  onClick={() => setQueueScope("spam")}
                >
                  السبام
                </Button>
                {(
                  [
                    { id: "all", label: "الكل" },
                    { id: "pending", label: "بانتظار التأكيد" },
                    { id: "confirmed", label: "مؤكدة" },
                    { id: "shipped", label: "مرسلة" },
                    { id: "no_answer", label: "دون رد" },
                    { id: "cancelled", label: "ملغاة" },
                  ] as const
                ).map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={statusFilter === item.id ? "default" : "outline"}
                    className="h-8 text-xs"
                    onClick={() => setStatusFilter(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          <Frame spacing="sm">
            <FramePanel>
              <ConfirmDeskOrdersGrid
                orders={filteredOrders}
                loading={refreshing}
                onReveal={(orderId) => void handleRevealPhone(orderId)}
                onDiscount={(order) => {
                  setDiscountOrder(order);
                }}
                onQuantity={(order) => {
                  setItemsOrder(order);
                  setItemQty(String(order.quantity));
                }}
                onRemark={(orderId) => {
                  setRemarkTargetOrderId(orderId);
                  setRemarkText("");
                }}
              />
            </FramePanel>
          </Frame>
        </TabsContent>

        {/* Tab 2: Live Courier Tracking */}
        <TabsContent value="tracking">
          <form onSubmit={handleTrackAny} className="mb-3 flex flex-col gap-2 sm:flex-row">
            <Input
              value={trackQuery}
              onChange={(e) => setTrackQuery(e.target.value)}
              placeholder="رقم الطلب أو التتبع"
              className="h-9 text-xs"
            />
            <Button type="submit" size="sm" className="h-9">
              تتبع
            </Button>
          </form>
          {tracked ? <p className="mb-3 text-xs">{tracked}</p> : null}
          <ConfirmDeskTrackingTab
            trackingOrders={trackingOrders}
            syncingOrderId={syncingOrderId}
            onSyncTracking={handleSyncTracking}
            onAddRemark={(orderId) => {
              setRemarkTargetOrderId(orderId);
              setRemarkText("");
            }}
          />
        </TabsContent>

        {/* Tab 3: BaseUI Block Chat with Super Admin */}
        <TabsContent value="chat">
          <Card className="h-[min(620px,75dvh)] min-w-0 overflow-hidden border-border/80 shadow-xs">
            <TeamChatThread
              viewerRole="member"
              selfName={member.name}
              contactName="إدارة المتجر"
              contactSubtitle="تواصل مباشر ومؤمّن مع المسؤول الأعلى — اكتب @ لاستدعاء طلبية"
              messages={messages}
              onSendMessage={handleSendChat}
              onSelectOrderMention={(mentionedOrder) => {
                setStatusFilter("all");
                setSearchQuery(mentionedOrder.orderNumber);
                setActiveTab("orders");
                setHighlightedOrderNumber(mentionedOrder.orderNumber);
                window.setTimeout(() => {
                  document
                    .getElementById(`order-card-${mentionedOrder.orderNumber}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                }, 120);
                window.setTimeout(() => {
                  setHighlightedOrderNumber((prev) => (prev === mentionedOrder.orderNumber ? null : prev));
                }, 2800);
              }}
              quickReplies={[
                "يرجى مراجعة الطلب وتحويله",
                "الزبون أكد الاستلام في الموعد",
                "لم يرد الزبون بعد عدة محاولات",
              ]}
              emptyText="لا توجد رسائل بعد. تواصل مع إدارة المتجر مباشرة أو اكتب @ لاستدعاء طلبية."
            />
          </Card>
        </TabsContent>
      </Tabs>

      {/* Courier Push Modal */}
      <ConfirmDeskPushDialog
        open={Boolean(pushOrder)}
        onOpenChange={(open) => {
          if (!open) setPushOrder(null);
        }}
        order={pushOrder}
        couriers={couriers}
        submitting={pushBusy}
        onConfirmPush={handlePushSubmit}
      />

      {/* Order Conversion Modal (mode="staff") */}
      {rerouteOrder ? (
        <OrderRerouteDialog
          mode="staff"
          order={rerouteOrder}
          allOrders={allOrderRows}
          open={Boolean(rerouteOrder)}
          onOpenChange={(open) => {
            if (!open) setRerouteOrder(null);
          }}
          onSuccess={() => {
            setRerouteOrder(null);
            void loadOrdersQueue();
          }}
        />
      ) : null}

      <Dialog
        open={Boolean(discountOrder)}
        onOpenChange={(open) => {
          if (!open) setDiscountOrder(null);
        }}
      >
        <DialogContent
          bottomStickOnMobile
          className={`${FIT_DIALOG_CLASS.compact} max-h-[92dvh] overflow-y-auto`}
          dir="rtl"
        >
          <DialogHeader>
            <DialogTitle>خصم من الطلبية</DialogTitle>
            <DialogDescription>اختر 5% أو 10% فقط. 10% تعادل 800 د.ج كحد أقصى من إجمالي الطلبية.</DialogDescription>
          </DialogHeader>
          {discountOrder ? (
            <StaffDiscountChips
              maxPercent={discountOrder.staffDiscountMaxPercent ?? 10}
              baseDzd={discountOrder.staffDiscountBaseDzd || STAFF_DISCOUNT_BASE_DZD}
              currentDzd={Math.max(
                0,
                discountOrder.productPrice + discountOrder.shippingFee - discountOrder.totalPayable,
              )}
              onSelect={(percent) => void handleApplyDiscount(percent)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(itemsOrder)}
        onOpenChange={(open) => {
          if (!open) setItemsOrder(null);
        }}
      >
        <DialogContent
          bottomStickOnMobile
          className={`${FIT_DIALOG_CLASS.editor} max-h-[92dvh] overflow-y-auto`}
          dir="rtl"
        >
          <DialogHeader>
            <DialogTitle>تعديل كمية المنتج</DialogTitle>
            <DialogDescription>{itemsOrder?.productName}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUpdateItems} className="space-y-3">
            <Input type="number" min={1} value={itemQty} onChange={(e) => setItemQty(e.target.value)} className="h-9" />
            <Button type="submit" size="sm">
              حفظ الكمية
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Remark Modal */}
      <Dialog
        open={Boolean(remarkTargetOrderId)}
        onOpenChange={(open) => {
          if (!open) setRemarkTargetOrderId(null);
        }}
      >
        <DialogContent className={FIT_DIALOG_CLASS.form} dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-bold text-base">إضافة ملاحظة للطلب</DialogTitle>
            <DialogDescription className="text-xs">
              تُحفظ الملاحظة في سجل الطلب وتظهر للإدارة وبقية الفريق.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitRemark} className="space-y-4">
            <Textarea
              required
              rows={3}
              value={remarkText}
              onChange={(e) => setRemarkText(e.target.value)}
              placeholder="مثال: الزبون طلب التوصيل بعد الساعة 17:00..."
              className="resize-none text-xs"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRemarkTargetOrderId(null)}>
                إلغاء
              </Button>
              <Button type="submit" size="sm" disabled={remarkBusy || !remarkText.trim()}>
                {remarkBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                حفظ الملاحظة
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Confirmation Modal */}
      <Dialog
        open={Boolean(cancelTargetOrder)}
        onOpenChange={(open) => {
          if (!open) setCancelTargetOrder(null);
        }}
      >
        <DialogContent className={FIT_DIALOG_CLASS.form} dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-bold text-base text-destructive">تأكيد إلغاء الطلبية</DialogTitle>
            <DialogDescription className="text-xs">
              هل أنت متأكد من إلغاء الطلبية{" "}
              <span dir="ltr" className="font-bold font-mono text-foreground">
                {cancelTargetOrder?.orderNumber}
              </span>
              ؟
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmCancel} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cancel-reason" className="font-semibold text-xs">
                سبب الإلغاء (اختياري)
              </Label>
              <Input
                id="cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="مثال: رقم خاطئ، تراجع عن الشراء، مكرر..."
                className="h-9 text-xs"
              />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCancelTargetOrder(null)}>
                تراجع
              </Button>
              <Button type="submit" size="sm" variant="destructive" disabled={cancelBusy} className="font-bold">
                {cancelBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                تأكيد الإلغاء
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
