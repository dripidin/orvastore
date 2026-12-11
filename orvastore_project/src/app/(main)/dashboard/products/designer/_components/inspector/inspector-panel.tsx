"use client";

import { useEffect, useState } from "react";

import { MousePointerClick } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

import { isSectionVisible } from "../canvas/section-order";
import { SECTION_ICONS } from "../section-meta";
import { SECTION_REGISTRY } from "../section-registry";
import type { InspectorTab, ViewportMode } from "../types";
import { InspectorAdvancedTab } from "./inspector-advanced-tab";
import { InspectorContentTab } from "./inspector-content-tab";
import { InspectorLandingTab } from "./inspector-landing-tab";
import { InspectorStyleTab } from "./inspector-style-tab";

const BASE_TABS: readonly { id: InspectorTab; labelAr: string }[] = [
  { id: "content", labelAr: "المحتوى" },
  { id: "style", labelAr: "النمط" },
  { id: "advanced", labelAr: "متقدم" },
];

const ORDER_FORM_TABS: readonly { id: InspectorTab; labelAr: string }[] = [
  ...BASE_TABS,
  { id: "landing", labelAr: "الهبوط الذكي" },
];

export interface InspectorPanelProps {
  sectionId: ProductPageSectionId | null;
  config: ProductPageLayoutConfig;
  viewport: ViewportMode;
  codFormConfig: CodFormCustomizationConfig;
  onChange: (next: ProductPageLayoutConfig) => void;
  onCodFormChange: (next: CodFormCustomizationConfig) => void;
  onOpenContentBuilder: () => void;
}

function InspectorEmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl border-2 border-dashed border-muted-foreground/20">
        <MousePointerClick className="size-6 text-muted-foreground/40" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <p className="text-xs font-medium text-foreground">اختر عنصراً للتحرير</p>
        <p className="mx-auto max-w-[200px] text-[10px] leading-relaxed text-muted-foreground">
          انقر على أي قسم في المعاينة أو في شجرة الطبقات لفتح خيارات المحتوى والنمط هنا.
        </p>
      </div>
    </div>
  );
}

export function InspectorPanel({
  sectionId,
  config,
  viewport,
  codFormConfig,
  onChange,
  onCodFormChange,
  onOpenContentBuilder,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>("content");

  const tabs = sectionId === "orderForm" ? ORDER_FORM_TABS : BASE_TABS;

  useEffect(() => {
    const nextTabs = sectionId === "orderForm" ? ORDER_FORM_TABS : BASE_TABS;
    setTab((prev) => (nextTabs.some((t) => t.id === prev) ? prev : "content"));
  }, [sectionId]);

  if (!sectionId) return <InspectorEmptyState />;

  const registry = SECTION_REGISTRY[sectionId];
  const Icon = SECTION_ICONS[sectionId];
  const visible = isSectionVisible(config, sectionId);

  return (
    <div className="flex h-full flex-col">
      <div
        role="tablist"
        aria-label="أقسام المفتش"
        className="flex shrink-0 gap-0.5 rounded-lg border bg-muted/30 p-0.5"
      >
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`inspector-tab-${entry.id}`}
            aria-selected={tab === entry.id}
            aria-controls={`inspector-panel-${entry.id}`}
            onClick={() => setTab(entry.id)}
            className={cn(
              "flex-1 rounded-md px-2 py-1 text-[10px] font-medium transition-colors",
              tab === entry.id
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {entry.labelAr}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-start gap-2 py-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-[11px] font-bold text-foreground">{registry.labelAr}</h3>
            {!visible && (
              <Badge variant="secondary" className="h-4 shrink-0 px-1.5 py-0 text-[9px]">
                مخفي
              </Badge>
            )}
          </div>
          <p className="truncate text-[10px] text-muted-foreground">{registry.descriptionAr}</p>
        </div>
      </div>

      <div
        role="tabpanel"
        id={`inspector-panel-${tab}`}
        aria-labelledby={`inspector-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto pb-1"
      >
        {tab === "content" && (
          <InspectorContentTab
            sectionId={sectionId}
            config={config}
            codFormConfig={codFormConfig}
            onChange={onChange}
            onCodFormChange={onCodFormChange}
            onOpenContentBuilder={onOpenContentBuilder}
          />
        )}
        {tab === "style" && <InspectorStyleTab sectionId={sectionId} config={config} onChange={onChange} />}
        {tab === "landing" && sectionId === "orderForm" && (
          <InspectorLandingTab codFormConfig={codFormConfig} onChange={onCodFormChange} />
        )}
        {tab === "advanced" && (
          <InspectorAdvancedTab
            sectionId={sectionId}
            config={config}
            codFormConfig={codFormConfig}
            viewport={viewport}
            onChange={onChange}
            onCodFormChange={onCodFormChange}
          />
        )}
      </div>
    </div>
  );
}
