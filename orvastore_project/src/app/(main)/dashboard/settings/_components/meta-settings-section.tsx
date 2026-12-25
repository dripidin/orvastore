"use client";

import * as React from "react";

import { ChevronDown, Eye, EyeOff, Link2, Loader2, RefreshCw, Save, Unlink } from "lucide-react";

import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Frame, FramePanel } from "@/components/reui/frame";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  buildMetaOutboxLogBuckets,
  DEFAULT_META_OUTBOX_ROWS_PER_TABLE,
  type MetaOutboxEventFilter,
} from "@/lib/integrations/meta/outbox-log-view";
import { orvaFetch } from "@/lib/orva-api";

export interface MetaPageOption {
  path: string;
  label: string;
}

export interface MetaActionFeedback {
  type: "success" | "error" | "info";
  message: string;
}

export interface MetaOutboxRow {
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
  createdAt: string;
}

export interface MetaTestDiagnostic {
  apiVersion?: string;
  httpStatus?: number;
  eventsReceived?: number;
  fbtraceId?: string;
  testEventCode?: string;
  usdToDzdRate?: number;
  sampleOrderDzd?: number;
  sampleOrderUsd?: number;
}

export interface MetaInspectorDiagnostics {
  configSummary?: {
    pixelId?: string;
    hasCapiToken?: boolean;
    tokenSource?: string;
    tokenDecryptionHealth?: string;
    tokenDecryptionError?: string | null;
    encryptionKeyConfigured?: boolean;
    encryptionKeyStatus?: string;
    testEventCode?: string;
    capiEnabled?: boolean;
    orderDeliveredEnabled?: boolean;
  };
  outboxHealth?: {
    available?: boolean;
    totalSampled?: number;
    byStatus?: Record<string, number>;
    dueRetryCount?: number;
    expiredLeaseCount?: number;
    lastSentAt?: string | null;
  };
  cronHealth?: {
    cronSecretConfigured?: boolean;
    endpoint?: string;
  };
}

interface MetaAdsCampaignRow {
  campaignId: string;
  campaignName: string;
  status: string;
  source: string;
  spendDzd: number;
  spendUsd: number | null;
  totalOrders: number;
}

export interface MetaSettingsSectionProps {
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  capiEnabled: boolean;
  onCapiEnabledChange: (value: boolean) => void;
  orderDeliveredEnabled: boolean;
  onOrderDeliveredEnabledChange: (value: boolean) => void;
  pixelId: string;
  onPixelIdChange: (value: string) => void;
  capiToken: string;
  onCapiTokenChange: (value: string) => void;
  showToken: boolean;
  onToggleShowToken: () => void;
  hasSavedToken: boolean;
  tokenMask?: string;
  isPixelConfigured: boolean;
  testEventCode: string;
  onTestEventCodeChange: (value: string) => void;
  usdToDzdRate: string;
  onUsdToDzdRateChange: (value: string) => void;
  scope: "all" | "selected";
  onScopeChange: (value: "all" | "selected") => void;
  pages: string[];
  onPagesChange: React.Dispatch<React.SetStateAction<string[]>>;
  pageOptions: MetaPageOption[];
  saving: boolean;
  testing: boolean;
  feedback: MetaActionFeedback | null;
  testDiagnostic: MetaTestDiagnostic | null;
  outboxEvents: MetaOutboxRow[];
  inspectorDiag: MetaInspectorDiagnostics | null;
  outboxLoading: boolean;
  outboxBusyId: string | null;
  outboxFeedback: MetaActionFeedback | null;
  onSave: () => void;
  onTest: () => void;
  onClearPixelId: () => void;
  onClearToken: () => void;
  onRefreshOutbox: () => void;
  onFlushOutbox: () => void;
  onRetryOutboxEvent: (id: string) => void;
  metaAppId: string;
  onMetaAppIdChange: (value: string) => void;
  metaAppSecret: string;
  onMetaAppSecretChange: (value: string) => void;
  hasSavedAppSecret: boolean;
  appSecretMask?: string;
  metaAdAccountId: string;
  onMetaAdAccountIdChange: (value: string) => void;
  metaAdsToken: string;
  onMetaAdsTokenChange: (value: string) => void;
  hasSavedAdsToken: boolean;
  adsTokenMask?: string;
  connectedAdsAccountName?: string;
  adsConnectedVia?: "manual" | "meta_oauth" | "";
  onConnectAdsOAuth: () => Promise<void>;
  onDisconnectAds: () => Promise<void>;
  adsOAuthBusy?: boolean;
  isDirty?: boolean;
  connectionDirty?: boolean;
  trackingDirty?: boolean;
  adsDirty?: boolean;
}

type StatusTone = "success" | "warning" | "destructive" | "muted";

const DOT_CLASS_BY_TONE: Record<StatusTone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground/50",
};

const BADGE_VARIANT_BY_TONE = {
  success: "success-light",
  warning: "warning-light",
  destructive: "destructive-light",
  muted: "outline",
} as const;

function StatusDotText({ tone, label }: { tone: StatusTone; label: string }) {
  return (
    <ReuiBadge
      variant={BADGE_VARIANT_BY_TONE[tone]}
      size="sm"
      className="max-w-full gap-1.5 whitespace-normal text-start leading-snug"
    >
      <span className={`inline-block size-1.5 shrink-0 rounded-full ${DOT_CLASS_BY_TONE[tone]}`} aria-hidden="true" />
      <span className="break-words">{label}</span>
    </ReuiBadge>
  );
}

