"use client";

import * as React from "react";

import Link from "next/link";

import { AlertTriangle, BarChart3, Bot, CheckCircle2, Coins, ExternalLink, RefreshCw, TrendingUp } from "lucide-react";

import type { MetaAdCampaignSummary, MetaAdsDiagnostics } from "@/app/api/integrations/meta-ads/route";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import {
  type CampaignCostInput,
  type CampaignProfitabilityRow,
  computeCampaignProfitability,
  type LiveMetaEntityInsight,
  type ProfitabilityGroupingLevel,
  type ProfitabilityTimeRange,
} from "@/lib/analytics/campaign-profitability";
import {
  DEFAULT_PROFITABILITY_SETTINGS,
  type ProfitabilitySettingsConfig,
  sanitizeProfitabilitySettings,
} from "@/lib/analytics/profitability-config";
import { formatDzd, type OrvaOrder, orvaFetch } from "@/lib/orva-api";
import { getApiProductsRepository } from "@/lib/repository/api-products-repository";
import type { Product } from "@/lib/repository/product-types";
import { serializeUnsaved } from "@/lib/ui/unsaved";

import { AiMarketingAdvisorDialog } from "./ai-marketing-advisor-dialog";
import { ProfitabilityCostsBar } from "./profitability-costs-bar";

const LEGACY_LOCALSTORAGE_COSTS_KEY = "orva_campaign_costs_v2";

export interface MetaAdsPayloadSnapshot {
  timeRange?: ProfitabilityTimeRange;
  liveApiConnected?: boolean;
  adAccountConfigured?: boolean;
  adAccountId?: string | null;
  adAccountCurrency?: string;
  eurToDzdRate?: number;
  usdToDzdRate?: number;
  liveFetchError?: string | null;
  diagnostics?: MetaAdsDiagnostics;
  lastSyncedAt?: string | null;
  message?: string;
  campaigns?: MetaAdCampaignSummary[];
  liveSpendByKey?: Record<string, number>;
  liveMetaMetaByKey?: Record<string, LiveMetaEntityInsight>;
  returnFeesByWilaya?: Record<number, number>;
}

interface CampaignProfitabilitySectionProps {
  orders: OrvaOrder[];
  isLoading?: boolean;
  initialMetaAdsPayload?: MetaAdsPayloadSnapshot | null;
  initialProfitabilitySettings?: ProfitabilitySettingsConfig | null;
  timeRange?: ProfitabilityTimeRange;
  onTimeRangeChange?: (range: ProfitabilityTimeRange) => void;
}

const TIME_RANGE_LABELS: Record<ProfitabilityTimeRange, string> = {
  today: "اليوم",
  yesterday: "أمس",
  last_7d: "آخر 7 أيام",
  last_14d: "آخر 14 يوماً",
  last_30d: "آخر 30 يوماً",
  this_month: "هذا الشهر",
  all: "كل الفترة",
};

function AdSpendSourceBadge({ source }: { source: CampaignProfitabilityRow["adSpendSource"] }) {
  if (source === "meta_api") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
      >
        Meta API
      </Badge>
    );
  }
  if (source === "manual") {
    return (
      <Badge
        variant="outline"
        className="border-blue-500/30 bg-blue-500/10 text-[10px] text-blue-700 dark:text-blue-300"
      >
        يدوي محفوظ
      </Badge>
    );
  }
  if (source === "product_link") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
      >
        ربط المنتج
      </Badge>
    );
  }
  if (source === "meta_estimate") {
    return (
      <Badge variant="outline" className="text-[10px] text-muted-foreground">
        CPA المنتج
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-[10px] text-muted-foreground">
      غير مربوط
    </Badge>
  );
}

