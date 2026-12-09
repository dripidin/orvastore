"use client";

import * as React from "react";

import { Camera, CheckCircle2, Cloud, Loader2, Save, Sparkles, Trash2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  CLOUDFLARE_IMAGE_MODELS,
  type ImageStudioProviderConfig,
  type ImageStudioProviderId,
} from "@/lib/ai/image-studio-config";

interface ImageStudioProviderCardProps {
  value: ImageStudioProviderConfig;
  saving: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  onSave: (next: ImageStudioProviderConfig) => Promise<void>;
  onClearSecret: (field: "cloudflareApiToken" | "openaiCompatibleApiKey") => Promise<void>;
}

export function ImageStudioProviderCard({
  value,
  saving,
  feedback,
  onSave,
  onClearSecret,
}: ImageStudioProviderCardProps) {
  const [draft, setDraft] = React.useState<ImageStudioProviderConfig>(value);
  const [cfTokenInput, setCfTokenInput] = React.useState("");
  const [oaiKeyInput, setOaiKeyInput] = React.useState("");

  React.useEffect(() => {
    setDraft(value);
  }, [value]);

  const handleSubmit = async () => {
    await onSave({
      ...draft,
      cloudflare: {
        ...draft.cloudflare,
        ...(cfTokenInput.trim() ? { apiToken: cfTokenInput.trim() } : {}),
      },
      openaiCompatible: {
        ...draft.openaiCompatible,
        ...(oaiKeyInput.trim() ? { apiKey: oaiKeyInput.trim() } : {}),
      },
    });
    setCfTokenInput("");
    setOaiKeyInput("");
  };

  return (
    <Card className="border-sky-500/20" dir="rtl">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-sm sm:text-base">
              <Camera className="size-4 text-sky-600" aria-hidden="true" />
              <span>مزوّدو صور استوديو المنتجات بالذكاء الاصطناعي (Multi-Provider)</span>
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              شغّل استوديو الصور بالخطة المجانية اليومية عبر <strong>Cloudflare Workers AI</strong> (نحو 10,000 Neurons
              يومياً مجاناً) أو اربط أي مزوّد رسمي متوافق مع OpenAI Images API.
            </CardDescription>
          </div>
          <Badge variant={draft.cloudflare.hasApiToken ? "default" : "secondary"} className="text-[11px]">
            {draft.cloudflare.enabled && draft.cloudflare.hasApiToken
              ? "Cloudflare جاهز"
              : draft.openaiCompatible.enabled && draft.openaiCompatible.hasApiKey
                ? "OpenAI-Compatible جاهز"
                : "ينتظر الضبط"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"}>
            <CheckCircle2 className="size-4" />
            <AlertTitle className="font-bold text-xs">{feedback.type === "error" ? "تنبيه" : "تم الحفظ"}</AlertTitle>
            <AlertDescription className="text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}

        {/* Active provider selector */}
        <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
          <Label htmlFor="img-studio-active-provider" className="font-bold">
            أولوية اختيار المزوّد عند التوليد:
          </Label>
          <select
            id="img-studio-active-provider"
            value={draft.activeProvider}
            onChange={(e) => setDraft((prev) => ({ ...prev, activeProvider: e.target.value as ImageStudioProviderId }))}
            className="h-9 w-full rounded-lg border bg-background px-3 text-xs font-semibold"
          >
            <option value="auto">تلقائي ذكي (Cloudflare المجاني أولاً ← ثم OpenAI-Compatible ← ثم Gemini)</option>
            <option value="cloudflare">Cloudflare Workers AI فقط</option>
            <option value="openai_compatible">مزوّد OpenAI-Compatible الرسمي فقط</option>
            <option value="gemini">Google Gemini Images فقط (يتطلب خطة مدفوعة Tier-1)</option>
          </select>
        </div>

        {/* Cloudflare Workers AI Section */}
        <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sky-900 dark:text-sky-200">
              <Cloud className="size-4 text-sky-600" />
              <span>1. Cloudflare Workers AI (مجاني بحصة يومية رسمية)</span>
            </div>
            <Switch
              checked={draft.cloudflare.enabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, cloudflare: { ...prev.cloudflare, enabled: checked } }))
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="cf-account-id">Cloudflare Account ID</Label>
              <Input
                id="cf-account-id"
                dir="ltr"
                value={draft.cloudflare.accountId}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    cloudflare: { ...prev.cloudflare, accountId: e.target.value.trim() },
                  }))
                }
                placeholder="مثال: 9f8e7d6c5b4a3210fedcba9876543210"
                className="h-8 bg-background font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cf-model-select">نموذج توليد/تعديل الصور</Label>
              <select
                id="cf-model-select"
                value={draft.cloudflare.model}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, cloudflare: { ...prev.cloudflare, model: e.target.value } }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 font-mono text-xs"
                dir="ltr"
              >
                {CLOUDFLARE_IMAGE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} — {m.labelAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="cf-api-token">Cloudflare Workers AI API Token</Label>
            <div className="flex gap-2">
              <Input
                id="cf-api-token"
                type="password"
                dir="ltr"
                value={cfTokenInput}
                onChange={(e) => setCfTokenInput(e.target.value)}
                placeholder={
                  draft.cloudflare.hasApiToken
                    ? `محفوظ ومشفّر (${draft.cloudflare.apiTokenMask || "••••"}) — اتركه فارغاً للإبقاء عليه`
                    : "ألصق Cloudflare API Token بصلاحية Workers AI Read/Run"
                }
                className="h-8 flex-1 bg-background font-mono text-xs"
              />
              {draft.cloudflare.hasApiToken && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => void onClearSecret("cloudflareApiToken")}
                  className="h-8 gap-1 text-destructive"
                >
                  <Trash2 className="size-3.5" />
                  <span>مسح</span>
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* OpenAI-Compatible Official Endpoint */}
        <div className="space-y-3 rounded-xl border bg-muted/15 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              <Sparkles className="size-4 text-amber-500" />
              <span>2. نقطة OpenAI Images القياسية (/v1/images/generations) — اختياري</span>
            </div>
            <Switch
              checked={draft.openaiCompatible.enabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, openaiCompatible: { ...prev.openaiCompatible, enabled: checked } }))
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="oai-base-url">Base URL (HTTPS رسمي فقط)</Label>
              <Input
                id="oai-base-url"
                dir="ltr"
                value={draft.openaiCompatible.baseUrl}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    openaiCompatible: { ...prev.openaiCompatible, baseUrl: e.target.value },
                  }))
                }
                placeholder="https://api.openai.com/v1"
                className="h-8 bg-background font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="oai-model">Model ID</Label>
              <Input
                id="oai-model"
                dir="ltr"
                value={draft.openaiCompatible.model}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    openaiCompatible: { ...prev.openaiCompatible, model: e.target.value },
                  }))
                }
                placeholder="gpt-image-1"
                className="h-8 bg-background font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="oai-api-key">API Key</Label>
              <div className="flex gap-1">
                <Input
                  id="oai-api-key"
                  type="password"
                  dir="ltr"
                  value={oaiKeyInput}
                  onChange={(e) => setOaiKeyInput(e.target.value)}
                  placeholder={
                    draft.openaiCompatible.hasApiKey
                      ? `مخفّى (${draft.openaiCompatible.apiKeyMask || "••••"})`
                      : "sk-..."
                  }
                  className="h-8 flex-1 bg-background font-mono text-xs"
                />
                {draft.openaiCompatible.hasApiKey && (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => void onClearSecret("openaiCompatibleApiKey")}
                    className="text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Gemini Image Fallback Toggle */}
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/15 p-3">
          <div>
            <div className="font-bold">تضمين نموذج صور Gemini ضمن التوليد</div>
            <div className="text-[11px] text-muted-foreground">
              أوقفه إذا كان مفتاح Gemini على الخطة المجانية لتجنب خطأ limit: 0 واستعمال Cloudflare مباشرة.
            </div>
          </div>
          <Switch
            checked={draft.gemini.enabled}
            onCheckedChange={(checked) =>
              setDraft((prev) => ({ ...prev, gemini: { ...prev.gemini, enabled: checked } }))
            }
          />
        </div>
      </CardContent>

      <CardFooter className="border-t pt-3">
        <Button
          type="button"
          size="sm"
          onClick={() => void handleSubmit()}
          disabled={saving}
          className="gap-1.5 text-xs font-bold"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          <span>حفظ إعدادات مزوّدي استوديو الصور</span>
        </Button>
      </CardFooter>
    </Card>
  );
}
