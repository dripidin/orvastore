"use client";

import * as React from "react";

import {
  CheckCircle2,
  Eye,
  LayoutGrid,
  Loader2,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
  Truck,
} from "lucide-react";

import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { FeatureIconTile } from "@/components/dashboard/expressive-status-icon";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  type CodFormCustomizationConfig,
  DEFAULT_COD_FORM_CONFIG,
  DEFAULT_SPREE_THEME_CONFIG,
  type StoreAccentPreset,
  type StorefrontSpreeThemeConfig,
  type StoreThemeTemplateId,
} from "@/lib/settings/storefront-theme";

interface ThemeFormCustomizerCardProps {
  themeTemplate: StoreThemeTemplateId;
  spreeTheme: StorefrontSpreeThemeConfig;
  codFormConfig: CodFormCustomizationConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: {
    themeTemplate: StoreThemeTemplateId;
    spreeTheme: StorefrontSpreeThemeConfig;
    codFormConfig: CodFormCustomizationConfig;
  }) => Promise<void>;
}

type CustomizerSectionTab = "identity" | "storefront" | "cod_form";
type PreviewSceneMode = "storefront" | "cod";
type PreviewViewportMode = "desktop" | "mobile";

const ACCENT_PRESETS: Array<{ id: StoreAccentPreset; labelAr: string; swatchClass: string; btnClass: string }> = [
  { id: "amber", labelAr: "ذهبي أورفا", swatchClass: "bg-amber-500", btnClass: "bg-amber-500 text-slate-950" },
  { id: "obsidian", labelAr: "أسود سبري", swatchClass: "bg-slate-900", btnClass: "bg-slate-900 text-white" },
  { id: "emerald", labelAr: "أخضر تجاري", swatchClass: "bg-emerald-600", btnClass: "bg-emerald-600 text-white" },
  { id: "royal", labelAr: "أزرق ملكي", swatchClass: "bg-blue-600", btnClass: "bg-blue-600 text-white" },
];

