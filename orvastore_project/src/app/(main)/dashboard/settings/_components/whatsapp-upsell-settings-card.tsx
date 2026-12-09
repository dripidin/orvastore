"use client";

import * as React from "react";

import { CheckCircle2, Loader2, MessageCircle, Save, Sparkles, Trash2 } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { UpsellSettingsConfig } from "@/lib/conversion/upsell-config";
import type { WhatsAppSettingsConfig } from "@/lib/conversion/whatsapp-config";

interface WhatsAppUpsellSettingsCardProps {
  whatsapp: WhatsAppSettingsConfig;
  upsell: UpsellSettingsConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: { whatsapp: WhatsAppSettingsConfig; upsell: UpsellSettingsConfig }) => Promise<void>;
  onClearCloudToken: () => Promise<void>;
}

export function WhatsAppUpsellSettingsCard({
  whatsapp,
  upsell,
  saving,
  feedback,
  onSave,
  onClearCloudToken,
}: WhatsAppUpsellSettingsCardProps) {
  const [wa, setWa] = React.useState<WhatsAppSettingsConfig>(whatsapp);
  const [up, setUp] = React.useState<UpsellSettingsConfig>(upsell);

  React.useEffect(() => {
    setWa(whatsapp);
  }, [whatsapp]);

  React.useEffect(() => {
    setUp(upsell);
  }, [upsell]);

  const updateTemplate = (key: keyof WhatsAppSettingsConfig["templates"], val: string) => {
    setWa((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        [key]: val,
      },
    }));
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* 1. Dual WhatsApp Suite */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <MessageCircle className="size-4 text-emerald-600" aria-hidden="true" />
                <span>أتمتة وقوالب واتساب المزدوجة (wa.me + Cloud API)</span>
              </CardTitle>
              <CardDescription className="text-xs">
                روابط wa.me المجانية متاحة فوراً دائماً؛ ويمكن ربط Meta WhatsApp Cloud API للإرسال الآلي من الخادم.
              </CardDescription>
            </div>
            <Badge variant={wa.enabled ? "default" : "secondary"}>{wa.enabled ? "مفعّل" : "معطّل"}</Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex items-center justify-between rounded-xl border bg-muted/20 px-3 py-2.5">
              <span className="font-semibold">تفعيل أزرار واتساب بلوحة الطلبات</span>
              <Switch checked={wa.enabled} onCheckedChange={(c) => setWa((p) => ({ ...p, enabled: Boolean(c) }))} />
            </div>

            <div className="flex items-center justify-between rounded-xl border bg-muted/20 px-3 py-2.5">
              <span className="font-semibold">تفعيل WhatsApp Cloud API</span>
              <Switch
                checked={wa.cloudApiEnabled}
                onCheckedChange={(c) => setWa((p) => ({ ...p, cloudApiEnabled: Boolean(c) }))}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border bg-muted/20 px-3 py-2.5">
              <span className="font-semibold">إرسال ترحيب آلي عند الطلب</span>
              <Switch
                checked={wa.autoSendOnOrderCreate}
                onCheckedChange={(c) => setWa((p) => ({ ...p, autoSendOnOrderCreate: Boolean(c) }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="wa-biz-phone">رقم واتساب خدمة العملاء</Label>
              <Input
                id="wa-biz-phone"
                dir="ltr"
                value={wa.businessPhoneNumber}
                onChange={(e) => setWa((p) => ({ ...p, businessPhoneNumber: e.target.value }))}
                placeholder="213798282495"
                className="h-8 font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="wa-phone-id">WhatsApp Cloud Phone Number ID</Label>
              <Input
                id="wa-phone-id"
                dir="ltr"
                value={wa.cloudPhoneNumberId}
                onChange={(e) => setWa((p) => ({ ...p, cloudPhoneNumberId: e.target.value }))}
                placeholder="اختياري — من لوحة Meta WhatsApp"
                className="h-8 font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="wa-cloud-token">
                رمز Cloud Access Token{" "}
                {wa.hasCloudAccessToken && wa.cloudAccessTokenMask ? `(${wa.cloudAccessTokenMask})` : ""}
              </Label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="wa-cloud-token"
                  type="password"
                  dir="ltr"
                  value={wa.cloudAccessToken ?? ""}
                  onChange={(e) => setWa((p) => ({ ...p, cloudAccessToken: e.target.value }))}
                  placeholder={wa.hasCloudAccessToken ? "اتركه فارغاً للإبقاء على الرمز الحالي" : "EAAG..."}
                  className="h-8 flex-1 font-mono text-xs"
                />
                {wa.hasCloudAccessToken && (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    title="مسح رمز WhatsApp Cloud"
                    onClick={() => void onClearCloudToken()}
                    className="text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t pt-4 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="wa-tpl-confirm">قالب رسالة تأكيد الطلب (confirm)</Label>
              <Textarea
                id="wa-tpl-confirm"
                rows={3}
                value={wa.templates.confirm}
                onChange={(e) => updateTemplate("confirm", e.target.value)}
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wa-tpl-followup">قالب المتابعة عند عدم الرد (followup)</Label>
              <Textarea
                id="wa-tpl-followup"
                rows={3}
                value={wa.templates.followup}
                onChange={(e) => updateTemplate("followup", e.target.value)}
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wa-tpl-tracking">قالب مشاركة التتبع والشحن (tracking)</Label>
              <Textarea
                id="wa-tpl-tracking"
                rows={3}
                value={wa.templates.tracking}
                onChange={(e) => updateTemplate("tracking", e.target.value)}
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wa-tpl-abandoned">قالب استرجاع السلات المتروكة (abandoned)</Label>
              <Textarea
                id="wa-tpl-abandoned"
                rows={3}
                value={wa.templates.abandoned}
                onChange={(e) => updateTemplate("abandoned", e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <div className="text-[11px] text-muted-foreground">
            المتغيرات المدعومة: <code className="font-mono">{"{customerName}"}</code>،{" "}
            <code className="font-mono">{"{orderId}"}</code>، <code className="font-mono">{"{productName}"}</code>،{" "}
            <code className="font-mono">{"{totalDzd}"}</code>، <code className="font-mono">{"{wilayaName}"}</code>،{" "}
            <code className="font-mono">{"{trackingCode}"}</code>
          </div>
        </CardContent>
      </Card>

      {/* 2. 1-Click Post-Purchase Upsell */}
      <Card>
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

        <CardContent className="space-y-3 text-xs">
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
              <AlertDescription className="text-xs font-medium">{feedback.message}</AlertDescription>
            </Alert>
          )}

          <div className="flex justify-end pt-2">
            <Button
              type="button"
              disabled={saving}
              onClick={() => void onSave({ whatsapp: wa, upsell: up })}
              className="gap-1.5"
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>حفظ إعدادات واتساب و Upsell</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
