import { type NextRequest, NextResponse } from "next/server";

import { DEFAULT_IMAGE_STUDIO_CONFIG } from "@/lib/ai/image-studio-config";
import { dispatchMultiProviderImageGeneration } from "@/lib/ai/image-studio-providers";
import {
  BASE_WHITE_STUDIO_ANGLE,
  buildDeterministicStudioAngles,
  buildImageGenerationPrompt,
  type StudioAngleSuggestion,
} from "@/lib/ai/product-image-studio";
import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { uploadProductImageBuffer } from "@/lib/catalog/server";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_STUDIO_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

async function readResponseBytesWithLimit(res: Response, maxBytes: number): Promise<Buffer | null> {
  const contentLength = res.headers.get("content-length");
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > maxBytes ? null : buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function resolveInlineImagePart(
  imageInput: string,
  originUrl: string,
): Promise<{ mimeType: string; data: string } | null> {
  const clean = imageInput.trim();
  if (!clean) return null;

  const dataMatch = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(clean);
  if (dataMatch && dataMatch[2].length <= 6_000_000) {
    return { mimeType: dataMatch[1], data: dataMatch[2] };
  }

  if (clean.startsWith("//")) {
    return null;
  }

  let fetchUrl: string;
  if (clean.startsWith("/")) {
    const base = new URL(originUrl);
    const resolved = new URL(clean, base.origin);
    if (resolved.origin !== base.origin) {
      return null;
    }
    fetchUrl = resolved.toString();
  } else {
    fetchUrl = await assertSafeExternalHttpsUrl(clean);
  }

  const res = await fetch(fetchUrl, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const mimeType = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_STUDIO_IMAGE_MIMES.has(mimeType)) return null;
  const bytes = await readResponseBytesWithLimit(res, MAX_INLINE_IMAGE_BYTES);
  if (!bytes) return null;
  return { mimeType, data: bytes.toString("base64") };
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: "analyze_angles" | "generate_image";
      productName?: string;
      subtitle?: string;
      imageUrl?: string;
      angleId?: string;
      customIdeaAr?: string;
      angles?: StudioAngleSuggestion[];
    };

    const action = body.action === "generate_image" ? "generate_image" : "analyze_angles";
    const productName = (body.productName ?? "منتج ORVA").trim();
    const deterministic = buildDeterministicStudioAngles({
      productName,
      subtitle: body.subtitle,
    });

    const settings = await getAdminSettingsInternal().catch(() => null);
    const hasGemini = Boolean(settings?.geminiAi?.enabled && settings?.geminiAi?.apiKey);

    if (action === "analyze_angles") {
      if (!hasGemini || !settings?.geminiAi?.apiKey) {
        return NextResponse.json({ success: true, analysis: deterministic });
      }

      try {
        const inlineImg = body.imageUrl
          ? await resolveInlineImagePart(body.imageUrl, request.url).catch(() => null)
          : null;
        const parts: Array<Record<string, unknown>> = [
          {
            text: [
              `حلل صورة واسم المنتج التالي ("${productName}") للسوق الجزائري (الدفع عند الاستلام COD).`,
              "حدّد نوع المنتج واقترح 3 زوايا تصوير تسويقية مبتكرة لرفع نقر الإعلانات والتحويل.",
              "أعد JSON فقط بالشكل: { detectedProductTypeAr: string, angles: [{ id: string, labelAr: string, badgeAr: string, descriptionAr: string, promptEn: string }] }.",
            ].join("\n"),
          },
        ];
        if (inlineImg) {
          parts.push({ inlineData: inlineImg });
        }

        const model =
          settings.geminiAi.model && settings.geminiAi.model !== "auto" ? settings.geminiAi.model : "gemini-2.5-flash";
        const aiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-goog-api-key": settings.geminiAi.apiKey,
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: { temperature: 0.35, maxOutputTokens: 1200, responseMimeType: "application/json" },
            }),
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(20_000),
          },
        );
        if (aiRes.ok) {
          const aiJson = (await aiRes.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = aiJson.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? "")
            .join("")
            .trim();
          if (rawText) {
            const parsed = JSON.parse(rawText) as {
              detectedProductTypeAr?: string;
              angles?: Array<{
                id?: string;
                labelAr?: string;
                badgeAr?: string;
                descriptionAr?: string;
                promptEn?: string;
              }>;
            };
            const sanitizedAngles: StudioAngleSuggestion[] = [BASE_WHITE_STUDIO_ANGLE];
            for (const [idx, item] of (parsed.angles ?? []).slice(0, 4).entries()) {
              if (!item?.labelAr || !item?.promptEn) continue;
              if (item.id === "pure_white_studio") continue;
              sanitizedAngles.push({
                id:
                  String(item.id ?? `ai_angle_${idx + 1}`)
                    .replace(/[^A-Za-z0-9_-]/g, "")
                    .slice(0, 40) || `ai_angle_${idx + 1}`,
                labelAr: String(item.labelAr).replace(/[<>]/g, "").slice(0, 80),
                badgeAr: String(item.badgeAr ?? "اقتراح AI")
                  .replace(/[<>]/g, "")
                  .slice(0, 40),
                descriptionAr: String(item.descriptionAr ?? "")
                  .replace(/[<>]/g, "")
                  .slice(0, 200),
                promptEn: String(item.promptEn).replace(/[<>]/g, "").slice(0, 500),
                isWhiteStudio: false,
              });
            }
            if (sanitizedAngles.length > 1) {
              return NextResponse.json({
                success: true,
                analysis: {
                  source: "gemini_vision",
                  detectedProductTypeAr: String(parsed.detectedProductTypeAr ?? deterministic.detectedProductTypeAr)
                    .replace(/[<>]/g, "")
                    .slice(0, 100),
                  angles: sanitizedAngles,
                  customIdeaPlaceholderAr: deterministic.customIdeaPlaceholderAr,
                },
              });
            }
          }
        }
      } catch {
        // Fallback smoothly to deterministic angle presets
      }

      return NextResponse.json({ success: true, analysis: deterministic });
    }

    // action === "generate_image"
    const angleId = (body.angleId ?? "pure_white_studio").trim();
    const { promptText, angleUsed } = buildImageGenerationPrompt({
      productName,
      angleId,
      customIdeaAr: body.customIdeaAr,
      availableAngles: body.angles ?? deterministic.angles,
    });

    const inlineRef = body.imageUrl ? await resolveInlineImagePart(body.imageUrl, request.url).catch(() => null) : null;
    const outcome = await dispatchMultiProviderImageGeneration({
      config: settings?.imageStudio ?? DEFAULT_IMAGE_STUDIO_CONFIG,
      geminiApiKey: hasGemini ? settings?.geminiAi?.apiKey : "",
      prompt: promptText,
      referenceImage: inlineRef,
    });

    if (!outcome.ok || !outcome.imageBuffer) {
      return NextResponse.json({
        success: true,
        generatedImageUrl: null,
        requiresApiKey: outcome.requiresPaidOrAltProvider,
        providerUsed: outcome.providerUsed ?? null,
        modelUsed: outcome.modelUsed ?? null,
        angleUsed,
        studioPromptUsed: promptText,
        noticeAr: outcome.requiresPaidOrAltProvider
          ? `نموذج الصور الحالي غير متاح على هذه الخطة (${outcome.error ?? "quota"}). فعّل Cloudflare Workers AI مجاناً من الإعدادات → الذكاء الاصطناعي، أو فعّل خلفية الاستوديو البيضاء للمعرض مباشرة.`
          : `تعذر توليد الصورة (${outcome.error ?? "خطأ غير متوقع"}). تم تجهيز البرومبت الاحترافي ويمكنك تفعيل خلفية الاستوديو البيضاء فوراً.`,
      });
    }

    const rawMime = (outcome.mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    const mime = ALLOWED_STUDIO_IMAGE_MIMES.has(rawMime) ? rawMime : "image/png";
    try {
      const uploaded = await uploadProductImageBuffer(outcome.imageBuffer, `${angleId}-${Date.now()}`, mime);
      return NextResponse.json({
        success: true,
        generatedImageUrl: uploaded.url,
        provider: uploaded.provider,
        providerUsed: outcome.providerUsed,
        modelUsed: outcome.modelUsed,
        angleUsed,
        studioPromptUsed: promptText,
      });
    } catch {
      const dataUrl = `data:${mime};base64,${outcome.imageBuffer.toString("base64")}`;
      return NextResponse.json({
        success: true,
        generatedImageUrl: dataUrl,
        provider: "inline_data_fallback",
        providerUsed: outcome.providerUsed,
        modelUsed: outcome.modelUsed,
        angleUsed,
        studioPromptUsed: promptText,
      });
    }
  } catch (err: unknown) {
    console.error("[API /api/store-products/image-studio] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "خطأ غير متوقع في استوديو الصور.") },
      { status: 400 },
    );
  }
}
