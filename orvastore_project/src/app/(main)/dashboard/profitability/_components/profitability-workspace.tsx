"use client";

import * as React from "react";

import Link from "next/link";

import { Cable, RefreshCw, TrendingUp } from "lucide-react";

import { OperationalPageHeader } from "@/app/(main)/dashboard/_components/operational-page-header";
import {
  CampaignProfitabilitySection,
  type MetaAdsPayloadSnapshot,
} from "@/app/(main)/dashboard/ecommerce/_components/campaign-profitability-section";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import type { ProfitabilityTimeRange } from "@/lib/analytics/campaign-profitability";
import {
  DEFAULT_PROFITABILITY_SETTINGS,
  type ProfitabilitySettingsConfig,
  sanitizeProfitabilitySettings,
} from "@/lib/analytics/profitability-config";
import { orvaFetch } from "@/lib/orva-api";
import { useOrvaOrders } from "@/lib/use-orva-orders";

export function ProfitabilityWorkspace() {
  const { orders, isLoading: isLoadingOrders, refresh } = useOrvaOrders();
  const [timeRange, setTimeRange] = React.useState<ProfitabilityTimeRange>("last_7d");
  const [metaAdsPayload, setMetaAdsPayload] = React.useState<MetaAdsPayloadSnapshot | null>(null);
  const [profSettings, setProfSettings] = React.useState<ProfitabilitySettingsConfig>(DEFAULT_PROFITABILITY_SETTINGS);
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
        setProfSettings(sanitizeProfitabilitySettings(settingsJson.settings.profitability));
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

  const handleFullRefresh = () => {
    void refresh();
    void loadWorkspaceData(timeRange);
  };

  return (
    <div className="space-y-6" dir="rtl">
      <OperationalPageHeader
        title="ربحية الإعلانات"
        subtitle="تحليل موحّد لصرف Meta Ads والطلبيات المؤكدة والمسلّمة والتكاليف الحقيقية بدون أي أرقام افتراضية مخفية."
        meta={
          <ReuiBadge variant="outline" size="lg" className="gap-1">
            <TrendingUp className="size-3" />
            <span>Meta Ads + COD</span>
          </ReuiBadge>
        }
        actions={
          <>
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/gateways?gw=meta" />}
              size="sm"
              variant="outline"
              className="gap-1.5"
            >
              <Cable className="size-3.5" />
              <span>ربط Meta</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshingAll || isLoadingOrders}
              onClick={handleFullRefresh}
              className="gap-1.5"
            >
              <RefreshCw className={`size-3.5 ${isRefreshingAll || isLoadingOrders ? "animate-spin" : ""}`} />
              <span>مزامنة الكل</span>
            </Button>
          </>
        }
      />

      <CampaignProfitabilitySection
        orders={orders}
        isLoading={isLoadingOrders}
        initialMetaAdsPayload={metaAdsPayload}
        initialProfitabilitySettings={profSettings}
        timeRange={timeRange}
        onTimeRangeChange={setTimeRange}
      />
    </div>
  );
}
