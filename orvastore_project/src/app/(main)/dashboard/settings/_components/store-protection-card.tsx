"use client";

import * as React from "react";

import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock3,
  Code2,
  Globe,
  Loader2,
  PauseCircle,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wand2,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  type AppsExtensionsConfig,
  DEFAULT_PAUSE_ORDERS_MESSAGE,
  validateStorefrontCssSyntax,
} from "@/lib/integrations/apps-extensions";
import { orvaFetch } from "@/lib/orva-api";

interface StoreProtectionCardProps {
  config: AppsExtensionsConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: AppsExtensionsConfig) => Promise<void>;
}

const CSS_PRESETS: Array<{ label: string; snippet: string }> = [
  {
    label: "أزرار دائرية ناعمة",
    snippet: "/* أزرار مستديرة ناعمة */\nbutton[type='submit'], .orva-cta-btn { border-radius: 9999px; }",
  },
  {
    label: "ظلال أوضح للبطاقات",
    snippet:
      "/* ظل أعمق لبطاقات المنتجات */\n.orva-product-card { box-shadow: 0 14px 30px -12px rgba(15, 23, 42, 0.14); }",
  },
  {
    label: "تكبير زر الطلب",
    snippet: "/* إبراز زر تأكيد الطلبية */\nform button[type='submit'] { font-size: 1.05rem; letter-spacing: 0.01em; }",
  },
];

const DUPLICATE_WINDOW_OPTIONS = [
  { value: 0, label: "معطّل" },
  { value: 15, label: "15 دقيقة" },
  { value: 30, label: "30 دقيقة" },
  { value: 60, label: "ساعة" },
] as const;

