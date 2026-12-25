"use client";

import * as React from "react";

import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileSpreadsheet,
  Globe2,
  Loader2,
  Rss,
  Save,
  SlidersHorizontal,
  Trash2,
  Webhook,
  Zap,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { AppsExtensionsConfig } from "@/lib/integrations/apps-extensions";

import { StoreProtectionCard } from "./store-protection-card";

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
  const [extraTrackingOpen, setExtraTrackingOpen] = React.useState(
    Boolean(config.gtmContainerId || config.extraMetaPixels.length > 0 || config.extraTikTokPixels.length > 0),
  );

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

  const showSheetsInput = state.googleSheetsSyncEnabled || Boolean(state.googleSheetsWebhookUrl.trim());
  const showWebhookInputs =
    state.outgoingWebhookEnabled || Boolean(state.outgoingWebhookUrl.trim() || state.hasOutgoingWebhookSecret);

  const isTrackingDirty =
    state.ga4MeasurementId !== config.ga4MeasurementId ||
    state.gtmContainerId !== config.gtmContainerId ||
    state.metaDomainVerification !== config.metaDomainVerification ||
    extraMetaInput !== config.extraMetaPixels.join(", ") ||
    extraTikTokInput !== config.extraTikTokPixels.join(", ");

  const isSyncDirty =
    state.catalogFeedEnabled !== config.catalogFeedEnabled ||
    state.googleSheetsSyncEnabled !== config.googleSheetsSyncEnabled ||
    state.googleSheetsWebhookUrl !== config.googleSheetsWebhookUrl ||
    state.outgoingWebhookEnabled !== config.outgoingWebhookEnabled ||
    state.outgoingWebhookUrl !== config.outgoingWebhookUrl ||
    Boolean(state.outgoingWebhookSecret?.trim());

  return (
    <div className="space-y-4" dir="rtl">
      {/* 1. Core Tracking & Domain Verification */}
      <Card unsaved={isTrackingDirty}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <Activity className="size-4 text-primary" aria-hidden="true" />
                <span>التتبع وتوثيق النطاق</span>
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">ربط GA4 وتوثيق نطاق Meta بأمان</CardDescription>
            </div>
            <Badge variant="secondary" className="text-[11px]">
              محمي
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="app-ga4">Google Analytics 4</Label>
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
              <Label htmlFor="app-meta-verify">توثيق نطاق Meta</Label>
              <Input
                id="app-meta-verify"
                dir="ltr"
                value={state.metaDomainVerification}
                onChange={(e) => setState((p) => ({ ...p, metaDomainVerification: e.target.value }))}
                placeholder="Meta Business Verification"
                className="h-8 font-mono text-xs"
              />
            </div>
          </div>

          <Collapsible open={extraTrackingOpen} onOpenChange={setExtraTrackingOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border bg-muted/10 px-3 py-2 font-semibold text-muted-foreground text-xs transition-colors hover:bg-muted/25 hover:text-foreground">
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>خيارات إضافية (GTM وبكسلات متعددة)</span>
              </span>
              <ChevronDown
                className={`size-3.5 transition-transform duration-200 ${extraTrackingOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </CollapsibleTrigger>

            <CollapsibleContent className="pt-3">
              <div className="grid grid-cols-1 gap-3 rounded-xl border bg-muted/15 p-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="app-gtm">Google Tag Manager</Label>
                  <Input
                    id="app-gtm"
                    dir="ltr"
                    value={state.gtmContainerId}
                    onChange={(e) => setState((p) => ({ ...p, gtmContainerId: e.target.value }))}
                    placeholder="GTM-XXXXXXX"
                    className="h-8 bg-background font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="app-extra-meta">Meta Pixels إضافية</Label>
                  <Input
                    id="app-extra-meta"
                    dir="ltr"
                    value={extraMetaInput}
                    onChange={(e) => setExtraMetaInput(e.target.value)}
                    placeholder="123456789012345, ..."
                    className="h-8 bg-background font-mono text-xs"
                  />
                </div>
                <div className="space-y-1 md:col-span-2">
                  <Label htmlFor="app-extra-tt">TikTok Pixels إضافية</Label>
                  <Input
                    id="app-extra-tt"
                    dir="ltr"
                    value={extraTikTokInput}
                    onChange={(e) => setExtraTikTokInput(e.target.value)}
                    placeholder="CXXXX123456, ..."
                    className="h-8 bg-background font-mono text-xs"
                  />
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </CardContent>
      </Card>

      {/* 2. Catalog XML Feed + Google Sheets + Webhooks */}
      <Card unsaved={isSyncDirty}>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-bold text-base">
            <Webhook className="size-4 text-primary" aria-hidden="true" />
            <span>الكتالوج، Google Sheets و Webhooks</span>
          </CardTitle>
          <CardDescription className="mt-0.5 text-xs">تفعيل المزامنة بنقرة واحدة</CardDescription>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          {/* Row 1: Catalog XML */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-bold text-foreground">
                <Rss className="size-3.5 text-amber-600" aria-hidden="true" />
                <span>كتالوج المنتجات XML</span>
              </div>
              <code className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                {feedRelativePath}
              </code>
            </div>

            <div className="flex items-center gap-2">
              {state.catalogFeedEnabled && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => void copyFeedUrl()}
                  title={copiedFeed ? "تم النسخ" : "نسخ رابط الكتالوج"}
                  aria-label="نسخ رابط الكتالوج"
                >
                  {copiedFeed ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                </Button>
              )}
              <Switch
                checked={state.catalogFeedEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, catalogFeedEnabled: Boolean(c) }))}
              />
            </div>
          </div>

          {/* Row 2: Google Sheets */}
          <div className="space-y-2.5 rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                <FileSpreadsheet className="size-3.5 text-emerald-600" aria-hidden="true" />
                <span>المزامنة مع Google Sheets</span>
              </div>
              <Switch
                checked={state.googleSheetsSyncEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, googleSheetsSyncEnabled: Boolean(c) }))}
              />
            </div>
            {showSheetsInput && (
              <Input
                dir="ltr"
                value={state.googleSheetsWebhookUrl}
                onChange={(e) => setState((p) => ({ ...p, googleSheetsWebhookUrl: e.target.value }))}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="h-8 bg-background font-mono text-xs"
              />
            )}
          </div>

          {/* Row 3: Outgoing Webhooks */}
          <div className="space-y-2.5 rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                <Globe2 className="size-3.5 text-blue-600" aria-hidden="true" />
                <span>Webhook خارجي للطلبيات</span>
              </div>
              <Switch
                checked={state.outgoingWebhookEnabled}
                onCheckedChange={(c) => setState((p) => ({ ...p, outgoingWebhookEnabled: Boolean(c) }))}
              />
            </div>

            {showWebhookInputs && (
              <div className="grid grid-cols-1 gap-2.5 border-t pt-2.5 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="app-webhook-url">HTTPS Endpoint</Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id="app-webhook-url"
                      dir="ltr"
                      value={state.outgoingWebhookUrl}
                      onChange={(e) => setState((p) => ({ ...p, outgoingWebhookUrl: e.target.value }))}
                      placeholder="https://hooks.example.com/orders"
                      className="h-8 flex-1 bg-background font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      disabled={testingWebhook || !state.outgoingWebhookUrl.trim()}
                      onClick={() => void onTestWebhook(state.outgoingWebhookUrl)}
                      title="اختبار الإرسال"
                      aria-label="اختبار Webhook"
                    >
                      {testingWebhook ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="app-webhook-secret">توقيع HMAC</Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id="app-webhook-secret"
                      type="password"
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      dir="ltr"
                      value={state.outgoingWebhookSecret ?? ""}
                      onChange={(e) => setState((p) => ({ ...p, outgoingWebhookSecret: e.target.value }))}
                      placeholder={
                        state.hasOutgoingWebhookSecret
                          ? `${state.outgoingWebhookSecretMask || "••••"} (محفوظ)`
                          : "اختياري"
                      }
                      className="h-8 flex-1 bg-background font-mono text-xs"
                    />
                    {state.hasOutgoingWebhookSecret && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        title="مسح المفتاح"
                        aria-label="مسح مفتاح HMAC"
                        onClick={() => void onClearWebhookSecret()}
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

          {!showProtectionCard && feedback && (
            <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2">
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
            </Alert>
          )}
        </CardContent>

        {!showProtectionCard && (
          <CardFooter className="flex justify-end border-t pt-3">
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={handleSave}
              className="gap-1.5 font-bold text-xs"
            >
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-3.5" aria-hidden="true" />
              )}
              <span>حفظ الإعدادات</span>
            </Button>
          </CardFooter>
        )}
      </Card>

      {showProtectionCard && (
        <StoreProtectionCard
          config={state}
          saving={saving}
          feedback={feedback}
          onSave={async (next) => {
            setState(next);
            const parseList = (str: string) =>
              str
                .split(/[\s,،]+/)
                .map((s) => s.trim())
                .filter(Boolean);
            await onSave({
              ...next,
              extraMetaPixels: parseList(extraMetaInput),
              extraTikTokPixels: parseList(extraTikTokInput),
            });
          }}
        />
      )}
    </div>
  );
}
