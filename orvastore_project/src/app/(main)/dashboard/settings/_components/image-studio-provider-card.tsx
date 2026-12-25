"use client";

import * as React from "react";

import {
  Camera,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Loader2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
  const [advancedOpen, setAdvancedOpen] = React.useState(false);

  React.useEffect(() => {
    setDraft(value);
  }, [value]);

  const anyReady =
    (draft.cloudflare.enabled && Boolean(draft.cloudflare.hasApiToken || cfTokenInput.trim())) ||
    (draft.openaiCompatible.enabled && Boolean(draft.openaiCompatible.hasApiKey || oaiKeyInput.trim())) ||
    draft.gemini.enabled;

  const needsOneClickAutoSetup = !draft.gemini.enabled && !draft.cloudflare.enabled && !draft.openaiCompatible.enabled;

  const buildPayload = (overrides?: Partial<ImageStudioProviderConfig>): ImageStudioProviderConfig => ({
    ...draft,
    ...overrides,
    cloudflare: {
      ...draft.cloudflare,
      ...(overrides?.cloudflare ?? {}),
      ...(cfTokenInput.trim() ? { apiToken: cfTokenInput.trim() } : {}),
    },
    openaiCompatible: {
      ...draft.openaiCompatible,
      ...(overrides?.openaiCompatible ?? {}),
      ...(oaiKeyInput.trim() ? { apiKey: oaiKeyInput.trim() } : {}),
    },
  });

  const handleSubmit = async () => {
    if (needsOneClickAutoSetup) {
      const next = buildPayload({
        activeProvider: "auto",
        gemini: { ...draft.gemini, enabled: true },
      });
      setDraft(next);
      await onSave(next);
    } else {
      await onSave(buildPayload());
    }
    setCfTokenInput("");
    setOaiKeyInput("");
  };

  let statusText = "ينتظر التفعيل";
  if (draft.cloudflare.enabled && draft.cloudflare.hasApiToken) {
    statusText = "Cloudflare نشط";
  } else if (draft.openaiCompatible.enabled && draft.openaiCompatible.hasApiKey) {
    statusText = "OpenAI نشط";
  } else if (draft.gemini.enabled) {
    statusText = "تلقائي (Gemini)";
  }

  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(value) || Boolean(cfTokenInput.trim()) || Boolean(oaiKeyInput.trim());

  let primaryIcon = <Save className="size-3.5" aria-hidden="true" />;
  if (saving) {
    primaryIcon = <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />;
  } else if (needsOneClickAutoSetup) {
    primaryIcon = <Sparkles className="size-3.5" aria-hidden="true" />;
  }

  return (
    <Card className="border-sky-500/20" dir="rtl" unsaved={isDirty}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 font-bold text-base">
              <Camera className="size-4 text-sky-600" aria-hidden="true" />
              <span>استوديو صور المنتجات الذكي</span>
            </CardTitle>
            <CardDescription className="mt-0.5 text-xs">توليد وتحسين صور المنتجات تلقائياً</CardDescription>
          </div>
          <Badge variant={anyReady ? "default" : "secondary"} className="text-[11px]">
            {statusText}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        {feedback && (
          <Alert variant={feedback.type === "error" ? "destructive" : "default"} className="py-2">
            <CheckCircle2 className="size-4" />
            <AlertDescription className="font-medium text-xs">{feedback.message}</AlertDescription>
          </Alert>
        )}

        {/* Core 2-column toggle rows */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold">
                <Sparkles className="size-3.5 text-amber-500" aria-hidden="true" />
                <span>تفعيل عبر Gemini التلقائي</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">يستخدم مفتاح Gemini المحفوظ</div>
            </div>
            <Switch
              checked={draft.gemini.enabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, gemini: { ...prev.gemini, enabled: checked } }))
              }
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/25 bg-sky-500/5 p-3">
            <div>
              <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-200">
                <Cloud className="size-3.5 text-sky-600" aria-hidden="true" />
                <span>Cloudflare مجاني (FLUX)</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">حصة يومية مجانية للصور</div>
            </div>
            <Switch
              checked={draft.cloudflare.enabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, cloudflare: { ...prev.cloudflare, enabled: checked } }))
              }
            />
          </div>
        </div>

        {/* Show Cloudflare credentials cleanly ONLY when Cloudflare toggle is ON */}
        {draft.cloudflare.enabled && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 md:grid-cols-2">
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
                placeholder="9f8e7d6c5b4a3210..."
                className="h-8 bg-background font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cf-api-token">Cloudflare API Token</Label>
              <div className="flex gap-1.5">
                <Input
                  id="cf-api-token"
                  type="password"
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  dir="ltr"
                  value={cfTokenInput}
                  onChange={(e) => setCfTokenInput(e.target.value)}
                  placeholder={
                    draft.cloudflare.hasApiToken
                      ? `${draft.cloudflare.apiTokenMask || "••••"} (محفوظ)`
                      : "Workers AI Token"
                  }
                  className="h-8 flex-1 bg-background font-mono text-xs"
                />
                {draft.cloudflare.hasApiToken && (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => void onClearSecret("cloudflareApiToken")}
                    className="text-destructive"
                    aria-label="مسح رمز Cloudflare"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Progressive disclosure for Models, Priority & OpenAI-Compatible */}
        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border bg-muted/10 px-3 py-2 font-semibold text-muted-foreground text-xs transition-colors hover:bg-muted/25 hover:text-foreground">
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>إعدادات متقدمة (الأولوية، النماذج و OpenAI)</span>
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
                  <Label htmlFor="img-studio-active-provider">أولوية المزوّد</Label>
                  <select
                    id="img-studio-active-provider"
                    value={draft.activeProvider}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, activeProvider: e.target.value as ImageStudioProviderId }))
                    }
                    className="h-8 w-full rounded-md border bg-background px-2.5 font-medium text-xs"
                  >
                    <option value="auto">تلقائي ذكي (موصى به)</option>
                    <option value="cloudflare">Cloudflare Workers AI فقط</option>
                    <option value="openai_compatible">OpenAI-Compatible فقط</option>
                    <option value="gemini">Google Gemini فقط</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="cf-model-select">نموذج Cloudflare</Label>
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

              <div className="space-y-2.5 border-t pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold">نقطة OpenAI Images القياسية</span>
                  <Switch
                    checked={draft.openaiCompatible.enabled}
                    onCheckedChange={(checked) =>
                      setDraft((prev) => ({
                        ...prev,
                        openaiCompatible: { ...prev.openaiCompatible, enabled: checked },
                      }))
                    }
                  />
                </div>

                {draft.openaiCompatible.enabled && (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="oai-base-url">Base URL</Label>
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
                          autoComplete="new-password"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          data-form-type="other"
                          dir="ltr"
                          value={oaiKeyInput}
                          onChange={(e) => setOaiKeyInput(e.target.value)}
                          placeholder={
                            draft.openaiCompatible.hasApiKey
                              ? `${draft.openaiCompatible.apiKeyMask || "••••"}`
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
                            aria-label="مسح مفتاح OpenAI"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>

      <CardFooter className="flex justify-end border-t pt-3">
        <Button
          type="button"
          size="sm"
          onClick={() => void handleSubmit()}
          disabled={saving}
          className="gap-1.5 font-bold text-xs"
        >
          {primaryIcon}
          <span>{needsOneClickAutoSetup ? "تفعيل الاستوديو بنقرة واحدة" : "حفظ إعدادات الاستوديو"}</span>
        </Button>
      </CardFooter>
    </Card>
  );
}
