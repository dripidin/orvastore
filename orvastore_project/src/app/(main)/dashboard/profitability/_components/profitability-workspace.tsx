"use client";

import * as React from "react";

import Link from "next/link";

import { BarChart3, Cable, Layers, RefreshCw, TrendingUp } from "lucide-react";

import { OperationalPageHeader } from "@/app/(main)/dashboard/_components/operational-page-header";
import {
  CampaignProfitabilitySection,
  type MetaAdsPayloadSnapshot,
} from "@/app/(main)/dashboard/ecommerce/_components/campaign-profitability-section";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import type { ProfitabilityTimeRange } from "@/lib/analytics/campaign-profitability";
import {
  DEFAULT_PROFITABILITY_SETTINGS,
  type ProfitabilitySettingsConfig,
  sanitizeProfitabilitySettings,
} from "@/lib/analytics/profitability-config";
import { orvaFetch } from "@/lib/orva-api";
import { serializeUnsaved } from "@/lib/ui/unsaved";
import { useOrvaOrders } from "@/lib/use-orva-orders";

import { AdProfitabilityDashboard } from "./ad-profitability-dashboard";

export function ProfitabilityWorkspace() {
  const { orders, isLoading: isLoadingOrders, refresh } = useOrvaOrders();
  const [timeRange, setTimeRange] = React.useState<ProfitabilityTimeRange>("last_30d");
  const [metaAdsPayload, setMetaAdsPayload] = React.useState<MetaAdsPayloadSnapshot | null>(null);
  const [profSettings, setProfSettings] = React.useState<ProfitabilitySettingsConfig>(DEFAULT_PROFITABILITY_SETTINGS);
  const [savedSettingsSnapshot, setSavedSettingsSnapshot] = React.useState<string>(() =>
    serializeUnsaved(DEFAULT_PROFITABILITY_SETTINGS),
  );
  const [isSavingSettings, setIsSavingSettings] = React.useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = React.useState(false);

  const loadWorkspaceData = React.useCallback(async (range: ProfitabilityTimeRange) => {
    setIsRefreshingAll(true);
    try {
      const [settingsRes, adsRes] = await Promise.all([
        orvaFetch("/api/admin-settings/"),
        orvaFetch(`/api/integrations/meta-ads/?timeRange=${encodeURIComponent(range)}`),
      ]);
      const settingsJson = (await settingsRes.json()) as {
        success?: boolean;
        settings?: { profitability?: ProfitabilitySettingsConfig };
      };
      if (settingsJson.success && settingsJson.settings?.profitability) {
        const clean = sanitizeProfitabilitySettings(settingsJson.settings.profitability);
        setProfSettings(clean);
        setSavedSettingsSnapshot(serializeUnsaved(clean));
      }
      const adsJson = (await adsRes.json()) as MetaAdsPayloadSnapshot & { success?: boolean };
      if (adsJson.success) {
        setMetaAdsPayload(adsJson);
      }
    } catch {
      // keep fallback state cleanly
    } finally {
      setIsRefreshingAll(false);
    }
  }, []);

  React.useEffect(() => {
    void loadWorkspaceData(timeRange);
  }, [loadWorkspaceData, timeRange]);

  const handleSaveProfSettings = React.useCallback(async (nextConfig: ProfitabilitySettingsConfig) => {
    setIsSavingSettings(true);
    try {
      const res = await orvaFetch("/api/admin-settings/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profitability: nextConfig }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        settings?: { profitability?: ProfitabilitySettingsConfig };
      } | null;
      if (json?.success && json.settings?.profitability) {
        const saved = sanitizeProfitabilitySettings(json.settings.profitability);
        setProfSettings(saved);
        setSavedSettingsSnapshot(serializeUnsaved(saved));
        toast.add({ title: "تم حفظ إعدادات الصرف والتكاليف بنجاح.", type: "success" });
      } else {
        toast.add({ title: json?.message ?? "تعذر حفظ الإعدادات.", type: "error" });
      }
    } catch {
      toast.add({ title: "حدث خطأ أثناء الاتصال بالخادم.", type: "error" });
    } finally {
      setIsSavingSettings(false);
    }
  }, []);

  const handleFullRefresh = () => {
    void refresh();
    void loadWorkspaceData(timeRange);
  };

  return (
    <div className="space-y-5" dir="rtl">
      <OperationalPageHeader
        title="ربحية الإعلانات"
        subtitle="التحسين على أساس تكلفة الطلب المسلّم (Cost Per Delivered Order) والربح الحقيقي الصافي لكل إعلان."
        meta={
          <ReuiBadge variant="outline" size="lg" className="gap-1">
            <TrendingUp className="size-3" />
            <span>Per-Ad COD Attribution</span>
          </ReuiBadge>
        }
        actions={
          metaAdsPayload?.liveApiConnected ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshingAll || isLoadingOrders}
              onClick={handleFullRefresh}
              className="gap-1.5"
            >
              <RefreshCw className={`size-3.5 ${isRefreshingAll || isLoadingOrders ? "animate-spin" : ""}`} />
              <span>تحديث</span>
            </Button>
          ) : (
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/gateways?gw=meta" />}
              size="sm"
              variant="outline"
              className="gap-1.5"
            >
              <Cable className="size-3.5" />
              <span>إعدادات Meta</span>
            </Button>
          )
        }
      />

      <Tabs defaultValue="ads" dir="rtl" className="space-y-4">
        <TabsList>
          <TabsTrigger value="ads" className="gap-1.5 text-xs">
            <BarChart3 className="size-3.5" />
            <span>ربحية الإعلانات (Cost Per Delivered)</span>
          </TabsTrigger>
          <TabsTrigger value="campaigns" className="gap-1.5 text-xs">
            <Layers className="size-3.5" />
            <span>ربط الحملات بالمنتجات</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ads">
          <AdProfitabilityDashboard
            profSettings={profSettings}
            savedSettingsSnapshot={savedSettingsSnapshot}
            isSavingSettings={isSavingSettings}
            onChangeProfSettings={setProfSettings}
            onSaveProfSettings={handleSaveProfSettings}
            onAfterSync={handleFullRefresh}
          />
        </TabsContent>

        <TabsContent value="campaigns">
          <CampaignProfitabilitySection
            orders={orders}
            isLoading={isLoadingOrders}
            initialMetaAdsPayload={metaAdsPayload}
            initialProfitabilitySettings={profSettings}
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