export function ThemeFormCustomizerCard({
  themeTemplate,
  spreeTheme,
  codFormConfig,
  saving,
  feedback,
  onSave,
}: ThemeFormCustomizerCardProps) {
  const [template, setTemplate] = React.useState<StoreThemeTemplateId>(themeTemplate);
  const [spree, setSpree] = React.useState<StorefrontSpreeThemeConfig>(spreeTheme);
  const [formCfg, setFormCfg] = React.useState<CodFormCustomizationConfig>(codFormConfig);
  const [activeTab, setActiveTab] = React.useState<CustomizerSectionTab>("identity");
  const [previewMode, setPreviewMode] = React.useState<PreviewSceneMode>("storefront");
  const [viewportMode, setViewportMode] = React.useState<PreviewViewportMode>("desktop");

  React.useEffect(() => {
    setTemplate(themeTemplate);
  }, [themeTemplate]);

  React.useEffect(() => {
    setSpree(spreeTheme);
  }, [spreeTheme]);

  React.useEffect(() => {
    setFormCfg(codFormConfig);
  }, [codFormConfig]);

  const activeBtnClass =
    ACCENT_PRESETS.find((preset) => preset.id === formCfg.accentColor)?.btnClass ?? "bg-amber-500 text-slate-950";
  const spreeAccentBtnClass =
    ACCENT_PRESETS.find((preset) => preset.id === spree.accentPreset)?.btnClass ?? "bg-amber-500 text-slate-950";

  let previewCardClass = "border border-slate-200 bg-white shadow-sm";
  if (formCfg.cardStyle === "elevated") {
    previewCardClass = "border-2 border-primary/40 bg-white shadow-xl";
  } else if (formCfg.cardStyle === "borderless") {
    previewCardClass = "bg-slate-50/90 border border-transparent";
  }

  let previewRadiusClass = "rounded-2xl";
  if (formCfg.cornerRadius === "sharp") {
    previewRadiusClass = "rounded-md";
  } else if (formCfg.cornerRadius === "pill") {
    previewRadiusClass = "rounded-3xl";
  }

  const updateSpree = <K extends keyof StorefrontSpreeThemeConfig>(key: K, value: StorefrontSpreeThemeConfig[K]) => {
    setSpree((prev) => ({ ...prev, [key]: value }));
  };

  const updateFormCfg = <K extends keyof CodFormCustomizationConfig>(key: K, value: CodFormCustomizationConfig[K]) => {
    setFormCfg((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetDefaults = () => {
    setSpree({ ...DEFAULT_SPREE_THEME_CONFIG });
    setFormCfg({ ...DEFAULT_COD_FORM_CONFIG });
  };

  const handleTabChange = (next: CustomizerSectionTab) => {
    setActiveTab(next);
    if (next === "cod_form") {
      setPreviewMode("cod");
    } else {
      setPreviewMode("storefront");
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      {feedback && (
        <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
          <AlertDescription>{feedback.message}</AlertDescription>
        </Alert>
      )}

      {/* المنطقة الحارة: اختيار القالب الأساسي وحفظ التغييرات */}
      <Frame spacing="default">
        <FramePanel className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <FeatureIconTile icon={Palette} tone="warning" size="sm" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-bold text-base text-foreground">استوديو قالب سبري (Spree)</h2>
                  <ReuiBadge variant={template === "storefront_spree" ? "success-light" : "info-light"} size="sm">
                    {template === "storefront_spree" ? "قالب سبري مفعّل" : "القالب الكلاسيكي مفعّل"}
                  </ReuiBadge>
                </div>
                <p className="text-xs text-muted-foreground">
                  اختر قالب المتجر، خصّص الهوية ونموذج الطلب، وعاين النتيجة فوراً قبل الحفظ.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleResetDefaults} disabled={saving}>
                <RotateCcw className="size-3.5" />
                <span>الافتراضي</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void onSave({ themeTemplate: template, spreeTheme: spree, codFormConfig: formCfg })}
                disabled={saving}
              >
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                <span>حفظ التصميم</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => setTemplate("storefront_spree")}
              className={`cursor-pointer rounded-xl border p-3.5 text-start transition-colors ${
                template === "storefront_spree"
                  ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                  : "border-border bg-background hover:border-primary/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-foreground">قالب سبري (Spree)</span>
                  <ReuiBadge variant="info-light" size="xs">
                    <Sparkles className="size-3" />
                    الافتراضي العصري
                  </ReuiBadge>
                </div>
                {template === "storefront_spree" && (
                  <ReuiBadge variant="success-light" size="xs">
                    <CheckCircle2 className="size-3" />
                    مفعّل
                  </ReuiBadge>
                )}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                شبكة منتجات عصرية، بحث وفلاتر سريعة، معرض صور بتكبير كامل، وتخصيص متكامل للهوية ونموذج الدفع.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setTemplate("orva_classic")}
              className={`cursor-pointer rounded-xl border p-3.5 text-start transition-colors ${
                template === "orva_classic"
                  ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                  : "border-border bg-background hover:border-primary/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-foreground">القالب الكلاسيكي</span>
                {template === "orva_classic" && (
                  <ReuiBadge variant="success-light" size="xs">
                    <CheckCircle2 className="size-3" />
                    مفعّل
                  </ReuiBadge>
                )}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                أسلوب صفحات الباقات الترويجية السريعة مع شريط الإشعارات وخلفية المتجر الكلاسيكية.
              </p>
            </button>
          </div>
        </FramePanel>
      </Frame>

      {/* المنطقة الدافئة: مساحة العمل المنقسمة (تبويبات مضغوطة + معاينة حية) */}
      <Frame spacing="default">
        <FramePanel>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* عمود التحكم المضغوط (3 تبويبات واضحة) */}
            <div className="space-y-4 text-xs lg:col-span-7">
              <SegmentedControl<CustomizerSectionTab>
                kind="tabs"
                variant="tray"
                size="sm"
                fullWidth
                value={activeTab}
                onChange={handleTabChange}
                aria-label="أقسام تخصيص قالب سبري"
                options={[
                  { value: "identity", label: "الهوية والألوان", icon: <Palette className="size-3.5" /> },
                  { value: "storefront", label: "واجهة المتجر", icon: <LayoutGrid className="size-3.5" /> },
                  { value: "cod_form", label: "نموذج الطلب COD", icon: <SlidersHorizontal className="size-3.5" /> },
                ]}
              />

              {activeTab === "identity" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-3">
                      <Label className="font-semibold">لون التمييز في قالب سبري</Label>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {ACCENT_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => updateSpree("accentPreset", preset.id)}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                              spree.accentPreset === preset.id
                                ? "border-primary bg-primary/10 text-foreground"
                                : "border-border bg-background text-muted-foreground hover:bg-muted/40"
                            }`}
                          >
                            <span className={`size-3 shrink-0 rounded-full ${preset.swatchClass}`} />
                            <span className="truncate">{preset.labelAr}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="font-semibold">أعمدة الشبكة</Label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {([3, 4] as const).map((cols) => (
                          <Button
                            key={cols}
                            type="button"
                            size="sm"
                            variant={spree.gridColumnsDesktop === cols ? "default" : "outline"}
                            onClick={() => updateSpree("gridColumnsDesktop", cols)}
                          >
                            {cols} أعمدة
                          </Button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="font-semibold">أبعاد الصور</Label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={spree.cardAspectRatio === "square" ? "default" : "outline"}
                          onClick={() => updateSpree("cardAspectRatio", "square")}
                        >
                          1:1 مربع
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={spree.cardAspectRatio === "portrait" ? "default" : "outline"}
                          onClick={() => updateSpree("cardAspectRatio", "portrait")}
                        >
                          4:5 طولي
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="spree-notice-text" className="font-semibold">
                        شريط الإعلان العلوي
                      </Label>
                      <Input
                        id="spree-notice-text"
                        value={spree.noticeBarTextAr}
                        onChange={(e) => updateSpree("noticeBarTextAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="spree-hero-badge">شارة الترحيب</Label>
                      <Input
                        id="spree-hero-badge"
                        value={spree.heroBadgeAr}
                        onChange={(e) => updateSpree("heroBadgeAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="spree-hero-heading">العنوان الرئيسي</Label>
                      <Input
                        id="spree-hero-heading"
                        value={spree.heroHeadingAr}
                        onChange={(e) => updateSpree("heroHeadingAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="spree-hero-sub">الوصف المختصر</Label>
                      <Input
                        id="spree-hero-sub"
                        value={spree.heroSubheadingAr}
                        onChange={(e) => updateSpree("heroSubheadingAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="spree-cta-1">زر الدعوة الأساسي</Label>
                      <Input
                        id="spree-cta-1"
                        value={spree.heroPrimaryCtaAr}
                        onChange={(e) => updateSpree("heroPrimaryCtaAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="spree-cta-2">زر الدعوة الثانوي</Label>
                      <Input
                        id="spree-cta-2"
                        value={spree.heroSecondaryCtaAr}
                        onChange={(e) => updateSpree("heroSecondaryCtaAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              {activeTab === "storefront" ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    { key: "showNoticeBar" as const, label: "إظهار شريط الإعلانات العلوي" },
                    { key: "showHeaderSearch" as const, label: "شريط البحث في الترويسة" },
                    { key: "showFeaturedSection" as const, label: "قسم المنتجات المميزة" },
                    { key: "enableShopFilters" as const, label: "فلاتر البحث في المتجر" },
                    { key: "enableGalleryLightbox" as const, label: "تكبير الصور عند النقر" },
                    { key: "showSaleBadge" as const, label: "إظهار نسبة التخفيض (%)" },
                    { key: "showFreeShippingBadge" as const, label: "شارة التوصيل المجاني" },
                    { key: "showStickyMobileBar" as const, label: "شريط الطلب المثبت بالهاتف" },
                  ].map((toggle) => (
                    <div
                      key={toggle.key}
                      className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2.5"
                    >
                      <span className="font-medium text-foreground">{toggle.label}</span>
                      <Switch
                        checked={Boolean(spree[toggle.key])}
                        onCheckedChange={(checked) => updateSpree(toggle.key, Boolean(checked))}
                      />
                    </div>
                  ))}
                </div>
              ) : null}

              {activeTab === "cod_form" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>أسلوب البطاقة</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: "card", label: "قياسي" },
                            { id: "elevated", label: "بارز" },
                            { id: "borderless", label: "مسطّح" },
                          ] as const
                        ).map((opt) => (
                          <Button
                            key={opt.id}
                            type="button"
                            size="sm"
                            variant={formCfg.cardStyle === opt.id ? "default" : "outline"}
                            onClick={() => updateFormCfg("cardStyle", opt.id)}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>استدارة الحواف</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: "sharp", label: "حادة" },
                            { id: "rounded", label: "ناعمة" },
                            { id: "pill", label: "عريضة" },
                          ] as const
                        ).map((opt) => (
                          <Button
                            key={opt.id}
                            type="button"
                            size="sm"
                            variant={formCfg.cornerRadius === opt.id ? "default" : "outline"}
                            onClick={() => updateFormCfg("cornerRadius", opt.id)}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>التوصيل الافتراضي</Label>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={formCfg.defaultDeliveryType === "DOMICILE" ? "default" : "outline"}
                          onClick={() => updateFormCfg("defaultDeliveryType", "DOMICILE")}
                        >
                          للمنزل
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={formCfg.defaultDeliveryType === "STOP_DESK" ? "default" : "outline"}
                          onClick={() => updateFormCfg("defaultDeliveryType", "STOP_DESK")}
                        >
                          للمكتب
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label>لون زر التأكيد</Label>
                    <div className="flex flex-wrap gap-2">
                      {ACCENT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => updateFormCfg("accentColor", preset.id)}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                            formCfg.accentColor === preset.id
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-background text-muted-foreground"
                          }`}
                        >
                          <span className={`size-3 rounded-full ${preset.swatchClass}`} />
                          <span>{preset.labelAr}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="cfg-header-title">عنوان رأس النموذج</Label>
                      <Input
                        id="cfg-header-title"
                        value={formCfg.headerTitleAr}
                        onChange={(e) => updateFormCfg("headerTitleAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cfg-header-badge">الشارة العلوية</Label>
                      <Input
                        id="cfg-header-badge"
                        value={formCfg.headerBadgeAr}
                        onChange={(e) => updateFormCfg("headerBadgeAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cfg-submit-text">نص زر التأكيد</Label>
                      <Input
                        id="cfg-submit-text"
                        value={formCfg.submitButtonTextAr}
                        onChange={(e) => updateFormCfg("submitButtonTextAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cfg-free-label">نص التوصيل المجاني</Label>
                      <Input
                        id="cfg-free-label"
                        value={formCfg.freeShippingLabelAr}
                        onChange={(e) => updateFormCfg("freeShippingLabelAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="cfg-reassurance">نص الطمأنينة أسفل الزر</Label>
                      <Input
                        id="cfg-reassurance"
                        value={formCfg.reassuranceTextAr}
                        onChange={(e) => updateFormCfg("reassuranceTextAr", e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {[
                      { key: "showHeaderSection" as const, label: "إظهار رأس النموذج" },
                      { key: "showSummaryBox" as const, label: "إظهار ملخص السعر" },
                      { key: "showOriginalPriceComparison" as const, label: "مقارنة السعر السابق" },
                      { key: "showSavingsBadge" as const, label: "إظهار شارة التوفير" },
                      { key: "showCommuneField" as const, label: "حقل اختيار البلدية" },
                      { key: "requireDeliveryAddress" as const, label: "إلزامية العنوان للمنزل" },
                      { key: "showReassuranceNote" as const, label: "رسالة الطمأنينة بالأسفل" },
                      { key: "compactMode" as const, label: "العرض المضغوط للنموذج" },
                    ].map((toggle) => (
                      <div
                        key={toggle.key}
                        className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2"
                      >
                        <span className="font-medium text-foreground">{toggle.label}</span>
                        <Switch
                          checked={Boolean(formCfg[toggle.key])}
                          onCheckedChange={(checked) => updateFormCfg(toggle.key, Boolean(checked))}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* عمود المعاينة التفاعلية الثابتة لقالب سبري ونموذج COD */}
            <div className="lg:col-span-5">
              <div className="sticky top-14 space-y-3 rounded-2xl border bg-muted/20 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SegmentedControl<PreviewSceneMode>
                    kind="radio"
                    variant="buttons"
                    size="sm"
                    value={previewMode}
                    onChange={setPreviewMode}
                    aria-label="نوع المعاينة"
                    options={[
                      { value: "storefront", label: "واجهة سبري", icon: <Store className="size-3.5" /> },
                      { value: "cod", label: "نموذج الطلب", icon: <Eye className="size-3.5" /> },
                    ]}
                  />
                  <SegmentedControl<PreviewViewportMode>
                    kind="radio"
                    variant="buttons"
                    size="sm"
                    value={viewportMode}
                    onChange={setViewportMode}
                    aria-label="حجم الشاشة"
                    options={[
                      { value: "desktop", ariaLabel: "حاسوب", icon: <Monitor className="size-3.5" /> },
                      { value: "mobile", ariaLabel: "هاتف", icon: <Smartphone className="size-3.5" /> },
                    ]}
                  />
                </div>

                <div
                  className={`mx-auto transition-all duration-200 ${
                    viewportMode === "mobile" ? "max-w-[300px]" : "w-full"
                  }`}
                >
                  {previewMode === "storefront" ? (
                    <div className="overflow-hidden rounded-2xl border bg-white text-slate-900 shadow-sm">
                      {spree.showNoticeBar ? (
                        <div className="bg-slate-900 px-3 py-1.5 text-center text-[10px] font-medium text-white truncate">
                          {spree.noticeBarTextAr}
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between border-b px-3 py-2 text-xs font-bold">
                        <span>متجر أورفا</span>
                        <div className="flex items-center gap-1.5">
                          {spree.showHeaderSearch ? (
                            <span className="rounded-md border bg-slate-50 px-2 py-0.5 text-[10px] text-slate-400">
                              بحث...
                            </span>
                          ) : null}
                          <ReuiBadge variant="outline" size="xs">
                            {template === "storefront_spree" ? "قالب سبري" : "كلاسيكي"}
                          </ReuiBadge>
                        </div>
                      </div>

                      <div className="space-y-2.5 bg-slate-50 p-3.5 text-center">
                        <span className="inline-block rounded-full border bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {spree.heroBadgeAr}
                        </span>
                        <div className="text-sm font-black leading-snug text-slate-950">{spree.heroHeadingAr}</div>
                        <p className="text-[11px] text-slate-500 line-clamp-2">{spree.heroSubheadingAr}</p>
                        <div className="flex justify-center gap-1.5 pt-1">
                          <span className={`rounded-lg px-3 py-1 text-[11px] font-bold ${spreeAccentBtnClass}`}>
                            {spree.heroPrimaryCtaAr}
                          </span>
                          <span className="rounded-lg border bg-white px-3 py-1 text-[11px] font-semibold text-slate-700">
                            {spree.heroSecondaryCtaAr}
                          </span>
                        </div>
                      </div>

                      <div className="p-3">
                        <div
                          className={`grid gap-2 ${
                            viewportMode === "mobile"
                              ? "grid-cols-2"
                              : spree.gridColumnsDesktop === 4
                                ? "grid-cols-4"
                                : "grid-cols-3"
                          }`}
                        >
                          {[1, 2, 3, 4].slice(0, viewportMode === "mobile" ? 2 : spree.gridColumnsDesktop).map((i) => (
                            <div key={i} className="space-y-1 rounded-xl border p-1.5">
                              <div
                                className={`relative rounded-lg bg-slate-100 ${
                                  spree.cardAspectRatio === "portrait" ? "aspect-4/5" : "aspect-square"
                                }`}
                              >
                                {spree.showSaleBadge ? (
                                  <span className="absolute top-1 right-1 rounded bg-red-600 px-1 text-[9px] font-bold text-white">
                                    -25%
                                  </span>
                                ) : null}
                                {spree.showFreeShippingBadge ? (
                                  <span className="absolute bottom-1 left-1 rounded bg-emerald-600 px-1 text-[9px] font-bold text-white">
                                    توصيل مجاني
                                  </span>
                                ) : null}
                              </div>
                              <div className="h-2 w-4/5 rounded bg-slate-200" />
                              <div className="h-2 w-1/2 rounded bg-slate-300" />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`${previewCardClass} ${previewRadiusClass} ${
                        formCfg.compactMode ? "space-y-2.5 p-3.5" : "space-y-3.5 p-5"
                      } text-slate-900`}
                    >
                      {formCfg.showHeaderSection && (
                        <div className="space-y-1 border-b border-slate-100 pb-2.5">
                          <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {formCfg.headerBadgeAr}
                          </span>
                          <div className="text-sm font-black">{formCfg.headerTitleAr}</div>
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] leading-8 text-slate-400">
                          الاسم الكامل
                        </div>
                        <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] leading-8 text-slate-400">
                          رقم الهاتف (05 / 06 / 07)
                        </div>
                        <div className={`grid gap-2 ${formCfg.showCommuneField ? "grid-cols-2" : "grid-cols-1"}`}>
                          <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] leading-8 text-slate-400">
                            16 - الجزائر
                          </div>
                          {formCfg.showCommuneField && (
                            <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] leading-8 text-slate-400">
                              البلدية
                            </div>
                          )}
                        </div>
                        {formCfg.defaultDeliveryType === "DOMICILE" && (
                          <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] leading-8 text-slate-400">
                            العنوان {formCfg.requireDeliveryAddress ? "(إلزامي)" : "(اختياري)"}
                          </div>
                        )}
                      </div>

                      {formCfg.showSummaryBox && (
                        <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">سعر المنتج:</span>
                            <div className="flex items-center gap-1.5 font-mono font-bold" dir="ltr">
                              {formCfg.showOriginalPriceComparison && (
                                <span className="text-[11px] text-slate-400 line-through">5,900</span>
                              )}
                              <span>4,950 د.ج</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1 text-slate-500">
                              <Truck className="size-3" /> التوصيل:
                            </span>
                            <span className="font-bold text-emerald-700">{formCfg.freeShippingLabelAr}</span>
                          </div>
                          {formCfg.showSavingsBadge && (
                            <div className="pt-1 text-end">
                              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                وفّرت 950 د.ج
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        className={`w-full py-2.5 text-xs font-black shadow-sm ${activeBtnClass} ${previewRadiusClass}`}
                      >
                        {formCfg.submitButtonTextAr}
                      </button>

                      {formCfg.showReassuranceNote && (
                        <p className="text-center text-[10px] text-slate-500">{formCfg.reassuranceTextAr}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </FramePanel>
      </Frame>
    </div>
  );
}
