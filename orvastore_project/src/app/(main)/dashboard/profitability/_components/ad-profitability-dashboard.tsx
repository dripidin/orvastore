"use client";

import * as React from "react";

import Link from "next/link";

import {
  ArrowUpDown,
  Cable,
  Calculator,
  Download,
  Filter,
  Globe2,
  Image as ImageIcon,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

import { ProfitabilityCostsBar } from "@/app/(main)/dashboard/ecommerce/_components/profitability-costs-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import {
  type AdProfitabilityRangePreset,
  type AdProfitabilityReport,
  type AdProfitabilityRow,
  sortAdProfitabilityRows,
} from "@/lib/analytics/ad-profitability-engine";
import type { ProfitabilitySettingsConfig } from "@/lib/analytics/profitability-config";
import { formatDzd, orvaFetch } from "@/lib/orva-api";
import { sanitizeCsvCell } from "@/lib/security/html-csv-sanitize";
import { serializeUnsaved } from "@/lib/ui/unsaved";
import { cn } from "@/lib/utils";

import { AdDetailDrawer, AdFunnelBoxes, AdGuardrailBadgePill } from "./ad-detail-drawer";

type SortColumn = "delivered_cpa_asc" | "real_profit_desc" | "spend_desc" | "delivered_desc" | "meta_cpa_asc";

const RANGE_PRESETS: Array<{ id: AdProfitabilityRangePreset; label: string }> = [
  { id: "today", label: "اليوم" },
  { id: "7d", label: "7 أيام" },
  { id: "30d", label: "30 يوماً" },
  { id: "90d", label: "90 يوماً" },
  { id: "custom", label: "مخصص" },
];

function formatPct(val: number | null): string {
  return val !== null && Number.isFinite(val) ? `${val}%` : "—";
}

