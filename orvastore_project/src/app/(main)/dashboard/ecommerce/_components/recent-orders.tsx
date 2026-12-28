"use client";

import * as React from "react";

import type { PaginationState, RowSelectionState, SortingState } from "@tanstack/react-table";
import { useTable } from "@tanstack/react-table";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";

import { confirmAction } from "@/components/confirm-action-host";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { ALGERIA_WILAYAS } from "@/data/algeria-locations";
import { dataTableFeatures } from "@/lib/data-table-features";
import {
  isOrderSoundMuted,
  playNewOrderNotificationSound,
  setOrderSoundMuted,
} from "@/lib/notifications/order-sound-notifier";
import { extractConversionsFromRemarks, mapOrvaOrderToOrderRow } from "@/lib/orders/order-row-mapper";
import {
  fetchOrvaOrders,
  formatDzd,
  normalizeOrvaOrder,
  orvaFetch,
  orvaRequestJson,
} from "@/lib/orva-api";
import { matchesOrderStrengthFilter, type OrderStrengthFilterValue } from "@/lib/risk/order-strength";
import { sanitizeCsvCell } from "@/lib/security/html-csv-sanitize";
import {
  getWorkspaceOrdersRepository,
  workspaceConvertedOrdersUrl,
  workspaceOrdersApi,
} from "@/lib/workspace/workspace-api";
import { useWorkspaceAudience, WorkspaceAudienceProvider } from "@/lib/workspace/workspace-audience";
import type { WorkspaceAudience } from "@/lib/workspace/workspace-types";

import { CustomerNameEditDialog } from "./customer-name-edit-dialog";
import { OrderDetailsDrawer } from "./order-details-drawer";
import { OrderPushDialog } from "./order-push-dialog";
import { OrderSwitchDialog } from "./order-switch-dialog";
import { createRecentOrdersColumns } from "./recent-orders-table/columns";
import { matchesOrderFilter, type OrderFilter, type OrderRow, orderFilters } from "./recent-orders-table/schema";
import { getAvailableTransitions, STATUS_LABELS_AR } from "./recent-orders-table/status-transitions";
import { RiskOverrideDialog } from "./risk-override-dialog";
import { WilayaRiskAlertDialog } from "./wilaya-risk-alert-dialog";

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

