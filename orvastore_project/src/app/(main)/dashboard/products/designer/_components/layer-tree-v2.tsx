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
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, Copy, Eye, EyeOff, GripVertical, Layers, Lock, Plus, Trash2, Type, Unlock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  type BlockNode,
  type Breakpoint,
  defaultRegistry,
  type PageSchema,
  type SectionNode,
} from "@/lib/page-builder";
import type { ProductPageSectionId } from "@/lib/repository/layout-types";
import type { CodFormCustomizationConfig } from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

import { SECTION_CHILD_TOGGLES, SECTION_ICONS } from "./section-meta";

const TITLE_SETTING_TOGGLES: readonly { key: string; labelAr: string }[] = [
  { key: "showBadge", labelAr: "شارة العرض" },
  { key: "showRating", labelAr: "تقييم الزبائن والنجوم" },
  { key: "showSubtitle", labelAr: "الوصف الفرعي" },
  { key: "showPriceBox", labelAr: "بطاقة السعر والتوصيل" },
  { key: "showTrustStrip", labelAr: "بطاقتا المعاينة والتوصيل" },
  { key: "showQuickCta", labelAr: "زر «اطلب الآن»" },
];

export interface LayerTreeV2Props {
  doc: PageSchema;
  viewport: Breakpoint;
  selectedId: string | null;
  hoveredId: string | null;
  desktopLayoutMode?: "split" | "stacked";
  codFormConfig?: CodFormCustomizationConfig;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onReorderSections: (fromIndex: number, toIndex: number) => void;
  onToggleVisibility: (sectionId: string) => void;
  onToggleLock: (sectionId: string) => void;
  onDuplicate: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  onAddBlock: (sectionId: string, blockType: string) => void;
  onReorderBlocks: (sectionId: string, fromIndex: number, toIndex: number) => void;
  onToggleSectionSetting?: (sectionId: string, key: string, next: boolean) => void;
  onCodFormChange?: (next: CodFormCustomizationConfig) => void;
  onOpenLibrary?: () => void;
}

function BlockRow({
  block,
  parentLocked,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
  onDuplicate,
  onDelete,
}: {
  block: BlockNode;
  parentLocked: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
    disabled: parentLocked,
  });

  const def = defaultRegistry.get(block.type);
  let titleText = def?.name ?? block.type;
  if (typeof block.settings.question === "string" && block.settings.question.trim()) {
    titleText = block.settings.question;
  } else if (typeof block.settings.text === "string" && block.settings.text.trim()) {
    titleText = block.settings.text;
  } else if (typeof block.settings.titleAr === "string" && block.settings.titleAr.trim()) {
    titleText = block.settings.titleAr;
  } else if (typeof block.settings.content === "string" && block.settings.content.trim()) {
    titleText = block.settings.content;
  }

  const badgeEnabled = block.settings["badge.enabled"] === true && Boolean(block.settings["badge.text"]);
  const isSelected = selectedId === block.id;
  const isHovered = hoveredId === block.id;
  let rowToneClass = "border-transparent hover:bg-muted/50";
  if (isSelected) {
    rowToneClass = "border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100";
  } else if (isHovered) {
    rowToneClass = "border-blue-400 bg-blue-50/50";
  }

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      onMouseEnter={() => onHover(block.id)}
      onMouseLeave={() => onHover(null)}
      className={cn(
        "flex items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] transition-colors",
        rowToneClass,
        isDragging && "bg-card shadow-md",
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        disabled={parentLocked}
        aria-label={`ترتيب ${titleText}`}
        className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
      >
        <GripVertical className="size-3" aria-hidden="true" />
      </button>

      <Type className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />

      <button
        type="button"
        onClick={() => onSelect(block.id)}
        className="min-w-0 flex-1 truncate text-start font-medium"
      >
        {titleText}
      </button>

      {badgeEnabled && (
        <Badge variant="outline" className="h-4 px-1 py-0 text-[8px]">
          {String(block.settings["badge.text"])}
        </Badge>
      )}

      {!parentLocked && (
        <span className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onDuplicate(block.id)}
            title="تكرار البلوك"
            aria-label="تكرار البلوك"
            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Copy className="size-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(block.id)}
            title="حذف البلوك"
            aria-label="حذف البلوك"
            className="rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3" aria-hidden="true" />
          </button>
        </span>
      )}
    </li>
  );
}