function SettingsGroup({
  id,
  title,
  description,
  fullWidth = false,
  unsaved = false,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  fullWidth?: boolean;
  unsaved?: boolean;
  children: React.ReactNode;
}) {
  if (fullWidth) {
    return (
      <section aria-labelledby={id} className="space-y-3">
        <div className="space-y-1">
          <h2 id={id} className="font-semibold text-foreground text-sm">
            {title}
          </h2>
          {description ? <p className="text-muted-foreground text-xs leading-relaxed">{description}</p> : null}
        </div>
        <Frame spacing="xs" className="w-full min-w-0">
          <FramePanel className="p-3.5 sm:p-4" data-unsaved={unsaved ? "true" : undefined}>
            {children}
          </FramePanel>
        </Frame>
      </section>
    );
  }

  return (
    <section aria-labelledby={id} className="grid grid-cols-1 gap-3 md:grid-cols-4 md:gap-6">
      <div className="min-w-0 space-y-1 md:col-span-1">
        <h2 id={id} className="font-semibold text-foreground text-sm">
          {title}
        </h2>
        {description ? <p className="text-muted-foreground text-xs leading-relaxed">{description}</p> : null}
      </div>
      <Frame spacing="xs" className="w-full min-w-0 md:col-span-3">
        <FramePanel className="p-3.5 sm:p-4" data-unsaved={unsaved ? "true" : undefined}>
          {children}
        </FramePanel>
      </Frame>
    </section>
  );
}

function getOutboxStatusDisplay(status: string): { tone: StatusTone; label: string } {
  switch (status) {
    case "SENT":
      return { tone: "success", label: "مرسل" };
    case "PENDING":
    case "PROCESSING":
      return { tone: "warning", label: "معلّق" };
    case "RETRY_SCHEDULED":
      return { tone: "warning", label: "إعادة" };
    case "PERMANENT_FAILED":
      return { tone: "destructive", label: "فاشل" };
    case "SKIPPED":
      return { tone: "muted", label: "متجاوز" };
    default:
      return { tone: "muted", label: status };
  }
}

