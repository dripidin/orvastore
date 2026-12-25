"use client";

import * as React from "react";

import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Code2,
  Globe,
  Loader2,
  PauseCircle,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Wand2,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
    label: "أزرار دائرية",
    snippet: "/* أزرار مستديرة ناعمة */\nbutton[type='submit'], .orva-cta-btn { border-radius: 9999px; }",
  },
  {
    label: "ظلال للبطاقات",
    snippet:
      "/* ظل أعمق لبطاقات المنتجات */\n.orva-product-card { box-shadow: 0 14px 30px -12px rgba(15, 23, 42, 0.14); }",
  },
  {
    label: "إبراز زر الطلب",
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
  const [advancedOpen, setAdvancedOpen] = React.useState(Boolean(config.customCss.trim()));

  React.useEffect(() => {
    setState(config);
  }, [config]);

  const cssCheck = React.useMemo(() => validateStorefrontCssSyntax(state.customCss), [state.customCss]);
  const isDirty = React.useMemo(() => JSON.stringify(state) !== JSON.stringify(config), [state, config]);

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
          text: json.message ?? "تم إرسال تقرير المخزون إلى تيليجرام.",
        });
      }
    } catch {
      setDigestNote({ type: "error", text: "تعذر الاتصال بالخادم لإرسال التقرير." });
    } finally {
      setDigestBusy(false);
    }
  };

  return (
    <Card dir="rtl" unsaved={isDirty}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <ShieldCheck className="size-4 text-emerald-600" aria-hidden="true" />
              <span>حماية المتجر والأتمتة</span>
            </CardTitle>
            <CardDescription className="mt-0.5 text-xs">حجب الوهمي، حماية المحتوى وتنبيهات المخزون</CardDescription>
          </div>
          <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/5 text-[11px] text-emerald-600">
            نشط
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* 1. VPN / Proxy */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldAlert className="size-3.5 text-amber-600" aria-hidden="true" />
                <span>عزل طلبات VPN و Proxy</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">تحويل الطلبات المشبوهة للمراجعة</div>
            </div>
            <Switch
              checked={state.blockVpnProxyCheckouts}
              onCheckedChange={(c) => setState((p) => ({ ...p, blockVpnProxyCheckouts: Boolean(c) }))}
            />
          </div>

          {/* 2. Non-DZ IP */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <Globe className="size-3.5 text-indigo-600" aria-hidden="true" />
                <span>عزل الطلبات خارج الجزائر</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">توجيه الزيارات الأجنبية للمراجعة</div>
            </div>
            <Switch
              checked={state.quarantineNonAlgeriaIp}
              onCheckedChange={(c) => setState((p) => ({ ...p, quarantineNonAlgeriaIp: Boolean(c) }))}
            />
          </div>

          {/* 3. Right-Click & Image Protection */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="font-bold">منع الزر الأيمن وسحب الصور</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">حماية صور المتجر على الهاتف والحاسوب</div>
            </div>
            <Switch
              checked={state.disableCopyRightClick}
              onCheckedChange={(c) => setState((p) => ({ ...p, disableCopyRightClick: Boolean(c) }))}
            />
          </div>

          {/* 4. Text Selection Guard */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="font-bold">منع نسخ وتحديد النصوص</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">حماية أوصاف المنتجات</div>
            </div>
            <Switch
              checked={state.disableTextSelection}
              onCheckedChange={(c) => setState((p) => ({ ...p, disableTextSelection: Boolean(c) }))}
            />
          </div>

          {/* 5. Low Stock Telegram Alerts */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center gap-1.5 font-bold">
              <BellRing className="size-3.5 text-blue-600" aria-hidden="true" />
              <span>تنبيه المخزون</span>
            </div>
            <div className="flex items-center gap-2">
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
                aria-label="الحد الأدنى للمخزون"
                className="h-7 w-16 bg-background font-mono text-[11px]"
              />
              <Switch
                checked={state.lowStockTelegramAlertsEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, lowStockTelegramAlertsEnabled: Boolean(c) }))}
              />
            </div>
          </div>

          {/* 6. Duplicate Order Guard */}
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center gap-1.5 font-bold">
              <Clock3 className="size-3.5 text-cyan-600" aria-hidden="true" />
              <span>منع تكرار الطلبية</span>
            </div>
            <select
              value={state.duplicateOrderGuardMinutes}
              onChange={(e) =>
                setState((p) => ({
                  ...p,
                  duplicateOrderGuardMinutes: Number(e.target.value) as 0 | 15 | 30 | 60,
                }))
              }
              aria-label="مدة منع تكرار الطلبية"
              className="h-7 rounded-md border bg-background px-2 font-medium text-xs"
            >
              {DUPLICATE_WINDOW_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 7. Storefront Emergency Pause Orders Mode */}
          <div className="flex flex-col gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                <PauseCircle className="size-3.5 text-amber-600" aria-hidden="true" />
                <span>إيقاف استقبال الطلبيات مؤقتاً</span>
              </div>
              <Switch
                checked={state.pauseStorefrontOrders}
                onCheckedChange={(c) => setState((p) => ({ ...p, pauseStorefrontOrders: Boolean(c) }))}
              />
            </div>
            {state.pauseStorefrontOrders && (
              <Input
                value={state.pauseOrdersMessage}
                onChange={(e) => setState((p) => ({ ...p, pauseOrdersMessage: e.target.value }))}
                placeholder={DEFAULT_PAUSE_ORDERS_MESSAGE}
                className="h-8 bg-background text-xs"
              />
            )}
          </div>
        </div>

        {/* Progressive disclosure for Custom CSS & Manual Stock Digest */}
        <Collapsible open={advancedOpen || !cssCheck.valid} onOpenChange={setAdvancedOpen}>
          <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border bg-muted/10 px-3 py-2 font-semibold text-muted-foreground text-xs transition-colors hover:bg-muted/25 hover:text-foreground">
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>تخصيص CSS وفحص المخزون الفوري</span>
            </span>
            <ChevronDown
              className={`size-3.5 transition-transform duration-200 ${advancedOpen || !cssCheck.valid ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </CollapsibleTrigger>

          <CollapsibleContent className="pt-3">
            <div className="space-y-3 rounded-xl border bg-muted/15 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">تقرير المخزون المنخفض</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={digestBusy}
                  onClick={() => void handleSendLowStockDigest()}
                  className="h-7 gap-1.5 text-[11px]"
                >
                  {digestBusy ? <Loader2 className="size-3 animate-spin" /> : <Send className="size-3" />}
                  <span>إرسال تقرير لتيليجرام</span>
                </Button>
              </div>
              {digestNote && (
                <div
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                    digestNote.type === "error"
                      ? "bg-destructive/10 text-destructive"
                      : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  {digestNote.text}
                </div>
              )}

              <div className="space-y-2 border-t pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="store-protection-css" className="flex items-center gap-1.5 font-bold">
                    <Code2 className="size-3.5 text-primary" aria-hidden="true" />
                    <span>CSS مخصّص</span>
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
                  className="bg-background font-mono text-xs"
                />

                {!cssCheck.valid && cssCheck.issue && (
                  <div className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    <span>{cssCheck.issue}</span>
                  </div>
                )}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>

        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}
      </CardContent>

      <CardFooter className="flex justify-end border-t pt-3">
        <Button
          type="button"
          size="sm"
          disabled={saving || !cssCheck.valid}
          onClick={() => void onSave(state)}
          className="gap-1.5 font-bold text-xs"
        >
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="size-3.5" aria-hidden="true" />
          )}
          <span>حفظ إعدادات الحماية</span>
        </Button>
      </CardFooter>
    </Card>
  );
}
