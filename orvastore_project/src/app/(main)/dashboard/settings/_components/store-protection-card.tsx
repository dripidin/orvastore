"use client";

import * as React from "react";

import { BellRing, CheckCircle2, Code2, Loader2, Save, ShieldAlert, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AppsExtensionsConfig } from "@/lib/integrations/apps-extensions";

interface StoreProtectionCardProps {
  config: AppsExtensionsConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: AppsExtensionsConfig) => Promise<void>;
}

export function StoreProtectionCard({ config, saving, feedback, onSave }: StoreProtectionCardProps) {
  const [state, setState] = React.useState<AppsExtensionsConfig>(config);

  React.useEffect(() => {
    setState(config);
  }, [config]);

  return (
    <Card dir="rtl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 font-bold text-base">
          <ShieldCheck className="size-4 text-emerald-600" aria-hidden="true" />
          <span>حماية المتجر، تنبيهات المخزون و CSS المخصص</span>
        </CardTitle>
        <CardDescription className="text-xs">
          حظر طلبات VPN المشبوهة، تنبيهات انخفاض المخزون عبر تيليجرام، حماية المحتوى، وتنسيقات CSS الآمنة.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldAlert className="size-3.5 text-amber-600" aria-hidden="true" />
                <span>حظر/عزل طلبات VPN و Proxy المجهولة</span>
              </div>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                يحوّل الطلبات المشبوهة لقسم المراجعة (Spams) دون حظر شبكات الهاتف العادية.
              </p>
            </div>
            <Switch
              checked={state.blockVpnProxyCheckouts}
              onCheckedChange={(c) => setState((p) => ({ ...p, blockVpnProxyCheckouts: Boolean(c) }))}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <BellRing className="size-3.5 text-blue-600" aria-hidden="true" />
                <span>تنبيه تيليجرام عند انخفاض المخزون</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-[10px] text-muted-foreground">الحد الأدنى:</span>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={state.lowStockThresholdDefault}
                  onChange={(e) =>
                    setState((p) => ({
                      ...p,
                      lowStockThresholdDefault: Math.max(1, Math.min(100, Number(e.target.value) || 5)),
                    }))
                  }
                  className="h-6 w-16 font-mono text-[11px]"
                />
              </div>
            </div>
            <Switch
              checked={state.lowStockTelegramAlertsEnabled}
              onCheckedChange={(c) => setState((p) => ({ ...p, lowStockTelegramAlertsEnabled: Boolean(c) }))}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="font-bold">منع الزر الأيمن على الصور والنصوص</div>
              <div className="text-[10px] text-muted-foreground">حماية المحتوى مع استثناء حقول نموذج الطلب.</div>
            </div>
            <Switch
              checked={state.disableCopyRightClick}
              onCheckedChange={(c) => setState((p) => ({ ...p, disableCopyRightClick: Boolean(c) }))}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="font-bold">منع تحديد ونسخ النصوص عشوائياً</div>
              <div className="text-[10px] text-muted-foreground">خيار إضافي لحماية أوصاف المنتجات.</div>
            </div>
            <Switch
              checked={state.disableTextSelection}
              onCheckedChange={(c) => setState((p) => ({ ...p, disableTextSelection: Boolean(c) }))}
            />
          </div>
        </div>

        <div className="space-y-1.5 border-t pt-3">
          <Label htmlFor="store-protection-css" className="flex items-center gap-1.5 font-bold">
            <Code2 className="size-3.5 text-primary" aria-hidden="true" />
            <span>CSS مخصّص للمتجر (تُزال أي وسوم أو سكربتات تلقائياً)</span>
          </Label>
          <Textarea
            id="store-protection-css"
            dir="ltr"
            rows={4}
            value={state.customCss}
            onChange={(e) => setState((p) => ({ ...p, customCss: e.target.value }))}
            placeholder={"/* مثال */\n.orva-custom-badge { border-radius: 9999px; }"}
            className="font-mono text-xs"
          />
        </div>

        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}

        <div className="flex justify-end pt-2">
          <Button type="button" disabled={saving} onClick={() => void onSave(state)} className="gap-1.5">
            {saving ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            <span>حفظ إعدادات الحماية والتخصيص</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
