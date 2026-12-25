"use client";

import * as React from "react";

import { CheckCircle2, Loader2, Save, Sparkles } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { UpsellSettingsConfig } from "@/lib/conversion/upsell-config";

interface UpsellSettingsPanelProps {
  upsell: UpsellSettingsConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: UpsellSettingsConfig) => Promise<void>;
}

export function UpsellSettingsPanel({ upsell, saving, feedback, onSave }: UpsellSettingsPanelProps) {
  const [up, setUp] = React.useState<UpsellSettingsConfig>(upsell);

  React.useEffect(() => {
    setUp(upsell);
  }, [upsell]);

  const isDirty = React.useMemo(() => JSON.stringify(up) !== JSON.stringify(upsell), [up, upsell]);

  return (
    <Card dir="rtl" unsaved={isDirty}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <Sparkles className="size-4 text-amber-500" aria-hidden="true" />
              <span>العرض الإضافي بعد الشراء بضغطة واحدة (1-Click Upsell)</span>
            </CardTitle>
            <CardDescription className="text-xs">
              يظهر للعميل مباشرة على صفحة تأكيد الطلب (بتوقيع HMAC آمن) لإضافة منتج مكمل لنفس الطرد دون إعادة ملء
              النموذج.
            </CardDescription>
          </div>
          <Switch checked={up.enabled} onCheckedChange={(c) => setUp((p) => ({ ...p, enabled: Boolean(c) }))} />
        </div>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="upsell-headline">العنوان التحفيزي للعرض</Label>
            <Input
              id="upsell-headline"
              value={up.headlineAr}
              onChange={(e) => setUp((p) => ({ ...p, headlineAr: e.target.value }))}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="upsell-product-name">اسم المنتج الإضافي</Label>
            <Input
              id="upsell-product-name"
              value={up.offerProductName}
              onChange={(e) => setUp((p) => ({ ...p, offerProductName: e.target.value }))}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label htmlFor="upsell-sub">الوصف المختصر</Label>
            <Input
              id="upsell-sub"
              value={up.subheadlineAr}
              onChange={(e) => setUp((p) => ({ ...p, subheadlineAr: e.target.value }))}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="upsell-pack-id">رمز العرض (SKU / Pack ID)</Label>
            <Input
              id="upsell-pack-id"
              dir="ltr"
              value={up.offerPackId}
              onChange={(e) => setUp((p) => ({ ...p, offerPackId: e.target.value }))}
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="upsell-price">سعر الإضافة الحصري (د.ج)</Label>
            <Input
              id="upsell-price"
              type="number"
              min={100}
              value={up.offerPriceDzd}
              onChange={(e) => setUp((p) => ({ ...p, offerPriceDzd: Math.max(100, Number(e.target.value) || 0) }))}
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="upsell-orig">السعر الأصلي قبل التخفيض (د.ج)</Label>
            <Input
              id="upsell-orig"
              type="number"
              min={100}
              value={up.offerOriginalPriceDzd}
              onChange={(e) =>
                setUp((p) => ({ ...p, offerOriginalPriceDzd: Math.max(100, Number(e.target.value) || 0) }))
              }
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="upsell-image">صورة العرض</Label>
            <Input
              id="upsell-image"
              dir="ltr"
              value={up.offerImageUrl}
              onChange={(e) => setUp((p) => ({ ...p, offerImageUrl: e.target.value }))}
              className="h-8 font-mono text-xs"
            />
          </div>
        </div>

        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button type="button" disabled={saving} onClick={() => void onSave(up)} className="gap-1.5">
            {saving ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            <span>حفظ إعدادات التحويل والعرض الإضافي</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
