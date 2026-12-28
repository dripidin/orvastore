import { type NextRequest, NextResponse } from "next/server";

import { buildDeterministicVideoGrowthBrief } from "@/lib/ai/growth-brief-generator";
import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";
type GeneratedCopy = { title: string; subtitle: string; description: string; highlights: string[] };

const MAX_COPY_IMAGE_BYTES = 4 * 1024 * 1024;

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

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request)))
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  try {
    let body: {
      mode?: "product_copy" | "video_growth_brief";
      brief?: string;
      images?: string[];
      productName?: string;
      subtitle?: string;
      priceDzd?: number;
      freeShippingBadge?: string | null;
      highlights?: string[];
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json({ success: false, error: "صيغة بيانات الطلب غير صالحة." }, { status: 400 });
    }

    if (body.mode === "video_growth_brief") {
      const candidateName = body.productName?.trim();
      const candidateBrief = body.brief?.trim();
      let resolvedProductName = "منتج ORVA";
      if (candidateName) {
        resolvedProductName = candidateName;
      } else if (candidateBrief) {
        resolvedProductName = candidateBrief;
      }
      const generatedBrief = buildDeterministicVideoGrowthBrief({
        productName: resolvedProductName,
        subtitle: body.subtitle,
        priceDzd: body.priceDzd,
        freeShippingBadge: body.freeShippingBadge,
        highlights: body.highlights,
      });
      return NextResponse.json({ success: true, mode: "video_growth_brief", growthBrief: generatedBrief });
    }

    const settings = await getAdminSettingsInternal();
    if (!settings.geminiAi.enabled || !settings.geminiAi.apiKey)
      return NextResponse.json(
        { success: false, error: "فعّل Orva Agent AI وأضف مفتاح Gemini من الإعدادات أولاً." },
        { status: 424 },
      );
    const brief = (body.brief ?? "").trim();
    if (!brief)
      return NextResponse.json({ success: false, error: "اكتب وصفاً مختصراً للمنتج قبل التوليد." }, { status: 400 });
    const parts: Array<Record<string, unknown>> = [
      {
        text: `حلل صور المنتج مع الوصف التالي، واكتب بيانات متجر عربية دقيقة بدون اختلاق مواصفات غير ظاهرة. أخرج JSON فقط بالشكل {title,subtitle,description,highlights:string[]}. اجعل الوصف عملياً ومناسباً لأدوات الورش في الجزائر، ولا تضف السعر. الوصف الأولي: ${brief}`,
      },
    ];
    const allowedHosts = new Set<string>(["media.orva-store.com", "orva-store.com", "www.orva-store.com"]);
    for (const candidateUrl of [
      process.env.MEDIA_PUBLIC_BASE_URL,
      process.env.NEXT_PUBLIC_APP_URL,
      process.env.APP_URL,
    ]) {
      if (!candidateUrl) continue;
      try {
        allowedHosts.add(new URL(candidateUrl).host);
      } catch {
        // ignore invalid env url
      }
    }
    for (const image of (body.images ?? []).slice(0, 4)) {
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
      if (match && match[2].length <= 5_600_000) {
        parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
        continue;
      }
      try {
        const imageUrl = new URL(image);
        if (imageUrl.protocol !== "https:" || !allowedHosts.has(imageUrl.host)) continue;
        const imageResponse = await fetch(imageUrl, {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });
        const mimeType = imageResponse.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
        if (!imageResponse.ok || !["image/jpeg", "image/png", "image/webp"].includes(mimeType)) continue;
        const bytes = await readResponseBytesWithLimit(imageResponse, MAX_COPY_IMAGE_BYTES);
        if (bytes) {
          parts.push({ inlineData: { mimeType, data: bytes.toString("base64") } });
        }
      } catch {
        /* Ignore images that are not supported by the configured image store. */
      }
    }
    const model =
      settings.geminiAi.model && settings.geminiAi.model !== "auto" ? settings.geminiAi.model : "gemini-2.5-flash";
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-goog-api-key": settings.geminiAi.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0.35, maxOutputTokens: 1600, responseMimeType: "application/json" },
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(45_000),
      },
    );
    const result = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    };
    if (!response.ok) throw new Error(result.error?.message ?? `Gemini returned HTTP ${response.status}`);
    const raw = result.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();
    if (!raw) throw new Error("لم يرجع الوكيل بيانات المنتج.");
    const generated = JSON.parse(raw) as GeneratedCopy;
    if (!generated.title || !generated.description || !Array.isArray(generated.highlights))
      throw new Error("البيانات المولّدة غير مكتملة.");
    return NextResponse.json({ success: true, data: generated });
  } catch (error) {
    console.error("[API /api/store-products/generate-copy] Error:", error);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(error, "تعذر توليد بيانات المنتج") },
      { status: 502 },
    );
  }
}
