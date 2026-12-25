"use client";

import type * as React from "react";

import { AlertCircle, CheckCircle2, Loader2, Save, ShieldCheck, Sparkles, Tag, Trash2, Zap } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { IntegrationStatus } from "@/lib/settings/integrations-registry";

import { TikTokLeadsIntegrationCard } from "../tiktok-leads-integration-card";
import type { TikTokConnectionBadgeSummary } from "../tiktok-leads-types";

export interface TikTokPageOption {
  path: string;
  label: string;
}

export interface TikTokGatewayFeedback {
  type: "success" | "error" | "info";
  message: string;
}

export interface TikTokGatewayPanelProps {
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  pixelId: string;
  onPixelIdChange: (value: string) => void;
  eventsApiToken: string;
  onEventsApiTokenChange: (value: string) => void;
  hasEventsApiToken: boolean;
  eventsApiTokenMask?: string;
  isConfigured: boolean;
  scope: "all" | "selected";
  onScopeChange: (value: "all" | "selected") => void;
  pages: string[];
  onPagesChange: React.Dispatch<React.SetStateAction<string[]>>;
  pageOptions: TikTokPageOption[];
  saving: boolean;
  testing: boolean;
  feedback: TikTokGatewayFeedback | null;
  onSave: () => void;
  onTest: () => void;
  onClearPixelId: () => void;
  callbackParams?: { get(name: string): string | null } | null;
  onStatusChange?: (summary: TikTokConnectionBadgeSummary) => void;
  isDirty?: boolean;
}

function StatusBadge({ status, label }: { status: IntegrationStatus | string; label: string }) {
  switch (status) {
    case "connected":
    case "operational":
    case "authenticated":
      return (
        <Badge className="min-w-0 max-w-full shrink gap-1 whitespace-normal bg-emerald-600 text-center font-bold text-[11px] text-white leading-tight hover:bg-emerald-700 [&_svg]:shrink-0">
          <CheckCircle2 className="size-3" />
          {label}
        </Badge>
      );
    case "configured":
    case "reachable":
      return (
        <Badge
          variant="outline"
          className="min-w-0 max-w-full shrink gap-1 whitespace-normal border-blue-400 bg-blue-50 text-center font-bold text-[11px] text-blue-700 leading-tight dark:bg-blue-950/40 dark:text-blue-300 [&_svg]:shrink-0"
        >
          <ShieldCheck className="size-3" />
          {label}
        </Badge>
      );
    case "demo_only":
      return (
        <Badge
          variant="outline"
          className="max-w-full gap-1 whitespace-normal border-amber-400 bg-amber-50 text-center font-bold text-[11px] text-amber-700 leading-tight dark:bg-amber-950/40 dark:text-amber-300"
        >
          <Sparkles className="size-3" />
          {label}
        </Badge>
      );
    case "not_connected":
    case "not_configured":
      return (
        <Badge
          variant="outline"
          className="max-w-full whitespace-normal border-slate-300 bg-slate-50 text-center font-bold text-[11px] text-slate-600 leading-tight dark:bg-slate-900 dark:text-slate-400"
        >
          {label}
        </Badge>
      );
    default:
      return (
        <Badge
          variant="destructive"
          className="max-w-full whitespace-normal text-center font-bold text-[11px] leading-tight"
        >
          {label}
        </Badge>
      );
  }
}