export function AdProfitabilityDashboard({
  profSettings,
  savedSettingsSnapshot,
  isSavingSettings,
  onChangeProfSettings,
  onSaveProfSettings,
  onAfterSync,
}: {
  profSettings: ProfitabilitySettingsConfig;
  savedSettingsSnapshot: string;
  isSavingSettings: boolean;
  onChangeProfSettings: (next: ProfitabilitySettingsConfig) => void;
  onSaveProfSettings: (next: ProfitabilitySettingsConfig) => Promise<void>;
  onAfterSync?: () => void;
}) {
  const [rangePreset, setRangePreset] = React.useState<AdProfitabilityRangePreset>("30d");
  const [customFrom, setCustomFrom] = React.useState<string>("");
  const [customTo, setCustomTo] = React.useState<string>("");
  const [campaignFilter, setCampaignFilter] = React.useState<string>("all");
  const [productFilter, setProductFilter] = React.useState<string>("all");
  const [sortCol, setSortCol] = React.useState<SortColumn>("delivered_cpa_asc");

  const [report, setReport] = React.useState<AdProfitabilityReport | null>(null);
  const [metaConfigured, setMetaConfigured] = React.useState<boolean>(false);
  const [lastSyncedAtUtc, setLastSyncedAtUtc] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(true);
  const [isSyncing, setIsSyncing] = React.useState<boolean>(false);
  const [selectedAd, setSelectedAd] = React.useState<AdProfitabilityRow | null>(null);

  const fetchReport = React.useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ range: rangePreset });
      if (rangePreset === "custom") {
        if (customFrom) params.set("from", customFrom);
        if (customTo) params.set("to", customTo);
      }
      const res = await orvaFetch(`/api/dashboard/ads/?${params.toString()}`);
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        metaConfigured?: boolean;
        lastSyncedAtUtc?: string | null;
        report?: AdProfitabilityReport;
      } | null;
      if (json?.success && json.report) {
        setReport(json.report);
        setMetaConfigured(Boolean(json.metaConfigured));
        setLastSyncedAtUtc(json.lastSyncedAtUtc ?? null);
        if (!customFrom) setCustomFrom(json.report.since);
        if (!customTo) setCustomTo(json.report.until);
      }
    } catch {
      // keep previous snapshot
    } finally {
      setIsLoading(false);
    }
  }, [rangePreset, customFrom, customTo]);

  React.useEffect(() => {
    if (rangePreset === "custom" && (!customFrom || !customTo)) return;
    void fetchReport();
  }, [fetchReport, rangePreset, customFrom, customTo]);

  const handleSyncMetaNow = async () => {
    setIsSyncing(true);
    try {
      const days = rangePreset === "90d" ? 90 : rangePreset === "30d" ? 30 : 7;
      const res = await orvaFetch("/api/sync/meta-ads/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          rangePreset === "custom" && customFrom && customTo ? { since: customFrom, until: customTo } : { days },
        ),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        upsertedSpendRows?: number;
        upsertedAdsCount?: number;
        error?: string;
      } | null;

      if (json?.success) {
        toast.add({
          title: "اكتملت مزامنة Meta Ads اليومية",
          description: `تم تحديث ${json.upsertedSpendRows ?? 0} سجل صرف يومي و${json.upsertedAdsCount ?? 0} إعلان.`,
          type: "success",
        });
        await fetchReport();
        onAfterSync?.();
      } else {
        toast.add({
          title: "تعذر مزامنة Meta Ads",
          description: json?.error ?? "تأكد من ربط صلاحية ads_read في البوابات الزمنية.",
          type: "error",
        });
      }
    } catch {
      toast.add({ title: "تعذر الاتصال بخادم المزامنة", type: "error" });
    } finally {
      setIsSyncing(false);
    }
  };

  const campaignOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const ad of report?.ads ?? []) {
      if (ad.campaignId) {
        map.set(ad.campaignId, ad.campaignName || ad.campaignId);
      }
    }
    return Array.from(map.entries());
  }, [report?.ads]);

  const filteredAndSortedAds = React.useMemo(() => {
    const source = (report?.ads ?? []).filter((row) => {
      if (campaignFilter !== "all") {
        if (row.campaignId !== campaignFilter) return false;
      }
      if (productFilter !== "all") {
        if (row.matchedProductId !== productFilter) return false;
      }
      return true;
    });

    if (sortCol === "delivered_cpa_asc") {
      return sortAdProfitabilityRows(source);
    }

    return [...source].sort((a, b) => {
      if (a.isOrganicBucket !== b.isOrganicBucket) return a.isOrganicBucket ? 1 : -1;
      if (sortCol === "real_profit_desc") return b.realProfitDzd - a.realProfitDzd;
      if (sortCol === "spend_desc") return b.spendDzd - a.spendDzd;
      if (sortCol === "delivered_desc") return b.deliveredOrders - a.deliveredOrders;
      if (sortCol === "meta_cpa_asc") {
        if (a.metaCpaDzd === null && b.metaCpaDzd === null) return 0;
        if (a.metaCpaDzd === null) return 1;
        if (b.metaCpaDzd === null) return -1;
        return a.metaCpaDzd - b.metaCpaDzd;
      }
      return 0;
    });
  }, [report?.ads, campaignFilter, productFilter, sortCol]);

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      "Ad ID",
      "Ad Name",
      "Campaign",
      "Spend (DZD)",
      "Spend (USD)",
      "Visits",
      "Orders",
      "Confirmed",
      "Delivered",
      "Revenue (DZD)",
      "Conversion %",
      "Confirmation %",
      "Delivery %",
      "Meta CPA (DZD)",
      "Cost Per Delivered (DZD)",
      "Real Profit (DZD)",
      "CPA vs Avg %",
      "Badges",
    ];
    const lines = [headers.join(",")];
    for (const r of filteredAndSortedAds) {
      lines.push(
        [
          sanitizeCsvCell(r.adId ?? "organic_unknown"),
          sanitizeCsvCell(r.adName),
          sanitizeCsvCell(r.campaignName ?? ""),
          r.spendDzd,
          r.spendUsd,
          r.visits,
          r.orders,
          r.confirmedOrders,
          r.deliveredOrders,
          r.revenueDzd,
          r.conversionRatePct ?? "",
          r.confirmationRatePct ?? "",
          r.deliveryRatePct ?? "",
          r.metaCpaDzd ?? "",
          r.costPerDeliveredDzd ?? "",
          r.realProfitDzd,
          r.cpaVsAvgPct ?? "",
          sanitizeCsvCell(r.badges.map((b) => b.labelEn).join(" | ")),
        ].join(","),
      );
    }
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `orva-ad-profitability-${report.since}-to-${report.until}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const ov = report?.overview;

  return (
    <div className="space-y-5" dir="rtl">
      {/* Sticky Filter & Sync Header Bar */}
      <div className="flex flex-col gap-3 rounded-xl border bg-card/90 p-3.5 shadow-2xs backdrop-blur-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_PRESETS.map((p) => (
            <Button
              key={p.id}
              type="button"
              size="sm"
              variant={rangePreset === p.id ? "default" : "outline"}
              onClick={() => setRangePreset(p.id)}
              className="h-8 px-3 text-xs"
            >
              {p.label}
            </Button>
          ))}

          {rangePreset === "custom" && (
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                dir="ltr"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label="من تاريخ"
                className="h-8 w-36 font-mono text-xs"
              />
              <span className="text-xs text-muted-foreground">←</span>
              <Input
                type="date"
                dir="ltr"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label="إلى تاريخ"
                className="h-8 w-36 font-mono text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Filter className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <select
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              aria-label="تصفية حسب الحملة"
              className="h-8 max-w-[180px] rounded-md border bg-background px-2.5 text-xs"
            >
              <option value="all">كل الحملات</option>
              {campaignOptions.map(([cid, cname]) => (
                <option key={cid} value={cid}>
                  {cname}
                </option>
              ))}
            </select>

            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              aria-label="تصفية حسب المنتج"
              className="h-8 max-w-[180px] rounded-md border bg-background px-2.5 text-xs"
            >
              <option value="all">كل المنتجات</option>
              {(report?.productBreakEvens ?? []).map((p) => (
                <option key={p.productId} value={p.productId}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={!report}
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="size-3.5" />
            <span>CSV</span>
          </Button>

          {metaConfigured ? (
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={isSyncing}
              onClick={() => void handleSyncMetaNow()}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <RefreshCw className={cn("size-3.5", isSyncing && "animate-spin")} />
              <span>مزامنة Meta الآن</span>
            </Button>
          ) : (
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/gateways?gw=meta" />}
              size="sm"
              variant="default"
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <Cable className="size-3.5" />
              <span>ربط Meta Ads</span>
            </Button>
          )}
        </div>
      </div>

      {/* Timezone & Attribution Disclosure */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
        <span>
          النطاق النشط:{" "}
          <strong className="font-mono text-foreground" dir="ltr">
            {report ? `${report.since} → ${report.until}` : "..."}
          </strong>{" "}
          · توقيت الأعمال: <strong className="text-foreground">Africa/Algiers</strong> (نسبة الطلب لتاريخ التسجيل
          الدائم).
        </span>
        <span>
          {lastSyncedAtUtc
            ? `آخر مزامنة ad_spend_daily: ${new Date(lastSyncedAtUtc).toLocaleTimeString("ar-DZ", { hour: "2-digit", minute: "2-digit" })}`
            : "المزامنة الدورية: كل ساعة تلقائياً + يدوية فورية"}
        </span>
      </div>

      {/* Collapsible Costs & FX Bar (with canonical 3-point unsaved glow) */}
      <ProfitabilityCostsBar
        settings={profSettings}
        adAccountCurrency="USD"
        isDirty={serializeUnsaved(profSettings) !== savedSettingsSnapshot}
        isSaving={isSavingSettings}
        onChange={onChangeProfSettings}
        onSave={onSaveProfSettings}
      />

      {/* 6 Decision-First Overview KPI Cards */}
      {isLoading && !ov ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {(["k1", "k2", "k3", "k4", "k5", "k6"] as const).map((k) => (
            <Skeleton key={k} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : ov ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Card className="min-w-0 shadow-2xs">
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px]">إجمالي الصرف (Spend)</CardDescription>
              <CardTitle className="font-mono text-base font-bold tabular-nums sm:text-lg" dir="ltr">
                {formatDzd(ov.totalSpendDzd)}
              </CardTitle>
            </CardHeader>
            <CardContent
              className="px-3.5 pb-3 pt-0 font-mono text-[11px] text-muted-foreground tabular-nums"
              dir="ltr"
            >
              ${ov.totalSpendUsd.toFixed(2)} USD
            </CardContent>
          </Card>

          <Card className="min-w-0 shadow-2xs">
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px]">الطلبيات المسلّمة</CardDescription>
              <CardTitle className="font-mono text-base font-bold tabular-nums sm:text-lg" dir="ltr">
                {ov.deliveredOrders.toLocaleString("fr-DZ")}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3.5 pb-3 pt-0 text-[11px] text-muted-foreground">
              تأكيد {formatPct(ov.confirmationRatePct)} · تسليم {formatPct(ov.deliveryRatePct)}
            </CardContent>
          </Card>

          <Card className="min-w-0 shadow-2xs">
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px]">الإيراد المحصّل</CardDescription>
              <CardTitle className="font-mono text-base font-bold tabular-nums sm:text-lg" dir="ltr">
                {formatDzd(ov.revenueDzd)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3.5 pb-3 pt-0 text-[11px] text-muted-foreground">
              متوسط الطلب: {ov.aovDzd !== null ? formatDzd(ov.aovDzd) : "—"}
            </CardContent>
          </Card>

          <Card className="min-w-0 border-primary/25 bg-primary/[0.02] shadow-2xs">
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px] font-semibold text-foreground">
                تكلفة الطلب المسلّم
              </CardDescription>
              <CardTitle className="font-mono text-base font-extrabold text-primary tabular-nums sm:text-lg" dir="ltr">
                {ov.avgCostPerDeliveredDzd !== null ? formatDzd(ov.avgCostPerDeliveredDzd) : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3.5 pb-3 pt-0 text-[11px] text-muted-foreground">
              Meta CPA: {ov.overallMetaCpaDzd !== null ? formatDzd(ov.overallMetaCpaDzd) : "—"}
            </CardContent>
          </Card>

          <Card className="min-w-0 shadow-2xs">
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px] font-semibold text-foreground">
                الربح الحقيقي الصافي
              </CardDescription>
              <CardTitle
                className={cn(
                  "font-mono text-base font-extrabold tabular-nums sm:text-lg",
                  ov.realProfitDzd >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
                )}
                dir="ltr"
              >
                {formatDzd(ov.realProfitDzd)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3.5 pb-3 pt-0 text-[11px] text-muted-foreground">
              الهامش: {formatPct(ov.profitMarginPct)}
            </CardContent>
          </Card>

          <Card className="min-w-0 shadow-2xs">
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px]">زيارة ← مسلّم</CardDescription>
              <CardTitle className="font-mono text-base font-bold tabular-nums sm:text-lg" dir="ltr">
                {formatPct(ov.visitToDeliveredPct)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3.5 pb-3 pt-0 text-[11px] text-muted-foreground">
              {ov.totalVisits.toLocaleString("fr-DZ")} زيارة · {ov.totalOrders.toLocaleString("fr-DZ")} طلب
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Main Per-Ad Profitability Table */}
      <Card className="overflow-hidden shadow-xs">
        <CardHeader className="flex flex-col gap-2 border-b bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-bold">
              <TrendingUp className="size-4 text-primary" />
              <span>جدول ربحية الإعلانات حسب الطلب المسلّم (Per-Ad Profitability)</span>
            </CardTitle>
            <CardDescription className="mt-0.5 text-xs">
              مرتّب افتراضياً حسب أقل تكلفة للطلب المسلّم (Cost Per Delivered ASC) — اضغط على أي إعلان لعرض القمع ومعادلة
              الربح وتوزيع الولايات.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <select
              value={sortCol}
              onChange={(e) => setSortCol(e.target.value as SortColumn)}
              aria-label="ترتيب الإعلانات"
              className="h-8 rounded-md border bg-background px-2.5 text-xs"
            >
              <option value="delivered_cpa_asc">الأفضل: أقل تكلفة مسلّم (ASC)</option>
              <option value="real_profit_desc">الأعلى ربحاً صافياً (DESC)</option>
              <option value="spend_desc">الأعلى صرفاً (DESC)</option>
              <option value="delivered_desc">الأكثر تسليماً (DESC)</option>
              <option value="meta_cpa_asc">أقل Meta CPA (ASC)</option>
            </select>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading && filteredAndSortedAds.length === 0 ? (
            <div className="space-y-2 p-4">
              {(["r1", "r2", "r3", "r4"] as const).map((r) => (
                <Skeleton key={r} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : filteredAndSortedAds.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <p className="text-sm font-semibold text-foreground">لا توجد بيانات إعلانات أو طلبيات في هذه الفترة</p>
              <p className="max-w-md text-xs text-muted-foreground">
                اربط حساب Meta Ads بصلاحية ads_read لمزامنة الصرف اليومي تلقائياً، أو وسّع النطاق الزمني.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30 text-[11px]">
                    <TableHead className="min-w-[240px] text-right">الإعلان (Ad)</TableHead>
                    <TableHead className="text-right">الصرف</TableHead>
                    <TableHead className="text-right">الزيارات</TableHead>
                    <TableHead className="text-right">مسجل / مؤكد / مسلّم</TableHead>
                    <TableHead className="text-right">تحويل / تأكيد / تسليم</TableHead>
                    <TableHead className="text-right text-muted-foreground">Meta CPA</TableHead>
                    <TableHead className="text-right font-bold text-foreground">تكلفة المسلّم ↑</TableHead>
                    <TableHead className="text-right">الإيراد</TableHead>
                    <TableHead className="text-right font-bold text-foreground">الربح الحقيقي</TableHead>
                    <TableHead className="text-right">مقابل المتوسط</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAndSortedAds.map((row) => {
                    const overBreakEven =
                      row.costPerDeliveredDzd !== null &&
                      row.breakEvenDeliveredCpaDzd !== null &&
                      row.breakEvenDeliveredCpaDzd > 0 &&
                      row.costPerDeliveredDzd > row.breakEvenDeliveredCpaDzd;

                    return (
                      <TableRow
                        key={row.adKey}
                        onClick={() => setSelectedAd(row)}
                        className={cn(
                          "cursor-pointer transition-colors hover:bg-muted/40",
                          row.isOrganicBucket && "bg-muted/15",
                        )}
                      >
                        {/* 1. Ad Thumbnail + Name + Badges */}
                        <TableCell className="py-2.5">
                          <div className="flex items-start gap-2.5">
                            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                              {row.thumbnailUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={row.thumbnailUrl} alt={row.adName} className="size-full object-cover" />
                              ) : row.isOrganicBucket ? (
                                <Globe2 className="size-4 text-muted-foreground" />
                              ) : (
                                <ImageIcon className="size-4 text-muted-foreground" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-foreground">{row.adName}</span>
                                {row.isOrganicBucket && (
                                  <Badge variant="secondary" className="text-[10px]">
                                    Organic / Unknown
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                {row.campaignName || (row.adId ? `Ad #${row.adId}` : "بدون معرّف إعلان")}
                              </div>
                              {row.badges.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {row.badges.map((b) => (
                                    <AdGuardrailBadgePill key={b.id} badge={b} />
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {/* 2. Spend */}
                        <TableCell className="py-2.5">
                          <div className="font-mono text-xs font-semibold tabular-nums" dir="ltr">
                            {row.isOrganicBucket ? "—" : formatDzd(row.spendDzd)}
                          </div>
                          {!row.isOrganicBucket && (
                            <>
                              <div className="font-mono text-[10px] text-muted-foreground tabular-nums" dir="ltr">
                                ${row.spendUsd.toFixed(2)}
                                {row.spendSharePct !== null ? ` · ${row.spendSharePct}%` : ""}
                              </div>
                              {row.spendSharePct !== null && (
                                <div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full bg-primary"
                                    style={{ width: `${Math.min(100, Math.max(3, row.spendSharePct))}%` }}
                                  />
                                </div>
                              )}
                            </>
                          )}
                        </TableCell>

                        {/* 3. Visits */}
                        <TableCell className="py-2.5 font-mono text-xs tabular-nums" dir="ltr">
                          {row.visits.toLocaleString("fr-DZ")}
                        </TableCell>

                        {/* 4. Orders / Confirmed / Delivered */}
                        <TableCell className="py-2.5">
                          <div className="font-mono text-xs font-semibold tabular-nums" dir="ltr">
                            <span>{row.orders}</span>
                            <span className="mx-1 text-muted-foreground">/</span>
                            <span className="text-blue-600 dark:text-blue-400">{row.confirmedOrders}</span>
                            <span className="mx-1 text-muted-foreground">/</span>
                            <span className="text-emerald-600 dark:text-emerald-400">{row.deliveredOrders}</span>
                          </div>
                          {row.returnedOrders > 0 && (
                            <div className="text-[10px] text-rose-600 dark:text-rose-400">
                              مرتجع: {row.returnedOrders}
                            </div>
                          )}
                        </TableCell>

                        {/* 5. Conversion %, Confirmation %, Delivery % */}
                        <TableCell className="py-2.5">
                          <div
                            className="flex flex-wrap items-center gap-1 font-mono text-[11px] tabular-nums"
                            dir="ltr"
                          >
                            <span className="rounded bg-muted px-1.5 py-0.5" title="نسبة تحويل الزيارات لطلبات">
                              {formatPct(row.conversionRatePct)}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5",
                                row.confirmationRatePct !== null && row.confirmationRatePct < 50
                                  ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                  : "bg-blue-500/10 text-blue-700 dark:text-blue-300",
                              )}
                              title="نسبة التأكيد"
                            >
                              {formatPct(row.confirmationRatePct)}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5",
                                row.deliveryRatePct !== null && row.deliveryRatePct < 60
                                  ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                  : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                              )}
                              title="نسبة التسليم من المؤكد"
                            >
                              {formatPct(row.deliveryRatePct)}
                            </span>
                          </div>
                        </TableCell>

                        {/* 6. Meta CPA (secondary) */}
                        <TableCell className="py-2.5 font-mono text-xs text-muted-foreground tabular-nums" dir="ltr">
                          {row.metaCpaDzd !== null ? formatDzd(row.metaCpaDzd) : "—"}
                        </TableCell>

                        {/* 7. Cost Per Delivered Order (PRIMARY DECISION METRIC) */}
                        <TableCell className="py-2.5">
                          <div
                            className={cn(
                              "font-mono text-xs font-extrabold tabular-nums",
                              row.costPerDeliveredDzd === null
                                ? "text-muted-foreground"
                                : overBreakEven
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-emerald-600 dark:text-emerald-400",
                            )}
                            dir="ltr"
                          >
                            {row.costPerDeliveredDzd !== null ? formatDzd(row.costPerDeliveredDzd) : "—"}
                          </div>
                          {row.breakEvenDeliveredCpaDzd !== null && !row.isOrganicBucket && (
                            <div className="font-mono text-[10px] text-muted-foreground tabular-nums" dir="ltr">
                              تعادل: {formatDzd(row.breakEvenDeliveredCpaDzd)}
                            </div>
                          )}
                        </TableCell>

                        {/* 8. Revenue */}
                        <TableCell className="py-2.5 font-mono text-xs font-medium tabular-nums" dir="ltr">
                          {formatDzd(row.revenueDzd)}
                        </TableCell>

                        {/* 9. Real Profit */}
                        <TableCell className="py-2.5">
                          <div
                            className={cn(
                              "font-mono text-xs font-extrabold tabular-nums",
                              row.realProfitDzd > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : row.realProfitDzd < 0
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-muted-foreground",
                            )}
                            dir="ltr"
                          >
                            {formatDzd(row.realProfitDzd)}
                          </div>
                          {row.profitMarginPct !== null && (
                            <div className="font-mono text-[10px] text-muted-foreground tabular-nums" dir="ltr">
                              هامش {row.profitMarginPct}%
                            </div>
                          )}
                        </TableCell>

                        {/* 10. CPA vs Average % */}
                        <TableCell className="py-2.5 font-mono text-xs font-semibold tabular-nums" dir="ltr">
                          {row.cpaVsAvgPct === null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span
                              className={cn(
                                row.cpaVsAvgPct <= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400",
                              )}
                            >
                              {row.cpaVsAvgPct > 0 ? `+${row.cpaVsAvgPct}%` : `${row.cpaVsAvgPct}%`}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bottom Tabbed Analytical Sections: Funnel + Break-Even per Product */}
      {report && (
        <Tabs defaultValue="funnel" dir="rtl" className="space-y-3">
          <TabsList>
            <TabsTrigger value="funnel" className="gap-1.5 text-xs">
              <ShieldCheck className="size-3.5" />
              <span>قمع التحويل الكلي (Visits → Delivered)</span>
            </TabsTrigger>
            <TabsTrigger value="breakeven" className="gap-1.5 text-xs">
              <Calculator className="size-3.5" />
              <span>سقف تكلفة الطلب المسلّم للتعادل لكل منتج ({report.productBreakEvens.length})</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="funnel">
            <Card className="p-4">
              <AdFunnelBoxes steps={report.funnel} />
            </Card>
          </TabsContent>

          <TabsContent value="breakeven">
            <Card className="overflow-hidden">
              <CardHeader className="border-b bg-muted/20 px-4 py-3">
                <CardTitle className="text-sm font-bold">
                  حاسبة نقطة التعادل لتكلفة الطلب المسلّم (Break-Even Delivered CPA per Product)
                </CardTitle>
                <CardDescription className="text-xs">
                  إذا تجاوزت تكلفة الطلب المسلّم للإعلان «سقف التعادل»، فالإعلان يخسر مالاً حتى لو بدا Meta CPA رخيصاً.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="text-xs">
                        <TableHead className="text-right">المنتج</TableHead>
                        <TableHead className="text-right">سعر البيع</TableHead>
                        <TableHead className="text-right">تكلفة البضاعة (COGS)</TableHead>
                        <TableHead className="text-right">الشحن + التغليف + مخصص المرتجع</TableHead>
                        <TableHead className="text-right font-bold text-foreground">
                          سقف التعادل (Break-Even CPA)
                        </TableHead>
                        <TableHead className="text-right text-emerald-700 dark:text-emerald-400">
                          السقف المستهدف (هامش 20%)
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.productBreakEvens.map((p) => {
                        const opsCost =
                          p.avgShippingCostDzd +
                          p.packagingCostDzd +
                          p.confirmationCostDzd +
                          p.returnAllocationPerDeliveredDzd;
                        return (
                          <TableRow key={p.productId}>
                            <TableCell className="text-xs font-semibold">
                              <div>{p.title}</div>
                              <div className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                                {p.sku} · مسلّم: {p.deliveredOrders} · مرتجع: {p.returnedOrders}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums" dir="ltr">
                              {formatDzd(p.sellingPriceDzd)}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-rose-600 tabular-nums" dir="ltr">
                              -{formatDzd(p.unitCogsDzd)}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-rose-600 tabular-nums" dir="ltr">
                              -{formatDzd(opsCost)}
                            </TableCell>
                            <TableCell className="font-mono text-xs font-extrabold tabular-nums" dir="ltr">
                              {formatDzd(p.breakEvenDeliveredCpaDzd)}
                            </TableCell>
                            <TableCell
                              className="font-mono text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400"
                              dir="ltr"
                            >
                              {formatDzd(p.targetDeliveredCpaDzd)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      <AdDetailDrawer ad={selectedAd} open={Boolean(selectedAd)} onOpenChange={(o) => !o && setSelectedAd(null)} />
    </div>
  );
}