function formatIsoShortLtr(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function formatIsoCompactLtr(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function MetaSettingsSection({
  enabled,
  onEnabledChange,
  capiEnabled,
  onCapiEnabledChange,
  orderDeliveredEnabled,
  onOrderDeliveredEnabledChange,
  pixelId,
  onPixelIdChange,
  capiToken,
  onCapiTokenChange,
  showToken,
  onToggleShowToken,
  hasSavedToken,
  tokenMask,
  isPixelConfigured,
  testEventCode,
  onTestEventCodeChange,
  usdToDzdRate,
  onUsdToDzdRateChange,
  scope,
  onScopeChange,
  pages,
  onPagesChange,
  pageOptions,
  saving,
  testing,
  feedback,
  testDiagnostic,
  outboxEvents,
  inspectorDiag,
  outboxLoading,
  outboxBusyId,
  outboxFeedback,
  onSave,
  onTest,
  onClearPixelId,
  onClearToken,
  onRefreshOutbox,
  onFlushOutbox,
  onRetryOutboxEvent,
  metaAppId,
  onMetaAppIdChange,
  metaAppSecret,
  onMetaAppSecretChange,
  hasSavedAppSecret,
  appSecretMask,
  metaAdAccountId,
  onMetaAdAccountIdChange,
  metaAdsToken,
  onMetaAdsTokenChange,
  hasSavedAdsToken,
  adsTokenMask,
  connectedAdsAccountName,
  adsConnectedVia,
  onConnectAdsOAuth,
  onDisconnectAds,
  adsOAuthBusy = false,
  isDirty = false,
  connectionDirty,
  trackingDirty,
  adsDirty,
}: MetaSettingsSectionProps) {
  const effectiveConnectionDirty = connectionDirty ?? isDirty;
  const effectiveTrackingDirty = trackingDirty ?? isDirty;
  const effectiveAdsDirty = adsDirty ?? isDirty;
  const [adsLoading, setAdsLoading] = React.useState<boolean>(false);
  const [adsConnected, setAdsConnected] = React.useState<boolean>(false);
  const [adsCampaigns, setAdsCampaigns] = React.useState<MetaAdsCampaignRow[]>([]);
  const [adsLastSync, setAdsLastSync] = React.useState<string | null>(null);
  const [showAdsToken, setShowAdsToken] = React.useState<boolean>(false);
  const [showAppSecret, setShowAppSecret] = React.useState<boolean>(false);
  const [probeLoading, setProbeLoading] = React.useState<boolean>(false);
  const [probeResult, setProbeResult] = React.useState<{
    ok: boolean;
    hasAdsRead: boolean;
    grantedPermissions: string[];
    adAccounts: Array<{ adAccountId: string; name: string; currency: string; accountStatus: number }>;
    useCases: Array<{ useCase: string; ready: boolean; noteAr: string; missingPermissions: string[] }>;
    error?: string;
  } | null>(null);
  const [eventFilter, setEventFilter] = React.useState<MetaOutboxEventFilter>("all");
  const [activeMetaTab, setActiveMetaTab] = React.useState<"setup" | "logs" | "ads">("setup");
  const [eventsTableOpen, setEventsTableOpen] = React.useState<boolean>(false);

  const handleProbeAdsCapabilities = React.useCallback(async () => {
    setProbeLoading(true);
    try {
      const res = await orvaFetch("/api/integrations/meta-ads/probe", {
        method: "GET",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      });
      const json = await res.json().catch(() => null);
      if (json) setProbeResult(json);
    } catch {
      setProbeResult({
        ok: false,
        hasAdsRead: false,
        grantedPermissions: [],
        adAccounts: [],
        useCases: [],
        error: "تعذر فحص صلاحيات Meta.",
      });
    } finally {
      setProbeLoading(false);
    }
  }, []);
  const [rowsPerTable, setRowsPerTable] = React.useState<number>(DEFAULT_META_OUTBOX_ROWS_PER_TABLE);
  const tokenInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadAdsData = React.useCallback(async () => {
    setAdsLoading(true);
    try {
      const res = await orvaFetch("/api/integrations/meta-ads?timeRange=last_7d&limit=10", {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });
      if (!res.ok) {
        setAdsConnected(false);
        setAdsCampaigns([]);
        return;
      }
      const data = await res.json().catch(() => null);
      if (data?.success && data.liveGraphConnected === true && Array.isArray(data.campaigns)) {
        const liveOnly = (data.campaigns as MetaAdsCampaignRow[]).filter((c) => c.source === "meta_graph_api");
        setAdsConnected(liveOnly.length > 0);
        setAdsCampaigns(liveOnly.slice(0, 10));
        setAdsLastSync(new Date().toISOString());
      } else {
        setAdsConnected(false);
        setAdsCampaigns([]);
        setAdsLastSync(new Date().toISOString());
      }
    } catch {
      setAdsConnected(false);
      setAdsCampaigns([]);
    } finally {
      setAdsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAdsData();
  }, [loadAdsData]);

  const byStatus = inspectorDiag?.outboxHealth?.byStatus;
  const sentCount = Number(byStatus?.SENT ?? 0);
  const pendingCount = Number(byStatus?.PENDING ?? 0) + Number(byStatus?.RETRY_SCHEDULED ?? 0);
  const failedCount = Number(byStatus?.PERMANENT_FAILED ?? 0);
  const logBuckets = React.useMemo(
    () => buildMetaOutboxLogBuckets(outboxEvents, { filter: eventFilter, limitPerColumn: rowsPerTable }),
    [outboxEvents, eventFilter, rowsPerTable],
  );

  const connectionStatus = (() => {
    if (isPixelConfigured && hasSavedToken) return { tone: "success" as const, label: "مضبوط" };
    if (isPixelConfigured) return { tone: "warning" as const, label: "رمز الوصول مفقود" };
    return { tone: "muted" as const, label: "غير مضبوط" };
  })();

  const displayedMask = tokenMask && tokenMask.trim().length > 0 ? tokenMask : "••••••••";
  const totalOutboxCount = sentCount + pendingCount + failedCount;

  return (
    <Tabs
      value={activeMetaTab}
      onValueChange={(value) => {
        if (value === "setup" || value === "logs" || value === "ads") setActiveMetaTab(value);
      }}
      className="space-y-4"
      dir="rtl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/85 p-1.5 backdrop-blur-md">
        <TabsList
          variant="line"
          className="flex h-auto flex-1 flex-wrap justify-start gap-1 border-0 bg-transparent p-0"
        >
          <TabsTrigger value="setup" className="px-3 py-1.5 text-xs">
            الإعداد والبكسل
          </TabsTrigger>
          <TabsTrigger value="logs" className="px-3 py-1.5 text-xs tabular-nums">
            سجل الإرسال ({totalOutboxCount})
          </TabsTrigger>
          <TabsTrigger value="ads" className="px-3 py-1.5 text-xs">
            الإعلانات {adsConnected || hasSavedAdsToken ? "• متصل" : ""}
          </TabsTrigger>
        </TabsList>
        <StatusDotText tone={connectionStatus.tone} label={connectionStatus.label} />
      </div>

      <TabsContent value="setup" className="mt-0 space-y-5">
        {/* 1) Connection */}
        <SettingsGroup
          id="meta-connection-heading"
          title="الاتصال"
          description="معرّف البكسل، رمز الوصول وسعر الصرف."
          unsaved={effectiveConnectionDirty}
        >
          <div className="space-y-5">
            <div role="status" aria-live="polite">
              {feedback && (
                <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
                  <AlertTitle className="font-medium text-xs">{feedback.type === "error" ? "خطأ" : "تم"}</AlertTitle>
                  <AlertDescription className="space-y-1 text-xs">
                    <p>{feedback.message}</p>
                    {testDiagnostic && (
                      <p className="font-mono text-muted-foreground text-xs" dir="ltr">
                        {[
                          testDiagnostic.apiVersion ? `API ${testDiagnostic.apiVersion}` : null,
                          testDiagnostic.httpStatus !== undefined ? `HTTP ${testDiagnostic.httpStatus}` : null,
                          testDiagnostic.eventsReceived !== undefined
                            ? `events_received=${testDiagnostic.eventsReceived}`
                            : null,
                          testDiagnostic.fbtraceId ? `trace=${testDiagnostic.fbtraceId}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </AlertDescription>
                </Alert>
              )}
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="font-medium text-foreground text-xs">الحالة</span>
              <StatusDotText tone={connectionStatus.tone} label={connectionStatus.label} />
            </div>

            <Separator />

            {/* Pixel ID */}
            <Field className="gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-pixel-id">معرّف البكسل (Pixel ID)</FieldLabel>
              </FieldContent>
              <div className="w-full shrink-0 space-y-1.5 md:w-80">
                <Input
                  id="meta-pixel-id"
                  type="text"
                  placeholder="1234567890123456"
                  value={pixelId}
                  onChange={(e) => onPixelIdChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
                {isPixelConfigured && (
                  <div className="flex justify-end">
                    <Button type="button" variant="ghost" size="xs" onClick={onClearPixelId} disabled={saving}>
                      حذف المعرّف
                    </Button>
                  </div>
                )}
              </div>
            </Field>

            <Separator />

            {/* Access Token */}
            <Field className="gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-capi-token">رمز الوصول (Access Token)</FieldLabel>
                {hasSavedToken && (
                  <FieldDescription className="w-fit font-mono text-xs" dir="ltr">
                    {displayedMask}
                  </FieldDescription>
                )}
              </FieldContent>
              <div className="w-full shrink-0 space-y-1.5 md:w-80">
                <Input
                  ref={tokenInputRef}
                  id="meta-capi-token"
                  type={showToken ? "text" : "password"}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  placeholder={hasSavedToken ? "EAAB..." : "EAAB..."}
                  value={capiToken}
                  onChange={(e) => onCapiTokenChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onToggleShowToken}
                    aria-label={showToken ? "إخفاء رمز الوصول" : "إظهار رمز الوصول"}
                    aria-pressed={showToken}
                  >
                    {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    <span>{showToken ? "إخفاء" : "إظهار"}</span>
                  </Button>
                  {hasSavedToken && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => tokenInputRef.current?.focus()}
                        disabled={saving}
                      >
                        استبدال
                      </Button>
                      <Button type="button" variant="ghost" size="xs" onClick={onClearToken} disabled={saving}>
                        حذف
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Field>

            <Separator />

            {/* USD Rate */}
            <Field className="gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-usd-rate">سعر الدولار (DZD / USD)</FieldLabel>
                <FieldDescription className="text-start">يُستخدم لتحويل قيمة الطلب إلى الدولار.</FieldDescription>
              </FieldContent>
              <div className="w-full shrink-0 md:w-80">
                <Input
                  id="meta-usd-rate"
                  type="number"
                  min="1"
                  step="0.5"
                  placeholder="280"
                  value={usdToDzdRate}
                  onChange={(e) => onUsdToDzdRateChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm tabular-nums"
                  dir="ltr"
                />
              </div>
            </Field>

            <Separator />

            {/* Test Event Code */}
            <Field className="gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-test-event-code">رمز اختبار الأحداث</FieldLabel>
                <FieldDescription className="text-start">اختياري لفحص Test Events.</FieldDescription>
              </FieldContent>
              <div className="w-full shrink-0 md:w-80">
                <Input
                  id="meta-test-event-code"
                  type="text"
                  placeholder="TEST12345"
                  value={testEventCode}
                  onChange={(e) => onTestEventCodeChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
              </div>
            </Field>
          </div>
        </SettingsGroup>

        {/* 2) Tracking */}
        <SettingsGroup
          id="meta-tracking-heading"
          title="التتبع"
          description="بكسل المتصفح وأحداث الخادم."
          unsaved={effectiveTrackingDirty}
        >
          <div className="space-y-5">
            <Field orientation="horizontal" className="items-center justify-between gap-4">
              <FieldContent className="min-w-0">
                <FieldLabel htmlFor="meta-toggle" className="cursor-pointer">
                  بكسل المتصفح
                </FieldLabel>
              </FieldContent>
              <div className="flex shrink-0 items-center gap-2.5">
                <span className="text-muted-foreground text-xs">{enabled ? "مفعّل" : "متوقف"}</span>
                <Switch id="meta-toggle" checked={enabled} onCheckedChange={onEnabledChange} />
              </div>
            </Field>

            <Separator />

            <Field orientation="horizontal" className="items-center justify-between gap-4">
              <FieldContent className="min-w-0">
                <FieldLabel htmlFor="meta-capi-toggle" className="cursor-pointer">
                  أحداث الخادم (CAPI)
                </FieldLabel>
              </FieldContent>
              <div className="flex shrink-0 items-center gap-2.5">
                <span className="text-muted-foreground text-xs">{capiEnabled ? "مفعّل" : "متوقف"}</span>
                <Switch id="meta-capi-toggle" checked={capiEnabled} onCheckedChange={onCapiEnabledChange} />
              </div>
            </Field>

            <Separator />

            <Field className="gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel>نطاق التتبع</FieldLabel>
              </FieldContent>
              <div className="w-full shrink-0 space-y-3 md:w-80">
                <RadioGroup
                  value={scope}
                  onValueChange={(value) => {
                    if (value === "all" || value === "selected") onScopeChange(value);
                  }}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="all" id="meta-scope-all" />
                    <Label htmlFor="meta-scope-all" className="cursor-pointer font-normal text-sm">
                      جميع صفحات المتجر
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="selected" id="meta-scope-selected" />
                    <Label htmlFor="meta-scope-selected" className="cursor-pointer font-normal text-sm">
                      صفحات محددة
                    </Label>
                  </div>
                </RadioGroup>

                {scope === "selected" && (
                  <div className="grid gap-2 pt-1">
                    {pageOptions.map((opt) => {
                      const isChecked = pages.includes(opt.path);
                      const checkboxId = `meta-page-${opt.path.replace(/[^a-z0-9]/gi, "-") || "home"}`;
                      return (
                        <div key={opt.path} className="flex items-center gap-2">
                          <Checkbox
                            id={checkboxId}
                            checked={isChecked}
                            onCheckedChange={(checked) => {
                              onPagesChange((prev) => {
                                if (checked === true) {
                                  return prev.includes(opt.path) ? prev : [...prev, opt.path];
                                }
                                return prev.filter((p) => p !== opt.path);
                              });
                            }}
                          />
                          <Label htmlFor={checkboxId} className="cursor-pointer font-normal text-sm">
                            {opt.label}
                          </Label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Field>

            {/* 3) Events (Collapsible on mobile/desktop to cut scroll) */}
            <Collapsible open={eventsTableOpen} onOpenChange={setEventsTableOpen}>
              <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border bg-muted/15 px-3 py-2 font-semibold text-foreground text-xs hover:bg-muted/30">
                <span>جدول الأحداث المرسلة (PageView / Purchase / OrderDelivered)</span>
                <ChevronDown
                  className={`size-3.5 transition-transform duration-200 ${eventsTableOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-3">
                <div className="w-full overflow-x-auto rounded-lg border bg-background">
                  <Table className="min-w-[520px] table-fixed">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[26%] text-start">الحدث</TableHead>
                        <TableHead className="w-[38%] text-start">متى يُرسل</TableHead>
                        <TableHead className="w-[18%] text-start">القناة</TableHead>
                        <TableHead className="w-[18%] text-end">الحالة</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="text-start font-medium font-mono text-xs">PageView</TableCell>
                        <TableCell className="whitespace-normal text-start text-muted-foreground text-xs">
                          عند فتح أي صفحة من المتجر
                        </TableCell>
                        <TableCell className="text-start text-xs">متصفح</TableCell>
                        <TableCell className="text-end">
                          <StatusDotText tone={enabled ? "success" : "muted"} label={enabled ? "مفعّل" : "متوقف"} />
                        </TableCell>
                      </TableRow>

                      <TableRow>
                        <TableCell className="text-start font-medium font-mono text-xs">ViewContent</TableCell>
                        <TableCell className="whitespace-normal text-start text-muted-foreground text-xs">
                          عند عرض صفحة منتج
                        </TableCell>
                        <TableCell className="text-start text-xs">متصفح</TableCell>
                        <TableCell className="text-end">
                          <StatusDotText tone={enabled ? "success" : "muted"} label={enabled ? "مفعّل" : "متوقف"} />
                        </TableCell>
                      </TableRow>

                      <TableRow>
                        <TableCell className="text-start font-medium font-mono text-xs">InitiateCheckout</TableCell>
                        <TableCell className="whitespace-normal text-start text-muted-foreground text-xs">
                          عند أول تفاعل حقيقي مع النموذج
                        </TableCell>
                        <TableCell className="text-start text-xs">متصفح</TableCell>
                        <TableCell className="text-end">
                          <StatusDotText tone={enabled ? "success" : "muted"} label={enabled ? "مفعّل" : "متوقف"} />
                        </TableCell>
                      </TableRow>

                      <TableRow>
                        <TableCell className="text-start font-medium font-mono text-xs">Purchase</TableCell>
                        <TableCell className="whitespace-normal text-start text-muted-foreground text-xs">
                          عند استلام طلب حقيقي أو استعادة طلب
                        </TableCell>
                        <TableCell className="text-start text-xs">متصفح / خادم</TableCell>
                        <TableCell className="text-end">
                          <StatusDotText
                            tone={enabled || capiEnabled ? "success" : "muted"}
                            label={enabled || capiEnabled ? "مفعّل" : "متوقف"}
                          />
                        </TableCell>
                      </TableRow>

                      <TableRow>
                        <TableCell className="text-start font-medium font-mono text-xs">OrderDelivered</TableCell>
                        <TableCell className="whitespace-normal text-start text-muted-foreground text-xs">
                          عند تسليم الطلب خلال آخر 7 أيام
                        </TableCell>
                        <TableCell className="text-start text-xs">خادم</TableCell>
                        <TableCell className="text-end">
                          <div className="inline-flex items-center justify-end gap-2">
                            <Label
                              htmlFor="meta-order-delivered-toggle"
                              className="cursor-pointer font-normal text-muted-foreground text-xs"
                            >
                              {orderDeliveredEnabled ? "مفعّل" : "متوقف"}
                            </Label>
                            <Switch
                              id="meta-order-delivered-toggle"
                              size="sm"
                              checked={orderDeliveredEnabled}
                              onCheckedChange={onOrderDeliveredEnabledChange}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </SettingsGroup>
      </TabsContent>

      <TabsContent value="logs" className="mt-0 space-y-5">
        {/* 4) Delivery log */}
        <SettingsGroup
          id="meta-log-heading"
          title="سجل الإرسال"
          description="أحدث الأحداث المرسلة من الخادم (أكثر من 10 أحداث)، مفلترة ومرتبة في 3 أعمدة حسب الحدث."
          fullWidth
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs tabular-nums">
                مرسل: {sentCount} · معلّق: {pendingCount} · فاشل: {failedCount} · المعروض الآن: {outboxEvents.length}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={onRefreshOutbox} disabled={outboxLoading}>
                  <RefreshCw className={`size-3.5 ${outboxLoading ? "animate-spin" : ""}`} />
                  تحديث
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onFlushOutbox}
                  disabled={outboxBusyId === "__flush__"}
                >
                  {outboxBusyId === "__flush__" && <Loader2 className="size-3.5 animate-spin" />}
                  دفع المعلقة
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={onTest}
                  disabled={testing || !pixelId.trim()}
                >
                  {testing && <Loader2 className="size-3.5 animate-spin" />}
                  إرسال حدث اختبار
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Tabs
                value={eventFilter}
                onValueChange={(value) => {
                  if (value === "all" || value === "Purchase" || value === "OrderDelivered" || value === "other") {
                    setEventFilter(value);
                  }
                }}
              >
                <TabsList variant="line" aria-label="تصفية سجل الإرسال حسب الحدث">
                  <TabsTrigger value="all" className="px-2.5 text-xs">
                    الكل (3 جداول)
                  </TabsTrigger>
                  <TabsTrigger value="Purchase" className="px-2.5 font-mono text-xs">
                    Purchase
                  </TabsTrigger>
                  <TabsTrigger value="OrderDelivered" className="px-2.5 font-mono text-xs">
                    OrderDelivered
                  </TabsTrigger>
                  <TabsTrigger value="other" className="px-2.5 text-xs">
                    أحداث أخرى
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="flex items-center gap-2">
                <Label htmlFor="meta-log-rows-limit" className="font-normal text-muted-foreground text-xs">
                  صفوف كل جدول
                </Label>
                <Select
                  value={String(rowsPerTable)}
                  onValueChange={(value) => {
                    const n = Number(value);
                    if (Number.isFinite(n) && n > 10) {
                      setRowsPerTable(n);
                    }
                  }}
                >
                  <SelectTrigger id="meta-log-rows-limit" size="sm" className="w-20 font-mono text-xs tabular-nums">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="20" className="font-mono text-xs">
                      20
                    </SelectItem>
                    <SelectItem value="35" className="font-mono text-xs">
                      35
                    </SelectItem>
                    <SelectItem value="50" className="font-mono text-xs">
                      50
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Separator />

            <div role="status" aria-live="polite" className="space-y-2">
              {inspectorDiag?.configSummary?.tokenDecryptionHealth &&
                inspectorDiag.configSummary.tokenDecryptionHealth !== "healthy" &&
                inspectorDiag.configSummary.tokenDecryptionHealth !== "not_configured" && (
                  <Alert variant="destructive">
                    <AlertTitle className="font-medium text-xs">تعذر فك تشفير رمز الوصول</AlertTitle>
                    <AlertDescription className="text-xs">
                      {inspectorDiag.configSummary.tokenDecryptionError ??
                        "تحقق من META_TOKEN_ENCRYPTION_KEY في متغيرات الخادم."}
                    </AlertDescription>
                  </Alert>
                )}
              {outboxFeedback && (
                <Alert variant={outboxFeedback.type === "error" ? "destructive" : "default"}>
                  <AlertDescription className="text-xs">{outboxFeedback.message}</AlertDescription>
                </Alert>
              )}
            </div>

            <div className={eventFilter === "all" ? "grid grid-cols-1 gap-6 lg:grid-cols-3" : "grid grid-cols-1 gap-6"}>
              {logBuckets.map((bucket) => {
                const isThreeCol = eventFilter === "all";
                return (
                  <div key={bucket.key} className="min-w-0 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-mono font-semibold text-foreground text-xs" dir="ltr">
                        {bucket.title}
                      </h3>
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {bucket.events.length} / {bucket.totalCount}
                      </span>
                    </div>

                    <Separator />

                    <div className="max-h-64 overflow-y-auto rounded-lg border bg-background">
                      <Table className="table-fixed">
                        <TableHeader className="sticky top-0 z-10 bg-background">
                          <TableRow>
                            <TableHead className="w-[38%] text-start">الطلب</TableHead>
                            <TableHead className="w-[34%] text-start">الحالة</TableHead>
                            <TableHead className="w-[28%] text-end">الوقت</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {bucket.events.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={3} className="py-6 text-center text-muted-foreground text-xs">
                                لا توجد أحداث في هذا التصنيف.
                              </TableCell>
                            </TableRow>
                          ) : (
                            bucket.events.map((ev) => {
                              const statusInfo = getOutboxStatusDisplay(ev.status);
                              const statusLabel =
                                ev.httpStatus !== null ? `${statusInfo.label} (${ev.httpStatus})` : statusInfo.label;
                              return (
                                <TableRow key={ev.id}>
                                  <TableCell
                                    className="truncate text-start font-mono text-muted-foreground text-xs tabular-nums"
                                    dir="ltr"
                                    title={ev.orderId ?? ev.eventId}
                                  >
                                    <span className="block truncate text-foreground">{ev.orderId ?? "—"}</span>
                                    {bucket.key === "other" ? (
                                      <span className="block truncate text-[11px] text-muted-foreground">
                                        {ev.eventName}
                                      </span>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="text-start">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <StatusDotText tone={statusInfo.tone} label={statusLabel} />
                                      {ev.status !== "SENT" && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="xs"
                                          disabled={outboxBusyId === ev.id}
                                          onClick={() => onRetryOutboxEvent(ev.id)}
                                        >
                                          {outboxBusyId === ev.id ? (
                                            <Loader2 className="size-3 animate-spin" />
                                          ) : (
                                            "إعادة"
                                          )}
                                        </Button>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell
                                    className="text-end font-mono text-muted-foreground text-xs tabular-nums"
                                    dir="ltr"
                                  >
                                    {isThreeCol ? formatIsoCompactLtr(ev.createdAt) : formatIsoShortLtr(ev.createdAt)}
                                  </TableCell>
                                </TableRow>
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </SettingsGroup>
      </TabsContent>

      <TabsContent value="ads" className="mt-0 space-y-5">
        {/* 5) Ads data */}
        <SettingsGroup
          id="meta-ads-heading"
          title="بيانات الإعلانات"
          description="ربط حساب إعلانات Meta لقراءة الحملات والإنفاق."
          unsaved={effectiveAdsDirty}
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <StatusDotText
                  tone={adsConnected || hasSavedAdsToken ? "success" : "muted"}
                  label={
                    adsConnected || hasSavedAdsToken
                      ? `متصل${connectedAdsAccountName ? ` (${connectedAdsAccountName})` : ""}${adsConnectedVia === "meta_oauth" ? " · Meta OAuth" : ""}`
                      : "غير متصل"
                  }
                />
                {adsLastSync && adsConnected && (
                  <span className="font-mono text-muted-foreground text-xs tabular-nums" dir="ltr">
                    {formatIsoShortLtr(adsLastSync)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={adsConnected || hasSavedAdsToken ? "outline" : "default"}
                  size="sm"
                  onClick={() => void onConnectAdsOAuth()}
                  disabled={Boolean(adsOAuthBusy) || saving}
                >
                  {adsOAuthBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" />}
                  <span>
                    {adsConnected || hasSavedAdsToken ? "إعادة ربط عبر Meta" : "ربط حساب الإعلانات (Meta OAuth)"}
                  </span>
                </Button>
                {(adsConnected || hasSavedAdsToken || Boolean(metaAdAccountId.trim())) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void onDisconnectAds()}
                    disabled={Boolean(adsOAuthBusy) || saving}
                    className="text-destructive hover:text-destructive"
                  >
                    <Unlink className="size-3.5" />
                    <span>إزالة الحساب المربوط</span>
                  </Button>
                )}
                {adsConnected && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadAdsData()}
                    disabled={adsLoading}
                  >
                    <RefreshCw className={`size-3.5 ${adsLoading ? "animate-spin" : ""}`} />
                    تحديث
                  </Button>
                )}
              </div>
            </div>

            {(() => {
              const zeroOrderSpent = adsCampaigns.filter((c) => c.spendDzd > 0 && c.totalOrders === 0);
              if (zeroOrderSpent.length === 0) return null;
              return (
                <StatusDotText
                  tone="warning"
                  label={`تنبيه إنفاق بدون طلبات منسوبة: ${zeroOrderSpent.length} حملات (${zeroOrderSpent.map((c) => c.campaignName).join("، ")}). تحقق من UTM و fbclid.`}
                />
              );
            })()}

            {adsConnected && adsCampaigns.length > 0 ? (
              <div className="max-h-60 w-full overflow-auto rounded-lg border bg-background">
                <Table className="min-w-[480px] table-fixed">
                  <TableHeader className="sticky top-0 z-10 bg-background">
                    <TableRow>
                      <TableHead className="w-[42%] text-start">الحملة</TableHead>
                      <TableHead className="w-[20%] text-start">الحالة</TableHead>
                      <TableHead className="w-[22%] text-end">الإنفاق</TableHead>
                      <TableHead className="w-[16%] text-end">الطلبات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {adsCampaigns.map((c) => (
                      <TableRow key={c.campaignId}>
                        <TableCell className="truncate text-start text-sm">{c.campaignName}</TableCell>
                        <TableCell className="text-start">
                          <StatusDotText
                            tone={c.status === "ACTIVE" ? "success" : "muted"}
                            label={c.status === "ACTIVE" ? "نشطة" : "متوقفة"}
                          />
                        </TableCell>
                        <TableCell className="text-end font-mono text-xs tabular-nums" dir="ltr">
                          {c.spendDzd.toLocaleString("fr-DZ")} DZD
                        </TableCell>
                        <TableCell className="text-end font-mono text-xs tabular-nums">{c.totalOrders}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">عدم الاتصال لا يؤثر على إرسال الأحداث.</p>
            )}

            <Separator />

            {/* Meta App ID */}
            <Field className="gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-app-id">معرّف تطبيق Meta (App ID)</FieldLabel>
                <FieldDescription className="text-start">
                  معرّف التطبيق الموحّد للمتجر وربط الشركاء (افتراضي: 1192130623273217).
                </FieldDescription>
              </FieldContent>
              <div className="w-full shrink-0 md:w-80">
                <Input
                  id="meta-app-id"
                  type="text"
                  inputMode="numeric"
                  placeholder="1192130623273217"
                  value={metaAppId}
                  onChange={(e) => onMetaAppIdChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
              </div>
            </Field>

            <Separator />

            {/* Meta App Secret (encrypted server-side; optional override for Vercel env) */}
            <Field className="gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-app-secret">سر تطبيق Meta (App Secret)</FieldLabel>
                <FieldDescription className="text-start">
                  يُحفظ مشفراً على الخادم كبديل مباشر لمتغير `META_APP_SECRET` — مطلوب لتبادل رمز OAuth للتطبيق{" "}
                  <code className="font-mono">1192130623273217</code>.
                </FieldDescription>
                {hasSavedAppSecret && (
                  <div className="pt-1.5">
                    <StatusDotText tone="success" label={`محفوظ: ${appSecretMask?.trim() || "••••••••"}`} />
                  </div>
                )}
              </FieldContent>
              <div className="w-full shrink-0 space-y-2 md:w-80">
                <Input
                  id="meta-app-secret"
                  type={showAppSecret ? "text" : "password"}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  placeholder={hasSavedAppSecret ? "أدخل App Secret جديداً للاستبدال فقط" : "من App settings → Basic"}
                  value={metaAppSecret}
                  onChange={(e) => onMetaAppSecretChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setShowAppSecret((p) => !p)}
                    aria-pressed={showAppSecret}
                  >
                    {showAppSecret ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    <span>{showAppSecret ? "إخفاء" : "إظهار"}</span>
                  </Button>
                </div>
              </div>
            </Field>

            <Separator />

            {/* Ad Account ID */}
            <Field className="gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-ad-account-id">معرّف الحساب الإعلاني (Ad Account ID)</FieldLabel>
                <FieldDescription className="text-start">
                  مثال: act_2632065703960297 — يُملأ تلقائياً بعد الربط.
                </FieldDescription>
              </FieldContent>
              <div className="w-full shrink-0 md:w-80">
                <Input
                  id="meta-ad-account-id"
                  type="text"
                  placeholder="act_2632065703960297"
                  value={metaAdAccountId}
                  onChange={(e) => onMetaAdAccountIdChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
              </div>
            </Field>

            <Separator />

            {/* Ads Read Access Token */}
            <Field className="gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
              <FieldContent className="min-w-0 flex-1">
                <FieldLabel htmlFor="meta-ads-token">رمز قراءة الإعلانات (ads_read)</FieldLabel>
                <FieldDescription className="text-start">
                  يُحفظ مشفراً في قاعدة البيانات كبديل لمتغير البيئة أو يُملأ تلقائياً عبر Meta OAuth.
                </FieldDescription>
                {hasSavedAdsToken && (
                  <div className="pt-1.5">
                    <StatusDotText tone="success" label={`محفوظ: ${adsTokenMask?.trim() || "••••••••"}`} />
                  </div>
                )}
              </FieldContent>
              <div className="w-full shrink-0 space-y-2 md:w-80">
                <Input
                  id="meta-ads-token"
                  type={showAdsToken ? "text" : "password"}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  placeholder={hasSavedAdsToken ? "أدخل رمزاً جديداً للاستبدال فقط" : "EAAG... (اختياري)"}
                  value={metaAdsToken}
                  onChange={(e) => onMetaAdsTokenChange(e.target.value)}
                  className="w-full bg-background font-mono text-sm"
                  dir="ltr"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setShowAdsToken((p) => !p)}
                    aria-pressed={showAdsToken}
                  >
                    {showAdsToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    <span>{showAdsToken ? "إخفاء" : "إظهار"}</span>
                  </Button>
                </div>
              </div>
            </Field>

            <Separator />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleProbeAdsCapabilities()}
                disabled={probeLoading || (!hasSavedAdsToken && !metaAdsToken.trim())}
                className="gap-1.5"
              >
                {probeLoading && <Loader2 className="size-3.5 animate-spin" />}
                <span>فحص صلاحية ads_read والحسابات المتاحة ($0)</span>
              </Button>
              <Button type="button" size="sm" onClick={onSave} disabled={saving} className="gap-1.5">
                {saving && <Loader2 className="size-3.5 animate-spin" />}
                <span>حفظ بيانات الإعلانات والتطبيق</span>
              </Button>
            </div>

            {probeResult && (
              <div className="space-y-3 rounded-lg border bg-muted/20 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusDotText
                    tone={probeResult.hasAdsRead ? "success" : "destructive"}
                    label={
                      probeResult.hasAdsRead
                        ? `ads_read مفعّل (${probeResult.adAccounts.length} حساب إعلاني)`
                        : (probeResult.error ?? "صلاحية ads_read غير مفعّلة")
                    }
                  />
                  {probeResult.grantedPermissions.length > 0 && (
                    <span className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                      {probeResult.grantedPermissions.join(", ")}
                    </span>
                  )}
                </div>

                {probeResult.adAccounts.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-foreground">
                      الحسابات الإعلانية المكتشفة (اضغط لاختيار المعرّف):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {probeResult.adAccounts.map((acc) => (
                        <Button
                          key={acc.adAccountId}
                          type="button"
                          size="xs"
                          variant={metaAdAccountId.trim() === acc.adAccountId ? "default" : "outline"}
                          onClick={() => onMetaAdAccountIdChange(acc.adAccountId)}
                          className="font-mono text-[11px]"
                          dir="ltr"
                        >
                          {acc.adAccountId} · {acc.name} ({acc.currency})
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {probeResult.useCases.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {probeResult.useCases.map((uc) => (
                      <div key={uc.useCase} className="rounded-md border bg-background p-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-medium text-[11px]" dir="ltr">
                            {uc.useCase}
                          </span>
                          <StatusDotText tone={uc.ready ? "success" : "muted"} label={uc.ready ? "جاهز" : "ناقص"} />
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">{uc.noteAr}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </SettingsGroup>
      </TabsContent>

      {activeMetaTab !== "logs" && (
        <div className="sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-card/95 p-2.5 shadow-md backdrop-blur">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-muted-foreground text-xs">
            <ReuiBadge variant="primary-light" size="sm">
              Meta Pixel &amp; CAPI
            </ReuiBadge>
            <span className="hidden truncate sm:inline">احفظ التعديلات لتثبيتها على الخادم.</span>
          </div>
          <Button type="button" size="sm" onClick={onSave} disabled={saving} className="gap-1.5">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>حفظ إعدادات Meta</span>
          </Button>
        </div>
      )}
    </Tabs>
  );
}
