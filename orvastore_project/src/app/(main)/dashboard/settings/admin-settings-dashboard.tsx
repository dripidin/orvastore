"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Info,
  Key,
  Layers,
  Loader2,
  Lock,
  MessageSquare,
  Package,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  Zap,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  saveSettingsAction,
  testTelegramNotificationAction,
  testCourierConnectionAction,
  getAdminSettingsAction,
  type AdminSettingsRecord,
} from "@/app/actions/settings";

export function AdminSettingsDashboard() {
  // ── Global Status State ───────────────────────────────────────────────────
  const [loading, setLoading] = React.useState<boolean>(true);
  const [saving, setSaving] = React.useState<boolean>(false);
  const [globalFeedback, setGlobalFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // ── Meta Pixel & CAPI State ───────────────────────────────────────────────
  const [metaPixelId, setMetaPixelId] = React.useState<string>("");
  const [metaCapiToken, setMetaCapiToken] = React.useState<string>("");
  const [metaHasCapiToken, setMetaHasCapiToken] = React.useState<boolean>(false);
  const [metaCapiTokenMask, setMetaCapiTokenMask] = React.useState<string>("");
  const [metaApiVersion, setMetaApiVersion] = React.useState<string>("v25.0");
  const [metaUsdToDzdRate, setMetaUsdToDzdRate] = React.useState<string>("245");
  const [showMetaToken, setShowMetaToken] = React.useState<boolean>(false);
  const [metaTestEventCode, setMetaTestEventCode] = React.useState<string>("");
  const [metaPixelEnabled, setMetaPixelEnabled] = React.useState<boolean>(true);
  const [metaCapiEnabled, setMetaCapiEnabled] = React.useState<boolean>(true);
  const [metaTesting, setMetaTesting] = React.useState<boolean>(false);
  const [metaTestResult, setMetaTestResult] = React.useState<{
    success: boolean;
    message: string;
    apiVersion?: string;
    httpStatus?: number;
    eventsReceived?: number;
    fbtraceId?: string;
    testEventCode?: string;
  } | null>(null);
  const [metaOutboxEvents, setMetaOutboxEvents] = React.useState<
    Array<{
      id: string;
      eventName: string;
      eventId: string;
      orderId: string | null;
      status: string;
      attemptCount: number;
      maxAttempts: number;
      httpStatus: number | null;
      metaFbtraceId: string | null;
      errorMessage: string | null;
    }>
  >([]);
  const [metaOutboxLoading, setMetaOutboxLoading] = React.useState<boolean>(false);
  const [metaOutboxBusyId, setMetaOutboxBusyId] = React.useState<string | null>(null);
  const [metaOutboxFeedback, setMetaOutboxFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // ── Telegram Bot State ────────────────────────────────────────────────────
  const [telegramBotToken, setTelegramBotToken] = React.useState<string>("");
  const [showTelegramToken, setShowTelegramToken] = React.useState<boolean>(false);
  const [telegramChatId, setTelegramChatId] = React.useState<string>("");
  const [telegramAlertsEnabled, setTelegramAlertsEnabled] = React.useState<boolean>(true);
  const [telegramTesting, setTelegramTesting] = React.useState<boolean>(false);
  const [telegramTestResult, setTelegramTestResult] = React.useState<{
    success: boolean;
    message: string;
    alertPreview?: string;
  } | null>(null);

  // ── Courier Logistics State ───────────────────────────────────────────────
  const [activeCourier, setActiveCourier] = React.useState<"mock" | "yalidine" | "zr_express">("mock");
  const [yalidineApiId, setYalidineApiId] = React.useState<string>("");
  const [yalidineApiToken, setYalidineApiToken] = React.useState<string>("");
  const [showYalidineToken, setShowYalidineToken] = React.useState<boolean>(false);
  const [yalidineDeliveryType, setYalidineDeliveryType] = React.useState<"DOMICILE" | "STOP_DESK">("DOMICILE");

  const [zrApiKey, setZrApiKey] = React.useState<string>("");
  const [zrApiSecret, setZrApiSecret] = React.useState<string>("");
  const [showZrSecret, setShowZrSecret] = React.useState<boolean>(false);

  const [courierTesting, setCourierTesting] = React.useState<boolean>(false);
  const [courierConnectionStatus, setCourierConnectionStatus] = React.useState<{
    providerId: string;
    success: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);

  const fetchMetaOutbox = React.useCallback(async () => {
    setMetaOutboxLoading(true);
    try {
      const res = await fetch("/api/integrations/meta-capi?limit=20", {
        method: "GET",
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.success && Array.isArray(data.events)) {
        setMetaOutboxEvents(data.events);
      }
    } catch {
      // Graceful offline fallback
    } finally {
      setMetaOutboxLoading(false);
    }
  }, []);

  // ── Load Settings on Mount ────────────────────────────────────────────────
  React.useEffect(() => {
    async function loadSettings() {
      try {
        setLoading(true);
        const settings = await getAdminSettingsAction();
        if (settings) {
          // Meta
          setMetaPixelId(settings.metaPixel.pixelId || "");
          setMetaCapiToken("");
          setMetaHasCapiToken(Boolean(settings.metaPixel.hasCapiToken));
          setMetaCapiTokenMask(settings.metaPixel.capiTokenMask || "");
          setMetaApiVersion(settings.metaPixel.apiVersion || "v25.0");
          setMetaUsdToDzdRate(
            String(
              settings.metaPixel.usdToDzdRate && settings.metaPixel.usdToDzdRate > 0
                ? settings.metaPixel.usdToDzdRate
                : 245,
            ),
          );
          setMetaTestEventCode(settings.metaPixel.testEventCode || "");
          setMetaPixelEnabled(settings.metaPixel.enabled !== false);
          setMetaCapiEnabled(settings.metaPixel.capiEnabled !== false);

          // Telegram
          setTelegramBotToken(settings.telegram.botToken || "");
          setTelegramChatId(settings.telegram.chatId || "");
          setTelegramAlertsEnabled(settings.telegram.enabled !== false);

          // Couriers
          const provider = (settings.couriers.activeProvider || "mock") as "mock" | "yalidine" | "zr_express";
          setActiveCourier(["mock", "yalidine", "zr_express"].includes(provider) ? provider : "mock");
          setYalidineApiId(settings.couriers.yalidine.apiId || "");
          setYalidineApiToken(settings.couriers.yalidine.apiToken || "");
          setYalidineDeliveryType(settings.couriers.yalidine.defaultDeliveryType || "DOMICILE");
          setZrApiKey(settings.couriers.zrExpress.apiKey || "");
          setZrApiSecret(settings.couriers.zrExpress.apiSecret || "");
        }
      } catch (err) {
        console.warn("[AdminSettings Load Warning]:", err);
      } finally {
        setLoading(false);
      }
    }

    void loadSettings();
    void fetchMetaOutbox();
  }, [fetchMetaOutbox]);

  // ── Save All Settings Handler ─────────────────────────────────────────────
  const handleSaveChanges = async () => {
    setSaving(true);
    setGlobalFeedback(null);
    try {
      const parsedRate = Number(metaUsdToDzdRate);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
        setGlobalFeedback({ type: "error", message: "سعر صرف الدولار (DZD / USD) يجب أن يكون رقماً موجباً." });
        return;
      }

      const res = await saveSettingsAction({
        metaPixel: {
          pixelId: metaPixelId,
          ...(metaCapiToken.trim() ? { capiToken: metaCapiToken.trim() } : {}),
          testEventCode: metaTestEventCode,
          usdToDzdRate: parsedRate,
          enabled: metaPixelEnabled,
          capiEnabled: metaCapiEnabled,
        },
        telegram: {
          botToken: telegramBotToken,
          chatId: telegramChatId,
          enabled: telegramAlertsEnabled,
        },
        couriers: {
          activeProvider: activeCourier,
          yalidine: {
            apiId: yalidineApiId,
            apiToken: yalidineApiToken,
            defaultDeliveryType: yalidineDeliveryType,
          },
          zrExpress: {
            apiKey: zrApiKey,
            apiSecret: zrApiSecret,
          },
        },
      });

      if (res.success) {
        setMetaCapiToken("");
        setMetaHasCapiToken(Boolean(res.settings.metaPixel.hasCapiToken));
        setMetaCapiTokenMask(res.settings.metaPixel.capiTokenMask || "");
        setMetaApiVersion(res.settings.metaPixel.apiVersion || "v25.0");
        setMetaUsdToDzdRate(String(res.settings.metaPixel.usdToDzdRate || parsedRate));
        setGlobalFeedback({
          type: "success",
          message: "تم حفظ وتحديث كافة الإعدادات والربط السحابي في قاعدة البيانات بنجاح.",
        });
      } else {
        setGlobalFeedback({
          type: "error",
          message: res.message || "حدث خطأ أثناء حفظ الإعدادات.",
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل حفظ الإعدادات";
      setGlobalFeedback({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleTestMeta = async () => {
    setMetaTesting(true);
    setMetaTestResult(null);
    try {
      const res = await fetch("/api/admin-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin",
        body: JSON.stringify({
          action: "test",
          integration: "metaPixel",
          pixelId: metaPixelId.trim() || undefined,
          ...(metaCapiToken.trim() ? { capiToken: metaCapiToken.trim() } : {}),
          testEventCode: metaTestEventCode.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      const test = data?.testResult;
      if (!res.ok || !test) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setMetaTestResult({
        success: Boolean(test.success),
        message: test.message || "تم فحص Meta CAPI.",
        apiVersion: test.apiVersion,
        httpStatus: test.httpStatus,
        eventsReceived: test.eventsReceived,
        fbtraceId: test.fbtraceId,
        testEventCode: test.testEventCode,
      });
    } catch (err: unknown) {
      setMetaTestResult({
        success: false,
        message: err instanceof Error ? err.message : "فشل اختبار Meta CAPI",
      });
    } finally {
      setMetaTesting(false);
    }
  };

  const handleDeleteMetaToken = async () => {
    setSaving(true);
    setGlobalFeedback(null);
    try {
      const res = await fetch("/api/admin-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "delete", integration: "metaPixel", field: "capiToken" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "تعذر مسح رمز CAPI.");
      }
      setMetaCapiToken("");
      setMetaHasCapiToken(false);
      setMetaCapiTokenMask("");
      setGlobalFeedback({ type: "success", message: data.message || "تم مسح رمز Meta CAPI Token بنجاح." });
    } catch (err: unknown) {
      setGlobalFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "تعذر مسح رمز CAPI.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRetryMetaOutbox = async (id: string) => {
    setMetaOutboxBusyId(id);
    setMetaOutboxFeedback(null);
    try {
      const res = await fetch("/api/integrations/meta-capi", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "retry", id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setMetaOutboxFeedback({
        type: "success",
        message: data.alreadySent ? "الحدث مرسل مسبقاً." : "تمت إعادة محاولة الإرسال بنجاح.",
      });
      await fetchMetaOutbox();
    } catch (err: unknown) {
      setMetaOutboxFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "فشلت إعادة المحاولة.",
      });
    } finally {
      setMetaOutboxBusyId(null);
    }
  };

  // ── Test Telegram Alert Handler ───────────────────────────────────────────
  const handleTestTelegram = async () => {
    setTelegramTesting(true);
    setTelegramTestResult(null);
    try {
      const res = await testTelegramNotificationAction(telegramBotToken, telegramChatId);
      setTelegramTestResult(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل إرسال إشعار التجربة";
      setTelegramTestResult({ success: false, message: msg });
    } finally {
      setTelegramTesting(false);
    }
  };

  // ── Test Courier Connection Handler ───────────────────────────────────────
  const handleTestCourier = async (providerId: string) => {
    setCourierTesting(true);
    setCourierConnectionStatus(null);
    try {
      const creds: Record<string, string> = {};
      if (providerId === "yalidine") {
        creds.apiId = yalidineApiId;
        creds.apiToken = yalidineApiToken;
      } else if (providerId === "zr_express") {
        creds.apiKey = zrApiKey;
        creds.apiSecret = zrApiSecret;
      }

      const res = await testCourierConnectionAction(providerId, creds);
      setCourierConnectionStatus({
        providerId,
        success: res.success,
        message: res.message,
        latencyMs: res.latencyMs,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "فشل فحص اتصال الناقل";
      setCourierConnectionStatus({
        providerId,
        success: false,
        message: msg,
      });
    } finally {
      setCourierTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12 border rounded-xl bg-card">
        <div className="flex flex-col items-center gap-2">
          <Loader2 className="size-6 animate-spin text-primary" />
          <p className="text-xs text-muted-foreground">جاري تحميل إعدادات وتكاملات المتجر...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Save Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border bg-card shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold">بوابة التكاملات وإعدادات النظام المتقدمة</h2>
            <Badge
              variant="outline"
              className="text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300"
            >
              <ShieldCheck className="size-3 mr-1 inline" /> نشط ومحمي
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            إدارة بيكسل فيسبوك، إشعارات تليجرام الفورية للطلبيات، وشبكة شركات التوصيل السريع (Yalidine و ZR Express).
          </p>
        </div>

        <Button
          onClick={handleSaveChanges}
          disabled={saving}
          className="gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-5 shadow-xs"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          <span>حفظ التعديلات</span>
        </Button>
      </div>

      {/* Global Feedback Banner */}
      <div role="status" aria-live="polite">
        {globalFeedback && (
          <Alert
            variant={globalFeedback.type === "error" ? "destructive" : "default"}
            className={
              globalFeedback.type === "success"
                ? "border-emerald-500 bg-emerald-50/50 text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-300"
                : ""
            }
          >
            {globalFeedback.type === "error" ? (
              <AlertCircle className="size-4" />
            ) : (
              <CheckCircle2 className="size-4 text-emerald-600" />
            )}
            <AlertTitle className="font-bold text-xs">
              {globalFeedback.type === "error" ? "خطأ في العملية" : "تم بنجاح"}
            </AlertTitle>
            <AlertDescription className="text-xs mt-1">{globalFeedback.message}</AlertDescription>
          </Alert>
        )}
      </div>

      {/* Main Tabs Container */}
      <Tabs defaultValue="meta" className="w-full">
        <TabsList className="grid grid-cols-3 w-full max-w-xl h-11 p-1 bg-muted/60">
          <TabsTrigger value="meta" className="text-xs font-semibold gap-1.5 data-[state=active]:shadow-xs">
            <Tag className="size-3.5 text-blue-600" />
            <span>Meta Pixel & CAPI</span>
          </TabsTrigger>
          <TabsTrigger value="telegram" className="text-xs font-semibold gap-1.5 data-[state=active]:shadow-xs">
            <MessageSquare className="size-3.5 text-sky-500" />
            <span>Telegram Bot Alerts</span>
          </TabsTrigger>
          <TabsTrigger value="couriers" className="text-xs font-semibold gap-1.5 data-[state=active]:shadow-xs">
            <Truck className="size-3.5 text-amber-500" />
            <span>شركات الشحن والتوصيل</span>
          </TabsTrigger>
        </TabsList>

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 1: Meta Pixel & Conversions API (CAPI)
        ══════════════════════════════════════════════════════════════════════ */}
        <TabsContent value="meta" className="space-y-4 pt-3">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      <Tag className="size-4 text-blue-600" />
                      إعدادات تتبع الحملات — Meta Pixel & Conversions API
                    </CardTitle>
                    <Badge variant="secondary" className="text-[11px] font-mono">
                      {metaApiVersion} Graph API
                    </Badge>
                  </div>
                  <CardDescription className="text-xs">
                    تتبع دقيق لمبيعات COD: <strong>Lead</strong> عند الطلب + <strong>Purchase</strong> تلقائياً عند تأكيد
                    الطلب (<code>CONFIRMED</code>) بقيمة <code>subtotal</code> محوّلة إلى <code>USD</code>.
                  </CardDescription>
                </div>

                <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-lg text-emerald-800 dark:text-emerald-300 text-xs font-medium">
                  <ShieldCheck className="size-4 text-emerald-700 dark:text-emerald-400" />
                  <span>تشفير SHA-256 للمطابقة الصارمة نشط</span>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Feature Toggles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex items-center justify-between p-3.5 rounded-xl border bg-muted/20">
                  <div className="space-y-0.5">
                    <Label htmlFor="meta-pixel-toggle" className="text-xs font-bold cursor-pointer">
                      حقن كود المتصفح (Browser Pixel Injection)
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      تفعيل إطلاق أحداث PageView و ViewContent و InitiateCheckout و Lead من المتصفح.
                    </p>
                  </div>
                  <Switch id="meta-pixel-toggle" checked={metaPixelEnabled} onCheckedChange={setMetaPixelEnabled} />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl border bg-muted/20">
                  <div className="space-y-0.5">
                    <Label htmlFor="meta-capi-toggle" className="text-xs font-bold cursor-pointer">
                      خادم التحويلات (Server CAPI Events)
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Lead عند الطلب + Purchase تلقائياً عند تأكيد الطلب (CONFIRMED) بقيمة subtotal محوّلة إلى USD.
                    </p>
                  </div>
                  <Switch id="meta-capi-toggle" checked={metaCapiEnabled} onCheckedChange={setMetaCapiEnabled} />
                </div>
              </div>

              {/* Pixel ID Input */}
              <div className="space-y-1.5">
                <Label htmlFor="pixel-id-input" className="text-xs font-semibold flex items-center gap-1.5">
                  <span>معرف بيكسل فيسبوك (Meta Pixel ID)</span>
                  <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="pixel-id-input"
                    type="text"
                    dir="ltr"
                    placeholder="مثال: 2340414976777036"
                    value={metaPixelId}
                    onChange={(e) => setMetaPixelId(e.target.value)}
                    aria-describedby="pixel-id-help"
                    className="font-mono text-xs pr-9 focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <Tag
                    className="size-3.5 text-muted-foreground absolute right-3 top-3 pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
                <p id="pixel-id-help" className="text-[11px] text-muted-foreground">
                  المعرف الرقمي من لوحة Meta Events Manager، يتكون عادة من 12 إلى 20 رقماً.
                </p>
              </div>

              {/* CAPI Access Token Input with Show/Hide */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="capi-token-input" className="text-xs font-semibold flex items-center gap-1.5">
                    <span>رمز وصول الخادم (CAPI Access Token)</span>
                    <span className="text-destructive">*</span>
                  </Label>
                  {metaHasCapiToken ? (
                    <Badge
                      variant="outline"
                      className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 border-emerald-400 bg-emerald-50 dark:bg-emerald-950/30"
                    >
                      🔒 محفوظ ومشفّر ({metaCapiTokenMask || "••••••••"})
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Lock className="size-3 text-emerald-700" aria-hidden="true" />
                      <span>يُشفّر ويُخزّن سرياً على الخادم فقط</span>
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Input
                    id="capi-token-input"
                    type={showMetaToken ? "text" : "password"}
                    autoComplete="off"
                    dir="ltr"
                    placeholder={
                      metaHasCapiToken
                        ? `${metaCapiTokenMask || "••••••••"} (محفوظ ومشفّر — اتركه فارغاً للإبقاء عليه)`
                        : "مثال: EAAB..."
                    }
                    value={metaCapiToken}
                    onChange={(e) => setMetaCapiToken(e.target.value)}
                    aria-describedby="capi-token-help"
                    className="font-mono text-xs pr-11 focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMetaToken(!showMetaToken)}
                    aria-label={showMetaToken ? "إخفاء رمز CAPI" : "إظهار رمز CAPI"}
                    aria-pressed={showMetaToken}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 size-7 inline-flex items-center justify-center text-muted-foreground hover:text-foreground rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    title={showMetaToken ? "إخفاء الرمز" : "إظهار الرمز"}
                  >
                    {showMetaToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p id="capi-token-help" className="text-[11px] text-muted-foreground">
                  رمز الوصول المستخرج من Conversions API؛ يُشفّر بـ AES-256-GCM ولا يُعاد إرساله للمتصفح إطلاقاً.
                </p>
              </div>

              {/* Test Event Code & USD/DZD Exchange Rate */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="test-event-code" className="text-xs font-semibold">
                    رمز اختبار الأحداث (Test Event Code — اختياري):
                  </Label>
                  <Input
                    id="test-event-code"
                    type="text"
                    dir="ltr"
                    placeholder="مثال: TEST12345"
                    value={metaTestEventCode}
                    onChange={(e) => setMetaTestEventCode(e.target.value)}
                    aria-describedby="test-event-code-help"
                    className="font-mono text-xs focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <p id="test-event-code-help" className="text-[11px] text-muted-foreground">
                    يُستخدم لفحص وصول الأحداث في تبويب Test Events بلوحة Meta دون تسجيلها كمبيعات حقيقية.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="meta-usd-rate" className="text-xs font-semibold">
                    سعر صرف الدولار (DZD / USD):
                  </Label>
                  <Input
                    id="meta-usd-rate"
                    type="number"
                    min="1"
                    step="0.5"
                    dir="ltr"
                    placeholder="245"
                    value={metaUsdToDzdRate}
                    onChange={(e) => setMetaUsdToDzdRate(e.target.value)}
                    aria-describedby="meta-usd-rate-help"
                    className="font-mono text-xs focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <p id="meta-usd-rate-help" className="text-[11px] text-muted-foreground">
                    يُستخدم لتحويل subtotal من الدينار الجزائري (DZD) إلى الدولار (USD) (الافتراضي 245).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleTestMeta}
                  disabled={metaTesting || !metaPixelId.trim()}
                  aria-label="إرسال حدث اختبار (Test Event) إلى Meta"
                  className="text-xs gap-1.5"
                >
                  {metaTesting ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
                  <span>إرسال حدث اختبار (Test Event)</span>
                </Button>
                {metaHasCapiToken && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleDeleteMetaToken}
                    disabled={saving}
                    aria-label="مسح CAPI Token المشفر من الخادم"
                    className="text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1.5"
                  >
                    <Trash2 className="size-3.5" />
                    <span>مسح CAPI Token</span>
                  </Button>
                )}
              </div>

              <div role="status" aria-live="polite">
                {metaTestResult && (
                  <Alert variant={metaTestResult.success ? "default" : "destructive"}>
                    {metaTestResult.success ? (
                      <CheckCircle2 className="size-4 text-emerald-700" />
                    ) : (
                      <AlertCircle className="size-4" />
                    )}
                    <AlertTitle className="text-xs font-bold">
                      {metaTestResult.success ? "نجاح اتصال Meta Graph API" : "فشل اختبار Meta CAPI"}
                    </AlertTitle>
                    <AlertDescription className="text-xs mt-1 space-y-1">
                      <div>{metaTestResult.message}</div>
                      <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                        {metaTestResult.apiVersion && <Badge variant="outline">API: {metaTestResult.apiVersion}</Badge>}
                        {metaTestResult.httpStatus !== undefined && (
                          <Badge variant="outline">HTTP: {metaTestResult.httpStatus}</Badge>
                        )}
                        {metaTestResult.eventsReceived !== undefined && (
                          <Badge variant="outline">events_received: {metaTestResult.eventsReceived}</Badge>
                        )}
                        {metaTestResult.fbtraceId && (
                          <Badge variant="outline">fbtrace_id: {metaTestResult.fbtraceId}</Badge>
                        )}
                      </div>
                    </AlertDescription>
                  </Alert>
                )}
              </div>

              {/* SHA-256 Deduplication Status Card */}
              <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold flex items-center gap-1.5">
                    <ShieldCheck className="size-4 text-emerald-700" />
                    <span>حالة إلغاء الازدواجية والحماية البرمجية (Deduplication Ledger)</span>
                  </h3>
                  <Badge
                    variant="outline"
                    className="text-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 text-[11px]"
                  >
                    100% متوافق
                  </Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="p-2.5 rounded-lg border bg-background space-y-1">
                    <span className="text-muted-foreground block">مفتاح الدمج (Shared Event ID):</span>
                    <span className="font-mono font-semibold text-foreground">
                      lead:&lt;order&gt; / purchase:&lt;order&gt;
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg border bg-background space-y-1">
                    <span className="text-muted-foreground block">تشفير هاتف العميل (PII):</span>
                    <span className="font-mono font-semibold text-foreground">E.164 (213...) + SHA-256</span>
                  </div>
                  <div className="p-2.5 rounded-lg border bg-background space-y-1">
                    <span className="text-muted-foreground block">العملة المعتمدة للتحويل:</span>
                    <span className="font-mono font-semibold text-foreground">USD (محوّلة من subtotal DZD)</span>
                  </div>
                </div>
              </div>

              {/* Compact Outbox Table */}
              <div className="rounded-xl border bg-muted/20 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold">سجل أحداث Meta CAPI (Outbox)</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={fetchMetaOutbox}
                    disabled={metaOutboxLoading}
                    aria-label="تحديث سجل أحداث Meta CAPI"
                    className="h-8 text-xs gap-1.5"
                  >
                    <RefreshCw className={`size-3.5 ${metaOutboxLoading ? "animate-spin" : ""}`} />
                    <span>تحديث</span>
                  </Button>
                </div>
                <div role="status" aria-live="polite">
                  {metaOutboxFeedback && (
                    <Alert variant={metaOutboxFeedback.type === "error" ? "destructive" : "default"} className="py-2">
                      <AlertDescription className="text-xs">{metaOutboxFeedback.message}</AlertDescription>
                    </Alert>
                  )}
                </div>
                {metaOutboxEvents.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground text-center py-2">لا توجد أحداث مسجلة بعد.</p>
                ) : (
                  <div className="rounded-lg border bg-background overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-right text-[11px] h-8">الطلب</TableHead>
                          <TableHead className="text-right text-[11px] h-8">الحدث</TableHead>
                          <TableHead className="text-right text-[11px] h-8">الحالة</TableHead>
                          <TableHead className="text-right text-[11px] h-8">HTTP / Trace</TableHead>
                          <TableHead className="text-right text-[11px] h-8">إجراء</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metaOutboxEvents.map((ev) => (
                          <TableRow key={ev.id} className="text-[11px]">
                            <TableCell className="font-mono py-2">{ev.orderId || "—"}</TableCell>
                            <TableCell className="font-semibold py-2">{ev.eventName}</TableCell>
                            <TableCell className="py-2">
                              <Badge
                                variant={ev.status === "PERMANENT_FAILED" ? "destructive" : "outline"}
                                className="text-[11px]"
                              >
                                {ev.status} ({ev.attemptCount}/{ev.maxAttempts})
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono py-2">
                              {ev.httpStatus ?? "—"} {ev.metaFbtraceId ? `· ${ev.metaFbtraceId}` : ""}
                            </TableCell>
                            <TableCell className="py-2">
                              {ev.status !== "SENT" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={metaOutboxBusyId === ev.id}
                                  onClick={() => handleRetryMetaOutbox(ev.id)}
                                  aria-label={`إعادة إرسال حدث ${ev.eventName} للطلب ${ev.orderId || ev.eventId}`}
                                  className="h-7 px-2.5 text-[11px] gap-1"
                                >
                                  <RotateCcw className="size-3" />
                                  <span>إعادة</span>
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </CardContent>

            <CardFooter className="border-t pt-4 flex justify-between items-center">
              <span className="text-[11px] text-muted-foreground">
                يتم تطبيق التغييرات فورياً على نماذج الشراء وصفحات الهبوط.
              </span>
              <Button size="sm" onClick={handleSaveChanges} disabled={saving} className="text-xs gap-1.5">
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                <span>حفظ إعدادات Meta</span>
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 2: Telegram Bot Instant Alerts
        ══════════════════════════════════════════════════════════════════════ */}
        <TabsContent value="telegram" className="space-y-4 pt-3">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <MessageSquare className="size-4 text-sky-500" />
                    إشعارات تليجرام الفورية للطلبيات (Instant Order Alerts)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    استلم إشعاراً فورياً على هاتفك أو قناة فريق التوصيل لحظة تأكيد أي زبون لطلبية جديدة.
                  </CardDescription>
                </div>

                <div className="flex items-center gap-2">
                  <Switch
                    id="tg-global-toggle"
                    checked={telegramAlertsEnabled}
                    onCheckedChange={setTelegramAlertsEnabled}
                  />
                  <Label htmlFor="tg-global-toggle" className="text-xs font-semibold cursor-pointer">
                    {telegramAlertsEnabled ? "الإشعارات مفعلة" : "الإشعارات معطلة"}
                  </Label>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* BotFather Token */}
                <div className="space-y-1.5">
                  <Label htmlFor="tg-token-input" className="text-xs font-semibold flex items-center gap-1.5">
                    <span>رمز بوت تليجرام (BotFather Token)</span>
                    <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Input
                      id="tg-token-input"
                      type={showTelegramToken ? "text" : "password"}
                      dir="ltr"
                      placeholder="مثال: 123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                      value={telegramBotToken}
                      onChange={(e) => setTelegramBotToken(e.target.value)}
                      className="font-mono text-xs pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowTelegramToken(!showTelegramToken)}
                      className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                    >
                      {showTelegramToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">الرمز الصادر من @BotFather عند إنشاء البوت.</p>
                </div>

                {/* Chat / Channel ID */}
                <div className="space-y-1.5">
                  <Label htmlFor="tg-chat-input" className="text-xs font-semibold flex items-center gap-1.5">
                    <span>معرف المحادثة أو القناة (Chat / Channel ID)</span>
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="tg-chat-input"
                    type="text"
                    dir="ltr"
                    placeholder="مثال: -1001234567890 أو 987654321"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    className="font-mono text-xs"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    المعرف الرقمي للمحادثة أو القناة (يمكن الحصول عليه عبر @userinfobot).
                  </p>
                </div>
              </div>

              {/* Action: Send Test Alert */}
              <div className="flex items-center gap-3 pt-1">
                <Button
                  onClick={handleTestTelegram}
                  disabled={telegramTesting || !telegramBotToken.trim() || !telegramChatId.trim()}
                  variant="outline"
                  size="sm"
                  className="gap-2 text-xs border-sky-300 text-sky-700 hover:bg-sky-50 dark:hover:bg-sky-950/40"
                >
                  {telegramTesting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                  <span>إرسال إشعار تجريبي (Send Test Alert)</span>
                </Button>
                <span className="text-[11px] text-muted-foreground">
                  يفحص الاتصال الفعلي مع سيرفرات Telegram Bot API دون التأثير على سجل الطلبيات.
                </span>
              </div>

              {/* Test Result Message Banner */}
              {telegramTestResult && (
                <Alert
                  variant={telegramTestResult.success ? "default" : "destructive"}
                  className={
                    telegramTestResult.success
                      ? "border-sky-300 bg-sky-50/50 text-sky-900 dark:bg-sky-950/30 dark:text-sky-300"
                      : ""
                  }
                >
                  {telegramTestResult.success ? (
                    <CheckCircle2 className="size-4 text-sky-600" />
                  ) : (
                    <AlertCircle className="size-4" />
                  )}
                  <AlertTitle className="text-xs font-bold">
                    {telegramTestResult.success ? "نجاح إرسال إشعار التجربة" : "فشل الاتصال بالبوت"}
                  </AlertTitle>
                  <AlertDescription className="text-xs mt-1">{telegramTestResult.message}</AlertDescription>
                </Alert>
              )}

              {/* Live Alert Preview Template Card */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold flex items-center gap-1.5">
                    <Sparkles className="size-3.5 text-amber-500" />
                    <span>معاينة حية لرسالة الإشعار التلقائية (Live Telegram Alert Preview)</span>
                  </Label>
                  <Badge variant="outline" className="text-[10px] text-emerald-500 border-emerald-500/30">
                    بيانات الطلب كاملة وواضحة (Full Unmasked Data)
                  </Badge>
                </div>

                <div className="rounded-xl border bg-slate-900 text-slate-100 p-4 font-sans text-xs leading-relaxed max-w-lg shadow-inner space-y-1.5">
                  <div className="font-bold text-amber-400 flex items-center gap-1.5">
                    <span>👑</span>
                    <span>طلب جديد: عرض 5 في 1 الفاخر (PACK 5EN1 — 13,390 د.ج)</span>
                  </div>
                  <div className="text-slate-600 font-mono text-[10px]">━━━━━━━━━━━━━━━━━━</div>
                  <div>
                    <span className="text-slate-400">🆔 رقم الطلب: </span>
                    <code className="bg-slate-800 px-1 py-0.5 rounded text-amber-300">PACK2-67904</code>
                  </div>
                  <div>
                    <span className="text-slate-400">👤 الاسم الكامل: </span>
                    <span className="font-medium text-slate-200">شواف نبيل</span>
                  </div>
                  <div>
                    <span className="text-slate-400">📱 رقم الهاتف: </span>
                    <code className="bg-slate-800 px-1 py-0.5 rounded text-emerald-400">0784504058</code>
                  </div>
                  <div>
                    <span className="text-slate-400">📍 الولاية والبلدية: </span>
                    <span>23 - عنابة — البوني</span>
                  </div>
                  <div>
                    <span className="text-slate-400">🚚 نوع التوصيل: </span>
                    <span>توصيل للمكتب (Stop Desk)</span>
                  </div>
                  <div>
                    <span className="text-slate-400">⚡️ مدة التوصيل: </span>
                    <span className="text-amber-300">24 - 48 H</span>
                  </div>
                  <div>
                    <span className="text-slate-400">📦 العرض والكمية: </span>
                    <span>1 قطعة — عرض 5 في 1 الفاخر (PACK 5EN1)</span>
                  </div>
                  <div className="text-[11px] text-slate-400 pl-4">
                    (ماكينة CROWN 20V ببطاريتين + طقم مفكات 6 قطع + علبة مفاتيح 46 قطعة + مفك مرن + قفازات)
                  </div>
                  <div>
                    <span className="text-slate-400">💵 سعر العرض: </span>
                    <span>13390 د.ج</span>
                  </div>
                  <div>
                    <span className="text-slate-400">🚚 مصاريف التوصيل: </span>
                    <span>450 د.ج</span>
                  </div>
                  <div className="text-slate-600 font-mono text-[10px]">━━━━━━━━━━━━━━━━━━</div>
                  <div>
                    <span className="text-slate-400">💰 المجموع الكلي (COD): </span>
                    <strong className="text-emerald-400 font-bold text-sm">13840 د.ج</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">📅 التاريخ: </span>
                    <span className="text-slate-300">7/11/2026، 12:00:55 ص</span>
                  </div>
                  <div className="text-slate-600 font-mono text-[10px]">━━━━━━━━━━━━━━━━━━</div>
                  <div className="text-[10px] text-slate-400 italic">
                    📌 الطلبية محفوظة في قاعدة البيانات (لم تُرسل لشركة التوصيل بعد).
                  </div>
                  <div>
                    <span className="text-sky-400 underline cursor-pointer">👉 [لوحة التحكم (Admin Dashboard)]</span>
                  </div>
                  <div className="text-[11px] text-sky-400/90 break-all select-all">
                    https://www.orva-store.com/dashboard/orders?orderId=PACK2-67904
                  </div>
                </div>
              </div>
            </CardContent>

            <CardFooter className="border-t pt-4 flex justify-between items-center">
              <span className="text-[11px] text-muted-foreground">
                يتم حفظ الرموز بأمان مشفر داخل إعدادات المتجر السحابية.
              </span>
              <Button size="sm" onClick={handleSaveChanges} disabled={saving} className="text-xs gap-1.5">
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                <span>حفظ إعدادات تليجرام</span>
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 3: Courier Delivery Logistics (Yalidine & ZR Express)
        ══════════════════════════════════════════════════════════════════════ */}
        <TabsContent value="couriers" className="space-y-4 pt-3">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Truck className="size-4 text-amber-500" />
                    لوجستيات شركات التوصيل المعتمدة (Yalidine & ZR Express)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    توليد بوالص الشحن التلقائية، تتبع الطرود، وتبديل المزود النشط بنقرة زر واحدة.
                  </CardDescription>
                </div>

                <div className="flex items-center gap-1.5 bg-muted px-2.5 py-1 rounded-md text-xs font-semibold">
                  <span className="text-muted-foreground">الناقل النشط حالياً:</span>
                  <Badge variant="default" className="text-[10px]">
                    {activeCourier === "yalidine"
                      ? "Yalidine Express"
                      : activeCourier === "zr_express"
                        ? "ZR Express"
                        : "Mock Offline"}
                  </Badge>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-6">
              {/* Active Courier Selection Cards */}
              <div className="space-y-2">
                <Label className="text-xs font-bold">اختر شركة التوصيل الافتراضية للطلبيات:</Label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Yalidine Option */}
                  <div
                    onClick={() => setActiveCourier("yalidine")}
                    className={`cursor-pointer rounded-xl border p-4 space-y-2 transition-all ${
                      activeCourier === "yalidine"
                        ? "border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 shadow-xs"
                        : "hover:border-border hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">ياليدين إكسبريس (Yalidine)</span>
                      <Badge variant={activeCourier === "yalidine" ? "default" : "outline"} className="text-[10px]">
                        {activeCourier === "yalidine" ? "الناقل الفعّال" : "تحديد كافتراضي"}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      أكبر شبكة توصيل في الجزائر، دعم كامل لمراكز الاستلام (Stop Desk) وباب المنزل (Domicile).
                    </p>
                    <div className="text-[10px] font-mono text-blue-600 dark:text-blue-400">
                      بادئة التتبع: yal-[wilaya]-...
                    </div>
                  </div>

                  {/* ZR Express Option */}
                  <div
                    onClick={() => setActiveCourier("zr_express")}
                    className={`cursor-pointer rounded-xl border p-4 space-y-2 transition-all ${
                      activeCourier === "zr_express"
                        ? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 shadow-xs"
                        : "hover:border-border hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">زد آر إكسبريس (ZR Express)</span>
                      <Badge variant={activeCourier === "zr_express" ? "default" : "outline"} className="text-[10px]">
                        {activeCourier === "zr_express" ? "الناقل الفعّال" : "تحديد كافتراضي"}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      منظومة بروكوليس للشحن السريع عبر الولايات مع تسوية مالية فورية للمدفوعات النقدية.
                    </p>
                    <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                      بادئة التتبع: ZR...DZ
                    </div>
                  </div>

                  {/* Mock Provider Option */}
                  <div
                    onClick={() => setActiveCourier("mock")}
                    className={`cursor-pointer rounded-xl border p-4 space-y-2 transition-all ${
                      activeCourier === "mock"
                        ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-xs"
                        : "hover:border-border hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">المحاكي الآمن (Mock Offline)</span>
                      <Badge variant={activeCourier === "mock" ? "default" : "outline"} className="text-[10px]">
                        {activeCourier === "mock" ? "الناقل الفعّال" : "تحديد كافتراضي"}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      وضع المحاكاة للتطوير والتجارب بدون استهلاك رصيد شحنات حقيقي أو إنشاء بوالص فعلية.
                    </p>
                    <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                      بادئة التتبع: MCK-[wilaya]-...
                    </div>
                  </div>
                </div>
              </div>

              {/* Connection Status Badge Banner if checked */}
              {courierConnectionStatus && (
                <Alert
                  variant={courierConnectionStatus.success ? "default" : "destructive"}
                  className={
                    courierConnectionStatus.success
                      ? "border-emerald-400 bg-emerald-50/50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
                      : ""
                  }
                >
                  {courierConnectionStatus.success ? (
                    <CheckCircle2 className="size-4 text-emerald-600" />
                  ) : (
                    <AlertCircle className="size-4" />
                  )}
                  <AlertTitle className="text-xs font-bold flex items-center justify-between">
                    <span>نتيجة فحص الاتصال بالناقل ({courierConnectionStatus.providerId.toUpperCase()})</span>
                    {courierConnectionStatus.latencyMs && (
                      <span className="text-[10px] font-mono font-normal">
                        زمن الاستجابة: {courierConnectionStatus.latencyMs}ms
                      </span>
                    )}
                  </AlertTitle>
                  <AlertDescription className="text-xs mt-1">{courierConnectionStatus.message}</AlertDescription>
                </Alert>
              )}

              {/* Provider 1: Yalidine Express Credentials */}
              <div className="rounded-xl border p-4 space-y-4 bg-muted/10">
                <div className="flex items-center justify-between border-b pb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs">بيانات اعتماد ياليدين (Yalidine Express Credentials)</span>
                    <Badge variant="outline" className="text-[10px]">
                      api.yalidine.app
                    </Badge>
                  </div>

                  <Button
                    onClick={() => handleTestCourier("yalidine")}
                    disabled={courierTesting}
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 gap-1.5"
                  >
                    {courierTesting ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Zap className="size-3 text-blue-600" />
                    )}
                    <span>فحص اتصال Yalidine</span>
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="yalidine-id" className="text-xs font-semibold">
                      معرف الحساب (Yalidine API ID):
                    </Label>
                    <Input
                      id="yalidine-id"
                      type="text"
                      dir="ltr"
                      placeholder="مثال: yal-acc-102938"
                      value={yalidineApiId}
                      onChange={(e) => setYalidineApiId(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="yalidine-token" className="text-xs font-semibold">
                        رمز المصادقة (Yalidine API Token):
                      </Label>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Lock className="size-2.5 text-emerald-600" />
                        <span>محمي</span>
                      </span>
                    </div>
                    <div className="relative">
                      <Input
                        id="yalidine-token"
                        type={showYalidineToken ? "text" : "password"}
                        dir="ltr"
                        placeholder="أدخل رمز Yalidine السري"
                        value={yalidineApiToken}
                        onChange={(e) => setYalidineApiToken(e.target.value)}
                        className="font-mono text-xs pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowYalidineToken(!showYalidineToken)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                      >
                        {showYalidineToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs pt-1">
                  <span className="font-semibold text-muted-foreground">التفضيل الافتراضي للاستلام:</span>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="yal-delivery-type"
                      checked={yalidineDeliveryType === "DOMICILE"}
                      onChange={() => setYalidineDeliveryType("DOMICILE")}
                    />
                    <span>توصيل للمنزل (Domicile)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="yal-delivery-type"
                      checked={yalidineDeliveryType === "STOP_DESK"}
                      onChange={() => setYalidineDeliveryType("STOP_DESK")}
                    />
                    <span>مكتب الاستلام (Stop-Desk)</span>
                  </label>
                </div>
              </div>

              {/* Provider 2: ZR Express Credentials */}
              <div className="rounded-xl border p-4 space-y-4 bg-muted/10">
                <div className="flex items-center justify-between border-b pb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs">بيانات اعتماد زد آر إكسبريس (ZR Express / Procolis)</span>
                    <Badge variant="outline" className="text-[10px]">
                      procolis.com/api
                    </Badge>
                  </div>

                  <Button
                    onClick={() => handleTestCourier("zr_express")}
                    disabled={courierTesting}
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 gap-1.5"
                  >
                    {courierTesting ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Zap className="size-3 text-amber-500" />
                    )}
                    <span>فحص اتصال ZR Express</span>
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="zr-key" className="text-xs font-semibold">
                      مفتاح الواجهة (ZR Express API Key):
                    </Label>
                    <Input
                      id="zr-key"
                      type="text"
                      dir="ltr"
                      placeholder="مثال: zr-key-prod-..."
                      value={zrApiKey}
                      onChange={(e) => setZrApiKey(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="zr-secret" className="text-xs font-semibold">
                        الرمز السري (ZR Express API Secret / Token):
                      </Label>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Lock className="size-2.5 text-emerald-600" />
                        <span>محمي</span>
                      </span>
                    </div>
                    <div className="relative">
                      <Input
                        id="zr-secret"
                        type={showZrSecret ? "text" : "password"}
                        dir="ltr"
                        placeholder="أدخل رمز ZR Express السري"
                        value={zrApiSecret}
                        onChange={(e) => setZrApiSecret(e.target.value)}
                        className="font-mono text-xs pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowZrSecret(!showZrSecret)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                      >
                        {showZrSecret ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Provider 3: Mock Provider Test */}
              <div className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 bg-muted/10">
                <div className="space-y-0.5">
                  <span className="font-bold text-xs">المزود التجريبي المحلي (Mock Courier Provider)</span>
                  <p className="text-[11px] text-muted-foreground">
                    فحص استجابة محاكي التوصيل للتحقق من سلامة دورة حياة الطلبيات قبل التبديل للشركات الحقيقية.
                  </p>
                </div>

                <Button
                  onClick={() => handleTestCourier("mock")}
                  disabled={courierTesting}
                  variant="outline"
                  size="sm"
                  className="text-xs h-8 gap-1.5"
                >
                  <RefreshCw className="size-3 text-emerald-600" />
                  <span>فحص اتصال المحاكي</span>
                </Button>
              </div>
            </CardContent>

            <CardFooter className="border-t pt-4 flex justify-between items-center">
              <span className="text-[11px] text-muted-foreground">
                يتم حفظ إعدادات الناقل في جدول courier_configurations وجدول site_settings في قاعدة البيانات.
              </span>
              <Button size="sm" onClick={handleSaveChanges} disabled={saving} className="text-xs gap-1.5">
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                <span>حفظ إعدادات الشحن</span>
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
