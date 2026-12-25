"use client";

import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Loader2,
  Monitor,
  Redo2,
  RotateCcw,
  Save,
  Smartphone,
  Tablet,
  Undo2,
} from "lucide-react";

import { Badge as AffectBadge } from "@/components/affectui/badge";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import type { StorePageStatus } from "@/lib/repository/store-pages-types";
import { unsavedAttr } from "@/lib/ui/unsaved";
import { cn } from "@/lib/utils";

import type { ViewportMode } from "./types";

export interface TopToolbarProps {
  products: {
    id: string;
    title: string;
    sku: string;
    sellingPrice: number;
    slug?: string;
    publicUrl?: string | null;
  }[];
  selectedProductId: string;
  onProductChange: (id: string) => void;
  viewport: ViewportMode;
  onViewportChange: (v: ViewportMode) => void;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onPublish: () => void;
  onReset: () => void;
  onRestoreDefaults: () => void;
  saving: boolean;
  publishing: boolean;
  pageStatus?: StorePageStatus | null;
  publicUrl?: string | null;
  previewPath?: string | null;
  isAllProducts: boolean;
  productCount: number;
}

const VIEWPORT_OPTIONS: { value: ViewportMode; label: string; icon: React.ReactNode }[] = [
  { value: "desktop", label: "حاسوب", icon: <Monitor className="size-3.5" /> },
  { value: "tablet", label: "لوحي", icon: <Tablet className="size-3.5" /> },
  { value: "mobile", label: "هاتف", icon: <Smartphone className="size-3.5" /> },
];

export function TopToolbar({
  products,
  selectedProductId,
  onProductChange,
  viewport,
  onViewportChange,
  isDirty,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSave,
  onPublish,
  onReset,
  onRestoreDefaults,
  saving,
  publishing,
  pageStatus,
  publicUrl,
  previewPath,
  isAllProducts,
  productCount,
}: TopToolbarProps) {
  const hasPageLink = Boolean(publicUrl ?? previewPath);
  const firstProduct = products[0];
  let sampleLiveUrl: string | null = null;
  if (firstProduct) {
    if (firstProduct.publicUrl && firstProduct.publicUrl.trim().length > 0) {
      sampleLiveUrl = firstProduct.publicUrl;
    } else if (firstProduct.slug) {
      sampleLiveUrl = `/p/${encodeURIComponent(firstProduct.slug)}`;
    }
  }

  return (
    <div
      data-unsaved={unsavedAttr(isDirty)}
      className={cn("flex flex-col gap-2 rounded-xl", isDirty && "bg-card/80 px-2.5 py-2")}
      dir="rtl"
    >
      {/* Row 1: Breadcrumb + Status + Actions */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <a
            href="/dashboard/products"
            className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
          >
            <ArrowRight className="size-3.5" />
            العودة إلى المنتجات
          </a>

          <div className="h-4 w-px bg-border" />

          <h1 className="text-sm font-bold text-foreground">مصمم صفحات الهبوط</h1>

          {pageStatus === "published" && (
            <ReuiBadge variant="success-light" size="sm">
              منشور الآن
            </ReuiBadge>
          )}
          {pageStatus === "preview_ready" && (
            <ReuiBadge variant="info-light" size="sm">
              جاهز للمعاينة
            </ReuiBadge>
          )}
          {isDirty && (
            <AffectBadge tone="warning" dot live size="md">
              تغييرات غير محفوظة
            </AffectBadge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Undo / Redo */}
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={onUndo}
            disabled={!canUndo}
            title="تراجع (Ctrl+Z)"
          >
            <Undo2 className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={onRedo}
            disabled={!canRedo}
            title="إعادة (Ctrl+Shift+Z)"
          >
            <Redo2 className="size-4" />
          </Button>

          <div className="h-5 w-px bg-border mx-1" />

          {/* Reset & Defaults */}
          <Button
            variant="ghost"
            size="sm"
            onClick={onRestoreDefaults}
            className="h-8 gap-1 text-xs text-muted-foreground"
            title="استعادة التخطيط الأصلي"
          >
            <RotateCcw className="size-3.5" />
            الافتراضي
          </Button>

          {isDirty && (
            <Button variant="ghost" size="sm" onClick={onReset} className="h-8 text-xs text-muted-foreground">
              تراجع
            </Button>
          )}

          <div className="h-5 w-px bg-border mx-1" />

          {/* View Published Page */}
          {hasPageLink ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1 text-xs"
              nativeButton={false}
              render={
                <a
                  href={pageStatus === "published" && publicUrl ? publicUrl : (previewPath ?? "#")}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <Eye className="size-3.5 text-blue-500" />
              <span>{pageStatus === "published" ? "عرض الصفحة" : "معاينة"}</span>
            </Button>
          ) : (
            isAllProducts &&
            sampleLiveUrl && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1 text-xs"
                nativeButton={false}
                render={<a href={sampleLiveUrl} target="_blank" rel="noopener noreferrer" />}
              >
                <Eye className="size-3.5 text-blue-500" />
                <span>عرض صفحة منتج</span>
              </Button>
            )
          )}

          {/* Save Draft */}
          <Button
            size="sm"
            onClick={onSave}
            disabled={!isDirty || saving || publishing}
            className={cn("h-8 gap-1.5 text-xs font-semibold", !isDirty && "opacity-50")}
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            حفظ المسودة
          </Button>

          {/* Publish */}
          <Button
            size="sm"
            onClick={onPublish}
            disabled={publishing || saving}
            className="h-8 gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {publishing ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>{isAllProducts ? `نشر الكل (${productCount})` : "نشر الصفحة"}</span>
          </Button>
        </div>
      </div>

      {/* Row 2: Product Selector + Viewport Switcher */}
      <div className="flex items-center gap-3 rounded-xl border bg-card p-2 shadow-sm">
        {/* Product Picker */}
        <div className="flex flex-1 items-center gap-2">
          <label
            htmlFor="designer-product-select"
            className="text-[11px] font-semibold whitespace-nowrap text-muted-foreground"
          >
            المنتج:
          </label>
          <select
            id="designer-product-select"
            value={selectedProductId}
            onChange={(e) => onProductChange(e.target.value)}
            className="w-full bg-background border rounded-lg px-3 py-1.5 text-xs font-medium focus:ring-1 focus:ring-primary focus:outline-none"
          >
            <option value="global_default">🌐 جميع صفحات المنتجات (تصميم موحد)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                📦 {p.title} ({p.sku}) — {new Intl.NumberFormat("fr-DZ").format(p.sellingPrice)} د.ج
              </option>
            ))}
          </select>
        </div>

        <div className="h-6 w-px bg-border" />

        {/* Viewport Switcher */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">المعاينة:</span>
          <div className="flex items-center gap-0.5 rounded-lg border bg-muted/30 p-0.5">
            {VIEWPORT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onViewportChange(opt.value)}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                  viewport === opt.value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.icon}
                <span className="hidden sm:inline">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
