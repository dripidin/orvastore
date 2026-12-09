"use client";

import { AlertTriangle, Coins, Layers, Lock, ShieldCheck, TrendingUp } from "lucide-react";

import { NumberTicker } from "@/components/affectui/number-ticker";
import { FeatureIconTile } from "@/components/dashboard/expressive-status-icon";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import type { InventoryValuationKpis } from "@/lib/repository/product-types";

export function WmsValuationKpiStrip({
  kpis,
  totalCatalogCount,
  activeCount,
  draftCount,
  archivedCount,
}: {
  kpis: InventoryValuationKpis;
  totalCatalogCount: number;
  activeCount: number;
  draftCount: number;
  archivedCount: number;
}) {
  return (
    <Frame spacing="xs" className="w-full" dir="rtl">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Capital Tied Up in Inventory */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-muted-foreground">رأس المال بالمستودع (سعر التكلفة)</span>
              <div className="mt-1 flex items-baseline gap-1.5 text-2xl font-black text-foreground tabular-nums">
                <NumberTicker value={kpis.totalCapitalCostDzd} locale="fr-DZ" />
                <span className="text-xs font-semibold text-muted-foreground">د.ج</span>
              </div>
            </div>
            <FeatureIconTile icon={Coins} tone="info" size="default" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <ReuiBadge variant="outline" size="xs">
              {kpis.totalOnHandUnits} وحدة مادية
            </ReuiBadge>
            <span>• {kpis.totalAvailableUnits} جاهزة للبيع</span>
          </div>
        </FramePanel>

        {/* 2. Potential Net Profit */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-muted-foreground">الربح الصافي المتوقع من المخزون</span>
              <div className="mt-1 flex items-baseline gap-1.5 text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                <NumberTicker value={kpis.totalPotentialProfitDzd} locale="fr-DZ" />
                <span className="text-xs font-semibold text-muted-foreground">د.ج</span>
              </div>
            </div>
            <FeatureIconTile icon={TrendingUp} tone="success" size="default" />
          </div>
          <div className="text-[11px] text-muted-foreground tabular-nums">
            القيمة البيعية الكاملة:{" "}
            <b className="text-foreground">{new Intl.NumberFormat("fr-DZ").format(kpis.totalRetailValueDzd)}</b> د.ج
          </div>
        </FramePanel>

        {/* 3. Days-of-Cover Danger Alerts */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-muted-foreground">خطر نفاد التغطية (≤ 5 أيام)</span>
              <div
                className={`mt-1 flex items-baseline gap-1.5 text-2xl font-black tabular-nums ${
                  kpis.criticalCoverSkusCount > 0 ? "text-destructive" : "text-foreground"
                }`}
              >
                <NumberTicker value={kpis.criticalCoverSkusCount} locale="fr-DZ" />
                <span className="text-xs font-semibold text-muted-foreground">منتج حرج</span>
              </div>
            </div>
            <FeatureIconTile
              icon={kpis.criticalCoverSkusCount > 0 ? AlertTriangle : ShieldCheck}
              tone={kpis.criticalCoverSkusCount > 0 ? "destructive" : "success"}
              size="default"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <ReuiBadge variant={kpis.reorderNowSkusCount > 0 ? "warning-light" : "success-light"} size="xs">
              {kpis.reorderNowSkusCount} يحتاج إعادة توريد
            </ReuiBadge>
            <span>من {totalCatalogCount} منتج</span>
          </div>
        </FramePanel>

        {/* 4. Reserved / Frozen / ASN Buckets + Catalog Breakdown */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-muted-foreground">الأرصدة المحجوزة والمجمدة والواردة</span>
              <div className="mt-1 flex items-baseline gap-2 text-2xl font-black text-foreground tabular-nums">
                <span>{kpis.totalReservedUnits}</span>
                <span className="text-xs font-normal text-muted-foreground">محجوز</span>
                <span className="text-muted-foreground">/</span>
                <span className="text-amber-600 dark:text-amber-400">{kpis.totalFrozenUnits}</span>
                <span className="text-xs font-normal text-muted-foreground">مجمد</span>
              </div>
            </div>
            <FeatureIconTile icon={kpis.totalFrozenUnits > 0 ? Lock : Layers} tone="warning" size="default" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <ReuiBadge variant="info-light" size="xs">
              ASN قادم: +{kpis.totalAsnIncomingUnits}
            </ReuiBadge>
            <span>
              {activeCount} نشط · {draftCount} مسودة · {archivedCount} مؤرشف
            </span>
          </div>
        </FramePanel>
      </div>
    </Frame>
  );
}
