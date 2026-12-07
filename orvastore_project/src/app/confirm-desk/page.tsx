"use client";

import * as React from "react";

import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  Headphones,
  Home,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquarePlus,
  MessageSquareText,
  Package,
  Phone,
  PhoneCall,
  PhoneMissed,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";

import type { OrderRow } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { OrderRerouteDialog } from "@/components/dashboard/orders/order-reroute-dialog";
import { ConfirmDeskPushDialog, type StaffCourierOption } from "@/components/team/confirm-desk-push-dialog";
import { ConfirmDeskTrackingTab } from "@/components/team/confirm-desk-tracking-tab";
import { type TeamChatMessageItem, TeamChatThread } from "@/components/team/team-chat-thread";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

interface StaffMemberSummary {
  id: string;
  name: string;
  username: string;
  active?: boolean;
}

interface StoreBranding {
  storeName: string;
  logoUrl: string | null;
}

type OrderFilterTab = "all" | "pending" | "confirmed" | "shipped" | "no_answer" | "cancelled";

function toWhatsAppUrl(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.startsWith("0")) {
    return `https://wa.me/213${digits.slice(1)}`;
  }
  if (digits.startsWith("213")) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}`;
}

function getOrderBadge(order: StaffOrderQueueItem): { label: string; className: string } {
  const s = order.status.toUpperCase();
  if (s === "DELIVERED" || s === "LIVRED" || order.carrierStatus?.toLowerCase().includes("livred")) {
    return { label: "تم التسليم", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  if (s === "SHIPPED" || order.trackingCode) {
    return { label: "مرسل للشحن", className: "border-sky-200 bg-sky-50 text-sky-700" };
  }
  if (s === "CONFIRMED" || order.myOutcome === "confirmed") {
    return { label: "مؤكدة", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  if (s === "CANCELLED" || order.myOutcome === "rejected") {
    return { label: "ملغاة", className: "border-rose-200 bg-rose-50 text-rose-700" };
  }
  if (order.myOutcome === "no_answer") {
    return { label: "دون رد", className: "border-amber-200 bg-amber-50 text-amber-700" };
  }
  return { label: "في انتظار التأكيد", className: "border-slate-200 bg-slate-50 text-slate-700" };
}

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

export default function ConfirmDeskPage() {
  const [branding, setBranding] = React.useState<StoreBranding>({ storeName: "ORVA", logoUrl: null });
  const [checkingAuth, setCheckingAuth] = React.useState(true);
  const [member, setMember] = React.useState<StaffMemberSummary | null>(null);

  // Login form state
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loginBusy, setLoginBusy] = React.useState(false);
  const [loginError, setLoginError] = React.useState<string | null>(null);

  // Desk data
  const [orders, setOrders] = React.useState<StaffOrderQueueItem[]>([]);
  const [trackingOrders, setTrackingOrders] = React.useState<StaffOrderQueueItem[]>([]);
  const [couriers, setCouriers] = React.useState<StaffCourierOption[]>([]);
  const [messages, setMessages] = React.useState<TeamChatMessageItem[]>([]);
  const [refreshing, setRefreshing] = React.useState(false);

  // Filters & active tab
  const [activeTab, setActiveTab] = React.useState("orders");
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

  const loadBranding = React.useCallback(async () => {
    try {
      const res = await fetch("/api/store-branding/", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        brandName?: string;
        logoUrl?: string | null;
        branding?: { storeName?: string; logoUrl?: string | null };
      };
      const storeName = json.brandName ?? json.branding?.storeName;
      const logoUrl = json.logoUrl ?? json.branding?.logoUrl ?? null;
      if (storeName || logoUrl) {
        setBranding({
          storeName: storeName ?? "ORVA",
          logoUrl,
        });
      }
    } catch {
      // Default ORVA branding
    }
  }, []);

  const loadChatMessages = React.useCallback(async () => {
    try {
      const res = await fetch("/api/team/confirmation/?actor=staff", { cache: "no-store" });
      if (res.status === 401) {
        setMember(null);
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        member?: StaffMemberSummary | null;
        messages?: TeamChatMessageItem[];
      };
      if (json.member) {
        setMember(json.member);
      }
      if (Array.isArray(json.messages)) {
        setMessages(json.messages);
      }
    } catch {
      // Ignore transient network or 502 errors during polling
    }
  }, []);

  const loadOrdersQueue = React.useCallback(async () => {
    try {
      const res = await fetch("/api/confirm-desk/orders/", { cache: "no-store" });
      if (res.status === 401) {
        setMember(null);
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        member?: StaffMemberSummary;
        orders?: StaffOrderQueueItem[];
        trackingOrders?: StaffOrderQueueItem[];
        couriers?: StaffCourierOption[];
      };
      if (json.member) setMember(json.member);
      if (Array.isArray(json.orders)) setOrders(json.orders);
      if (Array.isArray(json.trackingOrders)) setTrackingOrders(json.trackingOrders);
      if (Array.isArray(json.couriers)) setCouriers(json.couriers);
    } catch {
      // Ignore transient network or 502 errors
    }
  }, []);

  const loadAll = React.useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        await Promise.all([loadOrdersQueue(), loadChatMessages()]);
      } finally {
        if (!silent) setRefreshing(false);
        setCheckingAuth(false);
      }
    },
    [loadOrdersQueue, loadChatMessages],
  );

  React.useEffect(() => {
    void loadBranding();
    void loadAll(false);
  }, [loadBranding, loadAll]);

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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res = await fetch("/api/team/confirmation/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: "staff",
          action: "login",
          username: username.trim(),
          password: password.trim(),
        }),
      });
      const json = (await res.json()) as { success?: boolean; member?: StaffMemberSummary; error?: string };
      if (!res.ok || !json.success || !json.member) {
        setLoginError(json.error ?? "تعذر تسجيل الدخول. تأكد من اسم المستخدم وكلمة المرور.");
        return;
      }
      setMember(json.member);
      setPassword("");
      notifySuccess(`مرحباً ${json.member.name}`);
      await loadAll(false);
    } catch {
      setLoginError("حدث خطأ في الاتصال بالخادم.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/team/confirmation/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: "staff", action: "logout" }),
    }).catch(() => undefined);
    setMember(null);
    setOrders([]);
    setTrackingOrders([]);
    setMessages([]);
  };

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
      setMember(null);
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
      setMember(null);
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

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="size-4 animate-spin text-primary" />
          جارٍ التحقق من الجلسة الآمنة...
        </div>
      </div>
    );
  }

  if (!member) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <Card className="w-full max-w-md border-border/80 shadow-md">
          <CardHeader className="space-y-3 border-b bg-muted/20 pb-5 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              {branding.logoUrl ? (
                <img src={branding.logoUrl} alt={branding.storeName} className="size-8 rounded object-contain" />
              ) : (
                <Headphones className="size-6" />
              )}
            </div>
            <div>
              <CardTitle className="font-bold text-lg">دخول مؤكد الطلبيات — {branding.storeName}</CardTitle>
              <CardDescription className="mt-1 text-xs">
                منصة عمل محمية لإدارة تأكيد الطلبيات، تتبع الشحنات، والتواصل مع الإدارة.
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="p-6">
            <form onSubmit={handleLogin} className="space-y-4">
              {loginError ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 text-xs">
                  {loginError}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="staff-username" className="font-semibold text-xs">
                  اسم المستخدم
                </Label>
                <Input
                  id="staff-username"
                  dir="ltr"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="agent_name"
                  autoComplete="username"
                  className="h-10 text-left text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-password" className="font-semibold text-xs">
                  كلمة المرور
                </Label>
                <Input
                  id="staff-password"
                  dir="ltr"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="h-10 text-left text-sm"
                />
              </div>

              <Button type="submit" disabled={loginBusy} className="h-10 w-full gap-2 font-bold">
                {loginBusy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                تسجيل الدخول إلى المكتب
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-screen-2xl flex-col gap-5 px-4 py-5 sm:px-6">
      {/* Top Navbar */}
      <header className="flex flex-col gap-3 rounded-2xl border bg-card px-4 py-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-primary/10 text-primary">
            {branding.logoUrl ? (
              <img src={branding.logoUrl} alt={branding.storeName} className="size-7 rounded object-contain" />
            ) : (
              <Headphones className="size-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate font-bold text-base text-foreground">{branding.storeName}</h1>
              <Badge variant="secondary" className="font-semibold text-[11px]">
                مكتب التأكيد
              </Badge>
            </div>
            <p className="text-muted-foreground text-xs">
              مرحباً <span className="font-semibold text-foreground">{member.name}</span>{" "}
              <span dir="ltr" className="font-mono text-[11px]">
                (@{member.username})
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void loadAll(false)}
            className="h-9 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            تحديث البيانات
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleLogout()}
            className="h-9 gap-1.5 text-rose-600 text-xs hover:text-rose-700"
          >
            <LogOut className="size-3.5" />
            تسجيل الخروج
          </Button>
        </div>
      </header>

      {/* 4 Operational Stat Cards (No Admin Revenue / Margin Leaks) */}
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

          {filteredOrders.length === 0 ? (
            <Card className="border-dashed py-12 text-center">
              <CardContent>
                <Package className="mx-auto mb-2 size-8 text-muted-foreground/60" />
                <p className="font-semibold text-foreground text-sm">لا توجد طلبيات ضمن هذا التصنيف حالياً</p>
                <p className="mt-1 text-muted-foreground text-xs">جرب تغيير الفلتر أو تحديث القائمة.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const badge = getOrderBadge(order);
                const isShipped =
                  Boolean(order.trackingCode) || order.status === "SHIPPED" || order.status === "DELIVERED";
                const isCancelled = order.status === "CANCELLED";
                const isConfirmed = order.status === "CONFIRMED" || order.myOutcome === "confirmed";
                const lastRemarks = Array.isArray(order.remarks) ? order.remarks.slice(-2) : [];

                return (
                  <Card
                    key={order.id}
                    id={`order-card-${order.orderNumber}`}
                    className={`overflow-hidden border-border/80 shadow-xs transition-all hover:border-primary/35 ${
                      highlightedOrderNumber === order.orderNumber ? "ring-2 ring-primary ring-offset-2" : ""
                    }`}
                  >
                    <CardContent className="space-y-4 p-4 sm:p-5">
                      {/* Header line */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            dir="ltr"
                            className="rounded-md bg-muted px-2.5 py-1 font-bold font-mono text-foreground text-xs"
                          >
                            {order.orderNumber}
                          </span>
                          <Badge variant="outline" className={`font-semibold text-[11px] ${badge.className}`}>
                            {badge.label}
                          </Badge>
                          <Badge variant="outline" className="gap-1 text-[11px]">
                            {order.deliveryType === "STOP_DESK" ? (
                              <>
                                <Building2 className="size-3" /> مكتب
                              </>
                            ) : (
                              <>
                                <Home className="size-3" /> للمنزل
                              </>
                            )}
                          </Badge>
                          {order.trackingCode ? (
                            <span
                              dir="ltr"
                              className="rounded bg-sky-50 px-2 py-0.5 font-mono font-semibold text-[11px] text-sky-700"
                            >
                              {order.trackingCode}
                            </span>
                          ) : null}
                        </div>

                        <span className="text-[11px] text-muted-foreground">
                          {new Intl.DateTimeFormat("ar-DZ", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          }).format(new Date(order.createdAt))}
                        </span>
                      </div>

                      {/* Details Grid */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        {/* Customer & Phone */}
                        <div className="min-w-0 space-y-2 rounded-xl border bg-muted/20 p-3">
                          <div className="font-bold text-foreground text-sm">{order.customerName}</div>
                          {order.phoneRevealed ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                dir="ltr"
                                className="rounded border bg-background px-2 py-1 font-bold font-mono text-foreground text-xs"
                              >
                                {order.phone}
                              </span>
                              <a
                                href={`tel:${order.phone}`}
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 font-semibold text-[11px] text-primary-foreground hover:bg-primary/90"
                              >
                                <PhoneCall className="size-3" /> اتصال
                              </a>
                              <a
                                href={toWhatsAppUrl(order.phone)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 font-semibold text-[11px] text-white hover:bg-emerald-700"
                              >
                                <MessageCircle className="size-3" /> واتساب
                              </a>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span dir="ltr" className="font-mono text-muted-foreground text-xs">
                                {order.phone}
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={busyOrderAction === `reveal:${order.id}`}
                                onClick={() => void handleRevealPhone(order.id)}
                                className="h-7 gap-1 font-semibold text-[11px]"
                              >
                                {busyOrderAction === `reveal:${order.id}` ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : (
                                  <Eye className="size-3" />
                                )}
                                إظهار الرقم
                              </Button>
                            </div>
                          )}
                        </div>

                        {/* Address & Wilaya */}
                        <div className="min-w-0 space-y-1.5 rounded-xl border bg-muted/20 p-3 text-xs">
                          <div className="flex items-center gap-1.5 font-semibold text-foreground">
                            <MapPin className="size-3.5 text-primary" />
                            <span>
                              {order.wilaya} — {order.commune}
                            </span>
                          </div>
                          <p className="text-muted-foreground">
                            العنوان: <span className="text-foreground">{order.deliveryAddress || order.commune}</span>
                          </p>
                          {order.courierName ? (
                            <p className="text-muted-foreground">
                              شركة الشحن: <span className="font-semibold text-foreground">{order.courierName}</span>
                            </p>
                          ) : null}
                        </div>

                        {/* Product & Collection Amount */}
                        <div className="min-w-0 space-y-1.5 rounded-xl border bg-muted/20 p-3 text-xs">
                          <div className="font-semibold text-foreground">
                            {order.productName} <span className="text-primary">({order.quantity}×)</span>
                          </div>
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span>السعر + التوصيل:</span>
                            <span dir="ltr" className="font-mono">
                              {order.productPrice.toLocaleString("en-US")} + {order.shippingFee.toLocaleString("en-US")}{" "}
                              دج
                            </span>
                          </div>
                          <div className="flex items-center justify-between border-t pt-1 font-bold text-primary">
                            <span>المبلغ عند الاستلام:</span>
                            <span>{order.totalPayable.toLocaleString("en-US")} دج</span>
                          </div>
                        </div>
                      </div>

                      {/* Remarks preview */}
                      {lastRemarks.length > 0 ? (
                        <div className="space-y-1 rounded-lg bg-muted/35 px-3 py-2 text-[11px] text-muted-foreground">
                          {lastRemarks.map((r, idx) => {
                            const rObj = r as {
                              id?: string;
                              createdAt?: string;
                              timestamp_utc?: string;
                              author?: string;
                              operator?: string;
                              text?: string;
                              note?: string;
                            };
                            const remKey =
                              rObj.id ?? `${order.id}-rem-${rObj.timestamp_utc ?? rObj.createdAt ?? ""}-${idx}`;
                            return (
                              <div key={remKey} className="flex flex-wrap gap-1.5">
                                <span className="font-semibold text-foreground">
                                  {rObj.operator ?? rObj.author ?? "ملاحظة"}:
                                </span>
                                <span>{rObj.note ?? rObj.text ?? ""}</span>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}

                      {/* All Required Action Control Buttons */}
                      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            isConfirmed || isCancelled || isShipped || busyOrderAction === `confirmed:${order.id}`
                          }
                          onClick={() => void handleOutcome(order.id, "confirmed")}
                          className="h-8 gap-1.5 bg-emerald-600 font-bold text-white text-xs hover:bg-emerald-700"
                        >
                          {busyOrderAction === `confirmed:${order.id}` ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="size-3.5" />
                          )}
                          تأكيد
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          disabled={isCancelled || isShipped}
                          onClick={() => setPushOrder(order)}
                          className="h-8 gap-1.5 font-bold text-xs"
                        >
                          <Send className="size-3.5" />
                          إرسال للتوصيل
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isCancelled}
                          onClick={() => void handleOpenReroute(order)}
                          className="h-8 gap-1.5 font-semibold text-xs"
                        >
                          <ArrowLeftRight className="size-3.5" />
                          تحويل الطلب
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isCancelled || isShipped || busyOrderAction === `no_answer:${order.id}`}
                          onClick={() => void handleOutcome(order.id, "no_answer")}
                          className="h-8 gap-1.5 border-amber-300 font-semibold text-amber-700 text-xs hover:bg-amber-50"
                        >
                          <Phone className="size-3.5" />
                          دون رد
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRemarkTargetOrderId(order.id);
                            setRemarkText("");
                          }}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <MessageSquarePlus className="size-3.5" />
                          ملاحظة
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isCancelled || isShipped}
                          onClick={() => {
                            setCancelTargetOrder(order);
                            setCancelReason("");
                          }}
                          className="h-8 gap-1.5 border-rose-200 font-semibold text-rose-600 text-xs hover:bg-rose-50 hover:text-rose-700 sm:ms-auto"
                        >
                          <XCircle className="size-3.5" />
                          إلغاء الطلب
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Live Courier Tracking */}
        <TabsContent value="tracking">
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

      {/* Add Remark Modal */}
      <Dialog
        open={Boolean(remarkTargetOrderId)}
        onOpenChange={(open) => {
          if (!open) setRemarkTargetOrderId(null);
        }}
      >
        <DialogContent size="sm" dir="rtl">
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
        <DialogContent size="sm" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-bold text-base text-rose-700">تأكيد إلغاء الطلبية</DialogTitle>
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
