"use client";

import * as React from "react";

import { Loader2, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ProfitabilitySettingsConfig } from "@/lib/analytics/profitability-config";

interface ProfitabilityCostsBarProps {
  settings: ProfitabilitySettingsConfig;
  adAccountCurrency: string;
  isSaving: boolean;
  onChange: (next: ProfitabilitySettingsConfig) => void;
  onSave: (next: ProfitabilitySettingsConfig) => Promise<void>;
}

export function ProfitabilityCostsBar({
  settings,
  adAccountCurrency,
  isSaving,
  onChange,
  onSave,
}: ProfitabilityCostsBarProps) {
  const updateField = <K extends keyof Omit<ProfitabilitySettingsConfig, "campaigns">>(key: K, raw: string) => {
    const parsed = Number(raw);
    const val = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    onChange({
      ...settings,
      [key]: val,
    });
  };

  return (
    <Card className="border-border/60 bg-card/80">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">إعدادات الصرف وتكاليف التشغيل (COD)</CardTitle>
            <CardDescription className="text-xs">
              تُحفظ تلقائياً في قاعدة البيانات (`site_settings`) وتُستخدم لتحويل عملة حساب Meta ({adAccountCurrency}) وحساب
              الربح المحقق والمتوقع.
            </CardDescription>
          </div>
          <Button type="button" size="sm" disabled={isSaving} onClick={() => void onSave(settings)} className="gap-1.5">
            {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>حفظ الإعدادات</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="space-y-1.5">
            <Label htmlFor="prof-eur-rate" className="text-xs text-muted-foreground">
              سعر صرف EUR (د.ج)
            </Label>
            <Input
              id="prof-eur-rate"
              type="number"
              min={1}
              step={0.5}
              dir="ltr"
              className="h-8 font-mono text-xs tabular-nums"
              value={settings.eurToDzdRate}
              onChange={(e) => updateField("eurToDzdRate", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="prof-usd-rate" className="text-xs text-muted-foreground">
              سعر صرف USD (د.ج)
            </Label>
            <Input
              id="prof-usd-rate"
              type="number"
              min={1}
              step={0.5}
              dir="ltr"
              className="h-8 font-mono text-xs tabular-nums"
              value={settings.usdToDzdRate}
              onChange={(e) => updateField("usdToDzdRate", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="prof-unit-cogs" className="text-xs text-muted-foreground">
              COGS افتراضي/قطعة
            </Label>
            <Input
              id="prof-unit-cogs"
              type="number"
              min={0}
              dir="ltr"
              className="h-8 font-mono text-xs tabular-nums"
              value={settings.defaultUnitCogsDzd}
              onChange={(e) => updateField("defaultUnitCogsDzd", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="prof-packaging" className="text-xs text-muted-foreground">
              التغليف / طرد مشحون
            </Label>
            <Input
              id="prof-packaging"
              type="number"
              min={0}
              dir="ltr"
              className="h-8 font-mono text-xs tabular-nums"
              value={settings.defaultPackagingCostDzd}
              onChange={(e) => updateField("defaultPackagingCostDzd", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="prof-confirm-comm" className="text-xs text-muted-foreground">
              عمولة التأكيد / طلب
            </Label>
            <Input
              id="prof-confirm-comm"
              type="number"
              min={0}
              dir="ltr"
              className="h-8 font-mono text-xs tabular-nums"
              value={settings.confirmationCommissionDzd}
              onChange={(e) => updateField("confirmationCommissionDzd", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="prof-return-loss" className="text-xs text-muted-foreground">
              خسارة المرتجع الافتراضية
            </Label>
            <Input
              id="prof-return-loss"
              type="number"
              min={0}
              dir="ltr"
              className="h-8 font-mono text-xs tabular-nums"
              value={settings.defaultReturnShippingLossDzd}
              onChange={(e) => updateField("defaultReturnShippingLossDzd", e.target.value)}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