export function CampaignProfitabilitySection({
  orders,
  isLoading = false,
  initialMetaAdsPayload = null,
  initialProfitabilitySettings = null,
  timeRange: controlledTimeRange,
  onTimeRangeChange,
}: CampaignProfitabilitySectionProps) {
  const [internalTimeRange, setInternalTimeRange] = React.useState<ProfitabilityTimeRange>("last_7d");
  const activeTimeRange = controlledTimeRange ?? internalTimeRange;
  const [groupLevel, setGroupLevel] = React.useState<ProfitabilityGroupingLevel>("campaign");

  const [products, setProducts] = React.useState<Product[]>([]);
  const [returnFeesByWilaya, setReturnFeesByWilaya] = React.useState<Record<number, number>>(
    initialMetaAdsPayload?.returnFeesByWilaya ?? {},
  );
  const [settings, setSettings] = React.useState<ProfitabilitySettingsConfig>(
    initialProfitabilitySettings ?? DEFAULT_PROFITABILITY_SETTINGS,
  );
  const [savedSettingsSnapshot, setSavedSettingsSnapshot] = React.useState<string>(() =>
    serializeUnsaved(initialProfitabilitySettings ?? DEFAULT_PROFITABILITY_SETTINGS),
  );
  const [metaAds, setMetaAds] = React.useState<MetaAdsPayloadSnapshot | null>(initialMetaAdsPayload);
  const [isSyncingMeta, setIsSyncingMeta] = React.useState(false);
  const [isSavingSettings, setIsSavingSettings] = React.useState(false);
  const [advisorOpen, setAdvisorOpen] = React.useState(false);
  const [editingKey, setEditingKey] = React.useState<string | null>(null);
  const [editingSpendValue, setEditingSpendValue] = React.useState("");

  React.useEffect(() => {
    if (initialMetaAdsPayload) {
      setMetaAds(initialMetaAdsPayload);
      if (initialMetaAdsPayload.returnFeesByWilaya) {
        setReturnFeesByWilaya(initialMetaAdsPayload.returnFeesByWilaya);
      }
    }
  }, [initialMetaAdsPayload]);

  React.useEffect(() => {
    if (initialProfitabilitySettings) {
      setSettings(initialProfitabilitySettings);
      setSavedSettingsSnapshot(serializeUnsaved(initialProfitabilitySettings));
    }
  }, [initialProfitabilitySettings]);

  const persistProfitabilitySettings = React.useCallback(
    async (nextConfig: ProfitabilitySettingsConfig, silent = false) => {
      setIsSavingSettings(true);
      try {
        const res = await orvaFetch("/api/admin-settings/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profitability: nextConfig }),
        });
        const json = (await res.json()) as {
          success?: boolean;
          message?: string;
          settings?: { profitability?: ProfitabilitySettingsConfig };
        };
        if (json.success && json.settings?.profitability) {
          const saved = sanitizeProfitabilitySettings(json.settings.profitability);
          setSettings(saved);
          setSavedSettingsSnapshot(serializeUnsaved(saved));
          if (!silent) toast.add({ title: "تم حفظ إعدادات وتكاليف الربحية في قاعدة البيانات.", type: "success" });
        } else if (!silent) {
          toast.add({ title: json.message ?? "تعذر حفظ إعدادات الربحية.", type: "error" });
        }
      } catch {
        if (!silent) toast.add({ title: "حدث خطأ أثناء الاتصال بالخادم.", type: "error" });
      } finally {
        setIsSavingSettings(false);
      }
    },
    [],
  );

  // Load products, synced courier return tariffs & persisted profitability settings + legacy localStorage migration
  React.useEffect(() => {
    let active = true;

    getApiProductsRepository()
      .getProducts()
      .then((prods) => {
        if (active && Array.isArray(prods)) {
          setProducts(prods);
        }
      })
      .catch(() => undefined);

    if (!initialProfitabilitySettings) {
      orvaFetch("/api/admin-settings/")
        .then((r) => r.json())
        .then((json) => {
          if (!active || !json?.success) return;
          const dbProf = sanitizeProfitabilitySettings(json.settings?.profitability);

          // One-time migration from legacy localStorage key if DB campaigns map is still empty
          if (typeof window !== "undefined" && Object.keys(dbProf.campaigns).length === 0) {
            try {
              const legacyRaw = window.localStorage.getItem(LEGACY_LOCALSTORAGE_COSTS_KEY);
              if (legacyRaw) {
                const parsed = JSON.parse(legacyRaw) as Record<string, Partial<CampaignCostInput>>;
                const migrated = sanitizeProfitabilitySettings({ ...dbProf, campaigns: parsed });
                setSettings(migrated);
                setSavedSettingsSnapshot(serializeUnsaved(migrated));
                window.localStorage.removeItem(LEGACY_LOCALSTORAGE_COSTS_KEY);
                void persistProfitabilitySettings(migrated, true);
                return;
              }
            } catch {
              // ignore corrupt legacy storage
            }
          }

          setSettings(dbProf);
          setSavedSettingsSnapshot(serializeUnsaved(dbProf));
        })
        .catch(() => undefined);
    }

    return () => {
      active = false;
    };
  }, [initialProfitabilitySettings, persistProfitabilitySettings]);

  const fetchMetaAdsSnapshot = React.useCallback(
    async (range: ProfitabilityTimeRange, eurRate?: number, usdRate?: number) => {
      setIsSyncingMeta(true);
      try {
        const params = new URLSearchParams({ timeRange: range });
        if (eurRate && eurRate > 0) params.set("eurToDzdRate", String(eurRate));
        if (usdRate && usdRate > 0) params.set("usdToDzdRate", String(usdRate));
        const res = await orvaFetch(`/api/integrations/meta-ads/?${params.toString()}`);
        const json = (await res.json()) as MetaAdsPayloadSnapshot & { success?: boolean };
        if (json?.success) {
          setMetaAds(json);
          if (json.returnFeesByWilaya && typeof json.returnFeesByWilaya === "object") {
            setReturnFeesByWilaya(json.returnFeesByWilaya);
          }
        }
      } catch {
        // non-blocking
      } finally {
        setIsSyncingMeta(false);
      }
    },
    [],
  );

  // Sync Meta Ads insights whenever standalone section mounts or timeRange changes
  React.useEffect(() => {
    if (initialMetaAdsPayload && initialMetaAdsPayload.timeRange === activeTimeRange) return;
    void fetchMetaAdsSnapshot(activeTimeRange, settings.eurToDzdRate, settings.usdToDzdRate);
  }, [activeTimeRange, fetchMetaAdsSnapshot, initialMetaAdsPayload, settings.eurToDzdRate, settings.usdToDzdRate]);

  const handleTimeRangeChange = (next: string) => {
    const casted = next as ProfitabilityTimeRange;
    if (onTimeRangeChange) {
      onTimeRangeChange(casted);
    } else {
      setInternalTimeRange(casted);
    }
  };

  const costConfigs = React.useMemo(() => {
    const out: Record<string, Partial<CampaignCostInput>> = {};
    for (const [k, v] of Object.entries(settings.campaigns)) {
      out[k] = {
        ...v,
        isManualOverride: typeof v.adSpendDzd === "number",
      };
    }
    return out;
  }, [settings.campaigns]);

  const rows = React.useMemo(
    () =>
      computeCampaignProfitability(
        orders,
        costConfigs,
        {
          unitCogsDzd: settings.defaultUnitCogsDzd,
          packagingCostDzd: settings.defaultPackagingCostDzd,
          confirmationCommissionDzd: settings.confirmationCommissionDzd,
          returnShippingLossDzd: settings.defaultReturnShippingLossDzd,
          estimatedMetaCpaDzd: 0,
        },
        products,
        returnFeesByWilaya,
        {
          timeRange: activeTimeRange,
          groupLevel,
          liveMetaSpendByKey: metaAds?.liveSpendByKey,
          liveMetaMetaByKey: metaAds?.liveMetaMetaByKey,
          packagingCostDzd: settings.defaultPackagingCostDzd,
          confirmationCommissionDzd: settings.confirmationCommissionDzd,
          defaultUnitCogsDzd: settings.defaultUnitCogsDzd,
          defaultReturnShippingLossDzd: settings.defaultReturnShippingLossDzd,
        },
      ),
    [
      orders,
      costConfigs,
      settings,
      products,
      returnFeesByWilaya,
      activeTimeRange,
      groupLevel,
      metaAds?.liveSpendByKey,
      metaAds?.liveMetaMetaByKey,
    ],
  );

  const totals = React.useMemo(() => {
    const base = rows.reduce(
      (acc, r) => ({
        orders: acc.orders + r.totalOrders,
        confirmed: acc.confirmed + r.confirmedOrders,
        inFlight: acc.inFlight + r.inFlightOrders,
        redexMatched: acc.redexMatched + r.redexMatchedOrders,
        delivered: acc.delivered + r.deliveredOrders,
        returned: acc.returned + r.returnedOrders,
        revenue: acc.revenue + r.deliveredProductRevenueDzd,
        adSpend: acc.adSpend + r.adSpendDzd,
        cogs: acc.cogs + r.totalCogsDzd,
        packaging: acc.packaging + r.totalPackagingCostDzd,
        confirmation: acc.confirmation + r.totalConfirmationCostDzd,
        returnLoss: acc.returnLoss + r.totalReturnLossDzd,
        realizedNetProfit: acc.realizedNetProfit + r.realizedNetProfitDzd,
        projectedNetProfit: acc.projectedNetProfit + r.projectedNetProfitDzd,
        missingCogsCount: acc.missingCogsCount + r.missingCogsCount,
      }),
      {
        orders: 0,
        confirmed: 0,
        inFlight: 0,
        redexMatched: 0,
        delivered: 0,
        returned: 0,
        revenue: 0,
        adSpend: 0,
        cogs: 0,
        packaging: 0,
        confirmation: 0,
        returnLoss: 0,
        realizedNetProfit: 0,
        projectedNetProfit: 0,
        missingCogsCount: 0,
      },
    );
    const confirmationRatePct = base.orders > 0 ? Math.round((base.confirmed / base.orders) * 100) : 0;
    const outcomes = base.delivered + base.returned;
    const deliveryRatePct = outcomes > 0 ? Math.round((base.delivered / outcomes) * 100) : 0;
    const roas = base.adSpend > 0 ? Number((base.revenue / base.adSpend).toFixed(2)) : null;
    const cpd = base.adSpend > 0 && base.delivered > 0 ? Math.round(base.adSpend / base.delivered) : null;
    return { ...base, confirmationRatePct, deliveryRatePct, roas, cpd };
  }, [rows]);

  const handleSaveManualRowSpend = async (campaignKey: string) => {
    const parsed = Math.max(0, Math.round(Number(editingSpendValue || 0)));
    const nextConfig: ProfitabilitySettingsConfig = {
      ...settings,
      campaigns: {
        ...settings.campaigns,
        [campaignKey]: {
          ...settings.campaigns[campaignKey],
          adSpendDzd: parsed,
        },
      },
    };
    setSettings(nextConfig);
    setEditingKey(null);
    await persistProfitabilitySettings(nextConfig);
  };

  const handleClearManualRowSpend = async (campaignKey: string) => {
    const nextCampaigns = { ...settings.campaigns };
    if (nextCampaigns[campaignKey]) {
      const { adSpendDzd: _, ...rest } = nextCampaigns[campaignKey];
      if (Object.keys(rest).length === 0) {
        delete nextCampaigns[campaignKey];
      } else {
        nextCampaigns[campaignKey] = rest;
      }
    }
    const nextConfig: ProfitabilitySettingsConfig = { ...settings, campaigns: nextCampaigns };
    setSettings(nextConfig);
    setEditingKey(null);
    await persistProfitabilitySettings(nextConfig);
  };

  const adCurrency = metaAds?.adAccountCurrency || "EUR";
  const diag = metaAds?.diagnostics;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <ReuiBadge variant="primary-light" size="lg" className="gap-1.5">
            <BarChart3 className="size-3" />
            <span>{TIME_RANGE_LABELS[activeTimeRange]}</span>
          </ReuiBadge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={activeTimeRange}
            onValueChange={(val) => {
              if (val) handleTimeRangeChange(val);
            }}
          >
            <SelectTrigger className="h-8 w-full text-xs sm:w-36">
              <SelectValue placeholder="الفترة" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(TIME_RANGE_LABELS).map(([val, label]) => (
                <SelectItem key={val} value={val} className="text-xs">
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSyncingMeta}
            onClick={() => void fetchMetaAdsSnapshot(activeTimeRange, settings.eurToDzdRate, settings.usdToDzdRate)}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${isSyncingMeta ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setAdvisorOpen(true)}
            className="h-8 gap-1.5 text-xs"
          >
            <Bot className="size-3.5" />
            <span>المستشار</span>
          </Button>
        </div>
      </div>

      {/* Missing Purchase Cost Warning */}
      {totals.missingCogsCount > 0 && (
        <Alert className="border-amber-500/40 bg-amber-500/10 py-2.5 text-start">
          <AlertTriangle className="size-4 text-amber-600" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-amber-800 text-xs dark:text-amber-200/90">
            <span>{totals.missingCogsCount} طلبية بدون تكلفة شراء.</span>
            <Link
              href="/dashboard/products"
              className={`${buttonVariants({ size: "xs", variant: "outline" })} gap-1 border-amber-500/40`}
            >
              <span>تحديث التكلفة</span>
              <ExternalLink className="size-3" />
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {/* Meta Ads Marketing API Credential Status */}
      {diag && !metaAds?.liveApiConnected && (
        <Alert className="border-border bg-muted/40 py-2.5 text-start">
          <Coins className="size-4 text-muted-foreground" />
          <AlertTitle className="font-semibold text-xs">
            {diag.tokenConfigStatus === "permission_denied"
              ? "صلاحية ads_read مفقودة"
              : metaAds?.adAccountId
                ? `الحساب مربوط (${metaAds.adAccountId}) — ينتظر رمز ads_read`
                : "Meta Ads غير متصل"}
          </AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>
              {diag.missingEnvVars.length > 0
                ? "فعّل OAuth أو أضف رمز ads_read لقراءة الصرف الحقيقي. يمكنك أيضاً التعديل اليدوي لكل صف."
                : metaAds?.liveFetchError || "تحقق من صلاحية الرمز (ads_read) ومعرّف الحساب."}
            </span>
            <Link
              href="/dashboard/gateways?gw=meta"
              className={`${buttonVariants({ size: "xs", variant: "outline" })} shrink-0 gap-1`}
            >
              <span>ربط ads_read</span>
              <ExternalLink className="size-3" />
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {/* Cost & FX Configuration Bar */}
      <ProfitabilityCostsBar
        settings={settings}
        adAccountCurrency={adCurrency}
        isDirty={serializeUnsaved(settings) !== savedSettingsSnapshot}
        isSaving={isSavingSettings}
        onChange={setSettings}
        onSave={(cfg) => persistProfitabilitySettings(cfg)}
      />

      {/* KPI Summary Strip: Realized vs Projected separated */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="min-w-0 shadow-xs">
          <CardHeader className="pb-1.5">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>الربح الصافي المحقق (Realized)</span>
              <CheckCircle2 className="size-4 text-emerald-600" />
            </CardDescription>
            <CardTitle
              className={`font-mono text-xl tabular-nums ${
                totals.realizedNetProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
              }`}
            >
              {formatDzd(totals.realizedNetProfit)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            إيراد {formatDzd(totals.revenue)} − بضاعة {formatDzd(totals.cogs)} − تشغيل ومرتجع{" "}
            {formatDzd(totals.packaging + totals.confirmation + totals.returnLoss)}
          </CardContent>
        </Card>

        <Card className="min-w-0 shadow-xs">
          <CardHeader className="pb-1.5">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>الربح المتوقع (Projected)</span>
              <TrendingUp className="size-4 text-primary" />
            </CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">{formatDzd(totals.projectedNetProfit)}</CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            يشمل {totals.inFlight} طلبية قيد التأكيد/التوصيل مرجّحة بنسبة التسليم
          </CardContent>
        </Card>

        <Card className="min-w-0 shadow-xs">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">نسبة التأكيد والتسليم</CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">
              {totals.confirmationRatePct}% تأكيد · {totals.deliveryRatePct}% تسليم
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            {totals.confirmed} مؤكد من {totals.orders} طلبية ({totals.delivered} مسلّم / {totals.returned} مرتجع)
          </CardContent>
        </Card>

        <Card className="min-w-0 shadow-xs">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">صرف الإعلانات والعائد (ROAS)</CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">{formatDzd(totals.adSpend)}</CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            ROAS: {totals.roas ? `${totals.roas}x` : "—"} · تكلفة المسلّم: {totals.cpd ? formatDzd(totals.cpd) : "—"}
          </CardContent>
        </Card>
      </div>

      {/* Grouping Tabs + Breakdown Table */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-full overflow-x-auto">
              <Tabs value={groupLevel} onValueChange={(v) => setGroupLevel(v as ProfitabilityGroupingLevel)}>
                <TabsList>
                  <TabsTrigger value="campaign" className="text-xs">
                    حسب الحملة (Campaign)
                  </TabsTrigger>
                  <TabsTrigger value="adset" className="text-xs">
                    حسب المجموعة (AdSet)
                  </TabsTrigger>
                  <TabsTrigger value="ad" className="text-xs">
                    حسب الإعلان (Ad)
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            <span className="text-xs text-muted-foreground">
              {rows.length} صف مطبق على {TIME_RANGE_LABELS[activeTimeRange]}
            </span>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">الحملة / العنصر</TableHead>
                  <TableHead className="text-start">الطلبات والمؤكد</TableHead>
                  <TableHead className="text-start">المسلّم / المرتجع</TableHead>
                  <TableHead className="text-start">صرف الإعلان</TableHead>
                  <TableHead className="text-start">التكاليف (COGS+تشغيل)</TableHead>
                  <TableHead className="text-start">تكلفة الطلب / المسلّم</TableHead>
                  <TableHead className="text-start">الربح المحقق / المتوقع</TableHead>
                  <TableHead className="text-start">ROAS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground text-xs">
                      جاري تحميل وتحليل بيانات الطلبيات...
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground text-xs">
                      لا توجد طلبيات مطابقة للفترة الزمنية المحددة.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((row) => {
                    const isEditing = editingKey === row.campaignKey;
                    const operatingCosts =
                      row.totalCogsDzd +
                      row.totalPackagingCostDzd +
                      row.totalConfirmationCostDzd +
                      row.totalReturnLossDzd;

                    return (
                      <TableRow key={row.campaignKey}>
                        <TableCell className="max-w-[240px] align-top">
                          <div className="font-semibold text-xs leading-snug">{row.campaignName}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <AdSpendSourceBadge source={row.adSpendSource} />
                            {row.missingCogsCount > 0 && (
                              <Badge variant="outline" className="border-amber-500/40 text-[10px] text-amber-700">
                                بدون تكلفة شراء ({row.missingCogsCount})
                              </Badge>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums">
                          <div>{row.totalOrders} طلب</div>
                          <div className="text-[11px] text-muted-foreground">
                            مؤكد: {row.confirmedOrders} ({row.confirmationRatePct}%)
                          </div>
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums">
                          <div className="text-emerald-600 dark:text-emerald-400">
                            مسلّم: {row.deliveredOrders} ({row.deliveryRatePct}%)
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            مرتجع: {row.returnedOrders} · قيد التوصيل: {row.inFlightOrders}
                          </div>
                        </TableCell>

                        <TableCell className="align-top">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                min={0}
                                dir="ltr"
                                className="h-7 w-24 font-mono text-xs"
                                value={editingSpendValue}
                                onChange={(e) => setEditingSpendValue(e.target.value)}
                              />
                              <Button
                                type="button"
                                size="xs"
                                onClick={() => void handleSaveManualRowSpend(row.campaignKey)}
                              >
                                حفظ
                              </Button>
                              {row.adSpendSource === "manual" && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => void handleClearManualRowSpend(row.campaignKey)}
                                >
                                  مسح
                                </Button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingKey(row.campaignKey);
                                setEditingSpendValue(String(row.adSpendDzd));
                              }}
                              className="cursor-pointer text-start font-mono text-xs tabular-nums underline decoration-dotted underline-offset-4 hover:text-primary"
                              title="انقر لإدخال الصرف يدوياً"
                            >
                              {row.adSpendSource === "unlinked" && row.adSpendDzd === 0
                                ? "—"
                                : formatDzd(row.adSpendDzd)}
                            </button>
                          )}
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums">
                          <div>{formatDzd(operatingCosts)}</div>
                          <div className="text-[10px] text-muted-foreground">
                            بضاعة {formatDzd(row.totalCogsDzd)} · مرتجع {formatDzd(row.totalReturnLossDzd)}
                          </div>
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums">
                          <div>{row.costPerOrderDzd ? `${formatDzd(row.costPerOrderDzd)} / طلب` : "—"}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {row.costPerDeliveredDzd ? `${formatDzd(row.costPerDeliveredDzd)} / مسلّم` : "—"}
                          </div>
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums">
                          <div
                            className={`font-bold ${
                              row.realizedNetProfitDzd >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-destructive"
                            }`}
                          >
                            {formatDzd(row.realizedNetProfitDzd)}
                          </div>
                          {row.inFlightOrders > 0 && (
                            <div className="text-[11px] text-muted-foreground">
                              متوقع: {formatDzd(row.projectedNetProfitDzd)}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums">
                          {row.roas ? `${row.roas}x` : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <AiMarketingAdvisorDialog
        open={advisorOpen}
        onOpenChange={setAdvisorOpen}
        campaigns={rows}
        products={products}
        totals={{
          revenue: totals.revenue,
          adSpend: totals.adSpend,
          cogs: totals.cogs,
          returnLoss: totals.returnLoss,
          netProfit: totals.realizedNetProfit,
          delivered: totals.delivered,
          returned: totals.returned,
          redexMatched: totals.redexMatched,
        }}
      />
    </section>
  );
}
