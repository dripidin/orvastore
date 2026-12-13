"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  ExternalLink,
  Layers,
  Lock,
  MousePointerClick,
  Palette,
  RotateCcw,
  Trash2,
  Unlock,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  type BlockNode,
  COMMON_NODE_MERCHANT_DEFAULTS,
  type ComponentDefinition,
  createAlignmentFields,
  createBadgeFields,
  createBorderStyleFields,
  createConditionFields,
  createSizingFields,
  createTransitionFields,
  type DynamicBinding,
  defaultRegistry,
  type SectionNode,
  type ThemeOverrides,
} from "@/lib/page-builder";
import type {
  DesktopLayoutMode,
  ProductPageLayoutConfig,
  ProductPageSectionId,
  ProductPageTemplateStyle,
} from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

import { SECTION_ICONS } from "../section-meta";
import { SECTION_REGISTRY } from "../section-registry";
import type { InspectorTab, ViewportMode } from "../types";
import { InspectorGroup, InspectorNote, InspectorTextInput, InspectorToggleRow } from "./inspector-controls";
import { InspectorLandingTab } from "./inspector-landing-tab";
import { InspectorThemeTab, type PageStyleUpdatePatch } from "./inspector-theme-tab";
import { SchemaInspector } from "./schema-inspector";

const BASE_TABS: readonly { id: InspectorTab; labelAr: string }[] = [
  { id: "content", labelAr: "المحتوى" },
  { id: "style", labelAr: "التنسيق" },
  { id: "layout", labelAr: "الشروط والموضع" },
  { id: "theme", labelAr: "أسلوب الصفحة" },
];

const ORDER_FORM_TABS: readonly { id: InspectorTab; labelAr: string }[] = [
  { id: "content", labelAr: "المحتوى" },
  { id: "style", labelAr: "التنسيق" },
  { id: "layout", labelAr: "الشروط والموضع" },
  { id: "landing", labelAr: "الاستمارة" },
  { id: "theme", labelAr: "أسلوب الصفحة" },
];

const COMPAT_BLOCK_DEFINITION: ComponentDefinition = {
  type: "compat_block",
  kind: "block",
  name: "بلوك متوافق",
  icon: "Layers",
  category: "Content",
  defaultSettings: {
    ...COMMON_NODE_MERCHANT_DEFAULTS,
  },
  schema: [
    ...createAlignmentFields(),
    ...createBorderStyleFields(),
    ...createSizingFields(),
    ...createTransitionFields(),
    ...createConditionFields(),
    ...createBadgeFields(),
  ],
};

export interface SelectedAstNodeInfo {
  kind: "section" | "block";
  section: SectionNode;
  node: SectionNode | BlockNode;
}

export interface InspectorPanelProps {
  selectedAstNode: SelectedAstNodeInfo | null;
  sectionIndex?: number;
  sectionCount?: number;
  canReorderActiveViewport?: boolean;
  config: ProductPageLayoutConfig;
  viewport: ViewportMode;
  products?: Product[];
  codFormConfig: CodFormCustomizationConfig;
  themeOverrides?: ThemeOverrides;
  templateStyle?: ProductPageTemplateStyle;
  desktopLayoutMode?: DesktopLayoutMode;
  promoCountdownTextAr?: string;
  onCodFormChange: (next: CodFormCustomizationConfig) => void;
  onAstSettingChange: (
    nodeId: string,
    key: string,
    value: unknown,
    options?: { debounceMs?: number; groupKey?: string },
  ) => void;
  onAstBindingChange?: (nodeId: string, key: string, binding: DynamicBinding | null) => void;
  onAstResetOverride?: (nodeId: string, key: string) => void;
  onThemeChange?: (patch: ThemeOverrides, groupKey?: string) => void;
  onResetTheme?: () => void;
  onPageStyleChange?: (patch: PageStyleUpdatePatch) => void;
  onSelectNode?: (id: string | null) => void;
  onMoveSection?: (sectionId: string, delta: -1 | 1) => void;
  onToggleSectionVisibility?: (sectionId: string) => void;
  onToggleSectionLock?: (sectionId: string) => void;
  onDuplicateNode?: (nodeId: string) => void;
  onDeleteNode?: (nodeId: string) => void;
  onResetNodeSettings?: (nodeId: string, type: string) => void;
  onOpenContentBuilder: () => void;
}

