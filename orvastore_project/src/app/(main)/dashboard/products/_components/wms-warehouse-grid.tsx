"use client";

import { useMemo, useState } from "react";

import Image from "next/image";

import { type ColumnDef, createColumnHelper, useTable } from "@tanstack/react-table";
import {
  AlertTriangle,
  Archive,
  ArrowUpDown,
  Barcode,
  ClipboardCheck,
  DollarSign,
  Edit,
  Layers,
  Lock,
  Printer,
  Settings2,
  Snowflake,
  Trash2,
  Truck,
} from "lucide-react";

import { Badge as ReuiBadge } from "@/components/reui/badge";
import { DataGrid, DataGridContainer, type DataGridFeatures, dataGridFeatures } from "@/components/reui/data-grid";
import { DataGridColumnHeader } from "@/components/reui/data-grid-column-header";
import { DataGridColumnVisibility } from "@/components/reui/data-grid-column-visibility";
import type { DataGridI18nOverrides } from "@/components/reui/data-grid-i18n";
import { DataGridPagination } from "@/components/reui/data-grid-pagination";
import { DataGridTable } from "@/components/reui/data-grid-table";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Button } from "@/components/ui/button";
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
import { buildThermalSkuStickersHtml } from "@/lib/inventory/print-templates";
import type { WmsActionPayload } from "@/lib/inventory/server";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import type { InventorySummaryItem, Product } from "@/lib/repository/product-types";

const columnHelper = createColumnHelper<DataGridFeatures, InventorySummaryItem>();

const AR_GRID_I18N: DataGridI18nOverrides = {
  labels: {
    sortAscending: "ترتيب تصاعدي",
    sortDescending: "ترتيب تنازلي",
    pinColumnStart: "تثبيت في البداية",
    pinColumnEnd: "تثبيت في النهاية",
    moveColumnStart: "تحريك للبداية",
    moveColumnEnd: "تحريك للنهاية",
    columnsMenu: "الأعمدة",
    unpinColumn: (title) => `إلغاء تثبيت ${title}`,
    toggleColumns: "إظهار / إخفاء الأعمدة",
    loading: "جارٍ تحميل بيانات المستودع...",
    empty: "لا توجد منتجات مطابقة في المستودع.",
    allRowsLoaded: "تم تحميل جميع الصفوف",
    rowsPerPage: "صفوف بالصفحة",
    paginationInfo: ({ from, to, count }) => `عرض ${from} - ${to} من أصل ${count}`,
    previousPage: "الصفحة السابقة",
    nextPage: "الصفحة التالية",
    goToPage: (page) => `الانتقال للصفحة ${page}`,
    filterSelectedCount: (count) => `${count} محدد`,
    filterNoResults: "لا توجد نتائج",
    filterClear: "مسح الفلتر",
  },
};