function exportOrdersToCsv(ordersToExport: OrderRow[], filenamePrefix = "orva-orders") {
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
    "كود تتبع Redex (redex_tracking_id)",
    "مصدر الطلب (attribution_source)",
    "الحملة (utm_campaign)",
    "معرف الحملة (fb_campaign_id)",
    "المجموعة الإعلانية (fb_adset_id)",
    "الإعلان (fb_ad_id)",
    "معرف النقرة (fbclid)",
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
    sanitizeCsvCell(o.attribution_source || "direct"),
    sanitizeCsvCell(o.utm_campaign),
    sanitizeCsvCell(o.fb_campaign_id),
    sanitizeCsvCell(o.fb_adset_id),
    sanitizeCsvCell(o.fb_ad_id),
    sanitizeCsvCell(o.fbclid),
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

const MEMBER_ALLOWED_STATUSES = new Set(["pending", "confirmed", "cancelled"]);

export interface RecentOrdersProps {
  workspace?: WorkspaceAudience;
}

export function RecentOrders({ workspace }: RecentOrdersProps = {}) {
  const audience = useWorkspaceAudience();
  const effectiveWorkspace: WorkspaceAudience = workspace ?? audience;
  const isMember = effectiveWorkspace === "member";
  const [orders, setOrders] = React.useState<OrderRow[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const hasLoadedRef = React.useRef(false);
  const lastOrdersSignatureRef = React.useRef("");
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeFilter, setActiveFilter] = React.useState<OrderFilter>("All");
  const [selectedWilayaFilter, setSelectedWilayaFilter] = React.useState("ALL");
  const [selectedDateFilter, setSelectedDateFilter] = React.useState("ALL");
  const [selectedStrengthFilter, setSelectedStrengthFilter] = React.useState<OrderStrengthFilterValue>("ALL");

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
  const [selectedOrderForNameEdit, setSelectedOrderForNameEdit] = React.useState<OrderRow | null>(null);
  const [nameEditDialogOpen, setNameEditDialogOpen] = React.useState(false);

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

  const handleToggleSound = () => {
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
  };
  const [sorting, setSorting] = React.useState<SortingState>([{ id: "date", desc: true }]);
  const [pagination, setPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  });

  const fetchOrders = React.useCallback(async () => {
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }
    setLoadError(null);

    try {
      const [activeOrders, convertedPayload] = await Promise.all([
        isMember
          ? getWorkspaceOrdersRepository("member")
              .getOrders()
              .then((rows) =>
                rows
                  .map((item) => normalizeOrvaOrder(item.raw))
                  .filter((item): item is NonNullable<typeof item> => Boolean(item)),
              )
          : fetchOrvaOrders(),
        orvaRequestJson<{ orders?: unknown[] }>(workspaceConvertedOrdersUrl(effectiveWorkspace)).catch(() => ({
          orders: [],
        })),
      ]);
      const convertedOrders = Array.isArray(convertedPayload.orders)
        ? convertedPayload.orders
            .map((item) => normalizeOrvaOrder(item))
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
        : [];
      const seenIds = new Set(activeOrders.map((o) => o.id));
      const mergedSource = [...activeOrders, ...convertedOrders.filter((o) => !seenIds.has(o.id))].filter(
        (order) => !order.isSpam,
      );
      const sourceOrders = mergedSource;
      const nextSignature = sourceOrders
        .map(
          (o) =>
            `${o.id}:${o.status}:${o.carrierStatus ?? ""}:${o.redexTrackingCode ?? ""}:${o.customer ?? ""}:${o.grandTotalDzd ?? ""}:${o.strengthBars ?? ""}:${o.riskScore ?? ""}:${o.customerTrustStatus ?? ""}:${o.conversionArchived ? "1" : "0"}`,
        )
        .join("\n");
      if (hasLoadedRef.current && nextSignature === lastOrdersSignatureRef.current) {
        return;
      }
      lastOrdersSignatureRef.current = nextSignature;
      hasLoadedRef.current = true;
      setOrders(sourceOrders.map((order) => mapOrvaOrderToOrderRow(order)));
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "تعذر تحميل بيانات الطلبات.";
      setOrders([]);
      setRowSelection({});
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [effectiveWorkspace, isMember]);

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
    } catch {
      /* BroadcastChannel unsupported or closed in this browser context */
    }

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
        } catch {
          /* ignore channel close error */
        }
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
        if (autoOpenedOrderIdRef.current === cleanTarget) return;

        setSearchQuery(targetOrderId.trim());
        setActiveFilter("All");

        const match = orders.find(
          (o) =>
            (o.id && o.id.toLowerCase() === cleanTarget) ||
            (o.rawOrder?.order_id && String(o.rawOrder.order_id).toLowerCase() === cleanTarget) ||
            (o.rawOrder?.id && String(o.rawOrder.id).toLowerCase() === cleanTarget),
        );
        if (match) {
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

      if (order.conversionArchived) {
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

      // 5. 4-Bar Strength Filter
      if (!matchesOrderStrengthFilter(order, selectedStrengthFilter)) {
        return false;
      }

      return true;
    });
  }, [orders, searchQuery, activeFilter, selectedWilayaFilter, selectedDateFilter, selectedStrengthFilter]);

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

  const handleOpenRiskDialog = React.useCallback((row: OrderRow) => {
    setSelectedOrderForRisk(row);
    setRiskDialogOpen(true);
  }, []);

  const handleOpenNameEditDialog = React.useCallback((row: OrderRow) => {
    setSelectedOrderForNameEdit(row);
    setNameEditDialogOpen(true);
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

  const handleOpenWilayaWarning = React.useCallback((order: OrderRow) => {
    setSelectedOrderForWilayaAlert(order);
    setWilayaAlertDialogOpen(true);
  }, []);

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
        if (discountDzd > 0) metadata.orderDiscount = { amountDzd: discountDzd, originalTotalDzd, finalTotalDzd };
        else delete metadata.orderDiscount;
        return {
          ...order,
          total: formatDzd(finalTotalDzd),
          rawOrder: {
            ...raw,
            total: finalTotalDzd,
            total_payable: finalTotalDzd,
            grand_total: `${finalTotalDzd} د.ج`,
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
      const res = await orvaFetch(workspaceOrdersApi(effectiveWorkspace), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_all_active" }),
      });
      const json = await res.json();
      if (json.success) {
        toast.add({
          title: "تمت مزامنة التتبع",
          description: json.message || `تم فحص ${json.checkedCount || 0} شحنة وتحديث ${json.updatedCount || 0} طلب.`,
          type: "success",
        });
        await fetchOrders();
      } else {
        toast.add({
          title: "فشل مزامنة التتبع",
          description: json.error || "تعذر الاتصال بخادم التوصيل",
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
  }, [effectiveWorkspace, fetchOrders]);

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
      if (isMember && !MEMBER_ALLOWED_STATUSES.has(newStatus.toLowerCase())) {
        toast.add({
          title: "صلاحية غير متاحة",
          description: "حالة الطلبية غير مسموحة لفريق التأكيد.",
          type: "error",
        });
        return;
      }

      if (newStatus === "cancelled") {
        const confirmed = await confirmAction({
          title: "إلغاء الطلبية",
          description: `هل تريد إلغاء الطلبية ${orderId}؟`,
          confirmLabel: "إلغاء الطلبية",
        });
        if (!confirmed) return;
      }
      if (newStatus === "returned") {
        const confirmed = await confirmAction({
          title: "تسجيل مرتجع",
          description: `تأكيد تسجيل الطلبية ${orderId} كمرتجعة أو مرفوضة؟`,
          confirmLabel: "تسجيل مرتجع",
        });
        if (!confirmed) return;
      }

      pendingStatusIds.current.add(orderId);
      setPendingStatusById((previous) => ({ ...previous, [orderId]: true }));
      try {
        const repo = getWorkspaceOrdersRepository(effectiveWorkspace);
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
    [effectiveWorkspace, isMember, orders],
  );

  // Bulk Status Update Handler
  const handleBulkStatusChange = async (newStatus: string) => {
    if (isBulkUpdating) return;
    if (isMember && !MEMBER_ALLOWED_STATUSES.has(newStatus.toLowerCase())) {
      toast.add({
        title: "صلاحية غير متاحة",
        description: "حالة الطلبية غير مسموحة لفريق التأكيد.",
        type: "error",
      });
      return;
    }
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

    if (newStatus === "cancelled") {
      const confirmed = await confirmAction({
        title: "إلغاء الطلبيات",
        description: `تأكيد إلغاء ${selectedOrders.length} طلبية؟`,
        confirmLabel: "إلغاء الطلبيات",
      });
      if (!confirmed) return;
    }
    if (newStatus === "returned") {
      const confirmed = await confirmAction({
        title: "تسجيل مرتجع",
        description: `تأكيد تسجيل ${selectedOrders.length} طلبية كمرتجعة أو مرفوضة؟`,
        confirmLabel: "تسجيل مرتجع",
      });
      if (!confirmed) return;
    }

    const selectedIds = selectedOrders.map((order) => order.id);
    setIsBulkUpdating(true);
    try {
      const repo = getWorkspaceOrdersRepository(effectiveWorkspace);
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

  // Bulk Courier Dispatch ("الشحن المجمع")
  const handleBulkPushToCourier = async () => {
    if (isBulkUpdating) return;
    const selectedOrders = orders.filter((order) => rowSelection[order.id]);
    const eligible = selectedOrders.filter(
      (o) =>
        !o.in_redex &&
        !o.redex_tracking_code &&
        o.status !== "cancelled" &&
        o.status !== "deleted" &&
        o.status !== "delivered" &&
        o.status !== "returned",
    );
    if (eligible.length === 0) {
      toast.add({
        title: "لا توجد طلبيات قابلة للشحن",
        description: "جميع الطلبيات المحددة مُرسلة بالفعل لشركة التوصيل أو في حالة نهائية.",
        type: "error",
      });
      return;
    }

    setIsBulkUpdating(true);
    try {
      const couriersRes = await orvaFetch(isMember ? workspaceOrdersApi("member") : "/api/couriers");
      const couriersData = (await couriersRes.json()) as {
        success?: boolean;
        couriers?: Array<{
          id: string;
          name: string;
          nameAr?: string;
          baseUrl?: string;
          isActive?: boolean;
          isDefault?: boolean;
          isExternalExcelOnly?: boolean;
          hasApiToken?: boolean;
          hasApiKey?: boolean;
          hasApiSecret?: boolean;
        }>;
      };
      const ready = (couriersData.couriers ?? []).filter((c) =>
        isMember
          ? Boolean(c.isActive)
          : c.isActive && !c.isExternalExcelOnly && (c.hasApiToken || c.hasApiKey || c.hasApiSecret),
      );
      const activeCourier = ready.find((c) => c.isDefault) ?? ready[0];
      if (!activeCourier) {
        toast.add({
          title: "لا توجد شركة توصيل مفعّلة",
          description: "يرجى ربط وتفعيل شركة توصيل أولاً من صفحة إعدادات التوصيل.",
          type: "error",
        });
        return;
      }

      const confirmed = await confirmAction({
        title: "الشحن المجمّع للتوصيل",
        description: `إرسال ${eligible.length} طلبية دفعة واحدة عبر ${activeCourier.nameAr ?? activeCourier.name}؟`,
        confirmLabel: `إرسال ${eligible.length} طلبية`,
      });
      if (!confirmed) return;

      const pushRepo = getWorkspaceOrdersRepository(effectiveWorkspace);
      let pushedCount = 0;
      let failedCount = 0;

      for (const order of eligible) {
        try {
          const wilayaMatch = (order.wilaya || "").match(/\b(\d{1,2})\b/);
          const wilayaCode = wilayaMatch ? Number.parseInt(wilayaMatch[1], 10) : undefined;
          const parsedTotal =
            typeof order.total === "string" ? Number.parseInt(order.total.replace(/[^\d]/g, ""), 10) : undefined;
          const deliveryType =
            order.deliveryType.includes("مكتب") || order.deliveryType.includes("STOP") ? "desk" : "home";

          await pushRepo.pushOrder({
            orderId: order.id,
            sendToStation: false,
            courierId: activeCourier.id,
            courierName: activeCourier.nameAr ?? activeCourier.name,
            deliveryType,
            freeShipping: false,
            notes: "",
            codAmountDzd: Number.isFinite(parsedTotal) ? parsedTotal : (order.priceNum ?? undefined),
            fullName: order.customer,
            phone: order.phone,
            wilaya: order.wilaya,
            wilayaCode,
            commune: order.commune,
            address: order.commune || order.wilaya || "Centre Ville",
            productName: order.items,
            price: typeof order.priceNum === "number" ? order.priceNum : undefined,
          });
          pushedCount += 1;
        } catch {
          failedCount += 1;
        }
      }

      await fetchOrders();
      if (pushedCount > 0) {
        setRowSelection({});
        toast.add({
          title: "اكتمل الشحن المجمّع",
          description: `تم إرسال ${pushedCount} طلبية بنجاح${failedCount > 0 ? ` وتعذّر ${failedCount}` : ""}.`,
          type: failedCount > 0 ? "info" : "success",
        });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("orva:orders-updated"));
        }
      } else {
        toast.add({
          title: "فشل الشحن المجمّع",
          description: `تعذّر إرسال الطلبيات المحددة (${failedCount}).`,
          type: "error",
        });
      }
    } catch (err) {
      toast.add({
        title: "تعذر تنفيذ الشحن المجمّع",
        description: err instanceof Error ? err.message : "خطأ غير متوقع.",
        type: "error",
      });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  // Permanent deletion (single row or bulk selection across every page)
  const deleteOrders = React.useCallback(
    async (ids: string[]) => {
      if (isMember || ids.length === 0 || isDeleting) return;
      const sentToCourier = orders.filter((o) => ids.includes(o.id) && (o.in_redex || o.redex_tracking_code)).length;
      const warning =
        `حذف ${ids.length} طلبية نهائياً؟ لا يمكن التراجع عن هذا الإجراء.` +
        (sentToCourier > 0 ? `\n\n${sentToCourier} منها مُرسلة لشركة التوصيل وسيتم إلغاؤها عندهم أيضاً.` : "");
      const confirmed = await confirmAction({
        title: "حذف نهائي",
        description: warning,
        confirmLabel: "حذف",
      });
      if (!confirmed) return;

      setIsDeleting(true);
      try {
        const repo = getWorkspaceOrdersRepository(effectiveWorkspace) as ReturnType<
          typeof getWorkspaceOrdersRepository
        > & {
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
    [effectiveWorkspace, isMember, orders, isDeleting],
  );

  const handleDeleteOrder = React.useCallback((row: OrderRow) => void deleteOrders([row.id]), [deleteOrders]);

  const handleCopyOrderId = React.useCallback(async (orderId: string) => {
    try {
      await navigator.clipboard.writeText(orderId);
      toast.add({ title: "تم نسخ رقم الطلبية", description: orderId, type: "success" });
    } catch {
      toast.add({
        title: "تعذر النسخ",
        description: "اسمح للمتصفح بالوصول إلى الحافظة ثم أعد المحاولة.",
        type: "error",
      });
    }
  }, []);

  const columns = React.useMemo(
    () =>
      createRecentOrdersColumns(
        handleOpenDetails,
        handleOpenSwitchDialog,
        handleUpdateStatus,
        pendingStatusById,
        handleCopyOrderId,
        handleOpenPushDialog,
        isMember ? undefined : handleOpenRiskDialog,
        isMember ? undefined : handleDeleteOrder,
        handleOpenNameEditDialog,
        isMember ? undefined : handleOpenWilayaWarning,
        effectiveWorkspace,
      ),
    [
      effectiveWorkspace,
      isMember,
      handleOpenDetails,
      handleOpenSwitchDialog,
      handleUpdateStatus,
      pendingStatusById,
      handleCopyOrderId,
      handleOpenPushDialog,
      handleOpenRiskDialog,
      handleDeleteOrder,
      handleOpenNameEditDialog,
      handleOpenWilayaWarning,
    ],
  );

  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: filteredOrders,
    autoResetPageIndex: false,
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

  // Only clamp pageIndex if filtered data shrinks below the active page; never snap back to page 1 on polling/SSE updates.
  React.useEffect(() => {
    if (!hasLoadedRef.current) return;
    const maxPageIndex = Math.max(0, Math.ceil(filteredOrders.length / pagination.pageSize) - 1);
    if (pagination.pageIndex > maxPageIndex) {
      setPagination((prev) => (prev.pageIndex > maxPageIndex ? { ...prev, pageIndex: maxPageIndex } : prev));
    }
  }, [filteredOrders.length, pagination.pageIndex, pagination.pageSize]);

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
    selectedDateFilter !== "ALL" ||
    selectedStrengthFilter !== "ALL";

  const handleResetFilters = () => {
    setSearchQuery("");
    setActiveFilter("All");
    setSelectedWilayaFilter("ALL");
    setSelectedDateFilter("ALL");
    setSelectedStrengthFilter("ALL");
    table.setPageIndex(0);
  };

  return (
    <WorkspaceAudienceProvider audience={effectiveWorkspace}>
      <Card id="orders" className="xl:col-span-12 shadow-xs border-border/80">
      <CardHeader className="pb-3" dir="rtl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="text-xl font-bold flex items-center gap-2">
              <Package className="size-5 text-primary" />
              <span>إدارة الطلبيات (Orders Management)</span>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground mt-0.5">
              عرض تفاصيل الطلبيات، ومتابعة الحالات التشغيلية، والتحكم بالحالات الجماعية والتصدير إلى Excel (CSV).
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* New Order Sound Notification Toggle */}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleToggleSound}
              className="gap-1.5 text-xs h-8 font-medium"
              title={
                soundMuted
                  ? "تفعيل التنبيه الصوتي عند وصول طلبية جديدة"
                  : "التنبيه الصوتي للطلبيات الجديدة مفعّل (انقر للكتم)"
              }
            >
              {soundMuted ? (
                <VolumeX className="size-3.5 text-muted-foreground" />
              ) : (
                <Volume2 className="size-3.5 text-emerald-500" />
              )}
              <span>{soundMuted ? "الصوت مكتوم" : "تنبيه صوتي للطلبيات"}</span>
            </Button>

            {/* Sync with Redex Button */}
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncRedexTracking}
              disabled={isSyncingRedex || isLoading}
              className="gap-1.5 text-xs h-8 font-medium text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-950/40"
              title="مزامنة وتحديث حالات التتبع لكل الشحنات النشطة مباشرة من منصة Redex"
            >
              <Truck className={`size-3.5 ${isSyncingRedex ? "animate-spin" : ""}`} />
              <span>مزامنة التتبع مع Redex</span>
            </Button>

            {/* Export to Excel CSV Button */}
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportOrdersToCsv(filteredOrders, "orva-orders")}
              className="gap-1.5 text-xs h-8 font-medium text-foreground hover:bg-muted"
              title="تصدير الطلبيات المعروضة إلى ملف Excel CSV متوافق مع اللغة العربية"
            >
              <FileSpreadsheet className="size-3.5 text-green-600 dark:text-green-400" />
              <span>تصدير إلى Excel (CSV)</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={fetchOrders}
              disabled={isLoading}
              className="gap-1.5 text-xs h-8"
              title="تحديث البيانات"
            >
              <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span>تحديث البيانات</span>
            </Button>
          </div>
        </div>

        {loadError && (
          <Alert variant="destructive">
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
                aria-pressed={isActive}
                onClick={() => {
                  setActiveFilter(filter);
                  table.setPageIndex(0);
                }}
                className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-[background-color,border-color,color] duration-150 ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <span>
                  {filter === "All"
                    ? "الكل"
                    : filter === "Pending"
                      ? "قيد الانتظار"
                      : filter === "Confirmed"
                        ? "مؤكدة"
                        : filter === "Pushed to Redex"
                          ? "في التوصيل"
                          : filter === "Shipped"
                            ? "مشحونة"
                            : filter === "Delivered"
                              ? "مسلّمة"
                              : filter === "Returned"
                                ? "مرتجعة / رفض"
                                : filter === "Cancelled"
                                  ? "ملغاة"
                                  : filter === "Risk"
                                    ? "المخاطر"
                                    : filter === "Switched Only"
                                      ? "المحوّلة فقط"
                                      : filter}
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
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2 pt-3">
          {/* 1. Text Search Input */}
          <div className="relative">
            <Search className="absolute start-2.5 top-3.5 sm:top-2.5 size-3.5 text-muted-foreground" />
            <Input
              type="text"
              placeholder="بحث بالرقم، الاسم، أو الهاتف..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                table.setPageIndex(0);
              }}
              className="ps-8 min-h-11 sm:min-h-0 sm:h-9 text-base sm:text-xs bg-background"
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
              <SelectTrigger className="min-h-11 sm:min-h-0 sm:h-9 w-full text-xs bg-background">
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
              <SelectTrigger className="min-h-11 sm:min-h-0 sm:h-9 w-full text-xs bg-background">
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

          {/* 4. 4-Bar Strength Filter Dropdown */}
          <div>
            <Select
              value={selectedStrengthFilter}
              onValueChange={(val) => {
                if (!val) return;
                setSelectedStrengthFilter(val as OrderStrengthFilterValue);
                table.setPageIndex(0);
              }}
            >
              <SelectTrigger className="min-h-11 sm:min-h-0 sm:h-9 w-full text-xs bg-background">
                <div className="flex items-center gap-1.5 truncate">
                  <Filter className="size-3 text-muted-foreground shrink-0" />
                  <SelectValue placeholder="قوة الطلبية (4 Bars)" />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">
                  كل مستويات القوة (1–4)
                </SelectItem>
                <SelectItem value="4" className="text-xs font-semibold">
                  4/4 — ممتازة / زبون موثوق
                </SelectItem>
                <SelectItem value="3" className="text-xs">
                  3/4 — جيدة (طلبية جديدة)
                </SelectItem>
                <SelectItem value="2" className="text-xs">
                  2/4 — حذرة (تحتاج تأكيد)
                </SelectItem>
                <SelectItem value="1" className="text-xs font-semibold text-rose-600">
                  1/4 — ضعيفة / خطر مرتفع
                </SelectItem>
                <SelectItem value="WEAK" className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  الضعيفة والحذرة (1–2/4)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 5. Reset Filters Button */}
          <div>
            {isFiltersActive ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="min-h-11 sm:min-h-0 sm:h-9 text-xs text-muted-foreground hover:text-foreground gap-1.5 w-full justify-center border border-dashed"
              >
                <X className="size-3.5 text-destructive" />
                <span>إعادة ضبط الفلاتر</span>
              </Button>
            ) : (
              <div className="min-h-11 sm:min-h-0 sm:h-9 flex items-center justify-center text-[11px] text-muted-foreground font-mono">
                {filteredOrders.length} طلبية مطابقة
              </div>
            )}
          </div>
        </div>

        {/* Bulk Actions Floating/Sticky Bar */}
        {selectedCount > 0 && (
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
                <SelectTrigger className="min-h-11 sm:min-h-0 sm:h-9 text-xs bg-background font-semibold w-44">
                  <SelectValue placeholder="تغيير الحالة المجمّعة..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed" className="text-xs">
                    تأكيد الطلبات
                  </SelectItem>
                  {!isMember && (
                    <SelectItem value="delivered" className="text-xs">
                      مستلمة
                    </SelectItem>
                  )}
                  {!isMember && (
                    <SelectItem value="returned" className="text-xs">
                      مرتجعة
                    </SelectItem>
                  )}
                  <SelectItem value="cancelled" className="text-xs">
                    إلغاء الطلبات
                  </SelectItem>
                  <SelectItem value="pending" className="text-xs">
                    إعادة انتظار
                  </SelectItem>
                </SelectContent>
              </Select>

              <Button
                size="xs"
                variant="default"
                disabled={isBulkUpdating}
                onClick={() => void handleBulkPushToCourier()}
                className="min-h-11 sm:min-h-0 sm:h-9 text-xs gap-1 bg-emerald-700 text-white hover:bg-emerald-800"
              >
                <Truck className="size-3" />
                <span>شحن مجمّع ({selectedCount})</span>
              </Button>

              <Button
                size="xs"
                variant="outline"
                disabled={isBulkUpdating}
                onClick={() => {
                  const selectedRows = orders.filter((o) => rowSelection[o.id]);
                  exportOrdersToCsv(selectedRows, "orva-selected-orders");
                }}
                className="min-h-11 sm:min-h-0 sm:h-9 text-xs gap-1 bg-background"
              >
                <Download className="size-3 text-emerald-700 dark:text-emerald-400" />
                <span>تصدير المحدد (CSV)</span>
              </Button>

              {!isMember && (
                <Button
                  size="xs"
                  variant="destructive"
                  disabled={isBulkUpdating || isDeleting}
                  onClick={() => void deleteOrders(selectedIds)}
                  className="min-h-11 sm:min-h-0 sm:h-9 text-xs gap-1"
                >
                  {isDeleting ? <RefreshCw className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                  <span>حذف المحدد ({selectedCount})</span>
                </Button>
              )}

              <Button
                size="xs"
                variant="ghost"
                disabled={isBulkUpdating || isDeleting}
                onClick={() => setRowSelection({})}
                className="min-h-11 sm:min-h-0 sm:h-9 text-xs text-muted-foreground hover:text-foreground"
              >
                إلغاء التحديد
              </Button>
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent className="px-0 pb-0" dir="rtl">
        <div className="space-y-3 p-3 md:hidden" dir="rtl">
          {table.getRowModel().rows.length ? (
            table.getRowModel().rows.map((row) => {
              const order = row.original;
              const statusLower = (order.status || "").toLowerCase();
              const transitions = getAvailableTransitions(order).filter((status) =>
                isMember ? MEMBER_ALLOWED_STATUSES.has(status) : true,
              );
              const isMemberUnconfirmed =
                isMember &&
                !order.in_redex &&
                !order.redex_tracking_code &&
                (statusLower === "new" || statusLower === "pending" || statusLower === "no_answer") &&
                transitions.includes("confirmed");
              return (
                <article
                  key={order.id}
                  className={`rounded-xl border p-3 ${row.getIsSelected() ? "border-primary bg-primary/5" : "bg-card"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <input
                        type="checkbox"
                        aria-label={`تحديد الطلبية ${order.id}`}
                        checked={row.getIsSelected()}
                        onChange={row.getToggleSelectedHandler()}
                        className="mt-1 size-5 shrink-0 accent-primary"
                      />
                      <div className="min-w-0">
                        <p dir="ltr" className="inline-block truncate font-mono text-xs font-bold">
                          {order.id}
                        </p>
                        <p className="mt-1 truncate font-semibold">{order.customer || "—"}</p>
                        {order.phone ? (
                          <a
                            dir="ltr"
                            className="inline-block text-xs font-mono font-medium text-primary hover:underline"
                            href={`tel:${order.phone}`}
                          >
                            <span className="inline-flex items-center gap-1">
                              <Phone className="size-3" />
                              {order.phone}
                            </span>
                          </a>
                        ) : null}
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className="max-w-[44%] shrink-0 whitespace-normal text-center text-[10px] leading-tight"
                    >
                      {STATUS_LABELS_AR[order.status] || order.status}
                    </Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="min-w-0 rounded-lg bg-muted/50 p-2">
                      <span className="block text-muted-foreground">المنتج</span>
                      <span className="block truncate font-medium">{order.items || "—"}</span>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="block text-muted-foreground">المبلغ</span>
                      <span className="font-bold">{order.total || "—"}</span>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="block text-muted-foreground">الوجهة</span>
                      <div className="flex items-center gap-1.5">
                        <span className="block truncate">
                          {order.wilaya}
                          {order.commune ? ` — ${order.commune}` : ""}
                        </span>
                        {order.wilayaWarning &&
                          (isMember ? (
                            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-amber-500/60 bg-amber-500/15 text-[11px] font-black text-amber-800 dark:text-amber-300">
                              !
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenWilayaWarning(order)}
                              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-amber-500/60 bg-amber-500/15 text-[11px] font-black text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
                              aria-label={`تنبيه نسبة التسليم في الولاية للطلبية ${order.id}`}
                            >
                              !
                            </button>
                          ))}
                      </div>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="block text-muted-foreground">تاريخ التسجيل</span>
                      <span>
                        {order.date
                          ? new Date(order.date).toLocaleString("ar-DZ", { dateStyle: "medium", timeStyle: "short" })
                          : "غير مسجل"}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:h-9 min-w-[120px] flex-1 gap-1.5"
                      onClick={() => handleOpenDetails(order)}
                    >
                      <Package className="size-3.5" />
                      التفاصيل
                    </Button>
                    {isMemberUnconfirmed ? (
                      <Button
                        size="sm"
                        disabled={Boolean(pendingStatusById[order.id])}
                        className="min-h-11 sm:h-9 min-w-[120px] flex-1 gap-1.5 bg-emerald-700 text-white hover:bg-emerald-800"
                        onClick={() => void handleUpdateStatus(order.id, "confirmed")}
                      >
                        <CheckCircle2 className="size-3.5" />
                        تأكيد
                      </Button>
                    ) : !order.in_redex && !order.redex_tracking_code ? (
                      <Button
                        size="sm"
                        className="min-h-11 sm:h-9 min-w-[120px] flex-1 gap-1.5 bg-emerald-700 text-white hover:bg-emerald-800"
                        onClick={() => handleOpenPushDialog(order)}
                      >
                        <Truck className="size-3.5" />
                        إرسال للشحن
                      </Button>
                    ) : null}
                  </div>
                  {transitions.length > 0 && (
                    <div className="mt-2">
                      <Select
                        onValueChange={(value) => {
                          if (typeof value === "string" && value) void handleUpdateStatus(order.id, value);
                        }}
                      >
                        <SelectTrigger className="min-h-11 sm:min-h-0 sm:h-9 w-full text-xs">
                          <SelectValue placeholder="تحديث حالة الطلبية" />
                        </SelectTrigger>
                        <SelectContent>
                          {transitions.map((status) => (
                            <SelectItem key={status} value={status}>
                              {STATUS_LABELS_AR[status] || status}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </article>
              );
            })
          ) : isLoading ? (
            <div data-testid="orva-skeleton" aria-busy="true" className="space-y-3 py-2">
              {["mob-sk-1", "mob-sk-2", "mob-sk-3"].map((k) => (
                <div key={k} className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-4 w-28 rounded" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-3.5 w-44 rounded" />
                  <Skeleton className="h-8 w-full rounded-md" />
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">لا توجد طلبات مطابقة للفلاتر.</p>
          )}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <Table>
            <TableHeader className="bg-muted/40 text-xs">
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead
                      key={header.id}
                      className="text-start font-bold text-xs py-2.5 px-3 text-foreground"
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
                      <TableCell key={cell.id} className="py-2.5 px-3">
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : isLoading ? (
                ["ord-sk-1", "ord-sk-2", "ord-sk-3", "ord-sk-4", "ord-sk-5"].map((rowKey) => (
                  <TableRow key={rowKey} data-testid="orva-skeleton">
                    <TableCell colSpan={columns.length} className="py-3 px-3">
                      <div className="flex items-center justify-between gap-4">
                        <Skeleton className="h-4 w-24 rounded" />
                        <Skeleton className="h-4 w-32 rounded" />
                        <Skeleton className="h-4 w-24 rounded" />
                        <Skeleton className="h-5 w-20 rounded-full" />
                        <Skeleton className="h-4 w-16 rounded" />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={columns.length} className="h-32 text-center text-muted-foreground text-xs">
                    <div className="flex flex-col items-center justify-center gap-1.5">
                      <Package className="size-6 text-muted-foreground/60" />
                      <span className="font-medium">
                        {loadError
                          ? "لم نعرض بيانات تجريبية. أعد المحاولة بعد استعادة الاتصال بمصدر الطلبات."
                          : "لم يتم العثور على أي طلبيات تطابق الفلتر أو البحث."}
                      </span>
                    </div>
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
              type="button"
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
              type="button"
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
        onOpenSwitchDialog={(order) => {
          setSelectedOrderForSwitch(order);
          setSwitchDialogOpen(true);
        }}
        onOpenPushDialog={(order) => {
          setSelectedOrderForPush(order);
          setPushDialogOpen(true);
        }}
        onUpdateStatus={handleUpdateStatus}
        onDiscountUpdated={handleDiscountUpdated}
        onCustomerNameUpdated={handleCustomerNameUpdated}
        onOrderItemsUpdated={handleOrderItemsUpdated}
      />

      <CustomerNameEditDialog
        order={selectedOrderForNameEdit}
        open={nameEditDialogOpen}
        onOpenChange={setNameEditDialogOpen}
        onCustomerNameUpdated={handleCustomerNameUpdated}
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

      {!isMember && (
        <>
          <RiskOverrideDialog
            order={selectedOrderForRisk}
            open={riskDialogOpen}
            onOpenChange={setRiskDialogOpen}
            onUpdated={handleRiskUpdated}
          />

          <WilayaRiskAlertDialog
            order={selectedOrderForWilayaAlert}
            open={wilayaAlertDialogOpen}
            onOpenChange={setWilayaAlertDialogOpen}
            onMovedToSpams={handleMovedToSpams}
          />
        </>
      )}
    </Card>
    </WorkspaceAudienceProvider>
  );
}