function SectionRow({
  section,
  isSelected,
  isHovered,
  isExpanded,
  canReorder,
  codFormConfig,
  selectedId,
  hoveredId,
  onToggleExpand,
  onSelect,
  onHover,
  onToggleVisibility,
  onToggleLock,
  onDuplicate,
  onDelete,
  onAddBlock,
  onReorderBlocks,
  onToggleSectionSetting,
  onCodFormChange,
  registerRow,
}: {
  section: SectionNode;
  isSelected: boolean;
  isHovered: boolean;
  isExpanded: boolean;
  canReorder: boolean;
  codFormConfig?: CodFormCustomizationConfig;
  selectedId: string | null;
  hoveredId: string | null;
  onToggleExpand: () => void;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onToggleVisibility: (sectionId: string) => void;
  onToggleLock: (sectionId: string) => void;
  onDuplicate: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  onAddBlock: (sectionId: string, blockType: string) => void;
  onReorderBlocks: (sectionId: string, fromIndex: number, toIndex: number) => void;
  onToggleSectionSetting?: (sectionId: string, key: string, next: boolean) => void;
  onCodFormChange?: (next: CodFormCustomizationConfig) => void;
  registerRow: (node: HTMLLIElement | null) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: section.id,
    disabled: !canReorder,
  });

  const blockSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const def = defaultRegistry.get(section.type);
  const acceptsBlocks = def?.acceptsBlocks ?? [];
  const SectionIcon = section.type in SECTION_ICONS ? SECTION_ICONS[section.type as ProductPageSectionId] : Layers;

  const subToggles: { id: string; labelAr: string; active: boolean; onToggle: () => void }[] = [];
  if (section.type === "title" && onToggleSectionSetting) {
    for (const item of TITLE_SETTING_TOGGLES) {
      const active = section.settings[item.key] !== false;
      subToggles.push({
        id: item.key,
        labelAr: item.labelAr,
        active,
        onToggle: () => onToggleSectionSetting(section.id, item.key, !active),
      });
    }
  } else if (section.type === "orderForm") {
    for (const item of SECTION_CHILD_TOGGLES.orderForm ?? []) {
      if (item.codKey && codFormConfig && onCodFormChange) {
        const active = codFormConfig[item.codKey] !== false;
        subToggles.push({
          id: item.key,
          labelAr: item.labelAr,
          active,
          onToggle: () =>
            onCodFormChange({ ...codFormConfig, [item.codKey as keyof CodFormCustomizationConfig]: !active }),
        });
      } else if (!item.codKey && onToggleSectionSetting) {
        const active = section.settings.showCommuneOfficeNotice !== false;
        subToggles.push({
          id: item.key,
          labelAr: item.labelAr,
          active,
          onToggle: () => onToggleSectionSetting(section.id, "showCommuneOfficeNotice", !active),
        });
      }
    }
  }

  const hasChildrenOrAdd = section.blocks.length > 0 || acceptsBlocks.length > 0 || subToggles.length > 0;
  const canAddMore = section.maxBlocks === undefined || section.blocks.length < section.maxBlocks;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  const handleBlockDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = section.blocks.findIndex((b) => b.id === active.id);
    const newIndex = section.blocks.findIndex((b) => b.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      onReorderBlocks(section.id, oldIndex, newIndex);
    }
  };

  let sectionToneClass = "border-transparent hover:bg-muted/50";
  if (isSelected) {
    sectionToneClass = "border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100";
  } else if (isHovered) {
    sectionToneClass = "border-blue-400 bg-blue-50/60 dark:bg-blue-950/30";
  }

  return (
    <li
      ref={(node) => {
        setNodeRef(node);
        registerRow(node);
      }}
      style={style}
      onMouseEnter={() => onHover(section.id)}
      onMouseLeave={() => onHover(null)}
      className={cn(isDragging && "relative rounded-md bg-card shadow-md ring-2 ring-blue-600/20")}
    >
      <div
        className={cn(
          "flex items-center gap-1 rounded-md border px-1.5 py-1.5 text-xs transition-colors",
          sectionToneClass,
          !section.visible && "opacity-50",
        )}
      >
        <button
          type="button"
          {...attributes}
          {...listeners}
          disabled={!canReorder}
          aria-label={`سحب لترتيب ${section.label}`}
          className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted active:cursor-grabbing disabled:cursor-default disabled:opacity-30"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </button>

        {hasChildrenOrAdd ? (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? `طي ${section.label}` : `توسيع ${section.label}`}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted"
          >
            <ChevronDown
              className={cn("size-3.5 transition-transform", isExpanded && "rotate-180")}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className="size-4 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          onClick={() => onSelect(section.id)}
          aria-current={isSelected ? "true" : undefined}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
        >
          <SectionIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate font-medium">{section.label}</span>
          {section.type === "orderForm" && (
            <Badge
              variant="secondary"
              className="h-4 shrink-0 border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-600"
            >
              أساسي
            </Badge>
          )}
          {section.blocks.length > 0 && (
            <span className="shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
              {section.blocks.length}
            </span>
          )}
        </button>

        <span className="flex shrink-0 items-center gap-0.5">
          {!section.locked && (
            <>
              <button
                type="button"
                onClick={() => onDuplicate(section.id)}
                title="تكرار القسم"
                aria-label={`تكرار ${section.label}`}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Copy className="size-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(section.id)}
                title="حذف القسم"
                aria-label={`حذف ${section.label}`}
                className="rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-3" aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onToggleLock(section.id)}
            disabled={section.type === "orderForm"}
            title={section.locked ? "مقفل" : "قفل القسم"}
            aria-label={section.locked ? `فك قفل ${section.label}` : `قفل ${section.label}`}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-40"
          >
            {section.locked ? (
              <Lock className="size-3" aria-hidden="true" />
            ) : (
              <Unlock className="size-3" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onToggleVisibility(section.id)}
            disabled={section.locked}
            aria-pressed={section.visible}
            aria-label={section.visible ? `إخفاء ${section.label}` : `إظهار ${section.label}`}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
          >
            {section.visible ? (
              <Eye className="size-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </span>
      </div>

      {isExpanded && hasChildrenOrAdd && (
        <div className="ms-5 mt-1 space-y-1 border-border/70 border-s ps-2">
          {subToggles.length > 0 && (
            <ul className="space-y-0.5">
              {subToggles.map((child) => (
                <li
                  key={child.id}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground",
                    !child.active && "opacity-50",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{child.labelAr}</span>
                  <button
                    type="button"
                    onClick={child.onToggle}
                    aria-pressed={child.active}
                    aria-label={child.active ? `إخفاء ${child.labelAr}` : `إظهار ${child.labelAr}`}
                    className="rounded p-0.5 hover:bg-muted"
                  >
                    {child.active ? (
                      <Eye className="size-3.5" aria-hidden="true" />
                    ) : (
                      <EyeOff className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {section.blocks.length > 0 && (
            <DndContext sensors={blockSensors} collisionDetection={closestCenter} onDragEnd={handleBlockDragEnd}>
              <SortableContext items={section.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                <ul className="space-y-0.5">
                  {section.blocks.map((block) => (
                    <BlockRow
                      key={block.id}
                      block={block}
                      parentLocked={section.locked}
                      selectedId={selectedId}
                      hoveredId={hoveredId}
                      onSelect={onSelect}
                      onHover={onHover}
                      onDuplicate={onDuplicate}
                      onDelete={onDelete}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
          {!section.locked && canAddMore && acceptsBlocks.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {acceptsBlocks.map((blockType) => {
                const blockDef = defaultRegistry.get(blockType);
                return (
                  <button
                    key={blockType}
                    type="button"
                    onClick={() => onAddBlock(section.id, blockType)}
                    className="inline-flex items-center gap-1 rounded border border-dashed px-2 py-0.5 font-medium text-[10px] text-muted-foreground hover:border-primary hover:text-primary"
                  >
                    <Plus className="size-2.5" aria-hidden="true" />
                    <span>إضافة {blockDef?.name ?? blockType}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Unified Hierarchical Page Layer Tree (`طبقات الصفحة`) supporting child element toggles,
 * nested draggable blocks, DnD reordering, visibility/lock toggles, duplication, deletion, and library insertion.
 */
export function LayerTreeV2({
  doc,
  viewport,
  selectedId,
  hoveredId,
  desktopLayoutMode = "split",
  codFormConfig,
  onSelect,
  onHover,
  onReorderSections,
  onToggleVisibility,
  onToggleLock,
  onDuplicate,
  onDelete,
  onAddBlock,
  onReorderBlocks,
  onToggleSectionSetting,
  onCodFormChange,
  onOpenLibrary,
}: LayerTreeV2Props) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(["sec_faq", "sec_promoBanner"]));
  const rowRefs = useRef(new Map<string, HTMLLIElement>());

  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const canReorder = !(viewport === "desktop" && desktopLayoutMode === "split");

  const orderedSections =
    viewport === "mobile" && Array.isArray(doc.mobileSectionOrder) && doc.mobileSectionOrder.length > 0
      ? doc.mobileSectionOrder
          .map((id) => doc.sections.find((s) => s.id === id))
          .filter((s): s is SectionNode => Boolean(s))
      : doc.sections;

  const toggleExpand = (id: string) => {
    setExpandedIds((curr) => {
      const next = new Set(curr);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (!canReorder) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedSections.findIndex((s) => s.id === active.id);
    const newIndex = orderedSections.findIndex((s) => s.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      onReorderSections(oldIndex, newIndex);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-2 shadow-sm" data-testid="layer-tree-v2">
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <span className="font-bold text-foreground text-xs">طبقات الصفحة</span>
        <div className="flex items-center gap-1.5">
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium text-[10px] text-primary hover:bg-primary/5"
            >
              <Plus className="size-2.5" aria-hidden="true" />
              <span>قسم / مكوّن</span>
            </button>
          )}
          <span className="text-[10px] text-muted-foreground">{orderedSections.length} عنصر</span>
        </div>
      </div>

      {!canReorder && (
        <p className="mb-2 rounded-md bg-muted/40 px-2 py-1.5 text-[10px] text-muted-foreground leading-relaxed">
          في وضع «قسمان متجاوران» يتوزع المعرض والعنوان بجانب نموذج الطلب تلقائياً. بدّل إلى «تتالي رأسي» أو «الهاتف»
          لترتيب حر كامل.
        </p>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={orderedSections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {orderedSections.map((section) => (
              <SectionRow
                key={section.id}
                section={section}
                isSelected={selectedId === section.id}
                isHovered={hoveredId === section.id}
                isExpanded={expandedIds.has(section.id)}
                canReorder={canReorder}
                codFormConfig={codFormConfig}
                selectedId={selectedId}
                hoveredId={hoveredId}
                onToggleExpand={() => toggleExpand(section.id)}
                onSelect={onSelect}
                onHover={onHover}
                onToggleVisibility={onToggleVisibility}
                onToggleLock={onToggleLock}
                onDuplicate={onDuplicate}
                onDelete={onDelete}
                onAddBlock={onAddBlock}
                onReorderBlocks={onReorderBlocks}
                onToggleSectionSetting={onToggleSectionSetting}
                onCodFormChange={onCodFormChange}
                registerRow={(node) => {
                  if (node) rowRefs.current.set(section.id, node);
                  else rowRefs.current.delete(section.id);
                }}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}
