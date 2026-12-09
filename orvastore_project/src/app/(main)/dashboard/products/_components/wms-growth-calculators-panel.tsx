"use client";

import { useMemo, useState } from "react";

import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Layers,
  PackagePlus,
  Printer,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";

import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildPrintableInvoiceHtml, buildThermalSkuStickersHtml } from "@/lib/inventory/print-templates";
import type { WmsActionPayload } from "@/lib/inventory/server";
import {
  type CodCheckoutFrictionFinding,
  calculateBundleMarginScenario,
  calculateReturnRateImpact,
} from "@/lib/inventory/wms-engine";
import type { BundleComponentSpec, InventorySummaryItem } from "@/lib/repository/product-types";

function openPrintTab(html: string): void {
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

export function WmsGrowthAndPrintStudio({
  items,
  frictionFindings,
  avgReturnRatePct,
  recentOrdersCount30d,
  isBusy,
  onRunAction,
}: {
  items: InventorySummaryItem[];
  frictionFindings: CodCheckoutFrictionFinding[];
  avgReturnRatePct: number;
  recentOrdersCount30d: number;
  isBusy: boolean;
  onRunAction: (payload: WmsActionPayload) => Promise<void>;
}) {
  // ── 1. Bundle Margin Simulator & Recipe Builder ─────────────────────────────
  const [targetBundleId, setTargetBundleId] = useState<string>(() => items[0]?.productId ?? "");
  const activeBundleTarget = items.find((i) => i.productId === targetBundleId) ?? items[0] ?? null;

  const [bundleComponents, setBundleComponents] = useState<BundleComponentSpec[]>(() =>
    activeBundleTarget?.bundleComponents?.length
      ? activeBundleTarget.bundleComponents
      : items.slice(0, 2).map((i) => ({
          componentProductId: i.productId,
          componentSku: i.sku,
          componentTitle: i.productTitle,
          qtyPerBundle: 1,
        })),
  );
  const [bundlePriceDzd, setBundlePriceDzd] = useState<number>(() =>
    activeBundleTarget ? activeBundleTarget.sellingPriceDzd : 6900,
  );
  const [attachRatePct, setAttachRatePct] = useState<number>(35);
  const [extraPkgCostDzd, setExtraPkgCostDzd] = useState<number>(120);

  const bundleScenario = useMemo(() => {
    const byId = new Map(items.map((i) => [i.productId, i]));
    const scenarioItems = bundleComponents
      .map((c) => {
        const prod = byId.get(c.componentProductId);
        if (!prod) return null;
        return {
          title: prod.productTitle,
          standalonePriceDzd: prod.sellingPriceDzd,
          unitCostDzd: prod.purchaseCostDzd,
          qty: c.qtyPerBundle,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return calculateBundleMarginScenario({
      items:
        scenarioItems.length > 0
          ? scenarioItems
          : [{ title: "منتج افتراضي", standalonePriceDzd: 4500, unitCostDzd: 2100, qty: 1 }],
      bundlePriceDzd,
      extraPackagingCostDzd: extraPkgCostDzd,
      marketingCostPerOrderDzd: activeBundleTarget?.marketingCostDzd ?? 800,
      expectedAttachRatePct: attachRatePct,
      cannibalizationPct: 20,
    });
  }, [items, bundleComponents, bundlePriceDzd, extraPkgCostDzd, attachRatePct, activeBundleTarget]);

  // ── 2. Return Rate Impact Simulator ─────────────────────────────────────────
  const sampleItem = items[0] ?? null;
  const [returnRateInput, setReturnRateInput] = useState<number>(avgReturnRatePct || 12);
  const [reverseFeeInput, setReverseFeeInput] = useState<number>(350);
  const [recoveryPctInput, setRecoveryPctInput] = useState<number>(85);

  const returnImpact = useMemo(
    () =>
      calculateReturnRateImpact({
        ordersCount: Math.max(10, recentOrdersCount30d || 40),
        sellingPriceDzd: sampleItem?.sellingPriceDzd ?? 4500,
        unitCostDzd: sampleItem?.purchaseCostDzd ?? 2000,
        outboundShippingDzd: 600,
        reverseLogisticsDzd: reverseFeeInput,
        packagingCostDzd: 90,
        returnRatePct: returnRateInput,
        resellableRecoveryPct: recoveryPctInput,
        adSpendPerOrderDzd: sampleItem?.marketingCostDzd ?? 850,
      }),
    [recentOrdersCount30d, sampleItem, reverseFeeInput, returnRateInput, recoveryPctInput],
  );

  // ── 3. Thermal SKU Label & A4 Invoice Studio ────────────────────────────────
  const [printProductId, setPrintProductId] = useState<string>(() => items[0]?.productId ?? "");
  const [stickerCopies, setStickerCopies] = useState<number>(6);
  const [stickerSize, setStickerSize] = useState<"50x30" | "58x40">("50x30");
  const printTarget = items.find((i) => i.productId === printProductId) ?? items[0] ?? null;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" dir="rtl">
      {/* Tool 1: Bundle Margin & Kit Builder */}
      <Frame spacing="sm">
        <FramePanel className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 font-bold text-sm">
                <Layers className="size-4 text-primary" />
                حاسبة ربحية الباقات وتركيب الكيت (Bundle Margin)
              </h3>
              <p className="text-xs text-muted-foreground">
                احسب هامش الباقة الفعلي مقارنة بالبيع الفردي واحفظ المكونات ليُخصم المخزون تلقائياً حسب أضعف عنصر.
              </p>
            </div>
            <ReuiBadge
              variant={
                bundleScenario.verdict === "go"
                  ? "success-light"
                  : bundleScenario.verdict === "watch"
                    ? "warning-light"
                    : "destructive-light"
              }
              size="sm"
            >
              {bundleScenario.verdict === "go"
                ? "مربح — أطلقه"
                : bundleScenario.verdict === "watch"
                  ? "هامش متوسط"
                  : "خطر خسارة هامش"}
            </ReuiBadge>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="space-y-1">
              <Label>المنتج / الباقة المستهدفة للحفظ</Label>
              <select
                value={activeBundleTarget?.productId ?? ""}
                onChange={(e) => {
                  const found = items.find((i) => i.productId === e.target.value);
                  setTargetBundleId(e.target.value);
                  if (found) {
                    setBundlePriceDzd(found.sellingPriceDzd);
                    if (found.bundleComponents.length > 0) setBundleComponents(found.bundleComponents);
                  }
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              >
                {items.map((p) => (
                  <option key={p.productId} value={p.productId}>
                    {p.productTitle} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>سعر الباقة المقترح (د.ج)</Label>
              <Input
                type="number"
                min={0}
                value={bundlePriceDzd}
                onChange={(e) => setBundlePriceDzd(Math.max(0, Number(e.target.value) || 0))}
                className="h-9 tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>نسبة إقبال الزبائن على الباقة (%)</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={attachRatePct}
                onChange={(e) => setAttachRatePct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                className="h-9 tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>تكلفة تغليف إضافية للباقة (د.ج)</Label>
              <Input
                type="number"
                min={0}
                value={extraPkgCostDzd}
                onChange={(e) => setExtraPkgCostDzd(Math.max(0, Number(e.target.value) || 0))}
                className="h-9 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">مكونات الباقة من المستودع</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const next = items.find((i) => !bundleComponents.some((c) => c.componentProductId === i.productId));
                  if (!next) return;
                  setBundleComponents((prev) => [
                    ...prev,
                    {
                      componentProductId: next.productId,
                      componentSku: next.sku,
                      componentTitle: next.productTitle,
                      qtyPerBundle: 1,
                    },
                  ]);
                }}
                className="h-7 gap-1 text-xs"
              >
                <PackagePlus className="size-3" />
                إضافة مكوّن
              </Button>
            </div>
            {bundleComponents.map((comp, idx) => (
              <div key={`${comp.componentProductId}-${idx}`} className="grid grid-cols-12 items-center gap-2">
                <select
                  value={comp.componentProductId}
                  onChange={(e) => {
                    const p = items.find((i) => i.productId === e.target.value);
                    setBundleComponents((prev) =>
                      prev.map((c, i) =>
                        i === idx
                          ? {
                              ...c,
                              componentProductId: e.target.value,
                              componentSku: p?.sku,
                              componentTitle: p?.productTitle,
                            }
                          : c,
                      ),
                    );
                  }}
                  className="col-span-8 h-8 rounded border border-input bg-background px-2 text-xs"
                >
                  {items.map((p) => (
                    <option key={p.productId} value={p.productId}>
                      {p.productTitle} (متاح: {p.availableQuantity})
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  min={1}
                  value={comp.qtyPerBundle}
                  onChange={(e) =>
                    setBundleComponents((prev) =>
                      prev.map((c, i) =>
                        i === idx ? { ...c, qtyPerBundle: Math.max(1, Number(e.target.value) || 1) } : c,
                      ),
                    )
                  }
                  className="col-span-3 h-8 text-xs tabular-nums"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setBundleComponents((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 text-xs text-destructive"
                >
                  ×
                </Button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2.5 text-center text-xs">
            <div>
              <div className="text-[11px] text-muted-foreground">قيمة الشراء المنفصل</div>
              <div className="font-bold tabular-nums">{fmtDzd(bundleScenario.standaloneTotalDzd)}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">صافي ربح الباقة</div>
              <div className="font-bold text-emerald-600 tabular-nums">
                {fmtDzd(bundleScenario.bundleNetContributionDzd)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">هامش الربح الإجمالي</div>
              <div className="font-bold tabular-nums" dir="ltr">
                {bundleScenario.bundleGrossMarginPct}% (-{bundleScenario.discountPct}%)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{bundleScenario.verdictAr}</span>
            <Button
              type="button"
              size="sm"
              disabled={isBusy || !activeBundleTarget}
              onClick={() => {
                if (!activeBundleTarget) return;
                return onRunAction({
                  action: "save_bundle",
                  productId: activeBundleTarget.productId,
                  bundleComponents,
                });
              }}
            >
              حفظ تركيبة الباقة
            </Button>
          </div>
        </FramePanel>
      </Frame>

      {/* Tool 2: Return Rate Impact, Friction Audit & Thermal/A4 Print Studio */}
      <div className="flex flex-col gap-4">
        <Frame spacing="sm">
          <FramePanel className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-bold text-sm">
                <Calculator className="size-4 text-amber-600" />
                تأثير المرتجعات واحتكاك الدفع عند الاستلام (COD)
              </h3>
              <ReuiBadge
                variant={
                  returnImpact.riskTier === "safe"
                    ? "success-light"
                    : returnImpact.riskTier === "watch"
                      ? "warning-light"
                      : "destructive-light"
                }
                size="xs"
              >
                حد التعادل: {returnImpact.breakEvenReturnRatePct}% روتور
              </ReuiBadge>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="space-y-1">
                <Label>نسبة المرتجعات (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={80}
                  value={returnRateInput}
                  onChange={(e) => setReturnRateInput(Math.min(80, Math.max(0, Number(e.target.value) || 0)))}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label>رسوم إرجاع الطرد (د.ج)</Label>
                <Input
                  type="number"
                  min={0}
                  value={reverseFeeInput}
                  onChange={(e) => setReverseFeeInput(Math.max(0, Number(e.target.value) || 0))}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label>صلاحية إعادة البيع (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={recoveryPctInput}
                  onChange={(e) => setRecoveryPctInput(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2.5 text-center text-xs">
              <div>
                <div className="text-[11px] text-muted-foreground">ربح بدون روتور</div>
                <div className="font-bold tabular-nums">{fmtDzd(returnImpact.zeroReturnProfitDzd)}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">الربح بعد الروتور</div>
                <div
                  className={`font-bold tabular-nums ${returnImpact.returnAdjustedProfitDzd <= 0 ? "text-destructive" : "text-emerald-600"}`}
                >
                  {fmtDzd(returnImpact.returnAdjustedProfitDzd)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">أقصى تكلفة إعلان (CAC)</div>
                <div className="font-bold text-primary tabular-nums">{fmtDzd(returnImpact.maxTolerableCacDzd)}</div>
              </div>
            </div>

            <div className="space-y-1.5 border-t pt-2.5 text-xs">
              {frictionFindings.slice(0, 3).map((finding) => (
                <div key={finding.id} className="flex items-start justify-between gap-2 rounded-lg border p-2">
                  <div className="flex items-start gap-2">
                    {finding.priority === "P0" ? (
                      <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                    ) : finding.priority === "P1" ? (
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                    )}
                    <div>
                      <div className="font-semibold text-foreground">{finding.titleAr}</div>
                      <p className="text-[11px] text-muted-foreground">{finding.detailAr}</p>
                    </div>
                  </div>
                  <ReuiBadge variant="info-light" size="xs" className="shrink-0">
                    {finding.estimatedImpactAr}
                  </ReuiBadge>
                </div>
              ))}
            </div>
          </FramePanel>
        </Frame>

        {/* Tool 3: Offline Thermal Sticker & A4 / 100x150 Invoice Print Studio */}
        <Frame spacing="sm">
          <FramePanel className="space-y-3">
            <h3 className="flex items-center gap-2 font-bold text-sm">
              <Printer className="size-4 text-primary" />
              طباعة ملصقات الباركود الحرارية والفواتير (أوفلاين 100%)
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 text-xs">
              <select
                value={printTarget?.productId ?? ""}
                onChange={(e) => setPrintProductId(e.target.value)}
                className="sm:col-span-2 h-8 rounded border border-input bg-background px-2 text-xs"
              >
                {items.map((p) => (
                  <option key={p.productId} value={p.productId}>
                    {p.productTitle} ({p.barcodeValue || p.sku})
                  </option>
                ))}
              </select>
              <Input
                type="number"
                min={1}
                max={50}
                value={stickerCopies}
                onChange={(e) => setStickerCopies(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
                className="h-8 text-xs tabular-nums"
                placeholder="النسخ"
              />
              <select
                value={stickerSize}
                onChange={(e) => setStickerSize(e.target.value as "50x30" | "58x40")}
                className="h-8 rounded border border-input bg-background px-2 text-xs"
              >
                <option value="50x30">ملصق 50×30 mm</option>
                <option value="58x40">ملصق 58×40 mm</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={!printTarget}
                onClick={() => {
                  if (!printTarget) return;
                  const html = buildThermalSkuStickersHtml([
                    {
                      productId: printTarget.productId,
                      sku: printTarget.sku,
                      barcodeValue: printTarget.barcodeValue,
                      productTitle: printTarget.productTitle,
                      sellingPriceDzd: printTarget.sellingPriceDzd,
                      copies: stickerCopies,
                      stickerSize,
                    },
                  ]);
                  openPrintTab(html);
                }}
                className="gap-1.5 text-xs"
              >
                <Printer className="size-3.5" />
                طباعة ملصقات SKU
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!printTarget}
                onClick={() => {
                  if (!printTarget) return;
                  const html = buildPrintableInvoiceHtml({
                    documentType: "invoice",
                    format: "100x150",
                    referenceNumber: `PICK-${printTarget.sku}`,
                    customerOrSupplierName: "نموذج قسيمة تجهيز شحنة COD",
                    wilayaName: "الجزائر العاصمة",
                    items: [
                      {
                        sku: printTarget.sku,
                        title: printTarget.productTitle,
                        quantity: 1,
                        unitPriceDzd: printTarget.sellingPriceDzd,
                      },
                    ],
                  });
                  openPrintTab(html);
                }}
                className="gap-1.5 text-xs"
              >
                <TrendingUp className="size-3.5" />
                قسيمة 100×150 mm
              </Button>
            </div>
          </FramePanel>
        </Frame>
      </div>
    </div>
  );
}