function InspectorEmptyState({ onOpenTheme }: { onOpenTheme?: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl border-2 border-muted-foreground/20 border-dashed">
        <MousePointerClick className="size-6 text-muted-foreground/40" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <p className="font-medium text-foreground text-xs">اختر عنصراً للتحرير</p>
        <p className="mx-auto max-w-[210px] text-[10px] text-muted-foreground leading-relaxed">
          انقر على أي قسم أو بلوك في المعاينة أو شجرة الطبقات لفتح خصائصه هنا، أو عدّل أسلوب الصفحة والسمة مباشرة.
        </p>
      </div>
      {onOpenTheme && (
        <Button type="button" variant="outline" size="sm" onClick={onOpenTheme} className="h-7 gap-1.5 text-[11px]">
          <Palette className="size-3.5" />
          <span>أسلوب الصفحة والسمة</span>
        </Button>
      )}
    </div>
  );
}

/**
 * Streamlined 4-tab unified Inspector eliminating overlapping style/schema tabs.
 */
export function InspectorPanel({
  selectedAstNode,
  sectionIndex = 0,
  sectionCount = 0,
  canReorderActiveViewport = true,
  config,
  viewport,
  products,
  codFormConfig,
  themeOverrides,
  templateStyle = "cod_landing",
  desktopLayoutMode = "split",
  promoCountdownTextAr = "",
  onCodFormChange,
  onAstSettingChange,
  onAstBindingChange,
  onAstResetOverride,
  onThemeChange,
  onResetTheme,
  onPageStyleChange,
  onSelectNode,
  onMoveSection,
  onToggleSectionVisibility,
  onToggleSectionLock,
  onDuplicateNode,
  onDeleteNode,
  onResetNodeSettings,
  onOpenContentBuilder,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>("content");
  const isOrderFormSection = selectedAstNode?.kind === "section" && selectedAstNode.section.type === "orderForm";
  const tabs = isOrderFormSection ? ORDER_FORM_TABS : BASE_TABS;

  useEffect(() => {
    const nextTabs = isOrderFormSection ? ORDER_FORM_TABS : BASE_TABS;
    setTab((prev) => (nextTabs.some((t) => t.id === prev) ? prev : "content"));
  }, [isOrderFormSection]);

  const themePanel = (
    <InspectorThemeTab
      themeOverrides={themeOverrides}
      templateStyle={templateStyle}
      desktopLayoutMode={desktopLayoutMode}
      promoCountdownTextAr={promoCountdownTextAr}
      onPageStyleChange={onPageStyleChange}
      onChange={(patch, groupKey) => onThemeChange?.(patch, groupKey)}
      onReset={() => onResetTheme?.()}
    />
  );

  if (!selectedAstNode) {
    if (tab === "theme") {
      return (
        <div className="flex h-full flex-col gap-2">
          <div className="flex items-center justify-between border-b pb-2">
            <div className="flex items-center gap-1.5 font-bold text-foreground text-xs">
              <Palette className="size-3.5 text-amber-600" />
              <span>أسلوب الصفحة والسمة</span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setTab("content")}
              className="h-6 px-2 text-[10px]"
            >
              رجوع
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-1">{themePanel}</div>
        </div>
      );
    }
    return <InspectorEmptyState onOpenTheme={() => setTab("theme")} />;
  }

  const { kind, section, node } = selectedAstNode;
  const def = defaultRegistry.get(node.type);

  if (kind === "block") {
    return (
      <div className="flex h-full flex-col gap-2">
        <div
          role="tablist"
          aria-label="تبويبات البلوك"
          className="flex shrink-0 gap-0.5 rounded-lg border bg-muted/30 p-0.5"
        >
          {BASE_TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              onClick={() => setTab(entry.id)}
              className={cn(
                "flex-1 rounded-md px-1.5 py-1 font-medium text-[10px] transition-colors",
                tab === entry.id
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {entry.labelAr}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 border-b pb-2">
          <div className="min-w-0">
            <h3 className="truncate font-bold text-foreground text-xs">{def?.name ?? node.type}</h3>
            <p className="text-[10px] text-muted-foreground">داخل: {section.label}</p>
          </div>
          {onSelectNode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onSelectNode(section.id)}
              className="h-6 gap-1 px-2 text-[10px]"
            >
              <ArrowRight className="size-3" />
              <span>القسم</span>
            </Button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pb-1">
          {(() => {
            if (tab === "theme") return themePanel;
            if (!def) {
              if (tab === "content") {
                return (
                  <div className="space-y-2.5">
                    <InspectorNote>هذا البلوك من النمط المتوافق ويتم تعديل نصوصه من «باني المحتوى».</InspectorNote>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onOpenContentBuilder}
                      className="h-7 w-full gap-1.5 text-[11px]"
                    >
                      <Layers className="size-3" />
                      <span>فتح باني المحتوى المتقدم</span>
                    </Button>
                  </div>
                );
              }
              const compatFilter = tab === "layout" ? "condition" : "style";
              return (
                <SchemaInspector
                  definition={COMPAT_BLOCK_DEFINITION}
                  node={node}
                  viewport={viewport}
                  fieldFilter={compatFilter}
                  products={products}
                  onSettingChange={(key, value, options) => onAstSettingChange(node.id, key, value, options)}
                  onBindingChange={
                    onAstBindingChange ? (key, binding) => onAstBindingChange(node.id, key, binding) : undefined
                  }
                  onResetOverride={onAstResetOverride ? (key) => onAstResetOverride(node.id, key) : undefined}
                />
              );
            }
            let blockFilter: "content" | "style" | "condition" = "content";
            if (tab === "style") blockFilter = "style";
            else if (tab === "layout") blockFilter = "condition";
            return (
              <div className="space-y-2.5">
                <SchemaInspector
                  definition={def}
                  node={node}
                  viewport={viewport}
                  fieldFilter={blockFilter}
                  products={products}
                  onSettingChange={(key, value, options) => onAstSettingChange(node.id, key, value, options)}
                  onBindingChange={
                    onAstBindingChange ? (key, binding) => onAstBindingChange(node.id, key, binding) : undefined
                  }
                  onResetOverride={onAstResetOverride ? (key) => onAstResetOverride(node.id, key) : undefined}
                />
                {tab === "layout" && !section.locked && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {onDuplicateNode && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onDuplicateNode(node.id)}
                        className="h-7 gap-1 text-[10px]"
                      >
                        <Copy className="size-3" />
                        <span>تكرار</span>
                      </Button>
                    )}
                    {onDeleteNode && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onDeleteNode(node.id)}
                        className="h-7 gap-1 text-[10px] text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-3" />
                        <span>حذف</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  const sectionIdKnown = section.type in SECTION_REGISTRY ? (section.type as ProductPageSectionId) : null;
  const SectionIcon = sectionIdKnown ? SECTION_ICONS[sectionIdKnown] : Layers;

  const renderSectionContextualContent = () => {
    switch (section.type) {
      case "orderForm":
        return (
          <InspectorGroup title="نصوص الاستمارة السريعة" defaultOpen>
            <InspectorTextInput
              label="عنوان النموذج"
              value={codFormConfig.headerTitleAr}
              maxLength={80}
              onChange={(value) => {
                onCodFormChange({ ...codFormConfig, headerTitleAr: value });
                onAstSettingChange(section.id, "headerTitleAr", value);
              }}
            />
            <InspectorTextInput
              label="شارة النموذج"
              value={codFormConfig.headerBadgeAr}
              maxLength={60}
              onChange={(value) => onCodFormChange({ ...codFormConfig, headerBadgeAr: value })}
            />
            <InspectorTextInput
              label="نص زر الإرسال"
              value={codFormConfig.submitButtonTextAr}
              maxLength={40}
              onChange={(value) => {
                onCodFormChange({ ...codFormConfig, submitButtonTextAr: value });
                onAstSettingChange(section.id, "submitButtonTextAr", value);
              }}
            />
            <InspectorTextInput
              label="نص الطمأنة"
              value={codFormConfig.reassuranceTextAr}
              maxLength={120}
              onChange={(value) => onCodFormChange({ ...codFormConfig, reassuranceTextAr: value })}
            />
          </InspectorGroup>
        );

      case "promoBanner":
        return (
          <InspectorGroup title="محتوى العرض والهبوط">
            <InspectorNote>
              بلوكات الهبوط الكلاسيكية: {config.landingBlocks?.length ?? 0} · بلوكات المخطط المضافة:{" "}
              {section.blocks.length}
            </InspectorNote>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenContentBuilder}
              className="h-7 w-full gap-1.5 text-[11px]"
            >
              <Layers className="size-3" />
              <span>فتح باني المحتوى المتقدم</span>
            </Button>
          </InspectorGroup>
        );

      case "reviews":
        return (
          <InspectorGroup title="إدارة التقييمات">
            <InspectorNote>عدد تقييمات الزبائن المخصصة: {config.reviews?.length ?? 0}</InspectorNote>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenContentBuilder}
              className="h-7 w-full gap-1.5 text-[11px]"
            >
              <Layers className="size-3" />
              <span>تحرير التقييمات في باني المحتوى</span>
            </Button>
          </InspectorGroup>
        );

      case "faq":
        return (
          <InspectorGroup title="أسئلة المنتج">
            <InspectorNote>
              الأسئلة داخل شجرة الطبقات: {section.blocks.filter((b) => b.type === "faq_item").length}. يمكنك إضافتها أو
              تعديلها من شجرة الطبقات أو باني المحتوى.
            </InspectorNote>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenContentBuilder}
              className="h-7 w-full gap-1.5 text-[11px]"
            >
              <Layers className="size-3" />
              <span>فتح باني المحتوى</span>
            </Button>
          </InspectorGroup>
        );

      case "description":
      case "specs":
      case "features":
        return (
          <InspectorGroup title="بيانات المنتج المرتبطة" defaultOpen={false}>
            <InspectorNote>يقرأ هذا القسم تفاصيله من بطاقة المنتج الأساسية.</InspectorNote>
            <Button
              variant="outline"
              size="sm"
              render={<Link href="/dashboard/products/" />}
              className="h-7 w-full gap-1.5 text-[11px]"
            >
              <ExternalLink className="size-3" />
              <span>تحرير بيانات المنتج</span>
            </Button>
          </InspectorGroup>
        );

      default:
        return null;
    }
  };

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
              "flex-1 rounded-md px-1.5 py-1 font-medium text-[10px] transition-colors",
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
          <SectionIcon className="size-3.5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate font-bold text-[11px] text-foreground">{section.label}</h3>
            {!section.visible && (
              <Badge variant="secondary" className="h-4 shrink-0 px-1.5 py-0 text-[9px]">
                مخفي
              </Badge>
            )}
            {section.type === "orderForm" && (
              <Badge
                variant="secondary"
                className="h-4 shrink-0 border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-600"
              >
                أساسي
              </Badge>
            )}
          </div>
          <p className="truncate font-mono text-[10px] text-muted-foreground">{section.type}</p>
        </div>
      </div>

      <div
        role="tabpanel"
        id={`inspector-panel-${tab}`}
        aria-labelledby={`inspector-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto pb-1"
      >
        {tab === "content" && (
          <div className="space-y-2.5">
            {def && (
              <SchemaInspector
                definition={def}
                node={section}
                viewport={viewport}
                fieldFilter="content"
                products={products}
                onSettingChange={(key, value, options) => onAstSettingChange(section.id, key, value, options)}
                onBindingChange={
                  onAstBindingChange ? (key, binding) => onAstBindingChange(section.id, key, binding) : undefined
                }
                onResetOverride={onAstResetOverride ? (key) => onAstResetOverride(section.id, key) : undefined}
              />
            )}
            {renderSectionContextualContent()}
          </div>
        )}

        {tab === "style" &&
          (def ? (
            <SchemaInspector
              definition={def}
              node={section}
              viewport={viewport}
              fieldFilter="style"
              products={products}
              onSettingChange={(key, value, options) => onAstSettingChange(section.id, key, value, options)}
              onBindingChange={
                onAstBindingChange ? (key, binding) => onAstBindingChange(section.id, key, binding) : undefined
              }
              onResetOverride={onAstResetOverride ? (key) => onAstResetOverride(section.id, key) : undefined}
            />
          ) : (
            <InspectorNote>لا توجد إعدادات تنسيق إضافية لهذا القسم.</InspectorNote>
          ))}

        {tab === "layout" && (
          <div className="space-y-2.5">
            <InspectorGroup title="الظهور والقفل والترتيب" defaultOpen>
              {onToggleSectionVisibility && (
                <InspectorToggleRow
                  label="إظهار القسم في الصفحة"
                  checked={section.visible}
                  disabled={section.locked || section.type === "orderForm"}
                  onCheckedChange={() => onToggleSectionVisibility(section.id)}
                />
              )}
              {onToggleSectionLock && (
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-muted-foreground">قفل التعديل</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={section.type === "orderForm"}
                    onClick={() => onToggleSectionLock(section.id)}
                    className="h-7 gap-1 px-2 text-[10px]"
                  >
                    {section.locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                    <span>{section.locked ? "مقفل" : "مفتوح"}</span>
                  </Button>
                </div>
              )}
              {onMoveSection && sectionCount > 1 && (
                <div className="space-y-1.5 border-t pt-2">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>الموضع الحالي</span>
                    <span className="font-bold font-mono text-foreground">
                      {sectionIndex + 1} / {sectionCount}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canReorderActiveViewport || sectionIndex <= 0}
                      onClick={() => onMoveSection(section.id, -1)}
                      className="h-7 gap-1 text-[10px]"
                    >
                      <ArrowUp className="size-3" />
                      <span>تقديم لأعلى</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canReorderActiveViewport || sectionIndex >= sectionCount - 1}
                      onClick={() => onMoveSection(section.id, 1)}
                      className="h-7 gap-1 text-[10px]"
                    >
                      <ArrowDown className="size-3" />
                      <span>تأخير لأسفل</span>
                    </Button>
                  </div>
                </div>
              )}
            </InspectorGroup>

            {def && (
              <SchemaInspector
                definition={def}
                node={section}
                viewport={viewport}
                fieldFilter="condition"
                products={products}
                onSettingChange={(key, value, options) => onAstSettingChange(section.id, key, value, options)}
                onBindingChange={
                  onAstBindingChange ? (key, binding) => onAstBindingChange(section.id, key, binding) : undefined
                }
                onResetOverride={onAstResetOverride ? (key) => onAstResetOverride(section.id, key) : undefined}
              />
            )}

            <div className="grid grid-cols-2 gap-1.5">
              {!section.locked && onDuplicateNode && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onDuplicateNode(section.id)}
                  className="h-7 gap-1 text-[10px]"
                >
                  <Copy className="size-3" />
                  <span>تكرار القسم</span>
                </Button>
              )}
              {!section.locked && onDeleteNode && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onDeleteNode(section.id)}
                  className="h-7 gap-1 text-[10px] text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="size-3" />
                  <span>حذف القسم</span>
                </Button>
              )}
            </div>

            {onResetNodeSettings && def && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onResetNodeSettings(section.id, section.type)}
                className="h-7 w-full gap-1.5 text-[10px]"
              >
                <RotateCcw className="size-3" />
                <span>إعادة خصائص هذا القسم للافتراضي</span>
              </Button>
            )}
          </div>
        )}

        {tab === "landing" && isOrderFormSection && (
          <InspectorLandingTab codFormConfig={codFormConfig} onChange={onCodFormChange} />
        )}

        {tab === "theme" && themePanel}
      </div>
    </div>
  );
}
