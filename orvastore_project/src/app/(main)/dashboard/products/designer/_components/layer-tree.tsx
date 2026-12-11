"use client";

import type * as React from "react";
import { useEffect, useRef, useState } from "react";

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, Eye, EyeOff, GripVertical } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

import {
  canHideSection,
  getTreeSectionOrder,
  isSectionVisible,
  isSplitLayout,
  setSectionVisible,
} from "./canvas/section-order";
import { SECTION_CHILD_TOGGLES, SECTION_ICONS } from "./section-meta";
import { SECTION_REGISTRY } from "./section-registry";
import type { ViewportMode } from "./types";

interface LayerRowProps {
  sectionId: ProductPageSectionId;
  config: ProductPageLayoutConfig;
  codFormConfig: CodFormCustomizationConfig;
  isSelected: boolean;
  isHovered: boolean;
  isExpanded: boolean;
  canReorder: boolean;
  onToggleExpand: () => void;
  onSelect: () => void;
  onHoverChange: (hovered: boolean) => void;
  onChange: (next: ProductPageLayoutConfig) => void;
  onCodFormChange: (next: CodFormCustomizationConfig) => void;
  registerRow: (node: HTMLLIElement | null) => void;
}

function LayerRow({
  sectionId,
  config,
  codFormConfig,
  isSelected,
  isHovered,
  isExpanded,
  canReorder,
  onToggleExpand,
  onSelect,
  onHoverChange,
  onChange,
  onCodFormChange,
  registerRow,
}: LayerRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sectionId,
    disabled: !canReorder,
  });

  const registry = SECTION_REGISTRY[sectionId];
  const Icon = SECTION_ICONS[sectionId];
  const childToggles = SECTION_CHILD_TOGGLES[sectionId] ?? [];
  const visible = isSectionVisible(config, sectionId);
  const hideable = canHideSection(sectionId);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <li
      ref={(node) => {
        setNodeRef(node);
        registerRow(node);
      }}
      style={style}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      className={cn(isDragging && "relative rounded-md bg-card shadow-md ring-2 ring-blue-600/20")}
    >
      <div
        className={cn(
          "flex items-center gap-1 rounded-md border px-1.5 py-1.5 text-xs transition-colors",
          isSelected
            ? "border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100"
            : isHovered
              ? "border-blue-400 bg-blue-50/60 dark:bg-blue-950/30"
              : "border-transparent hover:bg-muted/50",
          !visible && "opacity-50",
        )}
      >
        <button
          type="button"
          {...attributes}
          {...listeners}
          disabled={!canReorder}
          aria-label={`سحب لإعادة ترتيب ${registry.labelAr}`}
          className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted active:cursor-grabbing disabled:cursor-default disabled:opacity-30"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </button>

        {childToggles.length > 0 ? (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? `طي عناصر ${registry.labelAr}` : `توسيع عناصر ${registry.labelAr}`}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted"
          >
            <ChevronDown
              className={cn("size-3.5 transition-transform", isExpanded && "rotate-180")}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className="size-5 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          onClick={onSelect}
          title={registry.labelAr}
          aria-current={isSelected ? "true" : undefined}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
        >
          <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate font-medium">{registry.labelAr}</span>
          {registry.isEssential && (
            <Badge
              variant="secondary"
              className="h-4 shrink-0 border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-600"
            >
              أساسي
            </Badge>
          )}
        </button>

        {hideable && (
          <button
            type="button"
            onClick={() => onChange(setSectionVisible(config, sectionId, !visible))}
            aria-pressed={visible}
            aria-label={visible ? `إخفاء ${registry.labelAr}` : `إظهار ${registry.labelAr}`}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted"
          >
            {visible ? (
              <Eye className="size-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="size-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {isExpanded && childToggles.length > 0 && (
        <ul className="ms-5 mt-0.5 space-y-0.5 border-s border-border/60 ps-2">
          {childToggles.map((child) => {
            const childVisible = child.codKey
              ? codFormConfig[child.codKey] !== false
              : (config as unknown as Record<string, unknown>)[child.key] !== false;
            const toggle = () => {
              if (child.codKey) {
                onCodFormChange({ ...codFormConfig, [child.codKey]: !childVisible });
              } else {
                onChange({ ...config, [child.key]: !childVisible } as unknown as ProductPageLayoutConfig);
              }
            };
            return (
              <li
                key={child.key}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground",
                  !childVisible && "opacity-50",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{child.labelAr}</span>
                <button
                  type="button"
                  onClick={toggle}
                  aria-pressed={childVisible}
                  aria-label={childVisible ? `إخفاء ${child.labelAr}` : `إظهار ${child.labelAr}`}
                  className="rounded p-0.5 hover:bg-muted"
                >
                  {childVisible ? (
                    <Eye className="size-3.5" aria-hidden="true" />
                  ) : (
                    <EyeOff className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

export interface LayerTreeProps {
  config: ProductPageLayoutConfig;
  codFormConfig: CodFormCustomizationConfig;
  viewport: ViewportMode;
  selectedSectionId: ProductPageSectionId | null;
  hoveredSectionId: ProductPageSectionId | null;
  onSelectSection: (sectionId: ProductPageSectionId) => void;
  onHoverSection: (sectionId: ProductPageSectionId | null) => void;
  onChange: (next: ProductPageLayoutConfig) => void;
  onCodFormChange: (next: CodFormCustomizationConfig) => void;
}

export function LayerTree({
  config,
  codFormConfig,
  viewport,
  selectedSectionId,
  hoveredSectionId,
  onSelectSection,
  onHoverSection,
  onChange,
  onCodFormChange,
}: LayerTreeProps) {
  const [expandedIds, setExpandedIds] = useState<Set<ProductPageSectionId>>(() => new Set());
  const rowRefs = useRef(new Map<ProductPageSectionId, HTMLLIElement>());

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const order = getTreeSectionOrder(config, viewport);
  const canReorder = !isSplitLayout(config, viewport);
  const orderKey = viewport === "desktop" ? "desktopSectionOrder" : "mobileSectionOrder";

  useEffect(() => {
    if (!selectedSectionId) return;
    rowRefs.current.get(selectedSectionId)?.scrollIntoView({ block: "nearest" });
  }, [selectedSectionId]);

  const toggleExpand = (sectionId: ProductPageSectionId) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = order.indexOf(active.id as ProductPageSectionId);
    const newIndex = order.indexOf(over.id as ProductPageSectionId);
    if (oldIndex === -1 || newIndex === -1) return;
    onChange({ ...config, [orderKey]: arrayMove(order, oldIndex, newIndex) });
  };

  return (
    <div className="rounded-xl border bg-card p-2 shadow-sm">
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <span className="text-xs font-bold text-foreground">طبقات الصفحة</span>
        <span className="text-[10px] text-muted-foreground">{order.length} عنصر</span>
      </div>

      {!canReorder && (
        <p className="mb-2 rounded-md bg-muted/40 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
          في وضع «قسمان متجاوران» ترتيب الأعمدة ثابت. اختر «تتالي رأسي» من تخطيط الحاسوب لإعادة الترتيب.
        </p>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {order.map((sectionId) => (
              <LayerRow
                key={sectionId}
                sectionId={sectionId}
                config={config}
                codFormConfig={codFormConfig}
                isSelected={selectedSectionId === sectionId}
                isHovered={hoveredSectionId === sectionId}
                isExpanded={expandedIds.has(sectionId)}
                canReorder={canReorder}
                onToggleExpand={() => toggleExpand(sectionId)}
                onSelect={() => onSelectSection(sectionId)}
                onHoverChange={(hovered) => onHoverSection(hovered ? sectionId : null)}
                onChange={onChange}
                onCodFormChange={onCodFormChange}
                registerRow={(node) => {
                  if (node) rowRefs.current.set(sectionId, node);
                  else rowRefs.current.delete(sectionId);
                }}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}
