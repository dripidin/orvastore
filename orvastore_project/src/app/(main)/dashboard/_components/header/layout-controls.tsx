"use client";

import { Settings } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type FontKey, fontOptions } from "@/lib/fonts/registry";
import type { ContentLayout, NavbarStyle, SidebarCollapsible, SidebarVariant } from "@/lib/preferences/layout";
import { THEME_PRESET_OPTIONS, type ThemeMode, type ThemePreset } from "@/lib/preferences/theme";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

const PRESET_LABELS_AR: Record<ThemePreset, string> = {
  default: "افتراضي",
  brutalist: "جريء",
  "soft-pop": "ناعم",
  tangerine: "برتقالي",
};

const FONT_LABELS_AR: Record<FontKey, string> = {
  thmanyah: "ثمانية سانس",
  thmanyahSerif: "ثمانية نسخ",
  thmanyahDisplay: "ثمانية عناوين",
  geist: "جيست لاتيني",
  tajawal: "تجوال",
};

export function LayoutControls() {
  const { values, resolvedThemeMode, setPreference, resetPreferences } = usePreferencesStore(
    useShallow((state) => ({
      values: state.values,
      resolvedThemeMode: state.resolvedThemeMode,
      setPreference: state.setPreference,
      resetPreferences: state.resetPreferences,
    })),
  );

  const {
    theme_mode: themeMode,
    theme_preset: themePreset,
    content_layout: contentLayout,
    navbar_style: navbarStyle,
    sidebar_variant: variant,
    sidebar_collapsible: collapsible,
    font,
  } = values;

  const themePresetItems = THEME_PRESET_OPTIONS.map((preset) => ({
    value: preset.value,
    label: (
      <span className="flex items-center gap-1.5">
        <span
          className="size-2.5 rounded-full"
          style={{
            backgroundColor: (resolvedThemeMode ?? "light") === "dark" ? preset.primary.dark : preset.primary.light,
          }}
        />
        {PRESET_LABELS_AR[preset.value]}
      </span>
    ),
  }));
  const fontItems = fontOptions.map((option) => ({
    value: option.key,
    label: FONT_LABELS_AR[option.key],
  }));

  const onThemePresetChange = (preset: ThemePreset) => {
    setPreference("theme_preset", preset);
  };

  const onFontChange = (value: FontKey | "") => {
    if (!value) return;
    setPreference("font", value);
  };

  return (
    <Popover>
      <PopoverTrigger render={<Button size="icon" aria-label="إعدادات الواجهة" className="size-11 md:size-8" />}>
        <Settings />
      </PopoverTrigger>
      <PopoverContent align="end" dir="rtl">
        <div className="flex flex-col gap-5">
          <div>
            <h4 className="font-medium text-sm leading-none">إعدادات الواجهة</h4>
          </div>
          <div className="space-y-3 **:data-[slot=toggle-group]:w-full **:data-[slot=toggle-group-item]:min-h-11 **:data-[slot=toggle-group-item]:flex-1 **:data-[slot=toggle-group-item]:text-xs md:**:data-[slot=toggle-group-item]:min-h-8">
            <div className="space-y-1">
              <Label className="font-medium text-xs">نمط الألوان</Label>
              <Select
                items={themePresetItems}
                value={themePreset}
                onValueChange={(value) => {
                  if (!value) return;
                  void onThemePresetChange(value as ThemePreset);
                }}
              >
                <SelectTrigger size="sm" className="h-11 min-h-11 w-full text-xs md:h-8 md:min-h-8">
                  <SelectValue className="items-center" placeholder="اختر النمط" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectGroup>
                    {THEME_PRESET_OPTIONS.map((preset) => (
                      <SelectItem key={preset.value} className="min-h-11 text-xs md:min-h-8" value={preset.value}>
                        <span className="flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-full"
                            style={{
                              backgroundColor:
                                resolvedThemeMode === "dark" ? preset.primary.dark : preset.primary.light,
                            }}
                          />
                          {PRESET_LABELS_AR[preset.value]}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="font-medium text-xs">الخط</Label>
              <Select
                items={fontItems}
                value={font}
                onValueChange={(value) => {
                  if (!value) return;
                  void onFontChange(value as FontKey);
                }}
              >
                <SelectTrigger size="sm" className="h-11 min-h-11 w-full text-xs md:h-8 md:min-h-8">
                  <SelectValue placeholder="اختر الخط" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectGroup>
                    {fontOptions.map((font) => (
                      <SelectItem key={font.key} className="min-h-11 text-xs md:min-h-8" value={font.key}>
                        {FONT_LABELS_AR[font.key]}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="font-medium text-xs">وضع المظهر</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                value={[themeMode]}
                onValueChange={([mode]) => {
                  if (!mode) return;
                  setPreference("theme_mode", mode as ThemeMode);
                }}
              >
                <ToggleGroupItem value="light" aria-label="الوضع الفاتح">
                  فاتح
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label="الوضع الداكن">
                  داكن
                </ToggleGroupItem>
                <ToggleGroupItem value="system" aria-label="حسب النظام">
                  تلقائي
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1">
              <Label className="font-medium text-xs">تخطيط الصفحة</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                value={[contentLayout]}
                onValueChange={([layout]) => {
                  if (!layout) return;
                  setPreference("content_layout", layout as ContentLayout);
                }}
              >
                <ToggleGroupItem value="centered" aria-label="تخطيط موسّط">
                  موسّط
                </ToggleGroupItem>
                <ToggleGroupItem value="full-width" aria-label="عرض كامل">
                  عرض كامل
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1">
              <Label className="font-medium text-xs">الشريط العلوي</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                value={[navbarStyle]}
                onValueChange={([style]) => {
                  if (!style) return;
                  setPreference("navbar_style", style as NavbarStyle);
                }}
              >
                <ToggleGroupItem value="sticky" aria-label="شريط مثبّت">
                  مثبّت
                </ToggleGroupItem>
                <ToggleGroupItem value="scroll" aria-label="شريط متحرّك">
                  متحرّك
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1">
              <Label className="font-medium text-xs">نمط القائمة</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                value={[variant]}
                onValueChange={([nextVariant]) => {
                  if (!nextVariant) return;
                  setPreference("sidebar_variant", nextVariant as SidebarVariant);
                }}
              >
                <ToggleGroupItem value="inset" aria-label="قائمة مدمجة">
                  مدمج
                </ToggleGroupItem>
                <ToggleGroupItem value="sidebar" aria-label="قائمة جانبية">
                  جانبي
                </ToggleGroupItem>
                <ToggleGroupItem value="floating" aria-label="قائمة عائمة">
                  عائم
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1">
              <Label className="font-medium text-xs">طي القائمة</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                value={[collapsible]}
                onValueChange={([nextCollapsible]) => {
                  if (!nextCollapsible) return;
                  setPreference("sidebar_collapsible", nextCollapsible as SidebarCollapsible);
                }}
              >
                <ToggleGroupItem value="icon" aria-label="طي للأيقونات">
                  أيقونات
                </ToggleGroupItem>
                <ToggleGroupItem value="offcanvas" aria-label="إخفاء جانبي">
                  مخفي
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 w-full text-xs md:min-h-8"
              onClick={resetPreferences}
            >
              استعادة الافتراضي
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
