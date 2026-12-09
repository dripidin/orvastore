"use client";

import * as React from "react";

import { Check, Clock, Copy, HelpCircle, ImagePlus, Plus, Sparkles, Star, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

const BLOCK_TYPE_OPTIONS: Array<{ value: LandingRichBlockType; labelAr: string }> = [
  { value: "hero_offer", labelAr: "بطل العرض الرئيسي (Hero Offer)" },
  { value: "how_it_works", labelAr: "خطوات الطلب والاستخدام (How it Works)" },
  { value: "before_after", labelAr: "مقارنة قبل / بعد (Before & After)" },
  { value: "comparison_table", labelAr: "جدول المقارنة مع البدائل" },
  { value: "trust_guarantee", labelAr: "بطاقة الضمان والثقة (Trust)" },
  { value: "stock_scarcity", labelAr: "تنبيه ندرة المخزون (Scarcity)" },
  { value: "studio_showcase", labelAr: "معرض صورة ستوديو بيضاء" },
  { value: "banner", labelAr: "بانر ترويجي مع صورة" },
  { value: "benefit_highlight", labelAr: "إبراز فائدة سريعة" },
];

interface LandingContentBuilderCardProps {
  config: ProductPageLayoutConfig;
  onChange: (next: ProductPageLayoutConfig) => void;
  product?: Product | null;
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
    <Card dir="rtl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 font-bold text-sm sm:text-base">
          <Sparkles className="size-4 text-amber-500" aria-hidden="true" />
          <span>منشئ محتوى صفحة الهبوط (البانرات، التقييمات والأسئلة)</span>
        </CardTitle>
        <CardDescription className="text-xs">
          خصص أسلوب الصفحة وأدرج صور بانر ترويجية وتقييمات العملاء وأسئلة مخصصة لهذا المنتج.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-xs">
        {/* Template Style + Countdown Urgency */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="font-semibold">أسلوب عرض الصفحة</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={(config.templateStyle ?? "cod_landing") === "cod_landing" ? "default" : "outline"}
                onClick={() => onChange({ ...config, templateStyle: "cod_landing" })}
                className="text-xs"
              >
                صفحة هبوط COD
              </Button>
              <Button
                type="button"
                size="sm"
                variant={config.templateStyle === "storefront_classic" ? "default" : "outline"}
                onClick={() => onChange({ ...config, templateStyle: "storefront_classic" })}
                className="text-xs"
              >
                نمط المتجر الكلاسيكي
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="promo-countdown-ar" className="flex items-center gap-1.5 font-semibold">
              <Clock className="size-3.5 text-amber-600" aria-hidden="true" />
              <span>شريط الندرة / العداد التنازلي (اختياري)</span>
            </Label>
            <Input
              id="promo-countdown-ar"
              value={config.promoCountdownTextAr ?? ""}
              onChange={(e) => onChange({ ...config, promoCountdownTextAr: e.target.value })}
              placeholder="مثال: عرض مباشر {{ product.price }} — كمية محدودة!"
              className="h-8 text-xs"
            />
          </div>
        </div>

        {/* Pure White Studio Background Mode */}
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3">
          <div>
            <div className="font-bold">خلفية ستوديو بيضاء احترافية لمعرض الصور</div>
            <div className="text-[11px] text-muted-foreground">
              تعرض صورة المنتج بإطار أبيض ناصع وظل متوازن يبرز السلعة كالمتاجر العالمية.
            </div>
          </div>
          <Switch
            checked={(config.galleryStudioBackground ?? "default") === "pure_white"}
            onCheckedChange={(val) => onChange({ ...config, galleryStudioBackground: val ? "pure_white" : "default" })}
          />
        </div>

        {/* Hydrogen-style Deep Link Variant URLs for Ads */}
        {product?.variants && product.variants.length > 0 && product.publicUrl && (
          <div className="space-y-2 rounded-xl border border-sky-200/70 bg-sky-50/40 p-3 dark:border-sky-800/60 dark:bg-sky-950/20">
            <div className="font-bold text-foreground">روابط الإعلان المباشرة للعروض (?variant=...)</div>
            <div className="text-[11px] text-muted-foreground">
              استخدم هذه الروابط في إعلانات Meta وTikTok لفتح العرض المطلوب تلقائياً داخل الفورم:
            </div>
            <div className="space-y-1.5">
              {product.variants.map((v) => {
                const deepPath = `${product.publicUrl}?variant=${encodeURIComponent(v.id)}`;
                return (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{v.label}</div>
                      <div className="truncate font-mono text-[10px] text-muted-foreground" dir="ltr">
                        {deepPath}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2 text-[11px] shrink-0"
                      onClick={() => {
                        const fullUrl =
                          typeof window !== "undefined" ? `${window.location.origin}${deepPath}` : deepPath;
                        void navigator.clipboard?.writeText(fullUrl);
                        setCopiedVarId(v.id);
                        setTimeout(() => setCopiedVarId((cur) => (cur === v.id ? null : cur)), 1800);
                      }}
                    >
                      {copiedVarId === v.id ? (
                        <Check className="size-3 text-emerald-600" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      <span>{copiedVarId === v.id ? "نُسخ" : "نسخ"}</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Landing Promo Blocks */}
        <div className="space-y-2.5 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="flex items-center gap-1.5 font-bold">
                <ImagePlus className="size-4 text-primary" aria-hidden="true" />
                <span>بلوكات صفحة الهبوط المتماسكة</span>
              </span>
              <span className="text-[10px] text-muted-foreground">
                يدعم متغيرات Liquid-lite:{" "}
                <code className="font-mono" dir="ltr">
                  {"{{ product.title }}"}
                </code>{" "}
                ·{" "}
                <code className="font-mono" dir="ltr">
                  {"{{ product.price }}"}
                </code>{" "}
                ·{" "}
                <code className="font-mono" dir="ltr">
                  {"{{ shipping.badge }}"}
                </code>
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                updateBlocks([
                  ...blocks,
                  {
                    id: `blk_${Date.now()}`,
                    type: "hero_offer",
                    titleAr: "جودة أصلية ومضمونة 100%",
                    bodyAr: "",
                    badgeAr: "ميزة العرض",
                    imageUrl: "",
                  },
                ])
              }
              className="h-7 gap-1 text-xs"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              إضافة بلوك عرض
            </Button>
          </div>

          {blocks.map((block, idx) => (
            <div key={block.id} className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={block.type}
                  aria-label="نوع البلوك"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, type: e.target.value as LandingRichBlockType };
                    updateBlocks(next);
                  }}
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                >
                  {BLOCK_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.labelAr}
                    </option>
                  ))}
                </select>
                <Input
                  value={block.titleAr}
                  placeholder="عنوان البلوك الترويجي"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, titleAr: e.target.value };
                    updateBlocks(next);
                  }}
                  className="h-8 text-xs"
                />
                <Input
                  value={block.badgeAr ?? ""}
                  placeholder="شارة صغيرة (مثل: الأكثر مبيعاً)"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, badgeAr: e.target.value || undefined };
                    updateBlocks(next);
                  }}
                  className="h-8 text-xs"
                />
              </div>
              <Textarea
                value={block.bodyAr ?? ""}
                placeholder="الشرح أو الفائدة المقنعة للزبون..."
                rows={2}
                onChange={(e) => {
                  const next = [...blocks];
                  next[idx] = { ...block, bodyAr: e.target.value || undefined };
                  updateBlocks(next);
                }}
                className="text-xs"
              />
              {(block.type === "how_it_works" || block.type === "trust_guarantee") && (
                <Textarea
                  value={(block.items ?? []).join("\n")}
                  placeholder="عناصر القائمة أو الخطوات (سطر لكل نقطة)..."
                  rows={3}
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = {
                      ...block,
                      items: e.target.value
                        .split("\n")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    };
                    updateBlocks(next);
                  }}
                  className="text-xs"
                />
              )}
              {(block.type === "before_after" || block.type === "comparison_table") && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Textarea
                    value={(block.beforePoints ?? []).join("\n")}
                    placeholder="نقاط (قبل / المنافس الرديء) — سطر لكل نقطة"
                    rows={2}
                    onChange={(e) => {
                      const next = [...blocks];
                      next[idx] = {
                        ...block,
                        beforePoints: e.target.value
                          .split("\n")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      };
                      updateBlocks(next);
                    }}
                    className="text-xs"
                  />
                  <Textarea
                    value={(block.afterPoints ?? []).join("\n")}
                    placeholder="نقاط (بعد / منتجنا) — سطر لكل نقطة"
                    rows={2}
                    onChange={(e) => {
                      const next = [...blocks];
                      next[idx] = {
                        ...block,
                        afterPoints: e.target.value
                          .split("\n")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      };
                      updateBlocks(next);
                    }}
                    className="text-xs"
                  />
                </div>
              )}
              <div className="flex items-center gap-2">
                <Input
                  value={block.imageUrl ?? ""}
                  placeholder="رابط صورة البانر (https://... أو /images/...)"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, imageUrl: e.target.value || undefined };
                    updateBlocks(next);
                  }}
                  className="h-8 flex-1 font-mono text-xs"
                  dir="ltr"
                />
                <Input
                  value={block.ctaLabelAr ?? ""}
                  placeholder="نص زر CTA (اختياري)"
                  onChange={(e) => {
                    const next = [...blocks];
                    next[idx] = { ...block, ctaLabelAr: e.target.value || undefined };
                    updateBlocks(next);
                  }}
                  className="h-8 w-40 text-xs"
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="حذف البلوك"
                  onClick={() => updateBlocks(blocks.filter((_, i) => i !== idx))}
                  className="text-destructive"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* Social Proof Reviews */}
        <div className="space-y-2.5 border-t pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold">
              <Star className="size-4 text-amber-500" aria-hidden="true" />
              <span>آراء وتقييمات الزبائن</span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                updateReviews([
                  ...reviews,
                  {
                    id: `rev_${Date.now()}`,
                    author: "كريم ب.",
                    wilaya: "الجزائر",
                    rating: 5,
                    comment: "",
                    verified: true,
                  },
                ])
              }
              className="h-7 gap-1 text-xs"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              إضافة تقييم
            </Button>
          </div>

          {reviews.map((rev, idx) => (
            <div key={rev.id} className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <Input
                    value={rev.author}
                    placeholder="اسم العميل"
                    onChange={(e) => {
                      const next = [...reviews];
                      next[idx] = { ...rev, author: e.target.value };
                      updateReviews(next);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="sm:col-span-4">
                  <Input
                    value={rev.wilaya ?? ""}
                    placeholder="الولاية (مثل: وهران)"
                    onChange={(e) => {
                      const next = [...reviews];
                      next[idx] = { ...rev, wilaya: e.target.value || undefined };
                      updateReviews(next);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1 sm:col-span-3">
                  <Input
                    type="number"
                    min={1}
                    max={5}
                    value={rev.rating}
                    aria-label="التقييم من 5"
                    onChange={(e) => {
                      const next = [...reviews];
                      next[idx] = { ...rev, rating: Math.max(1, Math.min(5, Number(e.target.value) || 5)) };
                      updateReviews(next);
                    }}
                    className="h-8 font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="حذف التقييم"
                    onClick={() => updateReviews(reviews.filter((_, i) => i !== idx))}
                    className="text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <Textarea
                value={rev.comment}
                placeholder="تعليق العميل بعد الاستلام..."
                rows={2}
                onChange={(e) => {
                  const next = [...reviews];
                  next[idx] = { ...rev, comment: e.target.value };
                  updateReviews(next);
                }}
                className="text-xs"
              />
            </div>
          ))}
        </div>

        {/* Custom Per-Product FAQs */}
        <div className="space-y-2.5 border-t pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold">
              <HelpCircle className="size-4 text-primary" aria-hidden="true" />
              <span>أسئلة شائعة مخصصة للمنتج</span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => updateFaqs([...faqItems, { id: `faq_${Date.now()}`, question: "", answer: "" }])}
              className="h-7 gap-1 text-xs"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              إضافة سؤال
            </Button>
          </div>

          {faqItems.map((item, idx) => (
            <div key={item.id} className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                <Input
                  value={item.question}
                  placeholder="السؤال..."
                  onChange={(e) => {
                    const next = [...faqItems];
                    next[idx] = { ...item, question: e.target.value };
                    updateFaqs(next);
                  }}
                  className="h-8 flex-1 text-xs"
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="حذف السؤال"
                  onClick={() => updateFaqs(faqItems.filter((_, i) => i !== idx))}
                  className="text-destructive"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
              <Textarea
                value={item.answer}
                placeholder="الإجابة الواضحة..."
                rows={2}
                onChange={(e) => {
                  const next = [...faqItems];
                  next[idx] = { ...item, answer: e.target.value };
                  updateFaqs(next);
                }}
                className="text-xs"
              />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
