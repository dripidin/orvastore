"use client";

import * as React from "react";

import { ChevronDown, Loader2, Save, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ProfitabilitySettingsConfig } from "@/lib/analytics/profitability-config";

interface ProfitabilityCostsBarProps {
  settings: ProfitabilitySettingsConfig;
  adAccountCurrency: string;
  isDirty?: boolean;
  isSaving: boolean;
  onChange: (next: ProfitabilitySettingsConfig) => void;
  onSave: (next: ProfitabilitySettingsConfig) => Promise<void>;
}

export function ProfitabilityCostsBar({
  settings,
  adAccountCurrency,
  isDirty = false,
  isSaving,
  onChange,
  onSave,
}: ProfitabilityCostsBarProps) {
  const [open, setOpen] = React.useState(false);

  const updateField = <K extends keyof Omit<ProfitabilitySettingsConfig, "campaigns">>(key: K, raw: string) => {
    const parsed = Number(raw);
    const val = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    onChange({
      ...settings,
      [key]: val,
    });
  };

  return (
    <Card className="border-border/60 bg-card/80" unsaved={isDirty}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <CollapsibleTrigger className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start text-xs">
            <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="font-semibold text-foreground">الصرف والتكاليف</span>
            <span
              className="hidden truncate font-mono text-[11px] text-muted-foreground tabular-nums sm:inline"
              dir="ltr"
            >
              {adAccountCurrency} · EUR {settings.eurToDzdRate} · USD {settings.usdToDzdRate} · COGS{" "}
              {settings.defaultUnitCogsDzd} · Return {settings.defaultReturnShippingLossDzd}
            </span>
            <ChevronDown
              className={`ms-auto size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 sm:ms-1 ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </CollapsibleTrigger>
          {open && (
            <Button
              type="button"
              size="sm"
              disabled={isSaving}
              onClick={() => void onSave(settings)}
              className="h-7 gap-1.5 text-xs"
            >
              {isSaving ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
              <span>حفظ</span>
            </Button>
          )}
        </div>

        <CollapsibleContent>
          <CardContent className="border-t pt-3 pb-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="space-y-1">
                <Label htmlFor="prof-eur-rate" className="text-[11px] text-muted-foreground">
                  EUR (د.ج)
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

              <div className="space-y-1">
                <Label htmlFor="prof-usd-rate" className="text-[11px] text-muted-foreground">
                  USD (د.ج)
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

              <div className="space-y-1">
                <Label htmlFor="prof-unit-cogs" className="text-[11px] text-muted-foreground">
                  COGS / قطعة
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

              <div className="space-y-1">
                <Label htmlFor="prof-packaging" className="text-[11px] text-muted-foreground">
                  تغليف / طرد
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

              <div className="space-y-1">
                <Label htmlFor="prof-confirm-comm" className="text-[11px] text-muted-foreground">
                  عمولة التأكيد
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

              <div className="space-y-1">
                <Label htmlFor="prof-return-loss" className="text-[11px] text-muted-foreground">
                  خسارة المرتجع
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
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
