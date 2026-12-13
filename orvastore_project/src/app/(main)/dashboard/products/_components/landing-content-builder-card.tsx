"use client";

import * as React from "react";

import { Check, ChevronDown, Clock, Copy, HelpCircle, ImagePlus, Plus, Sparkles, Star, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type {
  LandingRichBlock,
  LandingRichBlockType,
  ProductFaqItem,
  ProductPageLayoutConfig,
  ProductReviewItem,
} from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import { cn } from "@/lib/utils";

const BLOCK_TYPE_OPTIONS: Array<{ value: LandingRichBlockType; labelAr: string; icon: string }> = [
  { value: "text", labelAr: "نص حر", icon: "📝" },
  { value: "hero_offer", labelAr: "بطل العرض الرئيسي", icon: "🎯" },
  { value: "how_it_works", labelAr: "خطوات الطلب والاستخدام", icon: "📋" },
  { value: "before_after", labelAr: "مقارنة قبل / بعد", icon: "⚖️" },
  { value: "comparison_table", labelAr: "جدول المقارنة", icon: "📊" },
  { value: "trust_guarantee", labelAr: "بطاقة الضمان والثقة", icon: "🛡️" },
  { value: "stock_scarcity", labelAr: "تنبيه ندرة المخزون", icon: "⚡" },
  { value: "studio_showcase", labelAr: "معرض صورة ستوديو", icon: "📸" },
  { value: "banner", labelAr: "بانر ترويجي", icon: "🖼️" },
  { value: "benefit_highlight", labelAr: "إبراز فائدة سريعة", icon: "✨" },
];

interface LandingContentBuilderCardProps {
  config: ProductPageLayoutConfig;
  onChange: (next: ProductPageLayoutConfig) => void;
  product?: Product | null;
}

function SectionHeader({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/40">
      <div className="flex items-start gap-2.5 flex-1 min-w-0">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground truncate">{title}</h3>
          {description && <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

function CollapsibleSection({
  title,
  icon: Icon,
  defaultOpen = false,
  children,
  count,
}: {
  title: string;
  icon: React.ElementType;
  defaultOpen?: boolean;
  children: React.ReactNode;
  count?: number;
}) {
  const [open, setOpen] = React.useState(defaultOpen);

  return (
    <div className="border border-border/60 rounded-lg bg-background overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted/40 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" />
          <span>{title}</span>
          {count !== undefined && (
            <span className="flex items-center justify-center size-5 rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
              {count}
            </span>
          )}
        </div>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="border-t border-border/40 p-3 space-y-3">{children}</div>}
    </div>
  );
}

export function LandingContentBuilderCard({ config, onChange, product }: LandingContentBuilderCardProps) {
  const blocks = config.landingBlocks ?? [];
  const reviews = config.reviews ?? [];
  const faqItems = config.faqItems ?? [];
  const [copiedVarId, setCopiedVarId] = React.useState<string | null>(null);

  const updateBlocks = (next: LandingRichBlock[]) => onChange({ ...config, landingBlocks: next });
  const updateReviews = (next: ProductReviewItem[]) => onChange({ ...config, reviews: next });
  const updateFaqs = (next: ProductFaqItem[]) => onChange({ ...config, faqItems: next });

  return (
    <div className="space-y-4">
      {/* Page Style & Countdown */}
      <div className="space-y-3">
        <SectionHeader icon={Sparkles} title="أسلوب الصفحة" description="اختر نمط العرض وأضف عدّاد الندرة" />

        <div className="space-y-3">
          <div>
            <Label className="text-xs font-medium text-foreground mb-1.5 block">نمط القالب</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChange({ ...config, templateStyle: "cod_landing" })}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-lg border-2 p-3 text-xs font-medium transition-all",
                  (config.templateStyle ?? "cod_landing") === "cod_landing"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-muted-foreground/50",
                )}
              >
                <span className="text-lg">🎯</span>
                <span>صفحة هبوط COD</span>
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...config, templateStyle: "storefront_classic" })}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-lg border-2 p-3 text-xs font-medium transition-all",
                  config.templateStyle === "storefront_classic"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-muted-foreground/50",
                )}
              >
                <span className="text-lg">🏪</span>
                <span>المتجر الكلاسيكي</span>
              </button>
            </div>
          </div>

          <div>
            <Label
              htmlFor="promo-countdown-ar"
              className="text-xs font-medium text-foreground mb-1.5 flex items-center gap-1.5"
            >
              <Clock className="size-3.5 text-amber-600" />
              شريط الندرة (اختياري)
            </Label>
            <Input
              id="promo-countdown-ar"
              value={config.promoCountdownTextAr ?? ""}
              onChange={(e) => onChange({ ...config, promoCountdownTextAr: e.target.value })}
              placeholder="مثال: عرض مباشر — كمية محدودة!"
              className="h-9 text-xs bg-background"
            />
          </div>
        </div>
      </div>

      {/* Studio Background */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/30 p-3">
        <div className="flex items-start gap-2.5 flex-1 min-w-0">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
            <ImagePlus className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-foreground">خلفية ستوديو بيضاء</div>
            <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed">إطار أبيض ناصع وظل متوازن للمنتج</div>
          </div>
        </div>
        <Switch
          checked={(config.galleryStudioBackground ?? "default") === "pure_white"}
          onCheckedChange={(val) => onChange({ ...config, galleryStudioBackground: val ? "pure_white" : "default" })}
        />
      </div>

      {/* Variant Deep Links */}
      {product?.variants && product.variants.length > 0 && product.publicUrl && (
        <CollapsibleSection title="روابط الإعلان المباشرة" icon={Copy} count={product.variants.length}>
          <div className="space-y-2">
            {product.variants.map((v) => {
              const deepPath = `${product.publicUrl}?variant=${encodeURIComponent(v.id)}`;
              return (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-foreground truncate">{v.label}</div>
                    <div className="text-[10px] text-muted-foreground truncate font-mono mt-0.5" dir="ltr">
                      {deepPath}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0 shrink-0"
                    onClick={() => {
                      const fullUrl = typeof window !== "undefined" ? `${window.location.origin}${deepPath}` : deepPath;
                      void navigator.clipboard?.writeText(fullUrl);
                      setCopiedVarId(v.id);
                      setTimeout(() => setCopiedVarId((cur) => (cur === v.id ? null : cur)), 1800);
                    }}
                  >
                    {copiedVarId === v.id ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-3.5 text-muted-foreground" />
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        </CollapsibleSection>
      )}

      {/* Landing Blocks */}
      <CollapsibleSection title="بلوكات صفحة الهبوط" icon={ImagePlus} defaultOpen={true} count={blocks.length}>
        <div className="space-y-2">
          <div className="text-[10px] text-muted-foreground leading-relaxed">
            يدعم متغيرات Liquid-lite:{" "}
            <code className="font-mono text-[9px] bg-muted px-1 py-0.5 rounded" dir="ltr">
              {"{{ product.title }}"}
            </code>{" "}
            ·{" "}
            <code className="font-mono text-[9px] bg-muted px-1 py-0.5 rounded" dir="ltr">
              {"{{ product.price }}"}
            </code>
          </div>

          {blocks.map((block, idx) => (
            <div key={block.id} className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                <select
                  value={block.type}
                  aria-label="نوع البلوك"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, type: e.target.value as LandingRichBlockType };
                    updateBlocks(next);
                  }}
                  className="h-8 flex-1 rounded-md border border-border/60 bg-background px-2 text-xs"
                >
                  {BLOCK_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.icon} {opt.labelAr}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  onClick={() => updateBlocks(blocks.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>

              <Input
                value={block.titleAr}
                placeholder={block.type === "text" ? "عنوان النص (اختياري)" : "عنوان البلوك"}
                onChange={(e) => {
                  const next = [...blocks];
                  next[idx] = { ...block, titleAr: e.target.value };
                  updateBlocks(next);
                }}
                className="h-8 text-xs bg-background"
              />

              {block.type !== "text" && (
                <Input
                  value={block.badgeAr ?? ""}
                  placeholder="شارة (مثل: الأكثر مبيعاً)"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, badgeAr: e.target.value || undefined };
                    updateBlocks(next);
                  }}
                  className="h-8 text-xs bg-background"
                />
              )}

              <Textarea
                value={block.bodyAr ?? ""}
                placeholder={block.type === "text" ? "اكتب النص هنا..." : "الشرح أو الفائدة..."}
                rows={block.type === "text" ? 5 : 2}
                onChange={(e) => {
                  const next = [...blocks];
                  next[idx] = { ...block, bodyAr: e.target.value || undefined };
                  updateBlocks(next);
                }}
                className="text-xs resize-none"
              />

              {block.type !== "text" && (
                <Input
                  value={block.imageUrl ?? ""}
                  placeholder="رابط الصورة (https://...)"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, imageUrl: e.target.value || undefined };
                    updateBlocks(next);
                  }}
                  className="h-8 text-xs font-mono bg-background"
                  dir="ltr"
                />
              )}
            </div>
          ))}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              updateBlocks([
                ...blocks,
                {
                  id: `txt_${Date.now()}`,
                  type: "text",
                  titleAr: "",
                  bodyAr: "",
                },
              ])
            }
            className="w-full h-9 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            إضافة نص
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              updateBlocks([
                ...blocks,
                {
                  id: `blk_${Date.now()}`,
                  type: "hero_offer",
                  titleAr: "",
                  bodyAr: "",
                  badgeAr: undefined,
                  imageUrl: undefined,
                },
              ])
            }
            className="w-full h-9 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            إضافة بلوك جديد
          </Button>
        </div>
      </CollapsibleSection>

      {/* Reviews */}
      <CollapsibleSection title="آراء الزبائن" icon={Star} count={reviews.length}>
        <div className="space-y-2">
          {reviews.map((rev, idx) => (
            <div key={rev.id} className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="grid grid-cols-12 gap-2">
                <Input
                  value={rev.author}
                  placeholder="الاسم"
                  onChange={(e) => {
                    const next = [...reviews];
                    next[idx] = { ...rev, author: e.target.value };
                    updateReviews(next);
                  }}
                  className="h-8 text-xs bg-background sm:col-span-5"
                />
                <Input
                  value={rev.wilaya ?? ""}
                  placeholder="الولاية"
                  onChange={(e) => {
                    const next = [...reviews];
                    next[idx] = { ...rev, wilaya: e.target.value || undefined };
                    updateReviews(next);
                  }}
                  className="h-8 text-xs bg-background sm:col-span-4"
                />
                <div className="flex items-center gap-1 sm:col-span-3">
                  <Input
                    type="number"
                    min={1}
                    max={5}
                    value={rev.rating}
                    aria-label="التقييم"
                    onChange={(e) => {
                      const next = [...reviews];
                      next[idx] = { ...rev, rating: Math.max(1, Math.min(5, Number(e.target.value) || 5)) };
                      updateReviews(next);
                    }}
                    className="h-8 text-xs font-mono bg-background flex-1"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => updateReviews(reviews.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
              <Textarea
                value={rev.comment}
                placeholder="تعليق العميل..."
                rows={2}
                onChange={(e) => {
                  const next = [...reviews];
                  next[idx] = { ...rev, comment: e.target.value };
                  updateReviews(next);
                }}
                className="text-xs resize-none"
              />
            </div>
          ))}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              updateReviews([
                ...reviews,
                {
                  id: `rev_${Date.now()}`,
                  author: "",
                  wilaya: undefined,
                  rating: 5,
                  comment: "",
                  verified: true,
                },
              ])
            }
            className="w-full h-9 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            إضافة تقييم
          </Button>
        </div>
      </CollapsibleSection>

      {/* FAQs */}
      <CollapsibleSection title="الأسئلة الشائعة" icon={HelpCircle} count={faqItems.length}>
        <div className="space-y-2">
          {faqItems.map((item, idx) => (
            <div key={item.id} className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                <Input
                  value={item.question}
                  placeholder="السؤال..."
                  onChange={(e) => {
                    const next = [...faqItems];
                    next[idx] = { ...item, question: e.target.value };
                    updateFaqs(next);
                  }}
                  className="h-8 flex-1 text-xs bg-background"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  onClick={() => updateFaqs(faqItems.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <Textarea
                value={item.answer}
                placeholder="الإجابة..."
                rows={2}
                onChange={(e) => {
                  const next = [...faqItems];
                  next[idx] = { ...item, answer: e.target.value };
                  updateFaqs(next);
                }}
                className="text-xs resize-none"
              />
            </div>
          ))}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => updateFaqs([...faqItems, { id: `faq_${Date.now()}`, question: "", answer: "" }])}
            className="w-full h-9 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" />
            إضافة سؤال
          </Button>
        </div>
      </CollapsibleSection>
    </div>
  );
}
