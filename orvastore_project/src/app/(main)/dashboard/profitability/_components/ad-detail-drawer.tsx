"use client";

import * as React from "react";

import { ArrowDown, ExternalLink, Globe2, Image as ImageIcon, MapPin, TrendingUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AdGuardrailBadge, AdProfitabilityRow } from "@/lib/analytics/ad-profitability-engine";
import { formatDzd } from "@/lib/orva-api";
import { cn } from "@/lib/utils";

export function AdGuardrailBadgePill({ badge }: { badge: AdGuardrailBadge }) {
  const toneClass =
    badge.tone === "success"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : badge.tone === "danger"
        ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
        : badge.tone === "warning"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          : "border-border bg-muted/60 text-muted-foreground";

  return (
    <span
      title={badge.reasonAr}
      className={cn(
        "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-tight",
        toneClass,
      )}
    >
      {badge.labelAr}
    </span>
  );
}

export function AdFunnelBoxes({ steps }: { steps: AdProfitabilityRow["funnel"] }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4" dir="rtl">
      {steps.map((step, idx) => (
        <div key={step.stage} className="relative flex flex-col justify-between rounded-xl border bg-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">{step.labelAr}</span>
            {idx > 0 && (
              <Badge variant="outline" className="font-mono text-[10px] tabular-nums" dir="ltr">
                {step.stepConversionPct !== null ? `${step.stepConversionPct}%` : "—"}
              </Badge>
            )}
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-foreground tabular-nums" dir="ltr">
            {step.count.toLocaleString("fr-DZ")}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {idx === 0
                ? "أعلى القمع"
                : step.dropOffCount > 0
                  ? `فقدان: ${step.dropOffCount.toLocaleString("fr-DZ")}`
                  : "بدون فقدان"}
            </span>
            {idx > 0 && step.fromTopPct !== null && (
              <span className="font-mono tabular-nums" dir="ltr">
                من الأصل: {step.fromTopPct}%
              </span>
            )}
          </div>
          {idx < steps.length - 1 && (
            <ArrowDown className="mx-auto mt-2 size-3.5 text-muted-foreground sm:hidden" aria-hidden="true" />
          )}
        </div>
      ))}
    </div>
  );
}

