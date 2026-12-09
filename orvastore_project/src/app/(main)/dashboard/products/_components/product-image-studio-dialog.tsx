"use client";

import * as React from "react";

import { Camera, Check, CheckCircle2, ImagePlus, Loader2, Sparkles, Wand2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { StudioAngleAnalysisResult, StudioAngleSuggestion } from "@/lib/ai/product-image-studio";
import { orvaFetch } from "@/lib/orva-api";

interface ProductImageStudioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string;
  subtitle?: string;
  sourceImageUrl: string;
  onAddImage: (url: string, options?: { enableWhiteStudio?: boolean }) => void;
}

export function ProductImageStudioDialog({
  open,
  onOpenChange,
  productName,
  subtitle,
  sourceImageUrl,
  onAddImage,
}: ProductImageStudioDialogProps) {
  const [analyzing, setAnalyzing] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [analysis, setAnalysis] = React.useState<StudioAngleAnalysisResult | null>(null);
  const [selectedAngleId, setSelectedAngleId] = React.useState<string>("pure_white_studio");
  const [customIdeaAr, setCustomIdeaAr] = React.useState("");
  const [generatedUrl, setGeneratedUrl] = React.useState<string | null>(null);
  const [studioPromptUsed, setStudioPromptUsed] = React.useState<string | null>(null);
  const [providerLabel, setProviderLabel] = React.useState<string | null>(null);
  const [needsProviderSetup, setNeedsProviderSetup] = React.useState(false);
  const [notice, setNotice] = React.useState<{ type: "success" | "info" | "error"; text: string } | null>(null);

  const runAngleAnalysis = React.useCallback(async () => {
    setAnalyzing(true);
    setNotice(null);
    try {
      const res = await orvaFetch("/api/store-products/image-studio/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "analyze_angles",
          productName,
          subtitle,
          imageUrl: sourceImageUrl,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        analysis?: StudioAngleAnalysisResult;
      } | null;
      if (!res.ok || !data?.success || !data.analysis) {
        throw new Error(data?.error ?? "تعذر تحليل صورة المنتج.");
      }
      setAnalysis(data.analysis);
      setSelectedAngleId(data.analysis.angles[0]?.id ?? "pure_white_studio");
    } catch (err: unknown) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "فشل تحليل الزوايا التسويقية.",
      });
    } finally {
      setAnalyzing(false);
    }
  }, [productName, sourceImageUrl, subtitle]);

  React.useEffect(() => {
    if (open) {
      setGeneratedUrl(null);
      setNotice(null);
      void runAngleAnalysis();
    }
  }, [open, runAngleAnalysis]);

  const handleGenerate = async () => {
    setGenerating(true);
    setNotice(null);
    setProviderLabel(null);
    setNeedsProviderSetup(false);
    try {
      const res = await orvaFetch("/api/store-products/image-studio/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_image",
          productName,
          subtitle,
          imageUrl: sourceImageUrl,
          angleId: selectedAngleId,
          customIdeaAr: customIdeaAr.trim(),
          angles: analysis?.angles,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        generatedImageUrl?: string | null;
        providerUsed?: string | null;
        modelUsed?: string | null;
        requiresApiKey?: boolean;
        studioPromptUsed?: string;
        noticeAr?: string;
      } | null;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error ?? "تعذر إنشاء الصورة.");
      }
      setStudioPromptUsed(data.studioPromptUsed ?? null);
      if (data.providerUsed) {
        setProviderLabel(`${data.providerUsed}${data.modelUsed ? ` · ${data.modelUsed}` : ""}`);
      }
      setNeedsProviderSetup(Boolean(data.requiresApiKey));
      if (data.generatedImageUrl) {
        setGeneratedUrl(data.generatedImageUrl);
        setNotice({ type: "success", text: "تم إنشاء الصورة التسويقية بنجاح! راجعها ثم أضفها للمنتج." });
      } else {
        setNotice({
          type: "info",
          text:
            data.noticeAr ??
            "تم تجهيز البرومبت الاحترافي — يمكنك تفعيل Cloudflare Workers AI مجاناً أو تطبيق خلفية الاستوديو البيضاء مباشرة.",
        });
      }
    } catch (err: unknown) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "حدث خطأ أثناء معالجة الصورة.",
      });
    } finally {
      setGenerating(false);
    }
  };

  const angles: StudioAngleSuggestion[] = analysis?.angles ?? [];
  const selectedAngle = angles.find((a) => a.id === selectedAngleId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="size-5 text-primary" />
            <span>استوديو الصور التسويقية بالذكاء الاصطناعي</span>
          </DialogTitle>
          <DialogDescription>
            يفحص الوكيل صورة المنتج ويقترح زوايا تسويقية (مع خيار خلفية الاستوديو البيضاء الاحترافية) أو يطبق فكرتك
            الخاصة.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {notice && (
            <Alert variant={notice.type === "error" ? "destructive" : "default"}>
              <AlertTitle className="text-xs font-bold flex items-center justify-between gap-2">
                <span>
                  {notice.type === "success" ? "تم الإنشاء" : notice.type === "info" ? "ملاحظة الاستوديو" : "تنبيه"}
                </span>
                {providerLabel && (
                  <Badge variant="outline" className="font-mono text-[10px]" dir="ltr">
                    {providerLabel}
                  </Badge>
                )}
              </AlertTitle>
              <AlertDescription className="text-xs space-y-2">
                <p>{notice.text}</p>
                {needsProviderSetup && (
                  <a
                    href="/dashboard/settings?tab=gemini"
                    className="inline-flex items-center font-bold text-primary underline underline-offset-2"
                  >
                    ضبط Cloudflare Workers AI المجاني من الإعدادات ←
                  </a>
                )}
              </AlertDescription>
            </Alert>
          )}

          {/* Product inspection header + Reference image preview */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-4 space-y-2">
              <div className="text-xs font-bold">الصورة المرجعية الحالية</div>
              <div
                className={`relative aspect-square overflow-hidden rounded-xl border p-3 flex items-center justify-center ${
                  selectedAngle?.isWhiteStudio ? "bg-white ring-1 ring-slate-200" : "bg-muted/20"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={generatedUrl ?? sourceImageUrl}
                  alt={productName}
                  className="max-h-full max-w-full object-contain"
                />
                {selectedAngle?.isWhiteStudio && (
                  <Badge className="absolute top-2 right-2 bg-white/95 text-slate-900 border border-slate-200 text-[10px]">
                    معاينة ستوديو بيضاء
                  </Badge>
                )}
              </div>
              {generatedUrl && (
                <Button
                  type="button"
                  size="sm"
                  className="w-full gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => {
                    onAddImage(generatedUrl, { enableWhiteStudio: selectedAngle?.isWhiteStudio });
                    onOpenChange(false);
                  }}
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>اعتماد وإضافة الصورة للمنتج</span>
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full gap-1.5 text-xs"
                onClick={() => {
                  onAddImage(sourceImageUrl, { enableWhiteStudio: true });
                  onOpenChange(false);
                }}
              >
                <Sparkles className="size-3.5 text-amber-500" />
                <span>تفعيل خلفية الاستوديو البيضاء للمعرض</span>
              </Button>
            </div>

            <div className="md:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2">
                <div className="text-xs">
                  <span className="text-muted-foreground">نوع المنتج المكتشف: </span>
                  <span className="font-bold">
                    {analyzing ? "جاري فحص الصورة..." : (analysis?.detectedProductTypeAr ?? productName)}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void runAngleAnalysis()}
                  disabled={analyzing}
                  className="h-7 gap-1 text-[11px]"
                >
                  {analyzing ? <Loader2 className="size-3 animate-spin" /> : <Wand2 className="size-3" />}
                  إعادة التحليل
                </Button>
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold">اختر الزاوية التسويقية المقترحة:</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {angles.map((angle) => {
                    const active = selectedAngleId === angle.id;
                    return (
                      <button
                        key={angle.id}
                        type="button"
                        onClick={() => setSelectedAngleId(angle.id)}
                        className={`rounded-xl border p-3 text-right transition ${
                          active
                            ? "border-2 border-primary bg-primary/5 shadow-xs"
                            : "border-border bg-background hover:border-primary/40"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-xs">{angle.labelAr}</span>
                          {active && <Check className="size-3.5 text-primary shrink-0" />}
                        </div>
                        <Badge variant="secondary" className="mt-1 text-[10px]">
                          {angle.badgeAr}
                        </Badge>
                        <p className="mt-1.5 text-[11px] text-muted-foreground leading-relaxed">
                          {angle.descriptionAr}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="studio-custom-idea" className="text-xs font-bold">
                  أو اكتب فكرتك الخاصة للصورة (يرسلها النظام مباشرة للوكيل):
                </Label>
                <Textarea
                  id="studio-custom-idea"
                  value={customIdeaAr}
                  onChange={(e) => setCustomIdeaAr(e.target.value)}
                  rows={2}
                  placeholder={
                    analysis?.customIdeaPlaceholderAr ??
                    "مثال: اعرض المنتج مع ملحقاته فوق خلفية بيضاء مع ظل واقعي وإضاءة احترافية..."
                  }
                  className="text-xs"
                />
              </div>

              {studioPromptUsed && (
                <div className="rounded-lg border bg-muted/20 p-2.5 text-[11px] text-muted-foreground" dir="ltr">
                  <div className="font-bold text-foreground mb-0.5">Studio Prompt Generated:</div>
                  <div className="font-mono break-words">{studioPromptUsed}</div>
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            إغلاق
          </Button>
          <Button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating}
            className="gap-1.5 font-bold"
          >
            {generating ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            <span>{generating ? "جارٍ إنشاء الصورة..." : "توليد الصورة بالزاوية المختارة"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
