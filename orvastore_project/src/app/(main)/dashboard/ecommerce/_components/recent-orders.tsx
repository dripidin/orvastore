"use client";

import * as React from "react";

import type { PaginationState, RowSelectionState, SortingState } from "@tanstack/react-table";
import { useTable } from "@tanstack/react-table";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Filter,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Truck,
  X,
  XCircle,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { ALGERIA_WILAYAS } from "@/data/algeria-locations";
import { dataTableFeatures } from "@/lib/data-table-features";
import {
  isOrderSoundMuted,
  playNewOrderNotificationSound,
  setOrderSoundMuted,
} from "@/lib/notifications/order-sound-notifier";
import { fetchOrvaOrders, formatDzd, getOrdersRepository, normalizeOrvaOrder, orvaRequestJson } from "@/lib/orva-api";
import { isFakeOrderArchived, isQuarantinedOrder } from "@/lib/risk/order-list-visibility";
import { sanitizeCsvCell } from "@/lib/security/html-csv-sanitize";
import {
  getWorkspaceOrdersRepository,
  workspaceConvertedOrdersUrl,
  workspaceOrdersApi,
} from "@/lib/workspace/workspace-api";
import { isMemberWorkspace, useWorkspaceAudience } from "@/lib/workspace/workspace-audience";

import { useRegisterOrdersPageCommands } from "../../orders/_components/orders-page-commands";
import { OrderDetailsDrawer } from "./order-details-drawer";
import { OrderPushDialog } from "./order-push-dialog";
import { OrderSwitchDialog } from "./order-switch-dialog";
import { createRecentOrdersColumns } from "./recent-orders-table/columns";
import { OrderOperateCluster } from "./recent-orders-table/order-operate-cluster";
import { matchesOrderFilter, type OrderFilter, type OrderRow, orderFilters } from "./recent-orders-table/schema";
import { getAvailableTransitions, STATUS_LABELS_AR } from "./recent-orders-table/status-transitions";
import { RiskOverrideDialog } from "./risk-override-dialog";
import { WilayaRiskAlertDialog } from "./wilaya-risk-alert-dialog";

function extractConversionsFromRemarks(remarks: any): {
  conversions: any[];
  isSwitched: boolean;
  count: number;
} {
  const convList: any[] = [];
  if (!remarks) return { conversions: [], isSwitched: false, count: 0 };

  const list = Array.isArray(remarks) ? remarks : [remarks];
  for (const r of list) {
    if (typeof r === "object" && r !== null) {
      if (r.event === "ORDER_CONVERSION" || r.switch_status === "switched") {
        convList.push(r);
      }
    } else if (typeof r === "string") {
      if (r.includes("تحويل") || r.includes("Modifié par") || r.includes("ORDER_CONVERSION")) {
        convList.push({
          event: "ORDER_CONVERSION",
          switch_status: "switched",
          summary: r,
          reason: r,
          conversion_sequence: convList.length + 1,
        });
      }
    }
  }

  return {
    conversions: convList,
    isSwitched: convList.length > 0,
    count: convList.length,
  };
}

function matchesDateFilter(dateStr: string, range: string): boolean {
  if (range === "ALL") return true;
  if (!dateStr) return false;
  try {
    const d = new Date(dateStr);
    const now = new Date();
    if (isNaN(d.getTime())) return true;
    if (range === "TODAY") {
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    }
    const diffDays = (now.getTime() - d.getTime()) / (1000 * 3600 * 24);
    if (range === "LAST_7") return diffDays <= 7;
    if (range === "LAST_30") return diffDays <= 30;
  } catch (e) {
    return true;
  }
  return true;
}

function matchesWilayaFilter(orderWilaya: string, selectedCode: string): boolean {
  if (selectedCode === "ALL") return true;
  if (!orderWilaya) return false;
  const match = orderWilaya.trim().match(/^(\d{1,2})/);
  if (match) {
    return parseInt(match[1], 10) === parseInt(selectedCode, 10);
  }
  const found = ALGERIA_WILAYAS.find((w) => w.id === selectedCode);
  if (found) {
    return orderWilaya.includes(found.arName) || orderWilaya.includes(found.code);
  }
  return false;
}

