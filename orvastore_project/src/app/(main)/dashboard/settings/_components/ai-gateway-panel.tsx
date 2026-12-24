"use client";

import * as React from "react";

import { AlertCircle, Bot, Check, CheckCircle2, Copy, Eye, EyeOff, Loader2, Save, Trash2, Zap } from "lucide-react";

import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ImageStudioProviderConfig } from "@/lib/ai/image-studio-config";

import { ImageStudioProviderCard } from "./image-studio-provider-card";

const GEMINI_MODEL_OPTIONS = [
  { value: "auto", label: "auto (الاختيار التلقائي الذكي لأسرع نموذج شغال — موصى به)" },
  { value: "gemini-flash-lite-latest", label: "gemini-flash-lite-latest (Fast Live ~1.2s)" },
  { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Live ~3.2s)" },
  { value: "gemini-3.5-flash", label: "gemini-3.5-flash (Live ~7.4s)" },
  { value: "gemini-3.8-flash", label: "gemini-3.8-flash" },
  { value: "gemini-3.1-pro-preview", label: "gemini-3.1-pro-preview" },
];

export interface GeminiTestSnapshot {
  totalOrders: number;
  statusCounts: {
    pending: number;
    confirmed: number;
    shipped: number;
    delivered: number;
    returned: number;
    cancelled: number;
  };
  deliveredRevenueDzd: number;
  totalPipelineDzd: number;
  redexTrackedCount: number;
  latencyMs?: number;
}

export interface AiGatewayFeedback {
  type: "success" | "error" | "info";
  message: string;
}

export interface AiGatewayPanelProps {
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  name: string;
  onNameChange: (value: string) => void;
  projectName: string;
  onProjectNameChange: (value: string) => void;
  projectNumber: string;
  onProjectNumberChange: (value: string) => void;
  model: string;
  onModelChange: (value: string) => void;
  resolvedModel: string | null;
  apiKey: string;
  onApiKeyChange: (value: string) => void;
  apiKeyMask?: string;
  isConfigured: boolean;
  saving: boolean;
  testing: boolean;
  feedback: AiGatewayFeedback | null;
  testReport: string | null;
  testSnapshot: GeminiTestSnapshot | null;
  copiedReport: boolean;
  onSave: () => void;
  onTest: () => void;
  onClearKey: () => void;
  onCopyReport: () => void;
  imageStudioConfig: ImageStudioProviderConfig;
  imageStudioSaving: boolean;
  imageStudioFeedback: { type: "success" | "error"; message: string } | null;
  onSaveImageStudio: (next: ImageStudioProviderConfig) => Promise<void>;
  onClearImageStudioSecret: (field: "cloudflareApiToken" | "openaiCompatibleApiKey") => Promise<void>;
}