export function TikTokGatewayPanel({
  enabled,
  onEnabledChange,
  pixelId,
  onPixelIdChange,
  eventsApiToken,
  onEventsApiTokenChange,
  hasEventsApiToken,
  eventsApiTokenMask,
  isConfigured,
  scope,
  onScopeChange,
  pages,
  onPagesChange,
  pageOptions,
  saving,
  testing,
  feedback,
  onSave,
  onTest,
  onClearPixelId,
  callbackParams,
  onStatusChange,
  isDirty = false,
}: TikTokGatewayPanelProps) {
  let badgeStatus = "not_configured";
  let badgeLabel = "غير مضبوط";
  if (isConfigured) {
    badgeStatus = enabled ? "operational" : "not_connected";
    badgeLabel = enabled ? "مفعّل في <head>" : "متوقف مؤقتاً";
  }

  return (
    <div className="space-y-4">
      <Card unsaved={isDirty}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <Tag className="size-4 text-slate-900 dark:text-slate-100" />
                إعدادات TikTok Pixel — التتبع في &lt;head&gt; وأحداث المتجر
              </CardTitle>
              <CardDescription className="text-xs">
                حقن كود TikTok Pixel داخل وسم &lt;head&gt; لجميع صفحات المتجر العامة مع استثناء لوحة التحكم (/dashboard
                و /auth) وتفعيل أحداث PageView و ViewContent و InitiateCheckout و CompletePayment.
              </CardDescription>
            </div>
            <StatusBadge status={badgeStatus} label={badgeLabel} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {feedback && (
            <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2.5">
              {feedback.type === "error" ? <AlertCircle className="size-4" /> : <CheckCircle2 className="size-4" />}
              <AlertTitle className="font-bold text-xs">
                {feedback.type === "error" ? "تنبيه" : "نجاح العملية"}
              </AlertTitle>
              <AlertDescription className="mt-0.5 text-xs">{feedback.message}</AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-center justify-between rounded-xl border bg-muted/20 p-3">
              <div className="space-y-0.5">
                <Label htmlFor="tiktok-pixel-toggle" className="cursor-pointer font-bold text-xs">
                  تفعيل TikTok Pixel في صفحات المتجر
                </Label>
                <div className="text-[11px] text-muted-foreground">
                  تشغيل ttq.load و ttq.page في &lt;head&gt; وأحداث الشراء دون التفعيل داخل لوحة الإدارة.
                </div>
              </div>
              <Switch id="tiktok-pixel-toggle" checked={enabled} onCheckedChange={onEnabledChange} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tiktok-pixel-id" className="font-semibold text-xs">
                معرّف بيكسل تيك توك (TikTok Pixel ID):
              </Label>
              <Input
                id="tiktok-pixel-id"
                type="text"
                placeholder="مثال: DC4QJAJC77U6QF2N05JG"
                value={pixelId}
                onChange={(e) => onPixelIdChange(e.target.value)}
                className="font-mono text-xs"
                dir="ltr"
              />
              <div className="text-[11px] text-muted-foreground">الافتراضي المفعّل: DC4QJAJC77U6QF2N05JG</div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tiktok-events-api-token" className="font-semibold text-xs">
                رمز Events API v1.3 لإرسال التسليم الفعلي (اختياري):
              </Label>
              <Input
                id="tiktok-events-api-token"
                type="password"
                autoComplete="new-password"
                data-lpignore="true"
                data-1p-ignore="true"
                data-form-type="other"
                placeholder={
                  hasEventsApiToken
                    ? `مخزّن ومشفّر (${eventsApiTokenMask ?? "••••"})`
                    : "ألصق TikTok Events API Access Token (اختياري)"
                }
                value={eventsApiToken}
                onChange={(e) => onEventsApiTokenChange(e.target.value)}
                className="font-mono text-xs"
                dir="ltr"
              />
              <div className="text-[11px] text-muted-foreground">
                يُستخدم لإرسال حدث OrderDelivered خادميّاً عند استلام الطرد فعلياً، وتُحجب عنه طلبيات السبام تلقائياً.
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border bg-muted/30 p-3 text-[11px]">
            <div className="font-semibold text-foreground">نطاق تشغيل TikTok Pixel</div>
            <div className="flex flex-col gap-2">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="tiktok-pixel-scope"
                  checked={scope === "all"}
                  onChange={() => onScopeChange("all")}
                />
                <span>جميع صفحات المتجر العامة (باستثناء /dashboard و /auth)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="tiktok-pixel-scope"
                  checked={scope === "selected"}
                  onChange={() => onScopeChange("selected")}
                />
                <span>صفحات محددة فقط من المتجر</span>
              </label>
            </div>
            {scope === "selected" && (
              <div className="grid gap-1.5 pt-1 sm:grid-cols-2">
                {pageOptions.map((opt) => {
                  const checked = pages.includes(opt.path);
                  return (
                    <label
                      key={`tt-${opt.path}`}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border bg-background/60 px-2 py-1.5"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          onPagesChange((prev) => (checked ? prev.filter((p) => p !== opt.path) : [...prev, opt.path]));
                        }}
                      />
                      <span className="leading-tight">{opt.label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={onSave} disabled={saving} className="h-8 gap-1.5 text-xs">
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              <span>حفظ TikTok Pixel</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onTest}
              disabled={testing || !pixelId.trim()}
              className="h-8 gap-1.5 text-xs"
            >
              {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
              <span>فحص المعرّف</span>
            </Button>
          </div>
          {isConfigured && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClearPixelId}
              disabled={saving}
              className="h-8 gap-1.5 text-destructive text-xs hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
              <span>إزالة Pixel ID</span>
            </Button>
          )}
        </CardFooter>
      </Card>
      <TikTokLeadsIntegrationCard callbackParams={callbackParams} onStatusChange={onStatusChange} />
    </div>
  );
}
