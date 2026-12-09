"use client";

import * as React from "react";

import { Layers, ListChecks, Plus, Sparkles, Tag, Trash2, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type {
  ProductCustomField,
  ProductOptionGroup,
  ProductShippingPolicy,
  ProductVariantOffer,
  ShippingPolicyMode,
} from "@/lib/delivery/shipping-policy";

interface ProductCommerceOptionsCardProps {
  shippingPolicy: ProductShippingPolicy;
  onShippingPolicyChange: (next: ProductShippingPolicy) => void;
  optionGroups: ProductOptionGroup[];
  onOptionGroupsChange: (next: ProductOptionGroup[]) => void;
  variants: ProductVariantOffer[];
  onVariantsChange: (next: ProductVariantOffer[]) => void;
  customFields: ProductCustomField[];
  onCustomFieldsChange: (next: ProductCustomField[]) => void;
}

const SHIPPING_MODES: Array<{ id: ShippingPolicyMode; labelAr: string; hintAr: string }> = [
  { id: "standard", labelAr: "تسعيرة عادية (69 ولاية)", hintAr: "حسب جدول التوصيل المنزلي والمكتبي" },
  { id: "free_all", labelAr: "توصيل مجاني 100%", hintAr: "مصاريف الشحن 0 د.ج لجميع الولايات" },
  { id: "free_stopdesk", labelAr: "مجاني للمكتب (Stop-Desk)", hintAr: "0 د.ج عند الاستلام من المكتب فقط" },
  { id: "free_above_qty", labelAr: "مجاني للكميات", hintAr: "يتفعل تلقائياً عند طلب X قطع أو أكثر" },
  { id: "free_above_amount", labelAr: "مجاني فوق مبلغ محدد", hintAr: "يتفعل تلقائياً عند تجاوز قيمة الطلب" },
];

export function ProductCommerceOptionsCard({
  shippingPolicy,
  onShippingPolicyChange,
  optionGroups,
  onOptionGroupsChange,
  variants,
  onVariantsChange,
  customFields,
  onCustomFieldsChange,
}: ProductCommerceOptionsCardProps) {
  const addOptionGroup = () => {
    onOptionGroupsChange([...optionGroups, { id: `opt_${Date.now()}`, name: "اللون أو المقاس", values: ["قياسي"] }]);
  };

  const addVariant = () => {
    onVariantsChange([
      ...variants,
      {
        id: `var_${Date.now()}`,
        label: variants.length === 0 ? "عرض قطعتين بسعر خاص" : `عرض ${variants.length + 1}`,
        quantity: variants.length === 0 ? 2 : 1,
        priceDzd: 5000,
        originalPriceDzd: null,
        stock: null,
        freeShippingOverride: variants.length === 0,
        badgeAr: variants.length === 0 ? "الأكثر طلباً" : undefined,
        isAvailable: true,
      },
    ]);
  };

  const addCustomField = () => {
    onCustomFieldsChange([...customFields, { id: `fld_${Date.now()}`, label: "", value: "", type: "text" }]);
  };

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-muted/15 p-4 sm:p-5" dir="rtl">
      {/* 1. Free Shipping Rule */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <Truck className="size-4 text-emerald-600" aria-hidden="true" />
            <span>سياسة التوصيل المجاني للمنتج</span>
          </div>
          <span className="text-[11px] text-muted-foreground">تُفرض على الخادم لمنع أي تلاعب بالأسعار</span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SHIPPING_MODES.map((mode) => {
            const active = shippingPolicy.mode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={active}
                onClick={() => onShippingPolicyChange({ ...shippingPolicy, mode: mode.id })}
                className={`cursor-pointer rounded-xl border p-2.5 text-right transition ${
                  active
                    ? "border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-500/30"
                    : "border-border bg-background hover:bg-muted/40"
                }`}
              >
                <div className="font-bold text-xs text-foreground">{mode.labelAr}</div>
                <div className="mt-0.5 text-[10px] text-muted-foreground">{mode.hintAr}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {shippingPolicy.mode === "free_above_qty" && (
            <div className="space-y-1">
              <Label htmlFor="ship-min-qty" className="text-xs">
                أقل كمية للتوصيل المجاني
              </Label>
              <Input
                id="ship-min-qty"
                type="number"
                min={1}
                max={50}
                value={shippingPolicy.minQuantity ?? 2}
                onChange={(e) =>
                  onShippingPolicyChange({
                    ...shippingPolicy,
                    minQuantity: Math.max(1, Number(e.target.value) || 2),
                  })
                }
                className="h-8 text-xs"
              />
            </div>
          )}

          {shippingPolicy.mode === "free_above_amount" && (
            <div className="space-y-1">
              <Label htmlFor="ship-min-amount" className="text-xs">
                أقل مبلغ إجمالي (د.ج)
              </Label>
              <Input
                id="ship-min-amount"
                type="number"
                min={0}
                step={100}
                value={shippingPolicy.minAmountDzd ?? 10000}
                onChange={(e) =>
                  onShippingPolicyChange({
                    ...shippingPolicy,
                    minAmountDzd: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="h-8 text-xs"
              />
            </div>
          )}

          {shippingPolicy.mode !== "standard" && (
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="ship-badge-ar" className="text-xs">
                شارة مخصصة على البطاقة وصفحة المنتج (اختياري)
              </Label>
              <Input
                id="ship-badge-ar"
                value={shippingPolicy.badgeTextAr ?? ""}
                onChange={(e) =>
                  onShippingPolicyChange({
                    ...shippingPolicy,
                    badgeTextAr: e.target.value || undefined,
                  })
                }
                placeholder="مثال: توصيل مجاني لـ 58 ولاية"
                className="h-8 text-xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* 2. Option Groups (Colors, Sizes, Plugs...) */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <Tag className="size-4 text-primary" aria-hidden="true" />
            <span>خيارات المنتج (الألوان / المقاسات)</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={addOptionGroup} className="h-7 gap-1 text-xs">
            <Plus className="size-3.5" aria-hidden="true" />
            إضافة خيار
          </Button>
        </div>

        {optionGroups.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">لا توجد خيارات إضافية — مثالي للمنتجات ذات نوع واحد.</p>
        ) : (
          <div className="space-y-2">
            {optionGroups.map((group, idx) => (
              <div
                key={group.id}
                className="grid grid-cols-1 items-center gap-2 rounded-xl border bg-background p-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-4">
                  <Input
                    value={group.name}
                    placeholder="اسم الخيار (مثل: اللون)"
                    aria-label="اسم الخيار"
                    onChange={(e) => {
                      const next = [...optionGroups];
                      next[idx] = { ...group, name: e.target.value };
                      onOptionGroupsChange(next);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="sm:col-span-7">
                  <Input
                    value={group.values.join("، ")}
                    placeholder="القيم مفصولة بفاصلة: أسود، ذهبي، أحمر"
                    aria-label="قيم الخيار"
                    onChange={(e) => {
                      const values = e.target.value
                        .split(/[،,]/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const next = [...optionGroups];
                      next[idx] = { ...group, values: values.length > 0 ? values : [""] };
                      onOptionGroupsChange(next);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="flex justify-end sm:col-span-1">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="حذف الخيار"
                    onClick={() => onOptionGroupsChange(optionGroups.filter((_, i) => i !== idx))}
                    className="text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Bundle & Variant Offers */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <Sparkles className="size-4 text-amber-600" aria-hidden="true" />
            <span>عروض الباقات والكميات (Variants / Bundles)</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={addVariant} className="h-7 gap-1 text-xs">
            <Plus className="size-3.5" aria-hidden="true" />
            إضافة عرض باقة
          </Button>
        </div>

        {variants.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            أضف باقات مضاعفة (مثلاً: قطعة واحدة / قطعتان بتوصيل مجاني) لرفع قيمة السلة.
          </p>
        ) : (
          <div className="space-y-2.5">
            {variants.map((variant, idx) => (
              <div key={variant.id} className="space-y-2.5 rounded-xl border bg-background p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-5">
                    <Label className="text-[11px]">عنوان العرض</Label>
                    <Input
                      value={variant.label}
                      onChange={(e) => {
                        const next = [...variants];
                        next[idx] = { ...variant, label: e.target.value };
                        onVariantsChange(next);
                      }}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]">الكمية</Label>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={variant.quantity}
                      onChange={(e) => {
                        const next = [...variants];
                        next[idx] = { ...variant, quantity: Math.max(1, Number(e.target.value) || 1) };
                        onVariantsChange(next);
                      }}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]">السعر (د.ج)</Label>
                    <Input
                      type="number"
                      min={100}
                      value={variant.priceDzd}
                      onChange={(e) => {
                        const next = [...variants];
                        next[idx] = { ...variant, priceDzd: Math.max(0, Number(e.target.value) || 0) };
                        onVariantsChange(next);
                      }}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-3">
                    <Label className="text-[11px]">شارة التمييز (اختياري)</Label>
                    <Input
                      value={variant.badgeAr ?? ""}
                      placeholder="الأكثر طلباً"
                      onChange={(e) => {
                        const next = [...variants];
                        next[idx] = { ...variant, badgeAr: e.target.value || undefined };
                        onVariantsChange(next);
                      }}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={Boolean(variant.freeShippingOverride)}
                        onCheckedChange={(checked) => {
                          const next = [...variants];
                          next[idx] = { ...variant, freeShippingOverride: Boolean(checked) };
                          onVariantsChange(next);
                        }}
                      />
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">توصيل مجاني لهذا العرض</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={variant.isAvailable}
                        onCheckedChange={(checked) => {
                          const next = [...variants];
                          next[idx] = { ...variant, isAvailable: Boolean(checked) };
                          onVariantsChange(next);
                        }}
                      />
                      <span className="text-muted-foreground">متاح</span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => onVariantsChange(variants.filter((_, i) => i !== idx))}
                    className="h-7 gap-1 text-destructive text-xs"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    حذف العرض
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Custom Specifications Rows */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <ListChecks className="size-4 text-primary" aria-hidden="true" />
            <span>المواصفات الفنية (جدول الخصائص)</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={addCustomField} className="h-7 gap-1 text-xs">
            <Plus className="size-3.5" aria-hidden="true" />
            إضافة صف مواصفات
          </Button>
        </div>

        {customFields.length > 0 && (
          <div className="space-y-2">
            {customFields.map((field, idx) => (
              <div
                key={field.id}
                className="grid grid-cols-1 items-center gap-2 rounded-xl border bg-background p-2 sm:grid-cols-12"
              >
                <div className="sm:col-span-5">
                  <Input
                    value={field.label}
                    placeholder="الميزة (مثل: الاستطاعة)"
                    onChange={(e) => {
                      const next = [...customFields];
                      next[idx] = { ...field, label: e.target.value };
                      onCustomFieldsChange(next);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="sm:col-span-4">
                  <Input
                    value={field.value}
                    placeholder="القيمة (مثل: 1200W)"
                    onChange={(e) => {
                      const next = [...customFields];
                      next[idx] = { ...field, value: e.target.value };
                      onCustomFieldsChange(next);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <select
                    value={field.type}
                    aria-label="نوع القيمة"
                    onChange={(e) => {
                      const next = [...customFields];
                      next[idx] = { ...field, type: e.target.value as "text" | "number" | "boolean" };
                      onCustomFieldsChange(next);
                    }}
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  >
                    <option value="text">نص</option>
                    <option value="number">رقم</option>
                    <option value="boolean">متوفر ✓</option>
                  </select>
                </div>
                <div className="flex justify-end sm:col-span-1">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="حذف المواصفة"
                    onClick={() => onCustomFieldsChange(customFields.filter((_, i) => i !== idx))}
                    className="text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Layers className="size-3.5 shrink-0" aria-hidden="true" />
        <span>تظهر هذه الحقول والخيارات تلقائياً على بطاقة المتجر وصفحة الهبوط الخاصة بالمنتج.</span>
      </div>
    </div>
  );
}