export function AiGatewayPanel({
  enabled,
  onEnabledChange,
  name,
  onNameChange,
  projectName,
  onProjectNameChange,
  projectNumber,
  onProjectNumberChange,
  model,
  onModelChange,
  resolvedModel,
  apiKey,
  onApiKeyChange,
  apiKeyMask,
  isConfigured,
  saving,
  testing,
  feedback,
  testReport,
  testSnapshot,
  copiedReport,
  onSave,
  onTest,
  onClearKey,
  onCopyReport,
  imageStudioConfig,
  imageStudioSaving,
  imageStudioFeedback,
  onSaveImageStudio,
  onClearImageStudioSecret,
}: AiGatewayPanelProps) {
  const [showGeminiKey, setShowGeminiKey] = React.useState(false);
  const effectivePreviewModel = model && model !== "auto" ? model : (resolvedModel ?? "gemini-flash-lite-latest");

  return (
    <div className="space-y-4">
      <Card className="border-emerald-500/30 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <Bot className="size-4 text-emerald-600" />
                <span>إعدادات الذكاء الاصطناعي — {name || "ORVA Agent AI"}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                إدارة محرك الذكاء الاصطناعي المرتبط بنافذة المحادثة الذكية مع توجيه تلقائي لأسرع نموذج متاح وتوقف آمن
                عند الانقطاع.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 text-xs">
          {feedback && (
            <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2.5">
              {feedback.type === "error" ? <AlertCircle className="size-4" /> : <CheckCircle2 className="size-4" />}
              <AlertTitle className="font-bold text-xs">
                {feedback.type === "error" ? "تنبيه" : "نتيجة العملية"}
              </AlertTitle>
              <AlertDescription className="mt-0.5 text-xs">{feedback.message}</AlertDescription>
            </Alert>
          )}

          <div className="flex items-center justify-between rounded-xl border bg-muted/20 p-3.5">
            <div className="space-y-0.5">
              <Label htmlFor="gemini-tab-toggle" className="cursor-pointer font-bold text-xs">
                تفعيل وكيل الذكاء الاصطناعي ({name || "ORVA Agent AI"}) في لوحة التحكم
              </Label>
              <div className="text-[11px] text-muted-foreground">
                إظهار بطاقة المحادثة الذكية العائمة وتمكين الاستعلام المباشر عن الطلبيات والتقارير عبر Google Gemini
                API.
              </div>
            </div>
            <Switch id="gemini-tab-toggle" checked={enabled} onCheckedChange={onEnabledChange} />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="gemini-tab-name" className="font-semibold text-xs">
                اسم الوكيل (Name):
              </Label>
              <Input
                id="gemini-tab-name"
                type="text"
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
                placeholder="ORVA Agent AI"
                className="font-medium text-xs"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="gemini-tab-project-name" className="font-semibold text-xs">
                اسم المشروع (Project Name):
              </Label>
              <Input
                id="gemini-tab-project-name"
                type="text"
                value={projectName}
                onChange={(e) => onProjectNameChange(e.target.value)}
                placeholder="projects/347934146406"
                className="font-mono text-xs"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="gemini-tab-project-number" className="font-semibold text-xs">
                رقم المشروع (Project Number):
              </Label>
              <Input
                id="gemini-tab-project-number"
                type="text"
                value={projectNumber}
                onChange={(e) => onProjectNumberChange(e.target.value)}
                placeholder="347934146406"
                className="font-mono text-xs"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="gemini-tab-model" className="font-semibold text-xs">
                نموذج Gemini المعتمد (Model):
              </Label>
              <Select
                items={GEMINI_MODEL_OPTIONS}
                value={model}
                onValueChange={(value) => {
                  if (value) onModelChange(value);
                }}
              >
                <SelectTrigger id="gemini-tab-model" className="h-9 w-full font-mono text-xs" dir="ltr">
                  <SelectValue placeholder="اختر نموذج Gemini" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {GEMINI_MODEL_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value} className="font-mono text-xs" dir="ltr">
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="gemini-tab-api-key" className="font-semibold text-xs">
                  مفتاح Gemini API Key (X-goog-api-key):
                </Label>
                {isConfigured && (
                  <ReuiBadge variant="success-light" size="xs">
                    🔒 محفوظ ومحمي على الخادم
                  </ReuiBadge>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="gemini-tab-api-key"
                  type={showGeminiKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder={
                    isConfigured
                      ? `${apiKeyMask ?? "••••••••••••••••••••"} (محفوظ على الخادم — اتركه فارغاً للإبقاء عليه)`
                      : "أدخل مفتاح Gemini API (مثال: AQ.Ab8RN6...)"
                  }
                  className="flex-1 font-mono text-xs"
                  dir="ltr"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setShowGeminiKey((prev) => !prev)}
                  title={showGeminiKey ? "إخفاء المفتاح" : "إظهار المفتاح"}
                >
                  {showGeminiKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
              </div>
              <div className="text-[11px] text-muted-foreground">
                يُرسل المفتاح من الخادم فقط ويُحفظ بشكل آمن في قاعدة البيانات.
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="font-semibold text-xs">نقطة النهاية النشطة (Active Gemini Endpoint):</Label>
              <Input
                type="text"
                readOnly
                value={`https://generativelanguage.googleapis.com/v1beta/models/${effectivePreviewModel}:generateContent`}
                className="bg-muted/40 font-mono text-[11px] text-muted-foreground"
                dir="ltr"
              />
              <div className="text-[11px] text-muted-foreground">
                {model === "auto"
                  ? "الوضع التلقائي يجرب أسرع نموذج عامل ويتخطى أي نموذج متعطل تلقائياً."
                  : "بوابة الوكيل الداخلية في المتجر: POST /api/ai-agent"}
              </div>
            </div>
          </div>

          {(testSnapshot ?? testReport) && (
            <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4" dir="rtl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 font-bold text-emerald-700 text-xs dark:text-emerald-300">
                  <Zap className="size-4" />
                  <span>نتيجة الاختبار المباشر: التقارير الأخيرة لعدد الطلبيات والتقرير العام للمتجر</span>
                  {resolvedModel && (
                    <Badge variant="outline" className="border-emerald-500/40 font-mono text-[10px]">
                      {resolvedModel}
                      {testSnapshot?.latencyMs ? ` • ${testSnapshot.latencyMs}ms` : ""}
                    </Badge>
                  )}
                </div>
                {testReport && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onCopyReport}
                    className="h-7 gap-1 text-[11px]"
                  >
                    {copiedReport ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                    <span>{copiedReport ? "تم نسخ التقرير" : "نسخ التقرير"}</span>
                  </Button>
                )}
              </div>

              {testSnapshot && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                  <div className="rounded-lg border bg-background/80 p-2.5">
                    <div className="text-[10px] text-muted-foreground">إجمالي الطلبيات</div>
                    <div className="font-extrabold font-mono text-sm">{testSnapshot.totalOrders}</div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2.5">
                    <div className="text-[10px] text-muted-foreground">مسلّمة (Delivered)</div>
                    <div className="font-extrabold font-mono text-emerald-600 text-sm">
                      {testSnapshot.statusCounts.delivered}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2.5">
                    <div className="text-[10px] text-muted-foreground">قيد الانتظار / مؤكدة</div>
                    <div className="font-extrabold font-mono text-amber-600 text-sm">
                      {testSnapshot.statusCounts.pending + testSnapshot.statusCounts.confirmed}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2.5">
                    <div className="text-muted-foreground text-xs">مشحونة</div>
                    <div className="font-extrabold font-mono text-info-foreground text-sm dark:text-info">
                      {testSnapshot.statusCounts.shipped}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2.5">
                    <div className="text-[10px] text-muted-foreground">المبيعات المحصّلة</div>
                    <div className="font-extrabold font-mono text-emerald-600 text-sm">
                      {testSnapshot.deliveredRevenueDzd.toLocaleString("fr-DZ")} د.ج
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2.5">
                    <div className="text-[10px] text-muted-foreground">شحنات Redex</div>
                    <div className="font-extrabold font-mono text-sm">{testSnapshot.redexTrackedCount}</div>
                  </div>
                </div>
              )}

              {testReport && (
                <div className="whitespace-pre-wrap rounded-lg border bg-background/90 p-3.5 font-sans text-foreground text-xs leading-relaxed">
                  {testReport}
                </div>
              )}
            </div>
          )}
        </CardContent>

        <CardFooter className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t bg-card/95 px-4 py-2.5 backdrop-blur">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={onSave} disabled={saving} className="h-8 gap-1.5 text-xs">
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              <span>حفظ إعدادات ORVA Agent AI</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onTest}
              disabled={testing || (!isConfigured && !apiKey.trim())}
              className="h-8 gap-1.5 border-emerald-500/40 text-emerald-700 text-xs hover:bg-emerald-500/10 dark:text-emerald-300"
            >
              {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
              <span>اختبار التقارير الأخيرة لعدد الطلبيات والتقارير العامة للمتجر</span>
            </Button>
          </div>

          {isConfigured && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearKey}
              disabled={saving}
              className="h-8 gap-1.5 text-destructive text-xs hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
              <span>مسح مفتاح API</span>
            </Button>
          )}
        </CardFooter>
      </Card>

      <ImageStudioProviderCard
        value={imageStudioConfig}
        saving={imageStudioSaving}
        feedback={imageStudioFeedback}
        onSave={onSaveImageStudio}
        onClearSecret={onClearImageStudioSecret}
      />
    </div>
  );
}
