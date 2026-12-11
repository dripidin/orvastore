"use client";

import { AlertTriangle } from "lucide-react";

import { NumberTicker } from "@/components/affectui/number-ticker";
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
      {/* Featured: Potential Net Profit */}
      <FramePanel className="flex flex-col justify-between gap-2 p-5 border-emerald-500/30 bg-emerald-500/[0.03]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-muted-foreground">الربح الصافي المتوقع من المخزون</span>
            <div className="mt-1.5 flex items-baseline gap-2 text-3xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums" dir="ltr">
              <span className="text-sm font-semibold text-muted-foreground">د.ج</span>
              <NumberTicker value={kpis.totalPotentialProfitDzd} locale="fr-DZ" />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <ReuiBadge variant="outline" size="xs">
            {kpis.totalOnHandUnits} وحدة مادية • {kpis.totalAvailableUnits} جاهزة للبيع
          </ReuiBadge>
          <span>
            القيمة البيعية الكاملة: <b className="text-foreground">{new Intl.NumberFormat("fr-DZ").format(kpis.totalRetailValueDzd)}</b> د.ج
          </span>
        </div>
      </FramePanel>

      {/* Secondary row: 3 cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {/* Capital Tied Up */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div>
            <span className="text-xs font-semibold text-muted-foreground">رأس المال بالمستودع (سعر التكلفة)</span>
            <div className="mt-1 flex items-baseline gap-1.5 text-xl font-black text-foreground tabular-nums" dir="ltr">
              <span className="text-xs font-semibold text-muted-foreground">د.ج</span>
              <NumberTicker value={kpis.totalCapitalCostDzd} locale="fr-DZ" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <ReuiBadge variant="outline" size="xs">
              {kpis.totalOnHandUnits} وحدة مادية
            </ReuiBadge>
            <span>• {kpis.totalAvailableUnits} جاهزة للبيع</span>
          </div>
        </FramePanel>

        {/* Days-of-Cover Danger */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div>
            <span className="text-xs font-semibold text-muted-foreground">خطر نفاد التغطية (≤ 5 أيام)</span>
            <div
              className={`mt-1 flex items-baseline gap-1.5 text-xl font-black tabular-nums ${
                kpis.criticalCoverSkusCount > 0 ? "text-destructive" : "text-foreground"
              }`}
              dir="ltr"
            >
              <NumberTicker value={kpis.criticalCoverSkusCount} locale="fr-DZ" />
              <span className="text-xs font-semibold text-muted-foreground">منتج حرج</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <ReuiBadge variant={kpis.reorderNowSkusCount > 0 ? "warning-light" : "success-light"} size="xs">
              {kpis.reorderNowSkusCount} يحتاج إعادة توريد
            </ReuiBadge>
            <span>من {totalCatalogCount} منتج</span>
          </div>
        </FramePanel>

        {/* Reserved / Frozen / ASN */}
        <FramePanel className="flex flex-col justify-between gap-2 p-4">
          <div>
            <span className="text-xs font-semibold text-muted-foreground">الأرصدة المحجوزة والمجمدة والواردة</span>
            <div className="mt-1 flex items-baseline gap-2 text-xl font-black text-foreground tabular-nums" dir="ltr">
              <span>{kpis.totalReservedUnits}</span>
              <span className="text-xs font-normal text-muted-foreground">محجوز</span>
              <span className="text-muted-foreground">/</span>
              <span className="text-amber-600 dark:text-amber-400">{kpis.totalFrozenUnits}</span>
              <span className="text-xs font-normal text-muted-foreground">مجمد</span>
            </div>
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
