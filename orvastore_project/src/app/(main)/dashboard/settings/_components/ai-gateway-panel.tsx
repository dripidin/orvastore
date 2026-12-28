"use client";

import * as React from "react";

import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";

import { AssistantConnectSection } from "@/components/integrations/assistant-connect-section";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ImageStudioProviderConfig } from "@/lib/ai/image-studio-config";

import { ImageStudioProviderCard } from "./image-studio-provider-card";

const GEMINI_MODEL_OPTIONS = [
  { value: "auto", label: "تلقائي ذكي (أسرع نموذج متاح)" },
  { value: "gemini-flash-lite-latest", label: "gemini-flash-lite-latest" },
  { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite" },
  { value: "gemini-3.5-flash", label: "gemini-3.5-flash" },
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
  onSave: (override?: { enabled?: boolean; model?: string }) => void;
  onTest: () => void;
  onClearKey: () => void;
  onCopyReport: () => void;
  imageStudioConfig: ImageStudioProviderConfig;
  imageStudioSaving: boolean;
  imageStudioFeedback: { type: "success" | "error"; message: string } | null;
  onSaveImageStudio: (next: ImageStudioProviderConfig) => Promise<void>;
  onClearImageStudioSecret: (field: "cloudflareApiToken" | "openaiCompatibleApiKey") => Promise<void>;
  isDirty?: boolean;
  mcpEnabled?: boolean;
  mcpUrl?: string;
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
  isDirty = false,
  mcpEnabled = process.env.NEXT_PUBLIC_MCP_ENABLED === "true",
  mcpUrl = process.env.NEXT_PUBLIC_MCP_URL ?? "http://127.0.0.1:3000/mcp/",
}: AiGatewayPanelProps) {
  const [showGeminiKey, setShowGeminiKey] = React.useState(false);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);

  const effectivePreviewModel = model && model !== "auto" ? model : (resolvedModel ?? "gemini-flash-lite-latest");
  const needsOneClickActivation = !enabled && (isConfigured || Boolean(apiKey.trim()));

  const statusBadge =
    enabled && isConfigured ? (
      <ReuiBadge variant="success-light" size="xs">
        متصل ونشط
      </ReuiBadge>
    ) : (
      <ReuiBadge variant={isConfigured ? "info-light" : "warning-light"} size="xs">
        {isConfigured ? "جاهز للتفعيل" : "يحتاج مفتاح API"}
      </ReuiBadge>
    );

  const handlePrimaryAction = () => {
    if (needsOneClickActivation) {
      onSave({ enabled: true, model: model || "auto" });
      return;
    }
    onSave();
  };

  let primaryIcon = <Save className="size-3.5" aria-hidden="true" />;
  if (saving) {
    primaryIcon = <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />;
  } else if (needsOneClickActivation) {
    primaryIcon = <Sparkles className="size-3.5" aria-hidden="true" />;
  }

  return (
    <div className="space-y-4" dir="rtl">
      <Card className="border-emerald-500/25 shadow-xs" unsaved={isDirty}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 font-bold text-base">
                <Bot className="size-4 text-emerald-600" aria-hidden="true" />
                <span>وكيل المتجر الذكي — {name || "ORVA AI"}</span>
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">مساعد اللوحة وتلخيص التقارير الفورية</CardDescription>
            </div>
            {statusBadge}
          </div>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          {feedback && (
            <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2">
              {feedback.type === "error" ? <AlertCircle className="size-4" /> : <CheckCircle2 className="size-4" />}
              <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
            </Alert>
          )}

          {/* Core 2-column row: Quick Enable + Single Key Input */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3">
              <div>
                <Label htmlFor="gemini-tab-toggle" className="cursor-pointer font-bold text-xs">
                  تفعيل المساعد الذكي
                </Label>
                <div className="mt-0.5 text-[11px] text-muted-foreground">يظهر في اللوحة ويجيب عن الطلبيات</div>
              </div>
              <Switch id="gemini-tab-toggle" checked={enabled} onCheckedChange={onEnabledChange} />
            </div>

            <div className="space-y-1.5 rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="gemini-tab-api-key" className="font-bold text-xs">
                  مفتاح Gemini API
                </Label>
                {isConfigured && (
                  <span className="font-medium text-[10px] text-emerald-600 dark:text-emerald-400">محفوظ</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  id="gemini-tab-api-key"
                  type={showGeminiKey ? "text" : "password"}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder={isConfigured ? `${apiKeyMask ?? "••••••••"} (محفوظ)` : "ألصق مفتاح Gemini API"}
                  className="h-8 flex-1 bg-background font-mono text-xs"
                  dir="ltr"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => setShowGeminiKey((prev) => !prev)}
                  aria-label={showGeminiKey ? "إخفاء المفتاح" : "إظهار المفتاح"}
                >
                  {showGeminiKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
              </div>
            </div>
          </div>

          {/* Progressive Disclosure: Developer fields & live diagnostic test */}
          <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border bg-muted/10 px-3 py-2 font-semibold text-muted-foreground text-xs transition-colors hover:bg-muted/25 hover:text-foreground">
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>إعدادات متقدمة وفحص الاتصال</span>
              </span>
              <ChevronDown
                className={`size-3.5 transition-transform duration-200 ${advancedOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </CollapsibleTrigger>

            <CollapsibleContent className="pt-3">
              <div className="space-y-3 rounded-xl border bg-muted/15 p-3">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="gemini-tab-name" className="font-semibold text-xs">
                      اسم الوكيل
                    </Label>
                    <Input
                      id="gemini-tab-name"
                      type="text"
                      value={name}
                      onChange={(e) => onNameChange(e.target.value)}
                      placeholder="ORVA Agent AI"
                      className="h-8 bg-background text-xs"
                      dir="ltr"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="gemini-tab-model" className="font-semibold text-xs">
                      النموذج المعتمد
                    </Label>
                    <Select
                      items={GEMINI_MODEL_OPTIONS}
                      value={model}
                      onValueChange={(value) => {
                        if (value) onModelChange(value);
                      }}
                    >
                      <SelectTrigger
                        id="gemini-tab-model"
                        className="h-8 w-full bg-background font-mono text-xs"
                        dir="ltr"
                      >
                        <SelectValue placeholder="اختر النموذج" />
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

                  <div className="space-y-1">
                    <Label htmlFor="gemini-tab-project-name" className="font-semibold text-xs">
                      Project Name
                    </Label>
                    <Input
                      id="gemini-tab-project-name"
                      type="text"
                      value={projectName}
                      onChange={(e) => onProjectNameChange(e.target.value)}
                      placeholder="projects/347934146406"
                      className="h-8 bg-background font-mono text-xs"
                      dir="ltr"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="gemini-tab-project-number" className="font-semibold text-xs">
                      Project Number
                    </Label>
                    <Input
                      id="gemini-tab-project-number"
                      type="text"
                      value={projectNumber}
                      onChange={(e) => onProjectNumberChange(e.target.value)}
                      placeholder="347934146406"
                      className="h-8 bg-background font-mono text-xs"
                      dir="ltr"
                    />
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <Label className="font-semibold text-xs">Endpoint</Label>
                    <Input
                      type="text"
                      readOnly
                      value={`https://generativelanguage.googleapis.com/v1beta/models/${effectivePreviewModel}:generateContent`}
                      className="h-8 bg-muted/40 font-mono text-[11px] text-muted-foreground"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onTest}
                    disabled={testing || (!isConfigured && !apiKey.trim())}
                    className="h-7 gap-1.5 text-xs"
                  >
                    {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
                    <span>فحص وتجربة التقرير</span>
                  </Button>

                  {isConfigured && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={onClearKey}
                      disabled={saving}
                      className="h-7 gap-1 text-destructive text-xs hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                      <span>مسح المفتاح</span>
                    </Button>
                  )}
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          {(testSnapshot ?? testReport) && (
            <div className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-emerald-700 text-xs dark:text-emerald-300">
                  <Zap className="size-3.5" />
                  <span>نتيجة الفحص</span>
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
                    className="h-6 gap-1 text-[11px]"
                  >
                    {copiedReport ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                    <span>{copiedReport ? "تم النسخ" : "نسخ"}</span>
                  </Button>
                )}
              </div>

              {testSnapshot && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-lg border bg-background/80 p-2">
                    <div className="text-[10px] text-muted-foreground">إجمالي الطلبيات</div>
                    <div className="font-extrabold font-mono text-sm">{testSnapshot.totalOrders}</div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2">
                    <div className="text-[10px] text-muted-foreground">مسلّمة</div>
                    <div className="font-extrabold font-mono text-emerald-600 text-sm">
                      {testSnapshot.statusCounts.delivered}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2">
                    <div className="text-[10px] text-muted-foreground">قيد التأكيد</div>
                    <div className="font-extrabold font-mono text-amber-600 text-sm">
                      {testSnapshot.statusCounts.pending + testSnapshot.statusCounts.confirmed}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2">
                    <div className="text-[10px] text-muted-foreground">مشحونة</div>
                    <div className="font-extrabold font-mono text-sm">{testSnapshot.statusCounts.shipped}</div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2">
                    <div className="text-[10px] text-muted-foreground">المحصّل</div>
                    <div className="font-extrabold font-mono text-emerald-600 text-sm">
                      {testSnapshot.deliveredRevenueDzd.toLocaleString("fr-DZ")} د.ج
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/80 p-2">
                    <div className="text-[10px] text-muted-foreground">شحنات Redex</div>
                    <div className="font-extrabold font-mono text-sm">{testSnapshot.redexTrackedCount}</div>
                  </div>
                </div>
              )}

              {testReport && (
                <div className="whitespace-pre-wrap rounded-lg border bg-background/90 p-3 text-xs leading-relaxed">
                  {testReport}
                </div>
              )}
            </div>
          )}
        </CardContent>

        <CardFooter className="flex justify-end border-t pt-3">
          <Button
            type="button"
            size="sm"
            onClick={handlePrimaryAction}
            disabled={saving}
            className="gap-1.5 font-bold text-xs"
          >
            {primaryIcon}
            <span>{needsOneClickActivation ? "ربط وتفعيل بنقرة واحدة" : "حفظ إعدادات الوكيل"}</span>
          </Button>
        </CardFooter>
      </Card>

      <AssistantConnectSection enabled={mcpEnabled} mcpUrl={mcpUrl} />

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
