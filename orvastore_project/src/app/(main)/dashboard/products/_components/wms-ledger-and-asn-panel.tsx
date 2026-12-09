"use client";

import { useState } from "react";

import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  History,
  Lock,
  PackageCheck,
  Plus,
  Printer,
  Snowflake,
  Trash2,
  Truck,
} from "lucide-react";

import { Badge as ReuiBadge } from "@/components/reui/badge";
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
import { buildPrintableInvoiceHtml } from "@/lib/inventory/print-templates";
import type { WmsActionPayload } from "@/lib/inventory/server";
import type {
  InventorySummaryItem,
  StockMovementRecord,
  SupplierAsnRecord,
  WmsMovementType,
} from "@/lib/repository/product-types";

const MOVEMENT_META: Record<
  WmsMovementType,
  { labelAr: string; badgeVariant: "success-light" | "warning-light" | "info-light" | "destructive-light" | "outline" }
> = {
  ADJUSTMENT: { labelAr: "تسوية يدوية", badgeVariant: "info-light" },
  CYCLE_COUNT: { labelAr: "جرد فعلي", badgeVariant: "warning-light" },
  FREEZE: { labelAr: "تجميد مخزون", badgeVariant: "destructive-light" },
  UNFREEZE: { labelAr: "فك تجميد", badgeVariant: "success-light" },
  ASN_RECEIVE: { labelAr: "استلام مورد ASN", badgeVariant: "success-light" },
  ORDER_RESERVE: { labelAr: "حجز طلبية", badgeVariant: "info-light" },
  ORDER_RELEASE: { labelAr: "فك حجز طلبية", badgeVariant: "outline" },
  ORDER_SHIP: { labelAr: "إخراج للشحن", badgeVariant: "warning-light" },
  ORDER_RETURN: { labelAr: "مرتجع للرفوف", badgeVariant: "outline" },
  BUNDLE_DEDUCT: { labelAr: "خصم باقة", badgeVariant: "info-light" },
};

const ASN_STATUS_MAP: Record<
  SupplierAsnRecord["status"],
  { labelAr: string; badgeVariant: "success-light" | "warning-light" | "info-light" | "destructive-light" | "outline" }
> = {
  DRAFT: { labelAr: "مسودة", badgeVariant: "outline" },
  IN_TRANSIT: { labelAr: "في الطريق للمخزن", badgeVariant: "info-light" },
  PARTIAL: { labelAr: "استلام جزئي", badgeVariant: "warning-light" },
  RECEIVED: { labelAr: "تم الاستلام الكامل", badgeVariant: "success-light" },
  CANCELLED: { labelAr: "ملغى", badgeVariant: "destructive-light" },
};

