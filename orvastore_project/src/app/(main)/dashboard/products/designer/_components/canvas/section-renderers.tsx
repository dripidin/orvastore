"use client";

import type React from "react";

import Image from "next/image";

import { CheckCircle2, MapPin, Package, ShieldCheck, Star, Truck } from "lucide-react";

import { PromoBlocksSection } from "@/components/storefront/pack/landing-rich-blocks";
import { formatShippingBadgeAr } from "@/lib/delivery/shipping-policy";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import type { ProductPageLayoutConfig, ProductPageSectionId } from "@/lib/repository/layout-types";
import type { Product } from "@/lib/repository/product-types";
import { resolveClassicFormSkin, resolveFormContrastSkin } from "@/lib/settings/form-contrast";
import { type CodFormCustomizationConfig, DEFAULT_COD_FORM_CONFIG } from "@/lib/settings/storefront-theme";
import { cn } from "@/lib/utils";

const ALGERIA_WILAYAS = [
  "01 - أدرار",
  "02 - الشلف",
  "03 - الأغواط",
  "04 - أم البواقي",
  "05 - باتنة",
  "06 - بجاية",
  "07 - بسكرة",
  "08 - بشار",
  "09 - البليدة",
  "10 - البويرة",
  "16 - الجزائر",
  "19 - سطيف",
  "25 - قسنطينة",
  "31 - وهران",
  "35 - بومرداس",
];

export interface DemoOrderFormState {
  name: string;
  setName: (value: string) => void;
  phone: string;
  setPhone: (value: string) => void;
  wilaya: string;
  setWilaya: (value: string) => void;
  delivery: "home" | "desk";
  setDelivery: (value: "home" | "desk") => void;
  onSubmit: (event: React.FormEvent) => void;
}

export interface SectionRendererProps {
  product: Product | null;
  products: Product[];
  config: ProductPageLayoutConfig;
  codFormConfig: CodFormCustomizationConfig;
  demoForm: DemoOrderFormState;
  onSelectProduct: (productId: string) => void;
}

function SectionEmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 text-center text-[11px] text-slate-500">
      {message}
    </div>
  );
}