function exportOrdersToCsv(ordersToExport: OrderRow[], filenamePrefix = "orva-orders", hideAdSource = false) {
  const headers = [
    "معرف الطلبية",
    "تاريخ الإنشاء",
    "اسم الزبون",
    "رقم الهاتف",
    "الولاية",
    "البلدية",
    "نوع التوصيل",
    "المنتج / العرض",
    "رسوم الشحن",
    "إجمالي التحصيل COD",
    "الحالة التشغيلية",
    "حالة التحويل",
    "عدد التحويلات",
    "كود تتبع الشحنة",
    ...(hideAdSource
      ? []
      : [
          "مصدر الطلب (attribution_source)",
          "الحملة (utm_campaign)",
          "معرف الحملة (fb_campaign_id)",
          "المجموعة الإعلانية (fb_adset_id)",
          "الإعلان (fb_ad_id)",
          "معرف النقرة (fbclid)",
        ]),
  ];

  const rows = ordersToExport.map((o) => [
    sanitizeCsvCell(o.id),
    sanitizeCsvCell(o.date),
    sanitizeCsvCell(o.customer),
    sanitizeCsvCell(o.phone),
    sanitizeCsvCell(o.wilaya),
    sanitizeCsvCell(o.commune),
    sanitizeCsvCell(o.deliveryType),
    sanitizeCsvCell(o.items),
    sanitizeCsvCell(o.shippingFee),
    sanitizeCsvCell(o.total),
    sanitizeCsvCell(o.status),
    sanitizeCsvCell(o.isSwitched ? "محوّل" : "أصلي"),
    sanitizeCsvCell(o.conversionCount),
    sanitizeCsvCell(o.redex_tracking_id || o.redex_tracking_code || ""),
    ...(hideAdSource
      ? []
      : [
          sanitizeCsvCell(o.attribution_source || "direct"),
          sanitizeCsvCell(o.utm_campaign),
          sanitizeCsvCell(o.fb_campaign_id),
          sanitizeCsvCell(o.fb_adset_id),
          sanitizeCsvCell(o.fb_ad_id),
          sanitizeCsvCell(o.fbclid),
        ]),
  ]);

  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function RecentOrders() {
  const audience = useWorkspaceAudience();
  const memberWorkspace = isMemberWorkspace(audience);
  const ordersApi = workspaceOrdersApi(audience);
  const [orders, setOrders] = React.useState<OrderRow[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeFilter, setActiveFilter] = React.useState<OrderFilter>("All");
  const [selectedWilayaFilter, setSelectedWilayaFilter] = React.useState("ALL");
  const [selectedDateFilter, setSelectedDateFilter] = React.useState("ALL");

  const [selectedOrderForDetails, setSelectedOrderForDetails] = React.useState<OrderRow | null>(null);
  const [detailsDrawerOpen, setDetailsDrawerOpen] = React.useState(false);

  const [selectedOrderForSwitch, setSelectedOrderForSwitch] = React.useState<OrderRow | null>(null);
  const [switchDialogOpen, setSwitchDialogOpen] = React.useState(false);

  const [selectedOrderForPush, setSelectedOrderForPush] = React.useState<OrderRow | null>(null);
  const [pushDialogOpen, setPushDialogOpen] = React.useState(false);
  const [selectedOrderForRisk, setSelectedOrderForRisk] = React.useState<OrderRow | null>(null);
  const [riskDialogOpen, setRiskDialogOpen] = React.useState(false);
  const [selectedOrderForWilayaAlert, setSelectedOrderForWilayaAlert] = React.useState<OrderRow | null>(null);
  const [wilayaAlertDialogOpen, setWilayaAlertDialogOpen] = React.useState(false);

  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
  const [pendingStatusById, setPendingStatusById] = React.useState<Record<string, boolean>>({});
  const pendingStatusIds = React.useRef(new Set<string>());
  const [isBulkUpdating, setIsBulkUpdating] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [isSyncingRedex, setIsSyncingRedex] = React.useState(false);
  const [soundMuted, setSoundMuted] = React.useState(false);

  React.useEffect(() => {
    setSoundMuted(isOrderSoundMuted());
    if (typeof window !== "undefined") {
      const initialSearch = new URLSearchParams(window.location.search).get("search");
      if (initialSearch) setSearchQuery(initialSearch);
    }
  }, []);

  const handleToggleSound = React.useCallback(() => {
    const nextMuted = !soundMuted;
    setSoundMuted(nextMuted);
    setOrderSoundMuted(nextMuted);
    if (!nextMuted) {
      playNewOrderNotificationSound();
      toast.add({
        title: "تم تفعيل التنبيه الصوتي للطلبيات الجديدة",
        description: "سيعمل الصوت عند وصول طلبية جديدة فقط دون التشغيل على الطلبيات السابقة عند تسجيل الدخول.",
        type: "success",
      });
    } else {
      toast.add({
        title: "تم كتم التنبيه الصوتي للطلبيات الجديدة",
        type: "info",
      });
    }
  }, [soundMuted]);
  const [sorting, setSorting] = React.useState<SortingState>([{ id: "date", desc: true }]);
  const [pagination, setPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  });

  const fetchOrders = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const [activeOrders, convertedPayload] = await Promise.all([
        memberWorkspace ? getWorkspaceOrdersRepository("member").getOrders() : fetchOrvaOrders(),
        orvaRequestJson<{ orders?: unknown[]; data?: unknown[] }>(workspaceConvertedOrdersUrl(audience)).catch(() => ({
          orders: [],
          data: [],
        })),
      ]);
      const convertedRaw = Array.isArray(convertedPayload.orders)
        ? convertedPayload.orders
        : Array.isArray(convertedPayload.data)
          ? convertedPayload.data
          : [];
      const convertedOrders = convertedRaw
        .map((item) => normalizeOrvaOrder(item))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      const seenIds = new Set(activeOrders.map((o) => o.id));
      const mergedSource = [...activeOrders, ...convertedOrders.filter((o) => !seenIds.has(o.id))].filter(
        (order) => !order.isSpam && !isQuarantinedOrder(order.raw) && !isFakeOrderArchived(order.raw),
      );
      const sourceOrders = mergedSource;
      setOrders(
        sourceOrders.map((order) => {
          const { conversions, isSwitched, count } = extractConversionsFromRemarks(order.remarks);
          return {
            id: order.id,
            date: order.createdAt || "",
            customer: order.customer || "—",
            phone: order.phone || "",
            phoneRevealed: Boolean(order.phoneRevealed),
            wilaya: order.wilaya || "—",
            commune: order.commune || "—",
            deliveryType: order.deliveryType || "—",
            status: order.status,
            total: formatDzd(order.grandTotalDzd),
            items: order.productName || "تفاصيل المنتجات غير متوفرة",
            priceNum: order.priceDzd,
            shippingFee: formatDzd(order.shippingDzd),
            in_redex: order.inRedex,
            redex_tracking_id: order.redexTrackingId || order.redexTrackingCode,
            redex_tracking_code: order.redexTrackingCode,
            fb_campaign_id: memberWorkspace ? null : (order.fbCampaignId ?? null),
            fb_adset_id: memberWorkspace ? null : (order.fbAdsetId ?? null),
            fb_ad_id: memberWorkspace ? null : (order.fbAdId ?? null),
            fbclid: memberWorkspace ? null : (order.fbclid ?? null),
            utm_campaign: memberWorkspace ? null : (order.utmCampaign ?? null),
            attribution_source: memberWorkspace ? null : (order.attributionSource ?? "direct"),
            carrier_status: order.carrierStatus || (order.inRedex ? "prete_a_expedier" : null),
            carrier_status_ar: order.carrierStatusAr || (order.inRedex ? "جاهز للإرسال" : null),
            courierId: order.courierId ?? null,
            courierName: order.courierName ?? null,
            courierStatus: order.courierStatus ?? null,
            courierStatusAr: order.courierStatusAr ?? null,
            normalizedCourierStatus: order.normalizedCourierStatus ?? null,
            courierLocationStage: order.courierLocationStage ?? null,
            driverName: order.driverName ?? null,
            driverPhone: order.driverPhone ?? null,
            currentStation: order.currentStation ?? null,
            financialStatus: order.financialStatus ?? null,
            returnFeeDzd: order.returnFeeDzd ?? null,
            deskInfo: order.deskInfo ?? null,
            courierRemarks: order.courierRemarks ?? [],
            manualStatusOverride: order.manualStatusOverride ?? false,
            remarks: order.remarks,
            conversions,
            isSwitched,
            conversionArchived: Boolean(order.conversionArchived),
            conversionCount: count,
            isSpam: Boolean(order.isSpam),
            riskScore: order.riskScore || 0,
            riskLevel: order.riskLevel || "LOW",
            riskDecision: order.riskDecision || "ALLOW",
            riskReasons: order.riskReasons || [],
            wilayaWarning: Boolean(order.wilayaWarning),
            wilayaDeliveryRate: order.wilayaDeliveryRate ?? null,
            aiRiskVerdict: order.aiRiskVerdict ?? null,
            staffDiscountMaxPercent: order.staffDiscountMaxPercent,
            staffDiscountBaseDzd: order.staffDiscountBaseDzd,
            rawOrder: order.raw,
          };
        }),
      );
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "تعذر تحميل بيانات الطلبات.";
      setOrders([]);
      setRowSelection({});
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [audience, memberWorkspace]);

  React.useEffect(() => {
    void fetchOrders();

    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleSync = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchOrders();
      }, 50);
    };
    window.addEventListener("orva:orders-updated", handleSync);
    window.addEventListener("orva:repository-mode-changed", handleSync);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        channel = new BroadcastChannel("orva_orders_channel");
        channel.onmessage = (event) => {
          if (event.data?.type === "ORDER_CREATED") {
            handleSync();
          }
        };
      }
    } catch (_) {}

    // Visibility-aware soft poll (classic panel used 20s; keep quieter)
    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchOrders();
    }, 30000);

    return () => {
      if (timer) clearTimeout(timer);
      window.clearInterval(pollId);
      if (channel) {
        try {
          channel.close();
        } catch (_) {}
      }
      window.removeEventListener("orva:orders-updated", handleSync);
      window.removeEventListener("orva:repository-mode-changed", handleSync);
    };
  }, [fetchOrders]);

  // Handle URL hash for direct filtering (e.g. #orders, #switched)
  React.useEffect(() => {
    const checkHash = () => {
      const hash = window.location.hash;
      if (hash === "#switched") {
        setActiveFilter("Switched Only");
      } else if (hash === "#risk") {
        setActiveFilter("Risk");
      } else if (hash === "#orders") {
        setActiveFilter("All");
      }
    };
    checkHash();
    window.addEventListener("hashchange", checkHash);
    return () => window.removeEventListener("hashchange", checkHash);
  }, []);

  // Handle URL search query (e.g. ?orderId=PACK2-67904 from Telegram direct notification)
  const autoOpenedOrderIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const targetOrderId = params.get("orderId");
      if (targetOrderId && targetOrderId.trim()) {
        const cleanTarget = targetOrderId.trim().toLowerCase();
        setSearchQuery(targetOrderId.trim());
        setActiveFilter("All");

        const match = orders.find(
          (o) =>
            (o.id && o.id.toLowerCase() === cleanTarget) ||
            (o.rawOrder?.order_id && String(o.rawOrder.order_id).toLowerCase() === cleanTarget) ||
            (o.rawOrder?.id && String(o.rawOrder.id).toLowerCase() === cleanTarget),
        );
        if (match && autoOpenedOrderIdRef.current !== cleanTarget) {
          autoOpenedOrderIdRef.current = cleanTarget;
          setSelectedOrderForDetails(match);
          setDetailsDrawerOpen(true);
        }
      }
    }
  }, [orders]);

  // Multi-Criteria Filtered orders calculation
  const filteredOrders = React.useMemo(() => {
    return orders.filter((order) => {
      // 1. Text Search Query (ID, Customer, Phone, Wilaya, Commune)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesId = (order.id || "").toLowerCase().includes(q);
        const matchesName = (order.customer || "").toLowerCase().includes(q);
        const matchesPhone = (order.phone || "").toLowerCase().includes(q);
        const matchesWilaya = (order.wilaya || "").toLowerCase().includes(q);
        const matchesCommune = (order.commune || "").toLowerCase().includes(q);
        if (!matchesId && !matchesName && !matchesPhone && !matchesWilaya && !matchesCommune) {
          return false;
        }
      }

      if (activeFilter === "Converted") {
        if (!order.conversionArchived) return false;
      } else if (order.conversionArchived) {
        return false;
      }

      // 2. Status Tab Filter (strictly isolated operational buckets)
      if (!matchesOrderFilter(order, activeFilter)) {
        return false;
      }

      // 3. Wilaya Filter Dropdown
      if (!matchesWilayaFilter(order.wilaya, selectedWilayaFilter)) {
        return false;
      }

      // 4. Date Range Filter Dropdown
      if (!matchesDateFilter(order.date, selectedDateFilter)) {
        return false;
      }

      return true;
    });
  }, [orders, searchQuery, activeFilter, selectedWilayaFilter, selectedDateFilter]);

  // Dynamic filter counts
  const filterCounts = React.useMemo(() => {
    return {
      All: orders.filter((o) => !o.conversionArchived).length,
      Pending: orders.filter((o) => matchesOrderFilter(o, "Pending")).length,
      Confirmed: orders.filter((o) => matchesOrderFilter(o, "Confirmed")).length,
      "Pushed to Redex": orders.filter((o) => matchesOrderFilter(o, "Pushed to Redex")).length,
      "Redex Station": orders.filter((o) => matchesOrderFilter(o, "Redex Station")).length,
      Shipped: orders.filter((o) => matchesOrderFilter(o, "Shipped")).length,
      Delivered: orders.filter((o) => matchesOrderFilter(o, "Delivered")).length,
      Returned: orders.filter((o) => matchesOrderFilter(o, "Returned")).length,
      Cancelled: orders.filter((o) => matchesOrderFilter(o, "Cancelled")).length,
      "Switched Only": orders.filter((o) => !o.conversionArchived && matchesOrderFilter(o, "Switched Only")).length,
      Converted: orders.filter((o) => matchesOrderFilter(o, "Converted")).length,
      Risk: orders.filter((o) => matchesOrderFilter(o, "Risk")).length,
    };
  }, [orders]);

  const handleOpenDetails = React.useCallback((row: OrderRow) => {
    setSelectedOrderForDetails(row);
    setDetailsDrawerOpen(true);
  }, []);

  const handleOpenSwitchDialog = React.useCallback((row: OrderRow) => {
    setSelectedOrderForSwitch(row);
    setSwitchDialogOpen(true);
  }, []);

  const handleOpenPushDialog = React.useCallback((row: OrderRow) => {
    setSelectedOrderForPush(row);
    setPushDialogOpen(true);
  }, []);

  const handleOpenRiskDialog = React.useCallback(
    (row: OrderRow) => {
      if (memberWorkspace) return;
      setSelectedOrderForRisk(row);
      setRiskDialogOpen(true);
    },
    [memberWorkspace],
  );

  const handlePhoneRevealed = React.useCallback((orderId: string, phone: string) => {
    const patchPhone = (order: OrderRow): OrderRow =>
      order.id === orderId ? { ...order, phone, phoneRevealed: true } : order;
    setOrders((prev) => prev.map(patchPhone));
    setSelectedOrderForDetails((prev) => (prev ? patchPhone(prev) : prev));
  }, []);

  const handleCustomerNameUpdated = React.useCallback(
    (orderId: string, newCustomerName: string, previousName: string) => {
      const patchCustomerName = (order: OrderRow): OrderRow => {
        const raw = order.rawOrder && typeof order.rawOrder === "object" ? order.rawOrder : {};
        const oldMetadata = raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {};
        const prevHistory = Array.isArray((oldMetadata as any).customerNameHistory)
          ? (oldMetadata as any).customerNameHistory
          : [];
        const historyEntry = {
          previousName,
          newName: newCustomerName,
          timestamp_utc: new Date().toISOString(),
        };
        const metadata = {
          ...oldMetadata,
          customerNameOverride: historyEntry,
          customerNameHistory: [...prevHistory, historyEntry],
        };
        return {
          ...order,
          customer: newCustomerName,
          rawOrder: {
            ...raw,
            customer_name: newCustomerName,
            full_name: newCustomerName,
            fullName: newCustomerName,
            metadata,
          },
        };
      };
      setOrders((prev) => prev.map((o) => (o.id === orderId ? patchCustomerName(o) : o)));
      setSelectedOrderForDetails((prev) => (prev?.id === orderId ? patchCustomerName(prev) : prev));
      setSelectedOrderForNameEdit((prev) => (prev?.id === orderId ? patchCustomerName(prev) : prev));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("orva:orders-updated"));
      }
    },
    [],
  );

  const handleOpenWilayaWarning = React.useCallback(
    (order: OrderRow) => {
      if (memberWorkspace) return;
      setSelectedOrderForWilayaAlert(order);
      setWilayaAlertDialogOpen(true);
    },
    [memberWorkspace],
  );

  const handleMovedToSpams = React.useCallback((orderId: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    setSelectedOrderForDetails((prev) => (prev?.id === orderId ? null : prev));
    setSelectedOrderForWilayaAlert((prev) => (prev?.id === orderId ? null : prev));
  }, []);

  const handleRiskUpdated = React.useCallback((orderId: string, patch: Partial<OrderRow>) => {
    if (patch.isSpam) {
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
      setSelectedOrderForDetails((prev) => (prev?.id === orderId ? null : prev));
      setSelectedOrderForRisk(null);
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...patch } : o)));
    setSelectedOrderForDetails((prev) => (prev?.id === orderId ? { ...prev, ...patch } : prev));
    setSelectedOrderForRisk((prev) => (prev?.id === orderId ? { ...prev, ...patch } : prev));
  }, []);

  const handleOrderPushed = React.useCallback((updatedOrder: OrderRow) => {
    setOrders((prev) => prev.map((order) => (order.id === updatedOrder.id ? updatedOrder : order)));
    setSelectedOrderForDetails((prev) => (prev?.id === updatedOrder.id ? updatedOrder : prev));
  }, []);

  const handleOrderSwitched = React.useCallback((updatedOrder: OrderRow, _redexComment: string) => {
    setOrders((prev) => prev.map((order) => (order.id === updatedOrder.id ? updatedOrder : order)));
    setSelectedOrderForDetails((prev) => (prev?.id === updatedOrder.id ? updatedOrder : prev));
    toast.add({ title: "تم تحديث الطلبية", description: "تم تأكيد التعديل من خدمة الإدارة.", type: "success" });
  }, []);

  const handleDiscountUpdated = React.useCallback(
    (orderId: string, discountDzd: number, finalTotalDzd: number, originalTotalDzd: number) => {
      const patchDiscount = (order: OrderRow): OrderRow => {
        const raw = order.rawOrder && typeof order.rawOrder === "object" ? order.rawOrder : {};
        const oldMetadata = raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {};
        const metadata = { ...oldMetadata } as Record<string, unknown>;
        const safeFinal = Number.isFinite(finalTotalDzd)
          ? finalTotalDzd
          : Math.max(0, (Number.isFinite(originalTotalDzd) ? originalTotalDzd : 0) - Math.max(0, discountDzd));
        const safeOriginal = Number.isFinite(originalTotalDzd)
          ? originalTotalDzd
          : safeFinal + Math.max(0, discountDzd);
        if (discountDzd > 0) {
          metadata.orderDiscount = {
            amountDzd: discountDzd,
            originalTotalDzd: safeOriginal,
            finalTotalDzd: safeFinal,
          };
        } else {
          delete metadata.orderDiscount;
        }
        return {
          ...order,
          total: formatDzd(safeFinal),
          rawOrder: {
            ...raw,
            total: safeFinal,
            total_payable: safeFinal,
            grand_total: `${safeFinal} د.ج`,
            metadata,
          },
        };
      };
      setOrders((previous) => previous.map((order) => (order.id === orderId ? patchDiscount(order) : order)));
      setSelectedOrderForDetails((previous) => (previous?.id === orderId ? patchDiscount(previous) : previous));
      window.dispatchEvent(new CustomEvent("orva:orders-updated"));
    },
    [],
  );

  const handleOrderItemsUpdated = React.useCallback(
    (payload: {
      orderId: string;
      items: unknown[];
      productName: string;
      totalQuantity: number;
      subtotalDzd: number;
      shippingFeeDzd: number;
      discountDzd: number;
      originalTotalDzd: number;
      finalTotalDzd: number;
      metadata?: Record<string, unknown>;
    }) => {
      const patchItems = (order: OrderRow): OrderRow => {
        const raw = order.rawOrder && typeof order.rawOrder === "object" ? order.rawOrder : {};
        const oldMetadata = raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {};
        const nextMetadata = {
          ...oldMetadata,
          ...(payload.metadata ?? {}),
          orderItems: payload.items,
          productName: payload.productName,
        } as Record<string, unknown>;
        if (payload.discountDzd > 0) {
          nextMetadata.orderDiscount = {
            amountDzd: payload.discountDzd,
            originalTotalDzd: payload.originalTotalDzd,
            finalTotalDzd: payload.finalTotalDzd,
          };
        } else {
          delete nextMetadata.orderDiscount;
        }
        return {
          ...order,
          items: payload.productName,
          priceNum: payload.subtotalDzd,
          total: formatDzd(payload.finalTotalDzd),
          rawOrder: {
            ...raw,
            product_name: payload.productName,
            product_title: payload.productName,
            productName: payload.productName,
            quantity: payload.totalQuantity,
            subtotal: payload.subtotalDzd,
            product_total: `${payload.subtotalDzd} د.ج`,
            total: payload.finalTotalDzd,
            total_payable: payload.finalTotalDzd,
            grand_total: `${payload.finalTotalDzd} د.ج`,
            metadata: nextMetadata,
          },
        };
      };
      setOrders((prev) => prev.map((o) => (o.id === payload.orderId ? patchItems(o) : o)));
      setSelectedOrderForDetails((prev) => (prev?.id === payload.orderId ? patchItems(prev) : prev));
      window.dispatchEvent(new CustomEvent("orva:orders-updated"));
    },
    [],
  );

  const handleSyncRedexTracking = React.useCallback(async () => {
    setIsSyncingRedex(true);
    try {
      const res = await fetch(ordersApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "sync_all_active" }),
      });
      const json = await res.json();
      if (json.success) {
        toast.add({
          title: "تمت مزامنة التتبع مع Redex",
          description: json.message || `تم فحص ${json.checkedCount || 0} شحنة وتحديث ${json.updatedCount || 0} طلب.`,
          type: "success",
        });
        await fetchOrders();
      } else {
        toast.add({
          title: "فشل مزامنة التتبع",
          description: json.error || "تعذر الاتصال بخادم Redex",
          type: "error",
        });
      }
    } catch (err: any) {
      toast.add({
        title: "خطأ في المزامنة",
        description: err?.message || "تحقق من اتصال الإنترنت",
        type: "error",
      });
    } finally {
      setIsSyncingRedex(false);
    }
  }, [fetchOrders, ordersApi]);

  // Direct Status Update Handler
  const handleUpdateStatus = React.useCallback(
    async (orderId: string, newStatus: string) => {
      if (pendingStatusIds.current.has(orderId)) return;
      const currentOrder = orders.find((order) => order.id === orderId);
      if (!currentOrder || !getAvailableTransitions(currentOrder).includes(newStatus)) {
        toast.add({
          title: "الحالة غير متاحة",
          description: "لا تسمح قواعد الطلبية الحالية بهذا الانتقال.",
          type: "error",
        });
        return;
      }

      if (newStatus === "cancelled" && !window.confirm(`هل تريد إلغاء الطلبية ${orderId}؟`)) return;
      if (newStatus === "returned" && !window.confirm(`تأكيد تسجيل الطلبية ${orderId} كمرتجعة أو مرفوضة؟`)) return;

      pendingStatusIds.current.add(orderId);
      setPendingStatusById((previous) => ({ ...previous, [orderId]: true }));
      try {
        const repo = getWorkspaceOrdersRepository(audience);
        await repo.updateOrderStatus(orderId, newStatus);

        setOrders((previous) =>
          previous.map((order) => (order.id === orderId ? { ...order, status: newStatus } : order)),
        );
        setSelectedOrderForDetails((previous) =>
          previous?.id === orderId ? { ...previous, status: newStatus } : previous,
        );
        toast.add({
          title: "تم تحديث الحالة",
          description: `الحالة الجديدة: ${STATUS_LABELS_AR[newStatus] ?? newStatus}.`,
          type: "success",
        });

        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("orva:orders-updated"));
        }
      } catch (reason) {
        toast.add({
          title: "تعذر تحديث الحالة",
          description: reason instanceof Error ? reason.message : "حاول مرة أخرى بعد التحقق من الاتصال.",
          type: "error",
        });
      } finally {
        pendingStatusIds.current.delete(orderId);
        setPendingStatusById((previous) => {
          const next = { ...previous };
          delete next[orderId];
          return next;
        });
      }
    },
    [orders, audience],
  );

  // Bulk Status Update Handler
  const handleBulkStatusChange = async (newStatus: string) => {
    if (isBulkUpdating) return;
    const selectedOrders = orders.filter((order) => rowSelection[order.id]);
    if (selectedOrders.length === 0) return;
    if (selectedOrders.some((order) => !getAvailableTransitions(order).includes(newStatus))) {
      toast.add({
        title: "تعذر تنفيذ الإجراء الجماعي",
        description: "التحديد يحتوي على طلبيات لا تسمح حالتها بالانتقال المطلوب.",
        type: "error",
      });
      return;
    }

    if (newStatus === "cancelled" && !window.confirm(`تأكيد إلغاء ${selectedOrders.length} طلبية؟`)) return;
    if (newStatus === "returned" && !window.confirm(`تأكيد تسجيل ${selectedOrders.length} طلبية كمرتجعة أو مرفوضة؟`))
      return;

    const selectedIds = selectedOrders.map((order) => order.id);
    setIsBulkUpdating(true);
    try {
      const repo = getWorkspaceOrdersRepository(audience);
      const result = await repo.bulkUpdateStatus(selectedIds, newStatus);

      if (result.updatedCount > 0) {
        await fetchOrders();
        setRowSelection({});
        toast.add({
          title: "تم تحديث الطلبات",
          description: `تم تحديث ${result.updatedCount} طلبية بنجاح.`,
          type: "success",
        });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("orva:orders-updated"));
        }
      } else {
        toast.add({ title: "تعذر تحديث الطلبات", description: "لم يتم تحديث أي طلبية.", type: "error" });
      }
    } catch (reason) {
      toast.add({
        title: "تعذر تحديث الطلبات",
        description: reason instanceof Error ? reason.message : "حاول مرة أخرى بعد التحقق من الاتصال.",
        type: "error",
      });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  // Permanent deletion (single row or bulk selection across every page)
  const deleteOrders = React.useCallback(
    async (ids: string[]) => {
      if (ids.length === 0 || isDeleting) return;
      const sentToCourier = orders.filter((o) => ids.includes(o.id) && (o.in_redex || o.redex_tracking_code)).length;
      const warning =
        `حذف ${ids.length} طلبية نهائياً؟ لا يمكن التراجع عن هذا الإجراء.` +
        (sentToCourier > 0 ? `\n\n${sentToCourier} منها مُرسلة لشركة التوصيل وسيتم إلغاؤها عندهم أيضاً.` : "");
      if (!window.confirm(warning)) return;

      setIsDeleting(true);
      try {
        const repo = getWorkspaceOrdersRepository(audience) as ReturnType<typeof getWorkspaceOrdersRepository> & {
          bulkDeleteOrders?: (
            ids: string[],
          ) => Promise<{ deletedIds: string[]; failed: { orderId: string; error: string }[] }>;
        };
        let deletedIds: string[] = [];
        let failed: { orderId: string; error: string }[] = [];
        if (repo.bulkDeleteOrders) {
          ({ deletedIds, failed } = await repo.bulkDeleteOrders(ids));
        } else {
          for (const id of ids) {
            try {
              if (await repo.deleteOrder(id)) deletedIds.push(id);
              else failed.push({ orderId: id, error: "تعذر الحذف" });
            } catch (err) {
              failed.push({ orderId: id, error: err instanceof Error ? err.message : "تعذر الحذف" });
            }
          }
        }

        const removed = new Set(deletedIds);
        setOrders((prev) => prev.filter((o) => !removed.has(o.id)));
        setRowSelection((prev) => {
          const next = { ...prev };
          for (const id of removed) delete next[id];
          return next;
        });
        setSelectedOrderForDetails((prev) => (prev && removed.has(prev.id) ? null : prev));

        if (deletedIds.length > 0) {
          toast.add({ title: "تم الحذف", description: `تم حذف ${deletedIds.length} طلبية نهائياً.`, type: "success" });
          window.dispatchEvent(new CustomEvent("orva:orders-updated"));
        }
        if (failed.length > 0) {
          toast.add({
            title: `تعذر حذف ${failed.length} طلبية`,
            description: failed[0]?.error ?? "حاول مرة أخرى.",
            type: "error",
          });
        }
      } catch (reason) {
        toast.add({
          title: "تعذر الحذف",
          description: reason instanceof Error ? reason.message : "حاول مرة أخرى.",
          type: "error",
        });
      } finally {
        setIsDeleting(false);
      }
    },
    [orders, isDeleting, audience],
  );

  const handleDeleteOrder = React.useCallback((row: OrderRow) => void deleteOrders([row.id]), [deleteOrders]);

  const columns = React.useMemo(
    () =>
      createRecentOrdersColumns(
        handleOpenDetails,
        handleOpenSwitchDialog,
        handleUpdateStatus,
        pendingStatusById,
        handleOpenPushDialog,
        handleOpenRiskDialog,
        handleDeleteOrder,
        handleOpenWilayaWarning,
        handlePhoneRevealed,
      ),
    [
      handleOpenDetails,
      handleOpenSwitchDialog,
      handleUpdateStatus,
      pendingStatusById,
      handleOpenPushDialog,
      handleOpenRiskDialog,
      handleDeleteOrder,
      handleOpenWilayaWarning,
      handlePhoneRevealed,
    ],
  );

  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: filteredOrders,
    state: {
      pagination,
      rowSelection,
      sorting,
    },
    onPaginationChange: setPagination,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    getRowId: (row) => row.id,
  });

  // Selection is keyed by order id, so it survives pagination, filters and the 30s auto-refresh.
  const selectedIds = React.useMemo(
    () => Object.keys(rowSelection).filter((k) => rowSelection[k] && orders.some((o) => o.id === k)),
    [rowSelection, orders],
  );
  const selectedCount = selectedIds.length;
  const allFilteredSelected = filteredOrders.length > 0 && filteredOrders.every((o) => rowSelection[o.id]);
  const isFiltersActive =
    searchQuery.trim() !== "" ||
    activeFilter !== "All" ||
    selectedWilayaFilter !== "ALL" ||
    selectedDateFilter !== "ALL";

  const handleResetFilters = () => {
    setSearchQuery("");
    setActiveFilter("All");
    setSelectedWilayaFilter("ALL");
    setSelectedDateFilter("ALL");
    table.setPageIndex(0);
  };

  const pageCommands = React.useMemo(
    () => ({
      soundMuted,
      isSyncingRedex,
      isLoading,
      onToggleSound: handleToggleSound,
      onSyncRedex: () => void handleSyncRedexTracking(),
      onExport: () => exportOrdersToCsv(filteredOrders, "orva-orders", memberWorkspace),
    }),
    [soundMuted, isSyncingRedex, isLoading, handleToggleSound, handleSyncRedexTracking, filteredOrders, memberWorkspace],
  );
  useRegisterOrdersPageCommands(pageCommands);

  return (
    <Card id="orders" className="min-w-0 overflow-hidden xl:col-span-12 border-border/80 shadow-xs">
      <CardHeader className="flex flex-col gap-3 pb-3" dir="rtl">
        {loadError && (
          <Alert variant="destructive" dir="ltr">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>تعذر تحميل الطلبيات</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{loadError}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void fetchOrders()} disabled={isLoading}>
                {isLoading ? "جارٍ التحديث…" : "إعادة المحاولة"}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Status Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t mt-3">
          {orderFilters.map((filter) => {
            const count = filterCounts[filter];
            const isActive = activeFilter === filter;
            return (
              <button
                type="button"
                key={filter}
                onClick={() => {
                  setActiveFilter(filter);
                  table.setPageIndex(0);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <span>
                  {filter === "All"
                    ? "الكل"
                    : filter === "Pending"
                      ? "قيد الانتظار (Pending)"
                      : filter === "Confirmed"
                        ? "Confirmed not pushed"
                        : filter === "Pushed to Redex"
                          ? "Pushed to Redex"
                          : filter === "Shipped"
                            ? "مشحونة"
                            : filter === "Delivered"
                              ? "مسلّمة"
                              : filter === "Returned"
                                ? "مرتجعة / رفض"
                                : filter === "Cancelled"
                                  ? "ملغاة (Cancelled)"
                                  : filter === "Risk"
                                    ? "المخاطر (Risk)"
                                    : "المحوّلة فقط"}
                </span>
                <span
                  className={`text-[10px] tabular-nums px-1.5 py-0.5 rounded-full ${
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-background text-muted-foreground"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Multi-Criteria Search & Dropdown Filters Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 pt-3">
          {/* 1. Text Search Input */}
          <div className="relative">
            <Search className="absolute start-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              type="text"
              placeholder="بحث بالرقم، الاسم، أو الهاتف..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                table.setPageIndex(0);
              }}
              className="ps-8 h-8 text-xs bg-background"
            />
          </div>

          {/* 2. Wilaya Filter Dropdown */}
          <div>
            <Select
              value={selectedWilayaFilter}
              onValueChange={(val) => {
                if (!val) return;
                setSelectedWilayaFilter(val);
                table.setPageIndex(0);
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-background">
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="size-3 text-muted-foreground shrink-0" />
                  <SelectValue placeholder="الولاية (جميع الولايات)" />
                </div>
              </SelectTrigger>
              <SelectContent className="max-h-56">
                <SelectItem value="ALL" className="text-xs font-semibold">
                  جميع الولايات (69 ولاية)
                </SelectItem>
                {ALGERIA_WILAYAS.map((w) => (
                  <SelectItem key={w.id} value={w.id} className="text-xs">
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 3. Date Range Filter Dropdown */}
          <div>
            <Select
              value={selectedDateFilter}
              onValueChange={(val) => {
                if (!val) return;
                setSelectedDateFilter(val);
                table.setPageIndex(0);
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-background">
                <div className="flex items-center gap-1.5 truncate">
                  <Calendar className="size-3 text-muted-foreground shrink-0" />
                  <SelectValue placeholder="الفترة الزمنية..." />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">
                  جميع الفترات الزمنية
                </SelectItem>
                <SelectItem value="TODAY" className="text-xs">
                  طلبات اليوم فقط
                </SelectItem>
                <SelectItem value="LAST_7" className="text-xs">
                  آخر 7 أيام
                </SelectItem>
                <SelectItem value="LAST_30" className="text-xs">
                  آخر 30 يومًا
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 4. Reset Filters Button */}
          <div>
            {isFiltersActive ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1.5 w-full justify-center border border-dashed"
              >
                <X className="size-3.5 text-destructive" />
                <span>إعادة ضبط الفلاتر</span>
              </Button>
            ) : (
              <div className="h-8 flex items-center justify-center text-[11px] text-muted-foreground font-mono">
                {filteredOrders.length} طلبية مطابقة
              </div>
            )}
          </div>
        </div>

        {selectedCount >= 2 && (
          <div className="rounded-xl border border-primary/40 bg-primary/10 p-2.5 mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-primary text-primary-foreground font-bold">
                تم تحديد {selectedCount} طلبية
              </Badge>
              <span className="text-muted-foreground text-[11px]">التحديد يبقى محفوظاً عند الانتقال بين الصفحات.</span>
              {!allFilteredSelected && filteredOrders.length > selectedCount && (
                <Button
                  size="xs"
                  variant="link"
                  className="h-7 px-1 text-xs"
                  onClick={() =>
                    setRowSelection((prev) => {
                      const next = { ...prev };
                      for (const o of filteredOrders) next[o.id] = true;
                      return next;
                    })
                  }
                >
                  تحديد كل النتائج ({filteredOrders.length})
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                disabled={isBulkUpdating}
                onValueChange={(val) => {
                  if (typeof val === "string") void handleBulkStatusChange(val);
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background font-semibold w-40">
                  <SelectValue placeholder="تغيير الحالة المجمّعة..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed" className="text-xs">
                    تأكيد الطلبات (Confirmed not pushed)
                  </SelectItem>
                  <SelectItem value="delivered" className="text-xs">
                    مستلمة (Delivered)
                  </SelectItem>
                  <SelectItem value="returned" className="text-xs">
                    مرتجعة (Returned)
                  </SelectItem>
                  <SelectItem value="cancelled" className="text-xs">
                    إلغاء الطلبات (Cancelled)
                  </SelectItem>
                  <SelectItem value="pending" className="text-xs">
                    إعادة لقيد الانتظار (Pending)
                  </SelectItem>
                </SelectContent>
              </Select>

              <Button
                size="xs"
                variant="ghost"
                disabled={isBulkUpdating || isDeleting}
                onClick={() => setRowSelection({})}
                className="h-7 text-xs text-muted-foreground hover:text-foreground"
              >
                إلغاء التحديد
              </Button>
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent className="px-0 pb-0" dir="rtl">
        <div className="flex flex-col gap-3 p-3 md:hidden" dir="rtl">
          {table.getRowModel().rows.length ? (
            table.getRowModel().rows.map((row) => {
              const order = row.original;
              return (
                <article
                  key={order.id}
                  className={`flex flex-col gap-3 rounded-xl border p-3 ${row.getIsSelected() ? "border-primary bg-primary/5" : "bg-card"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <input
                        type="checkbox"
                        aria-label={`تحديد الطلبية ${order.id}`}
                        checked={row.getIsSelected()}
                        onChange={row.getToggleSelectedHandler()}
                        className="mt-1 size-4 shrink-0 accent-primary"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-bold">{order.id}</p>
                        <p className="truncate font-semibold">{order.customer || "—"}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline" className="max-w-[60%] whitespace-normal text-center text-[10px]">
                      {STATUS_LABELS_AR[order.status] || order.status}
                    </Badge>
                    <span className="font-bold text-sm tabular-nums">{order.total || "—"}</span>
                  </div>
                  <OrderOperateCluster
                    order={order}
                    pending={Boolean(pendingStatusById[order.id])}
                    onUpdateStatus={(orderId, status) => void handleUpdateStatus(orderId, status)}
                    onSwitchOrder={handleOpenSwitchDialog}
                    onPushOrder={handleOpenPushDialog}
                  />
                  <Button type="button" size="sm" variant="ghost" className="w-full" onClick={() => handleOpenDetails(order)}>
                    التفاصيل
                  </Button>
                </article>
              );
            })
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {isLoading ? "جارٍ تحميل الطلبات..." : "لا توجد طلبات مطابقة للفلاتر."}
            </p>
          )}
        </div>
        <div className="hidden min-w-0 max-w-full overflow-x-auto md:block">
          <Table>
            <TableHeader className="bg-muted/40 text-xs">
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead
                      key={header.id}
                      className={`text-start font-bold text-xs py-2.5 px-3 text-foreground ${
                        header.column.id === "location" || header.column.id === "date" ? "hidden xl:table-cell" : ""
                      }`}
                      colSpan={header.colSpan}
                    >
                      {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody className="text-xs">
              {table.getRowModel().rows?.length ? (
                table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-state={row.getIsSelected() && "selected"}
                    className="hover:bg-muted/30 transition-colors border-b"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={`py-2.5 px-3 align-top whitespace-normal ${
                          cell.column.id === "location" || cell.column.id === "date" ? "hidden xl:table-cell" : ""
                        }`}
                      >
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={columns.length} className="h-32 text-center text-muted-foreground text-xs">
                    {isLoading ? (
                      <div className="flex flex-col items-center justify-center gap-2">
                        <RefreshCw className="size-5 animate-spin text-primary" />
                        <span>جاري تحميل قائمة الطلبيات...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <Package className="size-6 text-muted-foreground/60" />
                        <span className="font-medium">
                          {loadError
                            ? "لم نعرض بيانات تجريبية. أعد المحاولة بعد استعادة الاتصال بمصدر الطلبات."
                            : "لم يتم العثور على أي طلبيات تطابق الفلتر أو البحث."}
                        </span>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t text-xs text-muted-foreground">
          <div>
            عرض {table.getRowModel().rows.length} من أصل {filteredOrders.length} طلبية
            {orders.length !== filteredOrders.length && ` (تمت التصفية من إجمالي ${orders.length})`}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="xs"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="h-7 text-xs"
            >
              السابق
            </Button>
            <span className="tabular-nums font-mono">
              صفحة {table.state.pagination.pageIndex + 1} من {Math.max(1, table.getPageCount())}
            </span>
            <Button
              variant="outline"
              size="xs"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="h-7 text-xs"
            >
              التالي
            </Button>
          </div>
        </div>
      </CardContent>

      {/* Slide-Over Drawer for Hierarchical Details */}
      <OrderDetailsDrawer
        order={selectedOrderForDetails}
        open={detailsDrawerOpen}
        onOpenChange={setDetailsDrawerOpen}
        onDiscountUpdated={handleDiscountUpdated}
        onCustomerNameUpdated={handleCustomerNameUpdated}
        onOrderItemsUpdated={handleOrderItemsUpdated}
        onPhoneRevealed={handlePhoneRevealed}
      />

      {/* Switch Order Modal */}
      <OrderSwitchDialog
        order={selectedOrderForSwitch}
        open={switchDialogOpen}
        onOpenChange={setSwitchDialogOpen}
        onOrderSwitched={handleOrderSwitched}
        allOrders={orders}
      />

      {/* Push Order Expedition Modal (CourierDZ Multi-Carrier) */}
      <OrderPushDialog
        order={selectedOrderForPush}
        open={pushDialogOpen}
        onOpenChange={setPushDialogOpen}
        onOrderPushed={handleOrderPushed}
      />

      {!memberWorkspace && (
        <RiskOverrideDialog
          order={selectedOrderForRisk}
          open={riskDialogOpen}
          onOpenChange={setRiskDialogOpen}
          onUpdated={handleRiskUpdated}
        />
      )}

      {!memberWorkspace && (
        <WilayaRiskAlertDialog
          order={selectedOrderForWilayaAlert}
          open={wilayaAlertDialogOpen}
          onOpenChange={setWilayaAlertDialogOpen}
          onMovedToSpams={handleMovedToSpams}
        />
      )}
    </Card>
  );
}