function openPrintHtmlWindow(html: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    URL.revokeObjectURL(url);
    return;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function fmtDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ar-DZ", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function WmsLedgerPanel({
  movements,
  items,
  isBusy,
  onRunAction,
}: {
  movements: StockMovementRecord[];
  items: InventorySummaryItem[];
  isBusy: boolean;
  onRunAction: (payload: WmsActionPayload) => Promise<void>;
}) {
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [cycleProduct, setCycleProduct] = useState<InventorySummaryItem | null>(null);
  const [countedQty, setCountedQty] = useState<number>(0);
  const [cycleReason, setCycleReason] = useState("مطابقة الجرد الفعلي على الرفوف");

  const filtered = movements.filter((m) => {
    if (typeFilter !== "all" && m.movementType !== typeFilter) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      m.sku.toLowerCase().includes(q) ||
      m.productTitle.toLowerCase().includes(q) ||
      m.reason.toLowerCase().includes(q) ||
      (m.referenceId ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4" dir="rtl">
      <Frame spacing="sm">
        <FramePanel className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-bold text-base">
                <History className="size-4 text-primary" />
                دفتر الحركات المخزنية والجرد الفعلي ({filtered.length})
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                سجل غير قابل للتعديل يوثّق كل تعديل، حجز، تجميد، أو استلام شحنة مورد مع الرصيد قبل وبعد.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث بـ SKU، السبب، أو المرجع..."
                className="h-9 w-52 text-xs"
              />
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="all">كل أنواع الحركات</option>
                {Object.entries(MOVEMENT_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.labelAr}
                  </option>
                ))}
              </select>
              {items[0] ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => {
                    setCycleProduct(items[0]);
                    setCountedQty(items[0].availableQuantity);
                  }}
                  className="gap-1.5 text-xs"
                >
                  <ClipboardCheck className="size-3.5 text-amber-600" />
                  جرد فعلي سريع
                </Button>
              ) : null}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed py-10 text-center text-xs text-muted-foreground">
              لا توجد حركات مسجلة تطابق الفلتر الحالي. ستُسجّل الحركات تلقائياً عند تسوية المخزون، الجرد، أو استلام شحنات
              الموردين.
            </div>
          ) : (
            <div className="divide-y rounded-xl border">
              {filtered.slice(0, 60).map((mov) => {
                const meta = MOVEMENT_META[mov.movementType] ?? MOVEMENT_META.ADJUSTMENT;
                const isUp = mov.deltaAvailable > 0;
                return (
                  <div
                    key={mov.id}
                    className="flex flex-col gap-2 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ReuiBadge variant={meta.badgeVariant} size="xs">
                          {meta.labelAr}
                        </ReuiBadge>
                        <span className="font-semibold text-foreground">{mov.productTitle}</span>
                        <span className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                          {mov.sku}
                        </span>
                        {mov.referenceId ? (
                          <ReuiBadge variant="outline" size="xs" dir="ltr">
                            {mov.referenceId}
                          </ReuiBadge>
                        ) : null}
                      </div>
                      <p className="text-muted-foreground">{mov.reason}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                      <div className="flex items-center gap-1.5 font-mono tabular-nums" dir="ltr">
                        <span className="text-muted-foreground">{mov.availableBefore}</span>
                        <span>→</span>
                        <span className="font-bold text-foreground">{mov.availableAfter}</span>
                        {mov.deltaAvailable !== 0 ? (
                          <ReuiBadge variant={isUp ? "success-light" : "destructive-light"} size="xs">
                            {isUp ? `+${mov.deltaAvailable}` : mov.deltaAvailable}
                          </ReuiBadge>
                        ) : null}
                      </div>
                      {mov.deltaFrozen !== 0 ? (
                        <ReuiBadge variant="warning-light" size="xs" className="gap-1" dir="ltr">
                          <Snowflake className="size-2.5" />
                          {mov.deltaFrozen > 0 ? `+${mov.deltaFrozen}` : mov.deltaFrozen}
                        </ReuiBadge>
                      ) : null}
                      {mov.deltaReserved !== 0 ? (
                        <ReuiBadge variant="info-light" size="xs" className="gap-1" dir="ltr">
                          <Lock className="size-2.5" />
                          {mov.deltaReserved > 0 ? `+${mov.deltaReserved}` : mov.deltaReserved}
                        </ReuiBadge>
                      ) : null}
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {mov.operator} • {fmtDateTime(mov.createdAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </FramePanel>
      </Frame>

      <Dialog open={Boolean(cycleProduct)} onOpenChange={(open) => !open && setCycleProduct(null)}>
        <DialogContent size="md" dir="rtl">
          <DialogHeader>
            <DialogTitle>جرد فعلي للمستودع (Cycle Count)</DialogTitle>
            <DialogDescription>اختر المنتج وأدخل الكمية المعدودة فعلياً على الرفوف لتوثيق أي فرق.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1.5">
              <Label>المنتج</Label>
              <select
                value={cycleProduct?.productId ?? ""}
                onChange={(e) => {
                  const found = items.find((i) => i.productId === e.target.value) ?? null;
                  setCycleProduct(found);
                  if (found) setCountedQty(found.availableQuantity);
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {items.map((item) => (
                  <option key={item.productId} value={item.productId}>
                    {item.productTitle} ({item.sku}) — المسجل: {item.availableQuantity}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>المسجل حالياً بالنظام</Label>
                <Input readOnly value={cycleProduct?.availableQuantity ?? 0} className="tabular-nums bg-muted" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cycleCountInput">العدد الفعلي على الرف</Label>
                <Input
                  id="cycleCountInput"
                  type="number"
                  min={0}
                  value={countedQty}
                  onChange={(e) => setCountedQty(Math.max(0, Number(e.target.value) || 0))}
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cycleReasonInput">ملاحظة التدقيق</Label>
              <Input
                id="cycleReasonInput"
                value={cycleReason}
                onChange={(e) => setCycleReason(e.target.value)}
                placeholder="مثال: جرد أسبوعي للمخزن الرئيسي"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setCycleProduct(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={isBusy || !cycleProduct}
              onClick={async () => {
                if (!cycleProduct) return;
                await onRunAction({
                  action: "cycle_count",
                  productId: cycleProduct.productId,
                  countedAvailable: countedQty,
                  reason: cycleReason,
                });
                setCycleProduct(null);
              }}
            >
              اعتماد الجرد الفعلي
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function WmsAsnPanel({
  asns,
  items,
  isBusy,
  onRunAction,
}: {
  asns: SupplierAsnRecord[];
  items: InventorySummaryItem[];
  isBusy: boolean;
  onRunAction: (payload: WmsActionPayload) => Promise<void>;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [supplierName, setSupplierName] = useState("");
  const [referenceCode, setReferenceCode] = useState(
    () => `ASN-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}`,
  );
  const [etaDate, setEtaDate] = useState("");
  const [asnLines, setAsnLines] = useState<Array<{ productId: string; expectedQty: number; unitCostDzd: number }>>(
    () => (items[0] ? [{ productId: items[0].productId, expectedQty: 20, unitCostDzd: items[0].purchaseCostDzd }] : []),
  );

  const [receiveTarget, setReceiveTarget] = useState<SupplierAsnRecord | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, { qty: number; cost: number }>>({});

  return (
    <div className="space-y-4" dir="rtl">
      <Frame spacing="sm">
        <FramePanel className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-bold text-base">
                <Truck className="size-4 text-primary" />
                شحنات التوريد من الموردين (ASN) ({asns.length})
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                تتبّع الشحنات القادمة من المورد واستلمها جزئياً أو كلياً مع تحديث تلقائي لمتوسط تكلفة الشراء (MAC).
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={isBusy || items.length === 0}
              onClick={() => {
                if (asnLines.length === 0 && items[0]) {
                  setAsnLines([
                    { productId: items[0].productId, expectedQty: 20, unitCostDzd: items[0].purchaseCostDzd },
                  ]);
                }
                setCreateOpen(true);
              }}
              className="gap-1.5 text-xs"
            >
              <Plus className="size-3.5" />
              شحنة مورد جديدة (ASN)
            </Button>
          </div>

          {asns.length === 0 ? (
            <div className="rounded-xl border border-dashed py-10 text-center text-xs text-muted-foreground">
              لا توجد شحنات توريد مسجلة بعد. أنشئ أول إشعار توريد (ASN) لإظهار الكميات القادمة في جدول المستودع.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {asns.map((asn) => {
                const st = ASN_STATUS_MAP[asn.status] ?? ASN_STATUS_MAP.IN_TRANSIT;
                const totalExpected = asn.items.reduce((s, i) => s + i.expectedQty, 0);
                const totalReceived = asn.items.reduce((s, i) => s + i.receivedQty, 0);
                return (
                  <div
                    key={asn.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-3.5"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs" dir="ltr">
                            {asn.referenceCode}
                          </span>
                          <ReuiBadge variant={st.badgeVariant} size="xs">
                            {st.labelAr}
                          </ReuiBadge>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {asn.etaDate ? `وصول متوقع: ${asn.etaDate}` : fmtDateTime(asn.createdAt)}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-foreground">المورد: {asn.supplierName}</div>
                      <div className="space-y-1 rounded-lg bg-muted/40 p-2 text-xs">
                        {asn.items.map((line) => (
                          <div key={line.productId} className="flex items-center justify-between gap-2">
                            <span className="truncate">{line.productTitle}</span>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums" dir="ltr">
                              {line.receivedQty}/{line.expectedQty} •{" "}
                              {new Intl.NumberFormat("fr-DZ").format(line.unitCostDzd)} DZD
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
                      <span className="text-muted-foreground tabular-nums">
                        مستلم: <b className="text-foreground">{totalReceived}</b> من {totalExpected} قطعة
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const html = buildPrintableInvoiceHtml({
                              documentType: "asn_receipt",
                              format: "A4",
                              referenceNumber: asn.referenceCode,
                              issuedAt: asn.createdAt.slice(0, 16).replace("T", " "),
                              customerOrSupplierName: asn.supplierName,
                              deliveryType: "SUPPLIER",
                              items: asn.items.map((line) => ({
                                sku: line.sku,
                                title: line.productTitle,
                                quantity: line.receivedQty > 0 ? line.receivedQty : line.expectedQty,
                                unitPriceDzd: line.unitCostDzd,
                              })),
                            });
                            openPrintHtmlWindow(html);
                          }}
                          className="gap-1 text-xs"
                        >
                          <Printer className="size-3" />
                          طباعة سند A4
                        </Button>
                        {asn.status !== "RECEIVED" && asn.status !== "CANCELLED" ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => {
                              const initial: Record<string, { qty: number; cost: number }> = {};
                              for (const l of asn.items) {
                                initial[l.productId] = {
                                  qty: Math.max(0, l.expectedQty - l.receivedQty),
                                  cost: l.unitCostDzd,
                                };
                              }
                              setReceiveQtys(initial);
                              setReceiveTarget(asn);
                            }}
                            className="gap-1 text-xs"
                          >
                            <PackageCheck className="size-3.5" />
                            استلام ومطابقة
                          </Button>
                        ) : (
                          <ReuiBadge variant="success-light" size="xs" className="gap-1">
                            <CheckCircle2 className="size-3" />
                            مؤرشف كمستلم
                          </ReuiBadge>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </FramePanel>
      </Frame>

      {/* Create ASN Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="lg" dir="rtl">
          <DialogHeader>
            <DialogTitle>إنشاء شحنة مورد جديدة (ASN)</DialogTitle>
            <DialogDescription>سجّل الطلبية القادمة من المورد لتتبع الكميات الواردة في المستودع.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>اسم المورد</Label>
                <Input
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="مثال: مستورد العلمة / جملة الجزائر"
                />
              </div>
              <div className="space-y-1">
                <Label>رقم المرجع (ASN)</Label>
                <Input value={referenceCode} onChange={(e) => setReferenceCode(e.target.value)} dir="ltr" />
              </div>
              <div className="space-y-1">
                <Label>تاريخ الوصول المتوقع</Label>
                <Input type="date" value={etaDate} onChange={(e) => setEtaDate(e.target.value)} dir="ltr" />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold">أصناف الشحنة</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!items[0]) return;
                    setAsnLines((prev) => [
                      ...prev,
                      { productId: items[0].productId, expectedQty: 10, unitCostDzd: items[0].purchaseCostDzd },
                    ]);
                  }}
                  className="gap-1 text-xs"
                >
                  <Plus className="size-3" />
                  صنف إضافي
                </Button>
              </div>
              {asnLines.map((line, idx) => (
                <div key={`${line.productId}-${idx}`} className="grid grid-cols-12 items-center gap-2">
                  <select
                    value={line.productId}
                    onChange={(e) => {
                      const prod = items.find((i) => i.productId === e.target.value);
                      setAsnLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                productId: e.target.value,
                                unitCostDzd: prod?.purchaseCostDzd ?? l.unitCostDzd,
                              }
                            : l,
                        ),
                      );
                    }}
                    className="col-span-6 h-8 rounded border border-input bg-background px-2 text-xs"
                  >
                    {items.map((prod) => (
                      <option key={prod.productId} value={prod.productId}>
                        {prod.productTitle} ({prod.sku})
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min={1}
                    value={line.expectedQty}
                    onChange={(e) =>
                      setAsnLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, expectedQty: Math.max(1, Number(e.target.value) || 1) } : l,
                        ),
                      )
                    }
                    className="col-span-2 h-8 text-xs tabular-nums"
                    placeholder="الكمية"
                  />
                  <Input
                    type="number"
                    min={0}
                    value={line.unitCostDzd}
                    onChange={(e) =>
                      setAsnLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitCostDzd: Math.max(0, Number(e.target.value) || 0) } : l,
                        ),
                      )
                    }
                    className="col-span-3 h-8 text-xs tabular-nums"
                    placeholder="سعر الشراء"
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={asnLines.length <= 1}
                    onClick={() => setAsnLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={isBusy || asnLines.length === 0}
              onClick={async () => {
                await onRunAction({
                  action: "create_asn",
                  supplierName: supplierName || "مورد عام",
                  referenceCode,
                  etaDate: etaDate || undefined,
                  items: asnLines,
                });
                setCreateOpen(false);
              }}
            >
              تسجيل الشحنة الواردة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Receive ASN Dialog */}
      <Dialog open={Boolean(receiveTarget)} onOpenChange={(open) => !open && setReceiveTarget(null)}>
        <DialogContent size="lg" dir="rtl">
          <DialogHeader>
            <DialogTitle>استلام ومطابقة شحنة ({receiveTarget?.referenceCode})</DialogTitle>
            <DialogDescription>
              أدخل الكميات المستلمة فعلياً وسعر الوحدة الفعلي لحساب متوسط التكلفة وتحديث المتوفر فوراً.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2 text-xs">
            {receiveTarget?.items.map((line) => {
              const remaining = Math.max(0, line.expectedQty - line.receivedQty);
              const entry = receiveQtys[line.productId] ?? { qty: remaining, cost: line.unitCostDzd };
              return (
                <div key={line.productId} className="grid grid-cols-12 items-center gap-2 rounded-lg border p-2.5">
                  <div className="col-span-6 min-w-0">
                    <div className="truncate font-semibold">{line.productTitle}</div>
                    <div className="text-[11px] text-muted-foreground">
                      متبقٍ: {remaining} / {line.expectedQty}
                    </div>
                  </div>
                  <div className="col-span-3 space-y-0.5">
                    <Label className="text-[10px]">المستلم الآن</Label>
                    <Input
                      type="number"
                      min={0}
                      max={remaining}
                      value={entry.qty}
                      onChange={(e) =>
                        setReceiveQtys((prev) => ({
                          ...prev,
                          [line.productId]: { ...entry, qty: Math.max(0, Number(e.target.value) || 0) },
                        }))
                      }
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-3 space-y-0.5">
                    <Label className="text-[10px]">تكلفة الوحدة (د.ج)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={entry.cost}
                      onChange={(e) =>
                        setReceiveQtys((prev) => ({
                          ...prev,
                          [line.productId]: { ...entry, cost: Math.max(0, Number(e.target.value) || 0) },
                        }))
                      }
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setReceiveTarget(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={isBusy || !receiveTarget}
              onClick={async () => {
                if (!receiveTarget) return;
                await onRunAction({
                  action: "receive_asn",
                  asnId: receiveTarget.id,
                  receivedItems: receiveTarget.items.map((l) => {
                    const entry = receiveQtys[l.productId] ?? { qty: 0, cost: l.unitCostDzd };
                    return { productId: l.productId, receiveQty: entry.qty, unitCostDzd: entry.cost };
                  }),
                });
                setReceiveTarget(null);
              }}
            >
              تأكيد الاستلام وتحديث الرصيد
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