function TitleSection({ product, config, codFormConfig }: SectionRendererProps) {
  if (!product) return <SectionEmptyState message="لم يتم اختيار منتج بعد." />;

  const showBadge = config.showTitleBadge !== false;
  const showRating = config.showTitleRating !== false;
  const showSubtitle = config.showTitleSubtitle !== false;
  const showPriceBox = config.showTitlePriceBox !== false;
  const showTrustStrip = config.showTitleTrustStrip !== false;
  const showQuickCta = config.showTitleQuickCta !== false;
  const formCfg = codFormConfig ?? DEFAULT_COD_FORM_CONFIG;
  const showPriceNow = formCfg.showPriceNow !== false;
  const showPriceBefore = formCfg.showPriceBefore !== false;
  const showHeadline = formCfg.showHeadline !== false;
  const showSavingsBadge = formCfg.showSavingsBadge !== false;
  const showOfferTimer = formCfg.showOfferTimer !== false && Boolean(formCfg.offerTimerEndsAt);

  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-right shadow-xs">
      {(showBadge || showRating) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showBadge && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
              باقة متكاملة
            </span>
          )}
          {showRating && (
            <div className="flex items-center gap-1 text-[10px] text-slate-500">
              <div className="flex text-amber-500">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <Star key={idx} className="size-3 fill-amber-500 text-amber-500" />
                ))}
              </div>
              <span className="font-bold text-slate-900 font-mono">4.9 / 5</span>
              <span>(142 تقييم)</span>
            </div>
          )}
        </div>
      )}

      {showHeadline && <h2 className="text-lg font-black leading-snug text-slate-900">{product.title}</h2>}
      {showSubtitle && product.subtitle && <p className="text-[11px] text-slate-600">{product.subtitle}</p>}

      {showPriceBox && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          {(showPriceNow || showPriceBefore) && (
            <div className="flex flex-wrap items-baseline gap-2">
              {showPriceNow && (
                <span className="font-mono text-lg font-black text-amber-600">
                  {new Intl.NumberFormat("fr-DZ").format(product.sellingPrice)} د.ج
                </span>
              )}
              {showPriceBefore && (
                <span className="font-mono text-[11px] text-slate-400 line-through">
                  {new Intl.NumberFormat("fr-DZ").format(product.sellingPrice + 4500)} د.ج
                </span>
              )}
              {showSavingsBadge && showPriceNow && showPriceBefore && (
                <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-600">
                  توفير 4500 د.ج
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              <Truck className="size-3" />
              توصيل سريع
            </span>
            <span className="rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
              الدفع عند الاستلام
            </span>
          </div>
        </div>
      )}

      {showOfferTimer && formCfg.offerTimerEndsAt && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-center font-mono text-[10px] font-semibold text-amber-900">
          ينتهي العرض في {new Date(formCfg.offerTimerEndsAt).toLocaleString("ar-DZ")}
        </div>
      )}

      {showTrustStrip && (
        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2 text-[10px]">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <ShieldCheck className="size-3.5 text-emerald-600 shrink-0" />
            <div>
              <div className="font-bold text-slate-900">المعاينة قبل الدفع</div>
              <div className="text-slate-500 text-[9px]">افحص محتوى الطرد يداً بيد</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <Truck className="size-3.5 text-amber-600 shrink-0" />
            <div>
              <div className="font-bold text-slate-900">توصيل سريع لجميع الولايات</div>
              <div className="text-slate-500 text-[9px]">خلال 24 إلى 48 ساعة</div>
            </div>
          </div>
        </div>
      )}

      {showQuickCta && (
        <div className="rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-3 py-2 text-center text-[11px] font-black text-slate-950">
          اطلب الآن — الدفع عند الاستلام ({new Intl.NumberFormat("fr-DZ").format(product.sellingPrice)} د.ج)
        </div>
      )}
    </div>
  );
}

function SubtitleSection({ product }: SectionRendererProps) {
  if (!product) return <SectionEmptyState message="لم يتم اختيار منتج بعد." />;

  return (
    <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200 leading-relaxed">
      <span className="inline-block bg-amber-100 text-amber-900 border border-amber-300 text-[10px] px-2 py-0.5 rounded-full font-bold me-1.5">
        باقة متكاملة
      </span>
      {product.subtitle}
    </div>
  );
}