export function StoreProtectionCard({ config, saving, feedback, onSave }: StoreProtectionCardProps) {
  const [state, setState] = React.useState<AppsExtensionsConfig>(config);
  const [digestBusy, setDigestBusy] = React.useState(false);
  const [digestNote, setDigestNote] = React.useState<{ type: "success" | "error"; text: string } | null>(null);

  React.useEffect(() => {
    setState(config);
  }, [config]);

  const cssCheck = React.useMemo(() => validateStorefrontCssSyntax(state.customCss), [state.customCss]);

  const appendCssPreset = (snippet: string) => {
    setState((prev) => {
      const current = prev.customCss.trim();
      if (current.includes(snippet)) return prev;
      return {
        ...prev,
        customCss: current ? `${current}\n\n${snippet}` : snippet,
      };
    });
  };

  const handleSendLowStockDigest = async () => {
    setDigestBusy(true);
    setDigestNote(null);
    try {
      const res = await orvaFetch("/api/admin-settings/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_low_stock_digest" }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
      if (!res.ok || !json?.success) {
        setDigestNote({
          type: "error",
          text: json?.message ?? "تعذر إرسال تقرير المخزون — تأكد من تفعيل بوت تيليجرام أولاً.",
        });
      } else {
        setDigestNote({
          type: "success",
          text: json.message ?? "تم إرسال تقرير المخزون المنخفض إلى تيليجرام.",
        });
      }
    } catch {
      setDigestNote({ type: "error", text: "تعذر الاتصال بالخادم لإرسال التقرير." });
    } finally {
      setDigestBusy(false);
    }
  };

  return (
    <Card dir="rtl">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <ShieldCheck className="size-4 text-emerald-600" aria-hidden="true" />
              <span>حماية المتجر، تنبيهات المخزون والأتمتة التشغيلية</span>
            </CardTitle>
            <CardDescription className="text-xs">
              أدوات فعلية لحجب الوهمي والتكرار، مراقبة المخزون على تيليجرام، حماية المحتوى على الهاتف والحاسوب، وإيقاف
              الطوارئ.
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-[11px] text-emerald-600 border-emerald-500/30 bg-emerald-500/5">
            مفعّل ومربوط بالخادم
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* 1. VPN / Proxy Protection */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldAlert className="size-3.5 text-amber-600" aria-hidden="true" />
                <span>عزل طلبات VPN و Proxy المجهولة</span>
              </div>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                يرفع درجة الخطر (+55) ويحوّل عقد Tor/VPN إلى «الطلبات المزعجة» تلقائياً دون حظر 4G العادية.
              </p>
            </div>
            <Switch
              checked={state.blockVpnProxyCheckouts}
              onCheckedChange={(c) => setState((p) => ({ ...p, blockVpnProxyCheckouts: Boolean(c) }))}
            />
          </div>

          {/* 2. Non-DZ IP Quarantine (New Operational Upgrade) */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <Globe className="size-3.5 text-indigo-600" aria-hidden="true" />
                <span>عزل الطلبات القادمة من خارج الجزائر</span>
              </div>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                يفحص بلد الـ IP عبر CDN، وإذا كان أجنبياً يوجّه الطلب للمراجعة (Spams) لتفادي الحسابات الإعلانية الوهمية.
              </p>
            </div>
            <Switch
              checked={state.quarantineNonAlgeriaIp}
              onCheckedChange={(c) => setState((p) => ({ ...p, quarantineNonAlgeriaIp: Boolean(c) }))}
            />
          </div>

          {/* 3. Low Stock Telegram Alerts + 1-Click Scan Digest */}
          <div className="flex flex-col justify-between gap-2.5 rounded-xl border bg-muted/20 p-3 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-bold">
                  <BellRing className="size-3.5 text-blue-600" aria-hidden="true" />
                  <span>تنبيه تيليجرام عند انخفاض أو نفاد المخزون</span>
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  يبحث في الكتالوج (MySQL وSupabase) مع تهدئة ذكية (30 دقيقة) لمنع التكرار المزعج عند انخفاض الكمية.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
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
                    className="h-7 w-16 font-mono text-[11px]"
                  />
                </div>
                <Switch
                  checked={state.lowStockTelegramAlertsEnabled}
                  onCheckedChange={(c) => setState((p) => ({ ...p, lowStockTelegramAlertsEnabled: Boolean(c) }))}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
              <span className="text-[11px] text-muted-foreground">
                فحص سريع لجميع المنتجات وإرسال تقرير واحد لتيليجرام بالمنتجات القريبة من النفاد:
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={digestBusy}
                onClick={() => void handleSendLowStockDigest()}
                className="h-7 gap-1.5 text-[11px]"
              >
                {digestBusy ? <Loader2 className="size-3 animate-spin" /> : <Send className="size-3" />}
                <span>فحص وإرسال تقرير المخزون الآن</span>
              </Button>
            </div>
            {digestNote ? (
              <div
                className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                  digestNote.type === "error"
                    ? "bg-destructive/10 text-destructive"
                    : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {digestNote.text}
              </div>
            ) : null}
          </div>

          {/* 4. Configurable Duplicate Order Guard (Saves confirmation time & CAPI cost) */}
          <div className="flex flex-col justify-between gap-2 rounded-xl border bg-muted/20 p-3 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-bold">
                  <Clock3 className="size-3.5 text-cyan-600" aria-hidden="true" />
                  <span>حماية منع الطلبيات المكررة التلقائية (نفس الهاتف والمنتج)</span>
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  يمنع تكرر المكالمات وإهدار إشارات Meta Purchase إذا ضغط الزبون مرتين خلال المدة المحددة.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {DUPLICATE_WINDOW_OPTIONS.map((opt) => {
                  const selected = state.duplicateOrderGuardMinutes === opt.value;
                  return (
                    <Button
                      key={opt.value}
                      type="button"
                      size="sm"
                      variant={selected ? "default" : "outline"}
                      onClick={() => setState((p) => ({ ...p, duplicateOrderGuardMinutes: opt.value }))}
                      className="h-7 px-2.5 text-[11px]"
                    >
                      {opt.label}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 5. Desktop + Mobile Right-Click & Image Save Protection */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="font-bold">منع الزر الأيمن وسحب الصور (حاسوب + هاتف)</div>
              <div className="text-[10px] text-muted-foreground">
                يمنع قائمة الحفظ والضغط المطوّل على الصور مع استثناء حقول الإدخال بالكامل.
              </div>
            </div>
            <Switch
              checked={state.disableCopyRightClick}
              onCheckedChange={(c) => setState((p) => ({ ...p, disableCopyRightClick: Boolean(c) }))}
            />
          </div>

          {/* 6. Text Selection & Copy Guard */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="font-bold">منع تحديد ونسخ النصوص (CSS + Copy Guard)</div>
              <div className="text-[10px] text-muted-foreground">
                يحمي أوصاف المنتجات على الهاتف والمتصفح مع إبقاء النسخ متاحاً داخل النماذج.
              </div>
            </div>
            <Switch
              checked={state.disableTextSelection}
              onCheckedChange={(c) => setState((p) => ({ ...p, disableTextSelection: Boolean(c) }))}
            />
          </div>

          {/* 7. Storefront Emergency Pause Orders Mode */}
          <div className="flex flex-col gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-bold">
                  <PauseCircle className="size-3.5 text-amber-600" aria-hidden="true" />
                  <span>وضع التوقف المؤقت لاستقبال الطلبيات (جرد / عطلة / نفاد)</span>
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  يعرض تنبيهاً أعلى المتجر ويوقف تسجيل طلبيات جديدة في الخادم مع رسالة مخصصة للزبون.
                </p>
              </div>
              <Switch
                checked={state.pauseStorefrontOrders}
                onCheckedChange={(c) => setState((p) => ({ ...p, pauseStorefrontOrders: Boolean(c) }))}
              />
            </div>
            {state.pauseStorefrontOrders ? (
              <Input
                value={state.pauseOrdersMessage}
                onChange={(e) => setState((p) => ({ ...p, pauseOrdersMessage: e.target.value }))}
                placeholder={DEFAULT_PAUSE_ORDERS_MESSAGE}
                className="h-8 bg-background text-xs"
              />
            ) : null}
          </div>
        </div>

        {/* 8. Custom CSS Editor with One-Click Presets & Live Syntax Validation */}
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="store-protection-css" className="flex items-center gap-1.5 font-bold">
              <Code2 className="size-3.5 text-primary" aria-hidden="true" />
              <span>CSS مخصّص للمتجر (تُزال أي وسوم أو سكربتات تلقائياً)</span>
            </Label>
            <div className="flex flex-wrap items-center gap-1">
              {CSS_PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => appendCssPreset(preset.snippet)}
                  className="h-6 gap-1 border px-2 text-[10px]"
                >
                  <Wand2 className="size-2.5" />
                  <span>{preset.label}</span>
                </Button>
              ))}
            </div>
          </div>

          <Textarea
            id="store-protection-css"
            dir="ltr"
            rows={4}
            value={state.customCss}
            onChange={(e) => setState((p) => ({ ...p, customCss: e.target.value }))}
            placeholder={"/* مثال */\n.orva-custom-badge { border-radius: 9999px; }"}
            className="font-mono text-xs"
          />

          {!cssCheck.valid && cssCheck.issue ? (
            <div className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>{cssCheck.issue}</span>
            </div>
          ) : null}
        </div>

        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}

        <div className="flex justify-end pt-2">
          <Button
            type="button"
            disabled={saving || !cssCheck.valid}
            onClick={() => void onSave(state)}
            className="gap-1.5"
          >
            {saving ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            <span>حفظ إعدادات الحماية والأتمتة</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