function openPrintStickers(item: InventorySummaryItem): void {
  const html = buildThermalSkuStickersHtml([
    {
      productId: item.productId,
      sku: item.sku,
      barcodeValue: item.barcodeValue,
      productTitle: item.productTitle,
      sellingPriceDzd: item.sellingPriceDzd,
      copies: 4,
      stickerSize: "50x30",
    },
  ]);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    URL.revokeObjectURL(url);
    return;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function fmtDzd(value: number): string {
  return `${new Intl.NumberFormat("fr-DZ").format(Math.round(value))} د.ج`;
}

export function WmsWarehouseGrid({
  items,
  products,
  isLoading,
  isBusy,
  onRunAction,
  onEditProduct,
  onOpenPriceDialog,
  onOpenStockDialog,
  onArchiveProduct,
  onDeleteProduct,
}: {
  items: InventorySummaryItem[];
  products: Product[];
  isLoading: boolean;
  isBusy: boolean;
  onRunAction: (payload: WmsActionPayload) => Promise<void>;
  onEditProduct: (product: Product) => void;
  onOpenPriceDialog: (product: Product) => void;
  onOpenStockDialog: (product: Product) => void;
  onArchiveProduct: (productId: string) => void;
  onDeleteProduct: (productId: string) => void;
}) {
  const [scanQuery, setScanQuery] = useState("");
  const [riskFilter, setRiskFilter] = useState<"all" | "critical" | "reorder_now" | "bundles">("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Modal: Freeze / Unfreeze Stock
  const [freezeTarget, setFreezeTarget] = useState<{ item: InventorySummaryItem; mode: "freeze" | "unfreeze" } | null>(
    null,
  );
  const [freezeQty, setFreezeQty] = useState<number>(1);
  const [freezeReason, setFreezeReason] = useState<string>("فحص الجودة / عزل مؤقت");

  // Modal: Cycle Count
  const [cycleTarget, setCycleTarget] = useState<InventorySummaryItem | null>(null);
  const [cycleCountedQty, setCycleCountedQty] = useState<number>(0);
  const [cycleReason, setCycleReason] = useState<string>("مطابقة الجرد الدوري");

  // Modal: Reorder Policy & Barcode
  const [policyTarget, setPolicyTarget] = useState<InventorySummaryItem | null>(null);
  const [policyThreshold, setPolicyThreshold] = useState<number>(5);
  const [policyLeadTime, setPolicyLeadTime] = useState<number>(7);
  const [policySafetyDays, setPolicySafetyDays] = useState<number>(3);
  const [policyBarcode, setPolicyBarcode] = useState<string>("");

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const filteredData = useMemo(() => {
    const q = scanQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (riskFilter === "critical" && item.riskStatus !== "critical" && item.riskStatus !== "out") return false;
      if (riskFilter === "reorder_now" && item.riskStatus === "healthy") return false;
      if (riskFilter === "bundles" && !item.isBundle) return false;
      if (!q) return true;
      return (
        item.productTitle.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.barcodeValue.toLowerCase().includes(q)
      );
    });
  }, [items, scanQuery, riskFilter, statusFilter]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const columns = useMemo<ColumnDef<DataGridFeatures, InventorySummaryItem, any>[]>(
    () => [
      columnHelper.accessor("productTitle", {
        id: "product",
        header: ({ column }) => <DataGridColumnHeader column={column} title="المنتج / الباركود" />,
        size: 260,
        cell: ({ row }) => {
          const item = row.original;
          const img = item.imageUrl || "/placeholder.svg";
          return (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative size-10 shrink-0 overflow-hidden rounded-lg border bg-muted">
                <Image
                  src={img}
                  alt={item.productTitle}
                  fill
                  className="object-cover"
                  unoptimized={shouldUseUnoptimizedImage(img)}
                />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-bold text-xs text-foreground">{item.productTitle}</span>
                  {item.isBundle ? (
                    <ReuiBadge variant="info-light" size="xs" className="shrink-0">
                      باقة
                    </ReuiBadge>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground" dir="ltr">
                  <span>{item.sku}</span>
                  {item.barcodeValue && item.barcodeValue !== item.sku ? <span>• {item.barcodeValue}</span> : null}
                </div>
                {item.isBundle && item.bundleLimitingSku ? (
                  <div className="text-[10px] text-amber-600 dark:text-amber-400">
                    أقل مكون مقيد: <span dir="ltr">{item.bundleLimitingSku}</span>
                  </div>
                ) : null}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("sellingPriceDzd", {
        id: "pricing",
        header: ({ column }) => <DataGridColumnHeader column={column} title="السعر والتكلفة" />,
        size: 145,
        cell: ({ row }) => {
          const item = row.original;
          const margin = Math.max(0, item.sellingPriceDzd - item.purchaseCostDzd);
          return (
            <div className="space-y-0.5 text-xs tabular-nums">
              <div className="font-bold text-foreground">{fmtDzd(item.sellingPriceDzd)}</div>
              <div className="text-[11px] text-muted-foreground">تكلفة: {fmtDzd(item.purchaseCostDzd)}</div>
              <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                +{fmtDzd(margin)} هامش
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("availableQuantity", {
        id: "buckets",
        header: ({ column }) => <DataGridColumnHeader column={column} title="أرصدة المستودع" />,
        size: 210,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
              <ReuiBadge
                variant={
                  item.availableQuantity <= 0
                    ? "destructive-light"
                    : item.availableQuantity <= item.lowStockThreshold
                      ? "warning-light"
                      : "success-light"
                }
                size="sm"
              >
                متاح: {item.availableQuantity}
              </ReuiBadge>
              {item.reservedQuantity > 0 ? (
                <ReuiBadge variant="info-light" size="xs" className="gap-1">
                  <Lock className="size-2.5" />
                  محجوز: {item.reservedQuantity}
                </ReuiBadge>
              ) : null}
              {item.frozenQuantity > 0 ? (
                <ReuiBadge variant="warning-light" size="xs" className="gap-1">
                  <Snowflake className="size-2.5" />
                  مجمد: {item.frozenQuantity}
                </ReuiBadge>
              ) : null}
              {item.asnIncomingQuantity > 0 ? (
                <ReuiBadge variant="outline" size="xs" className="gap-1">
                  <Truck className="size-2.5" />
                  ASN: +{item.asnIncomingQuantity}
                </ReuiBadge>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("daysOfCover", {
        id: "daysOfCover",
        header: ({ column }) => <DataGridColumnHeader column={column} title="التغطية وإعادة الطلب" />,
        size: 165,
        cell: ({ row }) => {
          const item = row.original;
          const label =
            item.availableQuantity <= 0
              ? "نفد تماماً"
              : item.daysOfCover >= 999
                ? "مخزون مستقر"
                : `${item.daysOfCover} يوم تغطية`;
          const variant =
            item.riskStatus === "out" || item.riskStatus === "critical"
              ? "destructive-light"
              : item.riskStatus === "reorder_now"
                ? "warning-light"
                : "success-light";
          return (
            <div className="space-y-1 text-xs tabular-nums">
              <ReuiBadge variant={variant} size="sm">
                {label}
              </ReuiBadge>
              <div className="text-[11px] text-muted-foreground">
                طلب 30 يوم: <b>{item.recentOrders30d}</b>
                {item.recommendedReorderQty > 0 ? ` • اطلب +${item.recommendedReorderQty}` : ""}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("inventoryCapitalDzd", {
        id: "valuation",
        header: ({ column }) => <DataGridColumnHeader column={column} title="رأس المال المحجوز" />,
        size: 135,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="space-y-0.5 text-xs tabular-nums">
              <div className="font-bold text-foreground">{fmtDzd(item.inventoryCapitalDzd)}</div>
              <div className="text-[11px] text-muted-foreground">فعلي: {item.onHandQuantity} قطعة</div>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="text-xs font-semibold">إجراءات المستودع</span>,
        size: 240,
        cell: ({ row }) => {
          const item = row.original;
          const prod = productById.get(item.productId);
          return (
            <div className="flex flex-wrap items-center gap-1">
              {prod ? (
                <>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    title="تعديل المنتج"
                    onClick={() => onEditProduct(prod)}
                  >
                    <Edit className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    title="تعديل السعر"
                    onClick={() => onOpenPriceDialog(prod)}
                  >
                    <DollarSign className="size-3.5 text-emerald-600" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    title="إضافة / خصم رصيد يدوي"
                    onClick={() => onOpenStockDialog(prod)}
                  >
                    <ArrowUpDown className="size-3.5 text-blue-600" />
                  </Button>
                </>
              ) : null}
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                title="جرد فعلي (Cycle Count)"
                onClick={() => {
                  setCycleTarget(item);
                  setCycleCountedQty(item.availableQuantity);
                }}
              >
                <ClipboardCheck className="size-3.5 text-amber-600" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                title={item.frozenQuantity > 0 ? "تجميد أو فك تجميد مخزون" : "تجميد مخزون للفحص"}
                onClick={() => {
                  setFreezeTarget({ item, mode: item.frozenQuantity > 0 ? "unfreeze" : "freeze" });
                  setFreezeQty(1);
                }}
              >
                <Snowflake className="size-3.5 text-sky-600" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                title="حد الأمان ومدة التوريد والباركود"
                onClick={() => {
                  setPolicyTarget(item);
                  setPolicyThreshold(item.lowStockThreshold);
                  setPolicyLeadTime(item.leadTimeDays);
                  setPolicySafetyDays(item.safetyStockDays);
                  setPolicyBarcode(item.barcodeValue);
                }}
              >
                <Settings2 className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                title="طباعة 4 ملصقات SKU باركود"
                onClick={() => openPrintStickers(item)}
              >
                <Printer className="size-3.5" />
              </Button>
              {prod && prod.status !== "archived" ? (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  title="أرشفة"
                  onClick={() => onArchiveProduct(prod.id)}
                >
                  <Archive className="size-3.5 text-muted-foreground" />
                </Button>
              ) : null}
              {prod ? (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  title="حذف المنتج"
                  className="text-destructive hover:text-destructive"
                  onClick={() => onDeleteProduct(prod.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
            </div>
          );
        },
      }),
    ],
    [productById, onEditProduct, onOpenPriceDialog, onOpenStockDialog, onArchiveProduct, onDeleteProduct],
  );

  const table = useTable({
    features: dataGridFeatures,
    columns,
    data: filteredData,
    autoResetPageIndex: false,
    autoResetSorting: false,
    initialState: {
      pagination: { pageIndex: 0, pageSize: 10 },
      sorting: [{ id: "daysOfCover", desc: false }],
    },
  });

  return (
    <div className="space-y-4" dir="rtl">
      <Frame spacing="sm">
        <FramePanel className="space-y-4">
          {/* Top Toolbar: Scanner / Quick Filters / Column Visibility */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Layers className="size-4 text-primary" />
              <h2 className="font-bold text-base">جدول المستودع والأرصدة الذكية ({filteredData.length})</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Barcode className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  value={scanQuery}
                  onChange={(e) => setScanQuery(e.target.value)}
                  placeholder="امسح الباركود أو ابحث بالاسم / SKU..."
                  className="h-9 w-56 ps-8 text-xs sm:w-64"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="all">كل حالات النشر</option>
                <option value="active">نشط فقط</option>
                <option value="draft">مسودة فقط</option>
                <option value="archived">مؤرشف فقط</option>
              </select>

              <Button
                type="button"
                size="sm"
                variant={riskFilter === "critical" ? "destructive" : "outline"}
                onClick={() => setRiskFilter((prev) => (prev === "critical" ? "all" : "critical"))}
                className="h-9 gap-1.5 text-xs"
              >
                <AlertTriangle className="size-3.5" />
                تغطية حرجة ≤ 5 أيام
              </Button>

              <Button
                type="button"
                size="sm"
                variant={riskFilter === "reorder_now" ? "default" : "outline"}
                onClick={() => setRiskFilter((prev) => (prev === "reorder_now" ? "all" : "reorder_now"))}
                className="h-9 text-xs"
              >
                يحتاج إعادة طلب
              </Button>

              <Button
                type="button"
                size="sm"
                variant={riskFilter === "bundles" ? "default" : "outline"}
                onClick={() => setRiskFilter((prev) => (prev === "bundles" ? "all" : "bundles"))}
                className="h-9 text-xs"
              >
                الباقات
              </Button>
            </div>
          </div>

          {/* Mobile Responsive Cards (< md) */}
          <div className="space-y-3 md:hidden">
            {filteredData.length === 0 ? (
              <div className="rounded-xl border border-dashed py-8 text-center text-xs text-muted-foreground">
                لا توجد منتجات مطابقة للفلتر أو رمز الباركود.
              </div>
            ) : (
              filteredData.map((item) => {
                const prod = productById.get(item.productId);
                return (
                  <article key={item.productId} className="space-y-2.5 rounded-xl border bg-background p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-bold text-sm">{item.productTitle}</div>
                        <div className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                          {item.sku}
                        </div>
                      </div>
                      <ReuiBadge
                        variant={
                          item.riskStatus === "critical" || item.riskStatus === "out"
                            ? "destructive-light"
                            : "success-light"
                        }
                        size="xs"
                      >
                        {item.daysOfCover >= 999 ? "مستقر" : `${item.daysOfCover} يوم`}
                      </ReuiBadge>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      <div className="rounded bg-muted/40 p-1.5">
                        <span className="block text-[10px] text-muted-foreground">متاح</span>
                        <b>{item.availableQuantity}</b>
                      </div>
                      <div className="rounded bg-muted/40 p-1.5">
                        <span className="block text-[10px] text-muted-foreground">محجوز</span>
                        <b>{item.reservedQuantity}</b>
                      </div>
                      <div className="rounded bg-muted/40 p-1.5">
                        <span className="block text-[10px] text-muted-foreground">مجمد</span>
                        <b>{item.frozenQuantity}</b>
                      </div>
                      <div className="rounded bg-muted/40 p-1.5">
                        <span className="block text-[10px] text-muted-foreground">ASN</span>
                        <b>{item.asnIncomingQuantity}</b>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {prod ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => onEditProduct(prod)}>
                          تعديل
                        </Button>
                      ) : null}
                      {prod ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => onOpenStockDialog(prod)}>
                          المخزون
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCycleTarget(item);
                          setCycleCountedQty(item.availableQuantity);
                        }}
                      >
                        جرد
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => openPrintStickers(item)}>
                        ملصق SKU
                      </Button>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Desktop ReUI DataGrid (>= md) */}
          <div className="hidden md:block">
            <DataGrid
              table={table}
              recordCount={filteredData.length}
              isLoading={isLoading}
              i18n={AR_GRID_I18N}
              tableLayout={{
                columnsVisibility: true,
                columnsPinnable: true,
                rowBorder: true,
                headerBackground: true,
                headerSticky: true,
              }}
            >
              <div className="mb-2 flex items-center justify-end">
                <DataGridColumnVisibility
                  table={table}
                  trigger={
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
                      <Settings2 className="size-3.5" />
                      تخصيص الأعمدة
                    </Button>
                  }
                />
              </div>
              <DataGridContainer className="rounded-xl border">
                <DataGridTable />
                <div className="border-t px-3 py-2.5">
                  <DataGridPagination sizes={[10, 20, 50]} />
                </div>
              </DataGridContainer>
            </DataGrid>
          </div>
        </FramePanel>
      </Frame>

      {/* Freeze / Unfreeze Modal */}
      <Dialog open={Boolean(freezeTarget)} onOpenChange={(open) => !open && setFreezeTarget(null)}>
        <DialogContent size="md" dir="rtl">
          <DialogHeader>
            <DialogTitle>تجميد أو فك تجميد وحدات ({freezeTarget?.item.productTitle})</DialogTitle>
            <DialogDescription>
              الوحدات المجمّدة لا تُعرض للبيع مؤقتاً (فحص جودة، مرتجعات قيد الفحص، أو تغليف تالف).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={freezeTarget?.mode === "freeze" ? "default" : "outline"}
                onClick={() => freezeTarget && setFreezeTarget({ ...freezeTarget, mode: "freeze" })}
              >
                تجميد من المتاح ({freezeTarget?.item.availableQuantity ?? 0})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={freezeTarget?.mode === "unfreeze" ? "default" : "outline"}
                disabled={(freezeTarget?.item.frozenQuantity ?? 0) <= 0}
                onClick={() => freezeTarget && setFreezeTarget({ ...freezeTarget, mode: "unfreeze" })}
              >
                فك تجميد وإرجاع ({freezeTarget?.item.frozenQuantity ?? 0})
              </Button>
            </div>
            <div className="space-y-1">
              <Label>الكمية</Label>
              <Input
                type="number"
                min={1}
                value={freezeQty}
                onChange={(e) => setFreezeQty(Math.max(1, Number(e.target.value) || 1))}
                className="tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>السبب</Label>
              <Input value={freezeReason} onChange={(e) => setFreezeReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setFreezeTarget(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={isBusy || !freezeTarget}
              onClick={async () => {
                if (!freezeTarget) return;
                await onRunAction({
                  action: freezeTarget.mode,
                  productId: freezeTarget.item.productId,
                  quantity: freezeQty,
                  reason: freezeReason,
                });
                setFreezeTarget(null);
              }}
            >
              تأكيد العملية
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cycle Count Modal */}
      <Dialog open={Boolean(cycleTarget)} onOpenChange={(open) => !open && setCycleTarget(null)}>
        <DialogContent size="md" dir="rtl">
          <DialogHeader>
            <DialogTitle>جرد فعلي للمنتج ({cycleTarget?.productTitle})</DialogTitle>
            <DialogDescription>
              أدخل العدد الفعلي الموجود حالياً على الرف لتسوية الفارق في دفتر الحركات.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>المسجل بالنظام</Label>
                <Input readOnly value={cycleTarget?.availableQuantity ?? 0} className="bg-muted tabular-nums" />
              </div>
              <div className="space-y-1">
                <Label>العدد الفعلي</Label>
                <Input
                  type="number"
                  min={0}
                  value={cycleCountedQty}
                  onChange={(e) => setCycleCountedQty(Math.max(0, Number(e.target.value) || 0))}
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>ملاحظة الجرد</Label>
              <Input value={cycleReason} onChange={(e) => setCycleReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setCycleTarget(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={isBusy || !cycleTarget}
              onClick={async () => {
                if (!cycleTarget) return;
                await onRunAction({
                  action: "cycle_count",
                  productId: cycleTarget.productId,
                  countedAvailable: cycleCountedQty,
                  reason: cycleReason,
                });
                setCycleTarget(null);
              }}
            >
              اعتماد الجرد
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reorder Policy & Barcode Modal */}
      <Dialog open={Boolean(policyTarget)} onOpenChange={(open) => !open && setPolicyTarget(null)}>
        <DialogContent size="md" dir="rtl">
          <DialogHeader>
            <DialogTitle>إعدادات إعادة الطلب والباركود ({policyTarget?.productTitle})</DialogTitle>
            <DialogDescription>اضبط مدة التوريد وأيام الأمان لتفعيل تنبيهات نفاد التغطية بدقة.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 py-2 text-xs sm:grid-cols-2">
            <div className="space-y-1">
              <Label>حد الأمان الأدنى (قطعة)</Label>
              <Input
                type="number"
                min={0}
                value={policyThreshold}
                onChange={(e) => setPolicyThreshold(Math.max(0, Number(e.target.value) || 0))}
                className="tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>مدة التوريد من المورد (أيام)</Label>
              <Input
                type="number"
                min={1}
                max={90}
                value={policyLeadTime}
                onChange={(e) => setPolicyLeadTime(Math.max(1, Number(e.target.value) || 7))}
                className="tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>أيام الأمان الإضافية</Label>
              <Input
                type="number"
                min={1}
                max={60}
                value={policySafetyDays}
                onChange={(e) => setPolicySafetyDays(Math.max(1, Number(e.target.value) || 3))}
                className="tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>رمز الباركود المطبوع</Label>
              <Input value={policyBarcode} onChange={(e) => setPolicyBarcode(e.target.value)} dir="ltr" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setPolicyTarget(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={isBusy || !policyTarget}
              onClick={async () => {
                if (!policyTarget) return;
                await onRunAction({
                  action: "update_reorder_params",
                  productId: policyTarget.productId,
                  lowStockThreshold: policyThreshold,
                  leadTimeDays: policyLeadTime,
                  safetyStockDays: policySafetyDays,
                  barcodeValue: policyBarcode,
                });
                setPolicyTarget(null);
              }}
            >
              حفظ الإعدادات
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
