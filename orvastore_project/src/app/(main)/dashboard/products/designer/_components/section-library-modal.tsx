"use client";

import { useMemo, useState } from "react";

import { Layers, Plus, Search, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { type ComponentCategory, defaultRegistry, type Settings } from "@/lib/page-builder";
import { cn } from "@/lib/utils";

export interface SectionLibraryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectSection: (type: string, presetSettings?: Settings) => void;
}

const CATEGORIES: readonly { value: "all" | ComponentCategory; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "Layout", label: "التخطيط" },
  { value: "E-Commerce", label: "التجارة" },
  { value: "Content", label: "المحتوى" },
  { value: "Media", label: "الوسائط" },
  { value: "Navigation", label: "التنقل" },
];

export function SectionLibraryModal({ open, onOpenChange, onSelectSection }: SectionLibraryModalProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | ComponentCategory>("all");

  const definitions = useMemo(() => {
    const sections = defaultRegistry.list({ kind: "section" });
    const standaloneBlocks = defaultRegistry.list({ kind: "block" }).filter((def) => def.type !== "faq_item");
    const allItems = [...standaloneBlocks, ...sections];
    const q = query.trim().toLowerCase();
    return allItems.filter((def) => {
      if (category !== "all" && def.category !== category) return false;
      if (!q) return true;
      return def.name.toLowerCase().includes(q) || def.type.toLowerCase().includes(q);
    });
  }, [category, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-bold text-base">
            <Layers className="size-4 text-primary" />
            <span>مكتبة الأقسام الجاهزة</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            اختر قسماً أو نموذجاً جاهزاً لإضافته إلى الصفحة وتخصيصه مباشرة.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالاسم أو النوع (Hero, Product Grid, FAQ...)"
              className="h-8 ps-8 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setCategory(cat.value)}
                className={cn(
                  "rounded-full border px-2.5 py-1 font-medium text-[11px] transition-colors",
                  category === cat.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-muted/40 text-muted-foreground hover:text-foreground",
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid max-h-[380px] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
            {definitions.map((def) => (
              <div
                key={def.type}
                className="flex flex-col justify-between gap-2 rounded-xl border bg-card p-3 transition-colors hover:border-primary/50"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground text-xs">{def.name}</span>
                    <Badge variant="outline" className="h-4 px-1.5 py-0 text-[9px]">
                      {def.kind === "block" ? `مكوّن · ${def.category}` : def.category}
                    </Badge>
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground">{def.type}</p>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSection(def.type);
                      onOpenChange(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 font-medium text-[11px] text-primary-foreground hover:opacity-90"
                  >
                    <Plus className="size-3" />
                    <span>{def.kind === "block" ? "إدراج المكون" : "إدراج القسم"}</span>
                  </button>

                  {def.presets?.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onSelectSection(def.type, preset.settings);
                        onOpenChange(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium text-[10px] text-muted-foreground hover:border-primary hover:text-primary"
                    >
                      <Sparkles className="size-2.5" />
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