function GallerySection({ product, config }: SectionRendererProps) {
  const cover = product?.images[0] ?? "/placeholder.svg";
  const isPureWhite = config.galleryStudioBackground === "pure_white";

  return (
    <div className="space-y-2">
      <div
        className={`relative aspect-4/3 w-full rounded-xl overflow-hidden border flex items-center justify-center ${
          isPureWhite ? "border-slate-200/70 bg-white p-4 ring-1 ring-slate-100" : "border-slate-200 bg-slate-50"
        }`}
      >
        <Image
          src={cover}
          alt={product?.title ?? "Product"}
          fill
          sizes="(max-width: 768px) 100vw, 50vw"
          className={isPureWhite ? "object-contain p-4" : "object-cover"}
          unoptimized={shouldUseUnoptimizedImage(cover)}
        />
        <div className="absolute top-2 right-2 bg-white/95 backdrop-blur-xs text-amber-800 text-[10px] px-2 py-0.5 rounded-md font-bold border border-slate-200 shadow-2xs">
          {isPureWhite ? "خلفية ستوديو بيضاء" : "ضمان المعاينة"}
        </div>
      </div>
      {product && product.images.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {product.images.map((img, i) => (
            <div
              key={i}
              className={`relative size-12 rounded-lg overflow-hidden border ${
                i === 0 ? "border-amber-500 ring-1 ring-amber-500" : "border-slate-200 opacity-70"
              }`}
            >
              <Image
                src={img}
                alt="Thumb"
                fill
                sizes="48px"
                className="object-cover"
                unoptimized={shouldUseUnoptimizedImage(img)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OrderFormSection({ product, config, codFormConfig, demoForm }: SectionRendererProps) {
  const price = product?.sellingPrice ?? 4950;
  const shipping = demoForm.delivery === "home" ? 500 : 350;
  const total = price + shipping;
  const formCfg = codFormConfig ?? DEFAULT_COD_FORM_CONFIG;
  const skin =
    formCfg.formStyle === "monochrome"
      ? resolveFormContrastSkin(formCfg.formContrast, formCfg.accentColor)
      : resolveClassicFormSkin(formCfg.accentColor);
  const radiusClass =
    formCfg.cornerRadius === "sharp" ? "rounded-md" : formCfg.cornerRadius === "pill" ? "rounded-3xl" : "rounded-2xl";
  const cardStyleClass =
    formCfg.cardStyle === "elevated" ? "shadow-2xl" : formCfg.cardStyle === "borderless" ? "border-0 shadow-none" : "";
  const originalPrice = product?.originalPrice ?? price + 4500;
  const savings = originalPrice - price;

  if (formCfg.showOrderForm === false) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-600"
      >
        الطلب من هذه الصفحة متوقف حالياً.
      </div>
    );
  }

  return (
    <div
      className={cn(
        radiusClass,
        cardStyleClass,
        formCfg.compactMode ? "flex flex-col gap-2.5 p-3.5" : "flex flex-col gap-3.5 p-5",
        "border-2",
        formCfg.cardStyle === "elevated" && "shadow-xl",
        formCfg.formStyle === "monochrome" && formCfg.formContrast === "black" && "border-neutral-700 text-neutral-50",
        formCfg.formStyle === "monochrome" &&
          formCfg.formContrast === "charcoal" &&
          "border-neutral-600 text-neutral-50",
        formCfg.formStyle !== "monochrome" && "border-slate-200 text-slate-900",
      )}
    >
      {formCfg.showHeaderSection && (
        <div className={cn("flex flex-col gap-1 border-b pb-2.5", skin.rule)}>
          <span className={cn("inline-block w-fit rounded-full px-2.5 py-0.5 text-[10px] font-bold", skin.badge)}>
            {formCfg.headerBadgeAr}
          </span>
          <div className={cn("text-sm font-black", skin.title)}>{formCfg.headerTitleAr}</div>
        </div>
      )}

      <form onSubmit={demoForm.onSubmit} className="flex flex-col gap-2.5">
        <div>
          <label htmlFor="designer-demo-name" className={cn("mb-1 block text-[11px] font-semibold", skin.label)}>
            الاسم واللقب الكريم <span className={skin.required}>*</span>
          </label>
          <input
            id="designer-demo-name"
            type="text"
            value={demoForm.name}
            onChange={(e) => demoForm.setName(e.target.value)}
            placeholder="مثال: كريم بن علي"
            className={skin.input}
            required
          />
        </div>

        <div>
          <label htmlFor="designer-demo-phone" className={cn("mb-1 block text-[11px] font-semibold", skin.label)}>
            رقم الهاتف للتواصل <span className={skin.required}>*</span>
          </label>
          <input
            id="designer-demo-phone"
            type="tel"
            value={demoForm.phone}
            onChange={(e) => demoForm.setPhone(e.target.value)}
            placeholder="05 / 06 / 07 XX XX XX XX"
            className={cn(skin.input, "text-left font-mono")}
            required
          />
        </div>

        <div className={cn("grid gap-2", formCfg.showCommuneField ? "grid-cols-2" : "grid-cols-1")}>
          <div>
            <label htmlFor="designer-demo-wilaya" className={cn("mb-1 block text-[11px] font-semibold", skin.label)}>
              الولاية <span className={skin.required}>*</span>
            </label>
            <select
              id="designer-demo-wilaya"
              value={demoForm.wilaya}
              onChange={(e) => demoForm.setWilaya(e.target.value)}
              className={skin.input}
            >
              {ALGERIA_WILAYAS.map((w) => (
                <option key={w} value={w} className="bg-white text-slate-900">
                  {w}
                </option>
              ))}
            </select>
          </div>
          {formCfg.showCommuneField && (
            <div>
              <label htmlFor="designer-demo-commune" className={cn("mb-1 block text-[11px] font-semibold", skin.label)}>
                البلدية <span className={skin.required}>*</span>
              </label>
              <input
                id="designer-demo-commune"
                type="text"
                placeholder="بلدية الجزائر الوسطى"
                className={skin.input}
                required
              />
            </div>
          )}
        </div>

        {config.showCommuneOfficeNotice !== false && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-[10px] text-emerald-900">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-bold text-white">
                <MapPin className="size-2.5" />
                مكتب استلام متوفر في بلديتك
              </span>
              <span className="font-bold">بلدية الجزائر الوسطى</span>
            </div>
            <p className="mt-1 leading-relaxed text-emerald-800/90">
              تتوفر البلدية على مكتب استلام مباشر (Stop-Desk) بسعر أقل أو التوصيل لباب المنزل.
            </p>
          </div>
        )}

        {formCfg.showDeliveryChoice !== false && (
          <div>
            <span className={cn("mb-1 block text-[11px] font-semibold", skin.label)}>مكان الاستلام:</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => demoForm.setDelivery("home")}
                className={cn(
                  "rounded-lg border p-2 text-right transition-all",
                  demoForm.delivery === "home" ? skin.cardSelected : skin.cardIdle,
                )}
              >
                <div className="text-[11px]">توصيل للمنزل</div>
                <div className={cn("font-mono text-[9px]", skin.muted)}>500 د.ج</div>
              </button>
              <button
                type="button"
                onClick={() => demoForm.setDelivery("desk")}
                className={cn(
                  "rounded-lg border p-2 text-right transition-all",
                  demoForm.delivery === "desk" ? skin.cardSelected : skin.cardIdle,
                )}
              >
                <div className="text-[11px]">مكتب الشحن</div>
                <div className={cn("font-mono text-[9px]", skin.muted)}>350 د.ج</div>
              </button>
            </div>
          </div>
        )}

        {formCfg.showCustomerAddress !== false && demoForm.delivery === "home" && (
          <div>
            <label htmlFor="designer-demo-address" className={cn("mb-1 block text-[11px] font-semibold", skin.label)}>
              عنوان التوصيل {formCfg.requireDeliveryAddress ? <span className={skin.required}>*</span> : "(اختياري)"}
            </label>
            <input
              id="designer-demo-address"
              type="text"
              placeholder="الشارع، الحي، رقم المنزل"
              className={skin.input}
              required={formCfg.requireDeliveryAddress}
            />
          </div>
        )}

        {formCfg.showPickupOfficeWarning !== false && demoForm.delivery === "desk" && (
          <div
            className={cn(
              "rounded-xl border px-3 py-2 text-[11px]",
              skin.inverse
                ? "border-neutral-300 bg-neutral-100 text-neutral-800"
                : "border-amber-200 bg-amber-50 text-amber-900",
            )}
          >
            لا يوجد مكتب استلام داخل هذه البلدية
          </div>
        )}

        {formCfg.showSummaryBox && (
          <div className={cn("flex flex-col gap-1 rounded-lg border p-2.5 text-[11px]", skin.summary)}>
            <div className={cn("flex justify-between", skin.body)}>
              <span>سعر الباقة:</span>
              <span className={cn("font-mono", skin.title)}>{new Intl.NumberFormat("fr-DZ").format(price)} د.ج</span>
            </div>
            {formCfg.showOriginalPriceComparison && originalPrice > price && (
              <div className={cn("flex justify-between", skin.muted)}>
                <span>السعر السابق:</span>
                <span className="font-mono line-through">
                  {new Intl.NumberFormat("fr-DZ").format(originalPrice)} د.ج
                </span>
              </div>
            )}
            <div className={cn("flex justify-between", skin.body)}>
              <span>مصاريف الشحن:</span>
              <span className={cn("font-mono", skin.title)}>{shipping} د.ج</span>
            </div>
            <div className={cn("flex justify-between border-t pt-1 font-bold", skin.rule, skin.title)}>
              <span>المجموع عند الاستلام:</span>
              <span className="font-mono text-sm">{new Intl.NumberFormat("fr-DZ").format(total)} د.ج</span>
            </div>
            {formCfg.showSavingsBadge && savings > 0 && (
              <div className="pt-1 text-end">
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  وفّرت {new Intl.NumberFormat("fr-DZ").format(savings)} د.ج
                </span>
              </div>
            )}
            <div className={cn("flex justify-between", skin.body)}>
              <span>التوصيل:</span>
              <span className="font-bold text-emerald-700">{formCfg.freeShippingLabelAr}</span>
            </div>
          </div>
        )}

        <button
          type="submit"
          className={cn(
            "flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-black shadow-md transition active:scale-98",
            skin.submit,
          )}
        >
          <CheckCircle2 className="size-4" />
          <span>{formCfg.submitButtonTextAr}</span>
        </button>

        {formCfg.showReassuranceNote && (
          <p className={cn("text-center text-[10px]", skin.muted)}>{formCfg.reassuranceTextAr}</p>
        )}
      </form>
    </div>
  );
}

function DescriptionSection({ product }: SectionRendererProps) {
  if (!product) return <SectionEmptyState message="لم يتم اختيار منتج بعد." />;

  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 text-xs">
      <div className="font-bold text-slate-900 text-xs flex items-center gap-1">
        <Package className="h-3.5 w-3.5 text-amber-600" />
        تفاصيل ومواصفات المنتج:
      </div>
      <p className="text-slate-600 leading-relaxed text-[11px]">{product.description}</p>
    </div>
  );
}

function FeaturesSection() {
  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs">
      <div className="font-bold text-slate-900 text-xs">أهم المميزات والأدوات المرفقة:</div>
      <ul className="space-y-1.5 text-[11px] text-slate-600">
        <li className="flex items-center gap-2">
          <span className="text-amber-600 font-bold">✓</span>
          <span>تصميم احترافي متين للأشغال الشاقة والاستخدام اليومي</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="text-amber-600 font-bold">✓</span>
          <span>حقيبة حفظ متكاملة ومقاومة للصدمات والرطوبة</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="text-amber-600 font-bold">✓</span>
          <span>ضمان أصلي لمدة عام مع توفر قطع الغيار والدعم</span>
        </li>
      </ul>
    </div>
  );
}

function BenefitsSection() {
  return (
    <div className="grid grid-cols-2 gap-2 text-[10px]">
      <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-start gap-1.5 shadow-xs">
        <ShieldCheck className="h-4 w-4 text-emerald-600 flex-shrink-0" />
        <div>
          <div className="font-bold text-slate-900">المعاينة قبل الدفع</div>
          <div className="text-slate-500 text-[9px]">افحص محتوى الطرد أولاً</div>
        </div>
      </div>
      <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-start gap-1.5 shadow-xs">
        <Truck className="h-4 w-4 text-amber-600 flex-shrink-0" />
        <div>
          <div className="font-bold text-slate-900">توصيل سريع</div>
          <div className="text-slate-500 text-[9px]">خلال 24 إلى 48 ساعة</div>
        </div>
      </div>
    </div>
  );
}

function SpecsSection({ product }: SectionRendererProps) {
  const fields = product?.customFields ?? [];

  if (fields.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 text-[11px] text-slate-500">
        جدول المواصفات المخصص: يظهر تلقائياً عند إضافة خصائص في محرر المنتج.
      </div>
    );
  }

  return (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
      <div className="font-bold text-slate-900">جدول المواصفات المخصصة ({fields.length})</div>
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        {fields.slice(0, 4).map((f) => (
          <div key={f.id} className="flex justify-between rounded bg-slate-50 px-2 py-1">
            <span className="text-slate-500">{f.label}:</span>
            <span className="font-bold text-slate-900">{f.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PromoBannerSection({ product, config }: SectionRendererProps) {
  const hasBlocks = (config.landingBlocks?.length ?? 0) > 0;
  const hasCountdown = Boolean(config.promoCountdownTextAr?.trim());

  if (!hasBlocks && !hasCountdown) {
    return <SectionEmptyState message="لا توجد بلوكات عرض أو عدّاد ندرة. أضفها من «بناء المحتوى»." />;
  }

  return (
    <div className="-mx-4 sm:-mx-6">
      <PromoBlocksSection
        blocks={config.landingBlocks}
        countdownTextAr={config.promoCountdownTextAr}
        isSpreeVisual={config.templateStyle === "storefront_classic"}
        liquidContext={{
          productTitle: product?.title ?? "منتج ORVA",
          productPriceDzd: product?.sellingPrice ?? 4500,
          shippingBadgeAr: formatShippingBadgeAr(product?.shippingPolicy) ?? undefined,
          hasFreeShipping: Boolean(product?.shippingPolicy && product.shippingPolicy.mode !== "standard"),
        }}
      />
    </div>
  );
}

function ReviewsSection({ config }: SectionRendererProps) {
  const reviews = config.reviews ?? [];

  if (reviews.length === 0) {
    return <SectionEmptyState message="لا توجد تقييمات مضافة بعد." />;
  }

  return (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
      <div className="font-bold text-slate-900">آراء وتقييمات الزبائن ({reviews.length})</div>
      {reviews.slice(0, 2).map((rev) => (
        <div key={rev.id} className="rounded bg-slate-50 p-2 text-[11px]">
          <div className="font-bold text-slate-900">
            {rev.author} {rev.wilaya ? `• ${rev.wilaya}` : ""} ({rev.rating}/5 ★)
          </div>
          <div className="text-slate-600">{rev.comment}</div>
        </div>
      ))}
    </div>
  );
}

function FaqSection({ config }: SectionRendererProps) {
  const count = config.faqItems?.length ?? 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px]">
      <div className="font-bold text-slate-900">
        {count > 0 ? `الأسئلة الشائعة المخصصة (${count})` : "الأسئلة الشائعة الافتراضية لمتجر أورفا"}
      </div>
    </div>
  );
}

function RelatedProductsSection({ products, product, onSelectProduct }: SectionRendererProps) {
  const others = products.filter((p) => p.id !== product?.id).slice(0, 2);

  if (others.length === 0) {
    return <SectionEmptyState message="لا توجد منتجات مقترحة لعرضها." />;
  }

  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
      <div className="text-xs font-bold text-slate-900">منتجات وعروض مقترحة:</div>
      <div className="space-y-2">
        {others.map((prod) => (
          <div
            key={prod.id}
            className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 text-xs shadow-xs"
          >
            <div>
              <div className="font-bold text-slate-900 text-[11px]">{prod.title}</div>
              <div className="text-[10px] text-amber-600 font-mono font-bold">
                {new Intl.NumberFormat("fr-DZ").format(prod.sellingPrice)} د.ج
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectProduct(prod.id)}
              className="text-[10px] px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors border border-slate-200 cursor-pointer"
            >
              معاينة هذا العرض
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const SECTION_RENDERERS: Record<ProductPageSectionId, React.ComponentType<SectionRendererProps>> = {
  title: TitleSection,
  subtitle: SubtitleSection,
  gallery: GallerySection,
  orderForm: OrderFormSection,
  description: DescriptionSection,
  features: FeaturesSection,
  benefits: BenefitsSection,
  specs: SpecsSection,
  promoBanner: PromoBannerSection,
  reviews: ReviewsSection,
  faq: FaqSection,
  relatedProducts: RelatedProductsSection,
};

export function SectionRenderer({ sectionId, ...props }: SectionRendererProps & { sectionId: ProductPageSectionId }) {
  const Renderer = SECTION_RENDERERS[sectionId];
  return <Renderer {...props} />;
}
