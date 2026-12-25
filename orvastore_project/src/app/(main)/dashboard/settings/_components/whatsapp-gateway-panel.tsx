"use client";

import * as React from "react";

import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink,
} from "lucide-react";

import { confirmAction } from "@/components/confirm-action-host";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  buildSupportWhatsAppMeUrl,
  DEFAULT_WHATSAPP_SETTINGS,
  isWhatsappCloudConfigured,
  normalizeAlgerianPhoneForWhatsApp,
  renderWhatsAppTemplate,
  type WhatsAppSettingsConfig,
} from "@/lib/conversion/whatsapp-config";
import { orvaFetch } from "@/lib/orva-api";

interface MetaOAuthReadinessResponse {
  success?: boolean;
  readiness?: {
    appId?: string;
    hasAppId?: boolean;
    hasAppSecret?: boolean;
    oauthReady?: boolean;
    missingEnvVars?: string[];
  };
}

interface WhatsAppGatewayPanelProps {
  whatsapp: WhatsAppSettingsConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: WhatsAppSettingsConfig) => Promise<void>;
  onClearCloudToken: () => Promise<void>;
  onRefreshSettings?: () => Promise<void>;
}

export function WhatsAppGatewayPanel({
  whatsapp,
  saving,
  feedback,
  onSave,
  onClearCloudToken,
  onRefreshSettings,
}: WhatsAppGatewayPanelProps) {
  const [wa, setWa] = React.useState<WhatsAppSettingsConfig>(whatsapp);
  const [cloudTesting, setCloudTesting] = React.useState(false);
  const [waTestResult, setWaTestResult] = React.useState<{ type: "success" | "error"; message: string } | null>(null);
  const [oauthReadiness, setOauthReadiness] = React.useState<MetaOAuthReadinessResponse["readiness"] | null>(null);
  const [oauthConnecting, setOauthConnecting] = React.useState(false);
  const [oauthDisconnecting, setOauthDisconnecting] = React.useState(false);
  const [templateProvisioning, setTemplateProvisioning] = React.useState(false);
  const [showAdvancedManual, setShowAdvancedManual] = React.useState(false);

  React.useEffect(() => {
    setWa(whatsapp);
  }, [whatsapp]);

  React.useEffect(() => {
    let cancelled = false;
    const loadOAuthStatus = async () => {
      try {
        const res = await orvaFetch("/api/integrations/meta-oauth/connect", {
          method: "GET",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as MetaOAuthReadinessResponse | null;
        if (!cancelled && data?.success) {
          setOauthReadiness(data.readiness ?? null);
        }
      } catch {
        // Offline / non-admin state
      }
    };
    void loadOAuthStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateTemplate = (key: keyof WhatsAppSettingsConfig["templates"], val: string) => {
    setWa((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        [key]: val,
      },
    }));
  };

  const cloudReady = isWhatsappCloudConfigured(wa);
  const hasLinkedMetaAccount = Boolean(
    wa.hasCloudAccessToken || wa.cloudPhoneNumberId.trim() || wa.wabaId?.trim() || wa.connectedVia === "meta_oauth",
  );
  const normalizedSupportPhone = normalizeAlgerianPhoneForWhatsApp(wa.businessPhoneNumber) ?? "213798282495";
  const isDirty = React.useMemo(() => JSON.stringify(wa) !== JSON.stringify(whatsapp), [wa, whatsapp]);

  const handleOpenWaMeTest = () => {
    const sampleMessage = renderWhatsAppTemplate(wa.templates.confirm, {
      customerName: "أمين بن علي",
      orderId: "ORVA-TEST",
      productName: "باقة ORVA المميزة",
      totalDzd: 20850,
      wilayaName: "الجزائر العاصمة",
    });
    window.open(buildSupportWhatsAppMeUrl(normalizedSupportPhone, sampleMessage), "_blank", "noopener,noreferrer");
    setWaTestResult({
      type: "success",
      message: `تم فتح رابط wa.me التجريبي للرقم ${normalizedSupportPhone} بالقالب المحدّث.`,
    });
  };

  const handleTestCloudApi = async () => {
    setCloudTesting(true);
    setWaTestResult(null);
    try {
      const res = await orvaFetch("/api/orders/whatsapp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          test: true,
          channel: "cloud_api",
          templateKey: "confirm",
          testPhone: normalizedSupportPhone,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        providerMessageId?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        setWaTestResult({
          type: "error",
          message: data?.error ?? "تعذر الإرسال عبر WhatsApp Cloud API.",
        });
        return;
      }
      setWaTestResult({
        type: "success",
        message: `تم إرسال رسالة تجريبية عبر WhatsApp Cloud API بنجاح (${data.providerMessageId ?? "OK"}).`,
      });
    } catch {
      setWaTestResult({ type: "error", message: "تعذر الاتصال بنقطة فحص WhatsApp Cloud API." });
    } finally {
      setCloudTesting(false);
    }
  };

  const handleStartMetaWhatsAppConnect = async () => {
    setOauthConnecting(true);
    setWaTestResult(null);
    try {
      const res = await orvaFetch("/api/integrations/meta-oauth/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ action: "start", target: "whatsapp" }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        authorizeUrl?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success || !data.authorizeUrl) {
        setWaTestResult({
          type: "error",
          message: data?.error ?? "تعذر بدء ربط حساب Meta WhatsApp. تأكد من تهيئة App Secret.",
        });
        return;
      }
      window.location.assign(data.authorizeUrl);
    } catch {
      setWaTestResult({ type: "error", message: "تعذر الاتصال بخادم المصادقة لـ Meta OAuth." });
    } finally {
      setOauthConnecting(false);
    }
  };

  const handleDisconnectMetaWhatsApp = async () => {
    const confirmed = await confirmAction({
      title: "إزالة حساب واتساب المربوط؟",
      description:
        "سيتم حذف رمز الوصول ومعرف الهاتف و WABA ID وإيقاف الإرسال الآلي من هذا المتجر، مع سحب صلاحيات التطبيق عند Meta وإبقاء روابط wa.me فعّالة.",
      confirmLabel: "إزالة الحساب",
      destructive: true,
    });
    if (!confirmed) return;

    setOauthDisconnecting(true);
    setWaTestResult(null);
    try {
      const res = await orvaFetch("/api/integrations/meta-oauth/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ action: "disconnect", target: "whatsapp" }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        setWaTestResult({
          type: "error",
          message: data?.error ?? "تعذر إزالة حساب WhatsApp المربوط.",
        });
        return;
      }
      setWa((prev) => ({
        ...prev,
        cloudApiEnabled: false,
        autoSendOnOrderCreate: false,
        cloudPhoneNumberId: "",
        cloudAccessToken: "",
        hasCloudAccessToken: false,
        cloudAccessTokenMask: "",
        wabaId: "",
        connectedAccountName: "",
        connectedVia: "",
      }));
      setWaTestResult({
        type: "success",
        message: data.message ?? "تم فصل وإزالة حساب WhatsApp Business بنجاح.",
      });
      await onRefreshSettings?.();
    } catch {
      setWaTestResult({ type: "error", message: "تعذر تنفيذ طلب فصل حساب WhatsApp." });
    } finally {
      setOauthDisconnecting(false);
    }
  };

  const handleProvisionApprovedTemplate = async () => {
    setTemplateProvisioning(true);
    setWaTestResult(null);
    try {
      const res = await orvaFetch("/api/admin-settings/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          action: "ensure_whatsapp_template",
          templateName: wa.approvedTemplateName?.trim() || "order_confirmation",
          language: wa.approvedTemplateLanguage?.trim() || "ar",
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        status?: string;
        templateName?: string;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        setWaTestResult({
          type: "error",
          message: data?.error ?? data?.message ?? "تعذر التحقق من قالب Meta أو إنشاؤه.",
        });
        return;
      }
      setWa((prev) => ({
        ...prev,
        useApprovedTemplate: true,
        approvedTemplateName: data.templateName ?? prev.approvedTemplateName ?? "order_confirmation",
      }));
      setWaTestResult({
        type: "success",
        message: data.message ?? `حالة القالب عند Meta: ${data.status ?? "جاهز"}`,
      });
    } catch {
      setWaTestResult({ type: "error", message: "تعذر الاتصال بخادم إعداد قوالب Meta." });
    } finally {
      setTemplateProvisioning(false);
    }
  };

  return (
    <Card dir="rtl" unsaved={isDirty}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <MessageCircle className="size-4 text-emerald-600" aria-hidden="true" />
              <span>بوابة واتساب (wa.me المجاني + WhatsApp Cloud API)</span>
            </CardTitle>
            <CardDescription className="text-xs">
              روابط wa.me المجانية متاحة فوراً دائماً؛ ويمكن ربط Meta WhatsApp Cloud API للإرسال الآلي والقوالب المعتمدة.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={
                wa.enabled
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "text-muted-foreground"
              }
            >
              {wa.enabled ? "wa.me مفعّل" : "معطّل"}
            </Badge>
            <Badge
              variant="outline"
              className={
                cloudReady
                  ? "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                  : "text-muted-foreground"
              }
            >
              {cloudReady ? "Cloud API جاهز" : "Cloud غير مربوط"}
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        {/* 1-Click Meta OAuth Connection & Removal */}
        <div className="rounded-xl border bg-muted/20 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-bold text-xs">
                <ShieldCheck className="size-4 text-blue-600" aria-hidden="true" />
                <span>
                  ربط حساب WhatsApp Business بنقرة واحدة (تطبيق Meta #{oauthReadiness?.appId ?? "1192130623273217"})
                </span>
              </div>
              {hasLinkedMetaAccount ? (
                <p className="text-[11px] text-muted-foreground">
                  الحساب المربوط:{" "}
                  <span className="font-semibold text-foreground">
                    {wa.connectedAccountName?.trim() || "WhatsApp Cloud API"}
                  </span>
                  {wa.cloudPhoneNumberId ? (
                    <>
                      {" · "}هاتف:{" "}
                      <code className="font-mono" dir="ltr">
                        {wa.cloudPhoneNumberId}
                      </code>
                    </>
                  ) : null}
                  {wa.wabaId ? (
                    <>
                      {" · "}WABA:{" "}
                      <code className="font-mono" dir="ltr">
                        {wa.wabaId}
                      </code>
                    </>
                  ) : null}
                  {wa.connectedVia === "meta_oauth" ? " · متصل عبر Meta OAuth" : " · اتصال يدوي"}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  للشركاء والمدراء المضافين في أدوار التطبيق: اربط حسابك مباشرة دون الحاجة لنسخ التوكن أو كتابة أي كود.
                  {oauthReadiness && !oauthReadiness.oauthReady && oauthReadiness.missingEnvVars?.length ? (
                    <span className="text-amber-700 dark:text-amber-300">
                      {" "}
                      (يتطلب ضبط: {oauthReadiness.missingEnvVars.join(", ")})
                    </span>
                  ) : null}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={hasLinkedMetaAccount ? "outline" : "default"}
                disabled={
                  oauthConnecting || oauthDisconnecting || Boolean(oauthReadiness && !oauthReadiness.oauthReady)
                }
                onClick={() => void handleStartMetaWhatsAppConnect()}
                className="gap-1.5"
              >
                {oauthConnecting ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="size-3.5" aria-hidden="true" />
                )}
                <span>{hasLinkedMetaAccount ? "إعادة ربط عبر Meta" : "ربط حساب WhatsApp عبر Meta"}</span>
              </Button>

              {hasLinkedMetaAccount && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={oauthDisconnecting || oauthConnecting}
                  onClick={() => void handleDisconnectMetaWhatsApp()}
                  className="gap-1.5"
                >
                  {oauthDisconnecting ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Unlink className="size-3.5" aria-hidden="true" />
                  )}
                  <span>إزالة الحساب المربوط</span>
                </Button>
              )}
            </div>
          </div>
        </div>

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
            <Label htmlFor="wa-biz-phone">رقم واتساب خدمة العملاء (wa.me)</Label>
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
            <Label htmlFor="wa-template-name">اسم قالب Meta المعتمد (Utility)</Label>
            <Input
              id="wa-template-name"
              dir="ltr"
              value={wa.approvedTemplateName ?? "order_confirmation"}
              onChange={(e) => setWa((p) => ({ ...p, approvedTemplateName: e.target.value }))}
              placeholder="order_confirmation"
              className="h-8 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="wa-template-lang">لغة القالب</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="wa-template-lang"
                dir="ltr"
                value={wa.approvedTemplateLanguage ?? "ar"}
                onChange={(e) => setWa((p) => ({ ...p, approvedTemplateLanguage: e.target.value }))}
                placeholder="ar"
                className="h-8 w-20 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={templateProvisioning || !wa.wabaId?.trim() || !wa.hasCloudAccessToken}
                onClick={() => void handleProvisionApprovedTemplate()}
                className="h-8 flex-1 gap-1.5 text-[11px]"
              >
                {templateProvisioning ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="size-3 text-blue-600" aria-hidden="true" />
                )}
                <span>تجهيز القالب عند Meta</span>
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/15 px-3 py-2.5">
          <div className="space-y-0.5">
            <span className="font-semibold">الإرسال بقالب Meta المعتمد (`type: "template"`) لأول تواصل</span>
            <p className="text-[11px] text-muted-foreground">
              يمنع رفض الرسائل الآلية خارج نافذة 24 ساعة (خطأ Meta 131047) عند أول رسالة للزبون.
            </p>
          </div>
          <Switch
            checked={Boolean(wa.useApprovedTemplate)}
            onCheckedChange={(c) => setWa((p) => ({ ...p, useApprovedTemplate: Boolean(c) }))}
          />
        </div>

        <div className="rounded-xl border border-dashed p-3">
          <button
            type="button"
            onClick={() => setShowAdvancedManual((p) => !p)}
            className="flex w-full items-center justify-between font-semibold text-muted-foreground text-xs hover:text-foreground"
          >
            <span>إعداد يدوي متقدم لـ Cloud API (للمطورين)</span>
            {showAdvancedManual ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
          </button>

          {showAdvancedManual && (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="wa-waba-id">WhatsApp Business Account ID (WABA)</Label>
                <Input
                  id="wa-waba-id"
                  dir="ltr"
                  value={wa.wabaId ?? ""}
                  onChange={(e) => setWa((p) => ({ ...p, wabaId: e.target.value }))}
                  placeholder="اختياري — يُملأ تلقائياً عبر الربط"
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
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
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
          )}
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="text-[11px] text-muted-foreground">
            المتغيرات المدعومة: <code className="font-mono">{"{customerName}"}</code>،{" "}
            <code className="font-mono">{"{orderId}"}</code>، <code className="font-mono">{"{productName}"}</code>،{" "}
            <code className="font-mono">{"{totalDzd}"}</code>، <code className="font-mono">{"{wilayaName}"}</code>،{" "}
            <code className="font-mono">{"{trackingCode}"}</code>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={handleOpenWaMeTest} className="gap-1.5">
              <ExternalLink className="size-3.5 text-emerald-600" aria-hidden="true" />
              <span>تجربة رابط wa.me الآن</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cloudTesting || !cloudReady}
              onClick={() => void handleTestCloudApi()}
              className="gap-1.5"
            >
              {cloudTesting ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-3.5 text-blue-600" aria-hidden="true" />
              )}
              <span>اختبار Cloud API</span>
            </Button>
          </div>
        </div>

        {(waTestResult || feedback) && (
          <Alert variant={(waTestResult ?? feedback)?.type === "error" ? "destructive" : "default"}>
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <AlertDescription className="font-medium text-xs">{(waTestResult ?? feedback)?.message}</AlertDescription>
          </Alert>
        )}

        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/95 p-2.5 shadow-sm backdrop-blur">
          <span className="min-w-0 truncate text-muted-foreground text-xs">
            تُحفظ الإعدادات ومفاتيح الربط بشكل مشفّر على الخادم.
          </span>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() =>
              void onSave({
                ...wa,
                businessPhoneNumber:
                  normalizeAlgerianPhoneForWhatsApp(wa.businessPhoneNumber) ??
                  (wa.businessPhoneNumber || DEFAULT_WHATSAPP_SETTINGS.businessPhoneNumber),
              })
            }
            className="gap-1.5"
          >
            {saving ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            <span>حفظ إعدادات واتساب</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
