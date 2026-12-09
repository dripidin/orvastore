"use client";

import type * as React from "react";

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
import { GripVertical, MoveDown, MoveUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ALL_LAYOUT_SECTIONS, type ProductPageSectionId } from "@/lib/repository/layout-types";

interface SortableItemRowProps {
  id: ProductPageSectionId;
  index: number;
  total: number;
  visible: boolean;
  onMove: (index: number, direction: "up" | "down") => void;
}

function SortableItemRow({ id, index, total, visible, onMove }: SortableItemRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const meta = ALL_LAYOUT_SECTIONS.find((s) => s.id === id);
  if (!meta) return null;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs transition-all ${
        isDragging ? "border-primary bg-card shadow-md ring-2 ring-primary/20" : ""
      } ${
        !visible
          ? "border-dashed bg-muted/20 opacity-50"
          : "border-border bg-background shadow-xs hover:border-primary/40"
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`سحب لإعادة ترتيب ${meta.labelAr}`}
          className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </button>
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono font-bold text-[10px] text-muted-foreground">
          {index + 1}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 truncate font-semibold text-foreground">
            {meta.labelAr}
            {meta.isEssential && (
              <Badge
                variant="secondary"
                className="h-4 border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-600"
              >
                أساسي
              </Badge>
            )}
          </div>
          <div className="truncate text-[10px] text-muted-foreground">{meta.descriptionAr}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onMove(index, "up")}
          disabled={index === 0}
          className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-20"
          title="تحريك للأعلى"
        >
          <MoveUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onMove(index, "down")}
          disabled={index === total - 1}
          className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-20"
          title="تحريك للأسفل"
        >
          <MoveDown className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface SortableSectionListProps {
  order: ProductPageSectionId[];
  isVisible: (id: ProductPageSectionId) => boolean;
  onReorder: (nextOrder: ProductPageSectionId[]) => void;
  onMove: (index: number, direction: "up" | "down") => void;
}

export function SortableSectionList({ order, isVisible, onReorder, onMove }: SortableSectionListProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = order.indexOf(active.id as ProductPageSectionId);
    const newIndex = order.indexOf(over.id as ProductPageSectionId);
    if (oldIndex !== -1 && newIndex !== -1) {
      onReorder(arrayMove(order, oldIndex, newIndex));
    }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={order} strategy={verticalListSortingStrategy}>
        <div className="space-y-2 pt-1">
          {order.map((secId, idx) => (
            <SortableItemRow
              key={secId}
              id={secId}
              index={idx}
              total={order.length}
              visible={isVisible(secId)}
              onMove={onMove}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