export function AdDetailDrawer({
  ad,
  open,
  onOpenChange,
}: {
  ad: AdProfitabilityRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!ad) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" dir="rtl" className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <SheetHeader className="shrink-0 border-b bg-muted/30 px-5 py-4 text-start">
          <div className="flex items-start gap-3 pe-6">
            <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted">
              {ad.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={ad.thumbnailUrl} alt={ad.adName} className="size-full object-cover" />
              ) : ad.isOrganicBucket ? (
                <Globe2 className="size-5 text-muted-foreground" />
              ) : (
                <ImageIcon className="size-5 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate text-base font-bold">{ad.adName}</SheetTitle>
              <SheetDescription className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                {ad.campaignName && <span className="truncate">{ad.campaignName}</span>}
                {ad.adId && (
                  <span className="font-mono text-[11px] opacity-75" dir="ltr">
                    #{ad.adId}
                  </span>
                )}
              </SheetDescription>
              {ad.badges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {ad.badges.map((b) => (
                    <AdGuardrailBadgePill key={b.id} badge={b} />
                  ))}
                </div>
              )}
            </div>
            {ad.previewUrl && (
              <Button
                type="button"
                nativeButton={false}
                size="sm"
                variant="outline"
                render={<a href={ad.previewUrl} target="_blank" rel="noreferrer" />}
                className="h-8 shrink-0 gap-1.5 text-xs"
              >
                <ExternalLink className="size-3.5" />
                <span>معاينة الإعلان</span>
              </Button>
            )}
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <Tabs defaultValue="overview" dir="rtl" className="space-y-4">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="overview" className="text-xs">
                معادلة الربح
              </TabsTrigger>
              <TabsTrigger value="funnel" className="text-xs">
                قمع الإعلان
              </TabsTrigger>
              <TabsTrigger value="daily" className="text-xs">
                اليومي ({ad.dailySeries.length})
              </TabsTrigger>
              <TabsTrigger value="wilayas" className="text-xs">
                الولايات ({ad.wilayaBreakdown.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">تكلفة المسلّم</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums" dir="ltr">
                    {ad.costPerDeliveredDzd !== null ? formatDzd(ad.costPerDeliveredDzd) : "—"}
                  </div>
                  {ad.costPerDeliveredUsd !== null && (
                    <div className="font-mono text-[10px] text-muted-foreground tabular-nums" dir="ltr">
                      ${ad.costPerDeliveredUsd.toFixed(2)}
                    </div>
                  )}
                </div>
                <div className="rounded-xl border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Meta CPA (للطلب)</div>
                  <div className="mt-1 font-mono text-base font-semibold text-muted-foreground tabular-nums" dir="ltr">
                    {ad.metaCpaDzd !== null ? formatDzd(ad.metaCpaDzd) : "—"}
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">سقف التعادل للمنتج</div>
                  <div className="mt-1 font-mono text-base font-semibold tabular-nums" dir="ltr">
                    {ad.breakEvenDeliveredCpaDzd !== null ? formatDzd(ad.breakEvenDeliveredCpaDzd) : "—"}
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">ROAS الحقيقي</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums" dir="ltr">
                    {ad.realRoas !== null ? `${ad.realRoas}x` : "—"}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border bg-card p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <TrendingUp className="size-3.5 text-primary" />
                  <span>التفصيل المحاسبي الدقيق لصافي الربح الحقيقي (DZD)</span>
                </h3>
                <div className="mt-3 divide-y text-xs">
                  <div className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">
                      إيراد الطلبيات المسلّمة ({ad.deliveredOrders} طلبية مسلّمة)
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 tabular-nums" dir="ltr">
                      +{formatDzd(ad.revenueDzd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">تكلفة البضاعة المسلّمة (COGS)</span>
                    <span className="font-mono text-rose-600 tabular-nums" dir="ltr">
                      -{formatDzd(ad.cogsDzd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">تكلفة الشحن المدفوعة للتوصيل</span>
                    <span className="font-mono text-rose-600 tabular-nums" dir="ltr">
                      -{formatDzd(ad.shippingCostDzd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">خسائر الطرود المرتجعة ({ad.returnedOrders} مرتجع)</span>
                    <span className="font-mono text-rose-600 tabular-nums" dir="ltr">
                      -{formatDzd(ad.returnCostDzd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">التغليف وعمولة التأكيد ({ad.shippedOrders} مشحونة)</span>
                    <span className="font-mono text-rose-600 tabular-nums" dir="ltr">
                      -{formatDzd(ad.packagingCostDzd + ad.confirmationCostDzd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">صرف الإعلان في Meta (${ad.spendUsd.toFixed(2)})</span>
                    <span className="font-mono text-rose-600 tabular-nums" dir="ltr">
                      -{formatDzd(ad.spendDzd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-3 text-sm font-bold">
                    <span>الربح الحقيقي الصافي (Real Profit)</span>
                    <span
                      className={cn(
                        "font-mono tabular-nums",
                        ad.realProfitDzd >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400",
                      )}
                      dir="ltr"
                    >
                      {formatDzd(ad.realProfitDzd)}
                    </span>
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="funnel" className="space-y-3">
              <AdFunnelBoxes steps={ad.funnel} />
            </TabsContent>

            <TabsContent value="daily">
              {ad.dailySeries.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">لا توجد سجلات يومية في هذه الفترة.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-start text-xs">التاريخ</TableHead>
                        <TableHead className="text-start text-xs">الصرف</TableHead>
                        <TableHead className="text-start text-xs">زيارات / طلبات / مسلّم</TableHead>
                        <TableHead className="text-start text-xs">تكلفة المسلّم</TableHead>
                        <TableHead className="text-start text-xs">الربح الحقيقي</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ad.dailySeries.map((d) => (
                        <TableRow key={d.date}>
                          <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                            {d.date}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                            {formatDzd(d.spendDzd)}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                            {d.visits} / {d.orders} / {d.deliveredOrders}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold tabular-nums" dir="ltr">
                            {d.costPerDeliveredDzd !== null ? formatDzd(d.costPerDeliveredDzd) : "—"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "font-mono text-xs font-bold tabular-nums",
                              d.realProfitDzd >= 0 ? "text-emerald-600" : "text-rose-600",
                            )}
                            dir="ltr"
                          >
                            {formatDzd(d.realProfitDzd)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="wilayas">
              {ad.wilayaBreakdown.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">لا توجد طلبيات موزعة حسب الولاية بعد.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-start text-xs">الولاية</TableHead>
                        <TableHead className="text-start text-xs">الطلبيات</TableHead>
                        <TableHead className="text-start text-xs">المسلّم / المرتجع</TableHead>
                        <TableHead className="text-start text-xs">نسبة التسليم</TableHead>
                        <TableHead className="text-start text-xs">الإيراد</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ad.wilayaBreakdown.map((w) => (
                        <TableRow key={w.wilayaLabel}>
                          <TableCell className="text-xs font-medium">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3 text-muted-foreground" />
                              {w.wilayaLabel}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                            {w.orders}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                            {w.deliveredOrders} / {w.returnedOrders}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                            {w.deliveryRatePct !== null ? `${w.deliveryRatePct}%` : "—"}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold tabular-nums" dir="ltr">
                            {formatDzd(w.revenueDzd)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}
