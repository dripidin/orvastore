"use client";

import * as React from "react";

import {
  Activity,
  BellRing,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileSpreadsheet,
  Globe2,
  Loader2,
  Rss,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Webhook,
  Zap,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AppsExtensionsConfig } from "@/lib/integrations/apps-extensions";

interface AppsExtensionsHubProps {
  config: AppsExtensionsConfig;
  saving: boolean;
  testingWebhook: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: AppsExtensionsConfig) => Promise<void>;
  onTestWebhook: (url: string) => Promise<void>;
  onClearWebhookSecret: () => Promise<void>;
  showProtectionCard?: boolean;
}

export function AppsExtensionsHub({
  config,
  saving,
  testingWebhook,
  feedback,
  onSave,
  onTestWebhook,
  onClearWebhookSecret,
  showProtectionCard = true,
}: AppsExtensionsHubProps) {
  const [state, setState] = React.useState<AppsExtensionsConfig>(config);
  const [extraMetaInput, setExtraMetaInput] = React.useState(config.extraMetaPixels.join(", "));
  const [extraTikTokInput, setExtraTikTokInput] = React.useState(config.extraTikTokPixels.join(", "));
  const [copiedFeed, setCopiedFeed] = React.useState(false);

  React.useEffect(() => {
    setState(config);
    setExtraMetaInput(config.extraMetaPixels.join(", "));
    setExtraTikTokInput(config.extraTikTokPixels.join(", "));
  }, [config]);

  const feedRelativePath = "/api/catalog/feed.xml";

  const copyFeedUrl = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.orva-store.com";
    try {
      await navigator.clipboard.writeText(`${origin}${feedRelativePath}`);
      setCopiedFeed(true);
      window.setTimeout(() => setCopiedFeed(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSave = () => {
    const parseList = (str: string) =>
      str
        .split(/[\s,،]+/)
        .map((s) => s.trim())
        .filter(Boolean);

    void onSave({
      ...state,
      extraMetaPixels: parseList(extraMetaInput),
      extraTikTokPixels: parseList(extraTikTokInput),
    });
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* 1. Analytics & Pixels Hub */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <Activity className="size-4 text-primary" aria-hidden="true" />
                <span>التحليلات، توثيق النطاق، وتعدد البكسلات (GA4 / GTM / Multi-Pixel)</span>
              </CardTitle>
              <CardDescription className="text-xs">
                اربط Google Analytics 4 و Google Tag Manager وتوثيق نطاق Meta وبكسلات إعلانية إضافية بأمان تام.
              </CardDescription>
            </div>
            <Badge variant="secondary" className="text-[11px]">
              حماية كاملة من حقن السكربتات
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="app-ga4">Google Analytics 4 (Measurement ID)</Label>
            <Input
              id="app-ga4"
              dir="ltr"
              value={state.ga4MeasurementId}
              onChange={(e) => setState((p) => ({ ...p, ga4MeasurementId: e.target.value }))}
              placeholder="G-XXXXXXXXXX"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="app-gtm">Google Tag Manager (Container ID)</Label>
            <Input
              id="app-gtm"
              dir="ltr"
              value={state.gtmContainerId}
              onChange={(e) => setState((p) => ({ ...p, gtmContainerId: e.target.value }))}
              placeholder="GTM-XXXXXXX"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="app-meta-verify">Meta Domain Verification Code (meta tag)</Label>
            <Input
              id="app-meta-verify"
              dir="ltr"
              value={state.metaDomainVerification}
              onChange={(e) => setState((p) => ({ ...p, metaDomainVerification: e.target.value }))}
              placeholder="رمز توثيق النطاق في Meta Business Manager"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="app-extra-meta">معرّفات Meta Pixel إضافية (مفصولة بفاصلة)</Label>
            <Input
              id="app-extra-meta"
              dir="ltr"
              value={extraMetaInput}
              onChange={(e) => setExtraMetaInput(e.target.value)}
              placeholder="123456789012345, 987654321098765"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="app-extra-tt">معرّفات TikTok Pixel إضافية (مفصولة بفاصلة)</Label>
            <Input
              id="app-extra-tt"
              dir="ltr"
              value={extraTikTokInput}
              onChange={(e) => setExtraTikTokInput(e.target.value)}
              placeholder="CXXXX123456, CYYYY987654"
              className="h-8 font-mono text-xs"
            />
          </div>
        </CardContent>
      </Card>

      {/* 2. Catalog XML Feed + Google Sheets + Webhooks */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-bold text-base">
            <Webhook className="size-4 text-primary" aria-hidden="true" />
            <span>كتالوج XML، Google Sheets و Webhooks التلقائية</span>
          </CardTitle>
          <CardDescription className="text-xs">
            مزامنة الطلبيات لحظياً مع Google Sheets أو أي نظام ERP خارجي (محمي بجدار SSRF ضد العناوين الداخلية).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {/* XML Feed Box */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 font-bold text-foreground">
                <Rss className="size-3.5 text-amber-600" aria-hidden="true" />
                <span>رابط كتالوج المنتجات XML (Meta / Google Shopping Feed)</span>
              </div>
              <code className="block truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                {feedRelativePath}
              </code>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void copyFeedUrl()}
                className="h-7 gap-1 text-xs"
              >
                {copiedFeed ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                <span>{copiedFeed ? "تم النسخ" : "نسخ الرابط"}</span>
              </Button>
              <Switch
                checked={state.catalogFeedEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, catalogFeedEnabled: Boolean(c) }))}
              />
            </div>
          </div>

          {/* Google Sheets Live Sync */}
          <div className="space-y-2 rounded-xl border bg-muted/15 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold">
                <FileSpreadsheet className="size-4 text-emerald-600" aria-hidden="true" />
                <span>المزامنة التلقائية مع Google Sheets</span>
              </span>
              <Switch
                checked={state.googleSheetsSyncEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, googleSheetsSyncEnabled: Boolean(c) }))}
              />
            </div>
            <Input
              dir="ltr"
              value={state.googleSheetsWebhookUrl}
              onChange={(e) => setState((p) => ({ ...p, googleSheetsWebhookUrl: e.target.value }))}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="h-8 font-mono text-xs"
            />
          </div>

          {/* Outgoing Webhooks */}
          <div className="space-y-2.5 rounded-xl border bg-muted/15 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold">
                <Globe2 className="size-4 text-blue-600" aria-hidden="true" />
                <span>Outgoing Webhook (إشعار الأنظمة الخارجية عند كل طلبية)</span>
              </span>
              <Switch
                checked={state.outgoingWebhookEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, outgoingWebhookEnabled: Boolean(c) }))}
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="app-webhook-url">Webhook HTTPS Endpoint</Label>
                <Input
                  id="app-webhook-url"
                  dir="ltr"
                  value={state.outgoingWebhookUrl}
                  onChange={(e) => setState((p) => ({ ...p, outgoingWebhookUrl: e.target.value }))}
                  placeholder="https://hooks.example.com/orva-orders"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="app-webhook-secret">
                  مفتاح التوقيع HMAC{" "}
                  {state.hasOutgoingWebhookSecret && state.outgoingWebhookSecretMask
                    ? `(${state.outgoingWebhookSecretMask})`
                    : ""}
                </Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="app-webhook-secret"
                    type="password"
                    dir="ltr"
                    value={state.outgoingWebhookSecret ?? ""}
                    onChange={(e) => setState((p) => ({ ...p, outgoingWebhookSecret: e.target.value }))}
                    placeholder={
                      state.hasOutgoingWebhookSecret ? "اتركه فارغاً للإبقاء على المفتاح" : "اختياري (X-Orva-Signature)"
                    }
                    className="h-8 flex-1 font-mono text-xs"
                  />
                  {state.hasOutgoingWebhookSecret && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      title="مسح مفتاح التوقيع"
                      onClick={() => void onClearWebhookSecret()}
                      className="text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={testingWebhook || !state.outgoingWebhookUrl.trim()}
                onClick={() => void onTestWebhook(state.outgoingWebhookUrl)}
                className="h-7 gap-1.5 text-xs"
              >
                {testingWebhook ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
                <span>اختبار إرسال Webhook</span>
              </Button>
            </div>
            {!showProtectionCard && feedback && (
              <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <AlertDescription className="text-xs font-medium">{feedback.message}</AlertDescription>
              </Alert>
            )}
            {!showProtectionCard && (
              <div className="flex justify-end pt-1">
                <Button type="button" disabled={saving} onClick={handleSave} className="gap-1.5">
                  {saving ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="size-4" aria-hidden="true" />
                  )}
                  <span>حفظ إعدادات التطبيقات والـ Webhooks</span>
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 3. Risk Security Guardrails + Low Stock + Custom CSS */}
      {showProtectionCard && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <ShieldCheck className="size-4 text-emerald-600" aria-hidden="true" />
              <span>حماية المتجر، تنبيهات المخزون و CSS المخصص</span>
            </CardTitle>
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
              <Label htmlFor="app-custom-css" className="flex items-center gap-1.5 font-bold">
                <Code2 className="size-3.5 text-primary" aria-hidden="true" />
                <span>CSS مخصّص للمتجر (تُزال أي وسوم أو سكربتات تلقائياً)</span>
              </Label>
              <Textarea
                id="app-custom-css"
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
                <AlertDescription className="text-xs font-medium">{feedback.message}</AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end pt-2">
              <Button type="button" disabled={saving} onClick={handleSave} className="gap-1.5">
                {saving ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                <span>حفظ كل إعدادات التطبيقات والإضافات</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
