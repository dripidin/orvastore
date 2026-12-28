/**
 * ORVA Store — Multi-Provider AI Image Studio Adapter
 *
 * Dispatches image generation/editing cleanly across official APIs:
 * 1. Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell`, `flux-2-dev`, `flux-2-klein-4b`, SDXL)
 * 2. Official OpenAI-Compatible `/v1/images/generations` & `/v1/images/edits` (SSRF-guarded)
 * 3. Google Gemini Image API (Paid Tier-1)
 *
 * Scoped cleanly via config for future EcoDrip SaaS multi-tenant image quota control.
 */

import type { ImageStudioProviderConfig, ImageStudioProviderId } from "@/lib/ai/image-studio-config";
import { assertSafeExternalHttpsUrl } from "@/lib/security/url-guard";

const MAX_PROVIDER_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_REDIRECT_HOPS = 2;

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

async function fetchSafeImageWithRedirects(initialUrl: string): Promise<Response | null> {
  let currentUrl = await assertSafeExternalHttpsUrl(initialUrl);
  for (let hop = 0; hop <= MAX_IMAGE_REDIRECT_HOPS; hop += 1) {
    const res = await fetch(currentUrl, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hop === MAX_IMAGE_REDIRECT_HOPS) {
        return null;
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeExternalHttpsUrl(nextUrl);
      continue;
    }
    return res;
  }
  return null;
}

export interface InlineImageReference {
  mimeType: string;
  data: string; // base64
}

export interface ImageGenerationOutcome {
  ok: boolean;
  providerUsed?: Exclude<ImageStudioProviderId, "auto">;
  modelUsed?: string;
  imageBuffer?: Buffer;
  mimeType?: string;
  error?: string;
  requiresPaidOrAltProvider?: boolean;
}

export function resolveProviderOrder(params: {
  config: ImageStudioProviderConfig;
  hasGeminiKey: boolean;
}): Array<Exclude<ImageStudioProviderId, "auto">> {
  const { config, hasGeminiKey } = params;
  const cfReady = Boolean(config.cloudflare.enabled && config.cloudflare.accountId && config.cloudflare.apiToken);
  const oaiReady = Boolean(
    config.openaiCompatible.enabled && config.openaiCompatible.baseUrl && config.openaiCompatible.apiKey,
  );
  const gemReady = Boolean(config.gemini.enabled && hasGeminiKey);

  if (config.activeProvider === "cloudflare") {
    return cfReady ? ["cloudflare"] : [];
  }
  if (config.activeProvider === "openai_compatible") {
    return oaiReady ? ["openai_compatible"] : [];
  }
  if (config.activeProvider === "gemini") {
    return gemReady ? ["gemini"] : [];
  }

  // "auto": prioritize free/low-cost Cloudflare Workers AI first -> OpenAI-Compatible -> Gemini
  const order: Array<Exclude<ImageStudioProviderId, "auto">> = [];
  if (cfReady) order.push("cloudflare");
  if (oaiReady) order.push("openai_compatible");
  if (gemReady) order.push("gemini");
  return order;
}

export async function generateViaCloudflareWorkersAi(params: {
  accountId: string;
  apiToken: string;
  model: string;
  prompt: string;
  referenceImage?: InlineImageReference | null;
}): Promise<ImageGenerationOutcome> {
  const cleanAccount = params.accountId.trim();
  const cleanToken = params.apiToken.trim();
  if (!/^[a-f0-9]{16,64}$/i.test(cleanAccount) || !cleanToken) {
    return {
      ok: false,
      providerUsed: "cloudflare",
      modelUsed: params.model,
      error: "بيانات Cloudflare (Account ID أو API Token) غير مكتملة.",
    };
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${cleanAccount}/ai/run/${params.model}`;
  await assertSafeExternalHttpsUrl(endpoint);

  const isFlux2 = params.model.includes("flux-2");

  try {
    let response: Response;
    if (isFlux2) {
      const form = new FormData();
      form.append("prompt", params.prompt.slice(0, 2000));
      form.append("width", "1024");
      form.append("height", "1024");
      if (params.referenceImage?.data) {
        const bytes = Buffer.from(params.referenceImage.data, "base64");
        const ext = params.referenceImage.mimeType.includes("png") ? "png" : "jpg";
        form.append("input_image_0", new Blob([bytes], { type: params.referenceImage.mimeType }), `product.${ext}`);
      }
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cleanToken}`,
        },
        body: form,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
    } else {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt: params.prompt.slice(0, 2000),
          num_steps: params.model.includes("schnell") ? 4 : 20,
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!response.ok) {
      const errJson = (await response.json().catch(() => null)) as {
        errors?: Array<{ message?: string }>;
      } | null;
      const errMsg = errJson?.errors?.[0]?.message ?? `Cloudflare HTTP ${response.status}`;
      return {
        ok: false,
        providerUsed: "cloudflare",
        modelUsed: params.model,
        error: errMsg,
      };
    }

    if (contentType.startsWith("image/")) {
      const bytes = await readResponseBytesWithLimit(response, MAX_PROVIDER_IMAGE_BYTES);
      if (!bytes) {
        return {
          ok: false,
          providerUsed: "cloudflare",
          modelUsed: params.model,
          error: "تجاوزت الصورة المستلمة الحد الأقصى للحجم المسموح به.",
        };
      }
      return {
        ok: true,
        providerUsed: "cloudflare",
        modelUsed: params.model,
        imageBuffer: bytes,
        mimeType: contentType.split(";")[0] || "image/png",
      };
    }

    const json = (await response.json().catch(() => null)) as {
      success?: boolean;
      result?: { image?: string };
      errors?: Array<{ message?: string }>;
    } | null;

    const base64Image = json?.result?.image?.trim();
    if (!base64Image) {
      return {
        ok: false,
        providerUsed: "cloudflare",
        modelUsed: params.model,
        error: json?.errors?.[0]?.message ?? "لم يرجع Cloudflare صورة base64 صالحة.",
      };
    }

    return {
      ok: true,
      providerUsed: "cloudflare",
      modelUsed: params.model,
      imageBuffer: Buffer.from(base64Image, "base64"),
      mimeType: "image/jpeg",
    };
  } catch (err: unknown) {
    return {
      ok: false,
      providerUsed: "cloudflare",
      modelUsed: params.model,
      error: err instanceof Error ? err.message : "تعذر الاتصال بـ Cloudflare Workers AI.",
    };
  }
}

export async function generateViaOpenAiCompatible(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  prompt: string;
  referenceImage?: InlineImageReference | null;
}): Promise<ImageGenerationOutcome> {
  const cleanBase = params.baseUrl.trim().replace(/\/+$/, "");
  await assertSafeExternalHttpsUrl(cleanBase);

  const hasV1 = cleanBase.endsWith("/v1");
  const genUrl = `${cleanBase}${hasV1 ? "" : "/v1"}/images/generations`;
  const editUrl = `${cleanBase}${hasV1 ? "" : "/v1"}/images/edits`;

  try {
    let response: Response;
    if (params.referenceImage?.data) {
      const form = new FormData();
      form.append("model", params.model);
      form.append("prompt", params.prompt.slice(0, 2000));
      form.append("size", "1024x1024");
      form.append("response_format", "b64_json");
      const bytes = Buffer.from(params.referenceImage.data, "base64");
      const ext = params.referenceImage.mimeType.includes("png") ? "png" : "jpg";
      form.append("image", new Blob([bytes], { type: params.referenceImage.mimeType }), `product.${ext}`);

      response = await fetch(editUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${params.apiKey}` },
        body: form,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });

      // Fallback to text generation endpoint if the partner endpoint does not support /images/edits
      if (response.status === 404 || response.status === 405) {
        response = await fetch(genUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${params.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: params.model,
            prompt: params.prompt.slice(0, 2000),
            size: "1024x1024",
            response_format: "b64_json",
          }),
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(60_000),
        });
      }
    } else {
      response = await fetch(genUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: params.model,
          prompt: params.prompt.slice(0, 2000),
          size: "1024x1024",
          response_format: "b64_json",
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
    }

    const payload = (await response.json().catch(() => null)) as {
      data?: Array<{ b64_json?: string; url?: string }>;
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      return {
        ok: false,
        providerUsed: "openai_compatible",
        modelUsed: params.model,
        error: payload?.error?.message ?? `Images API HTTP ${response.status}`,
      };
    }

    const first = payload?.data?.[0];
    if (first?.b64_json) {
      return {
        ok: true,
        providerUsed: "openai_compatible",
        modelUsed: params.model,
        imageBuffer: Buffer.from(first.b64_json, "base64"),
        mimeType: "image/png",
      };
    }

    if (first?.url) {
      const imgRes = await fetchSafeImageWithRedirects(first.url);
      if (imgRes?.ok) {
        const bytes = await readResponseBytesWithLimit(imgRes, MAX_PROVIDER_IMAGE_BYTES);
        if (!bytes) {
          return {
            ok: false,
            providerUsed: "openai_compatible",
            modelUsed: params.model,
            error: "تجاوزت الصورة المستلمة الحد الأقصى للحجم المسموح به.",
          };
        }
        return {
          ok: true,
          providerUsed: "openai_compatible",
          modelUsed: params.model,
          imageBuffer: bytes,
          mimeType: imgRes.headers.get("content-type")?.split(";")[0] ?? "image/png",
        };
      }
    }

    return {
      ok: false,
      providerUsed: "openai_compatible",
      modelUsed: params.model,
      error: "لم يرجع المزود صورة صالحة.",
    };
  } catch (err: unknown) {
    return {
      ok: false,
      providerUsed: "openai_compatible",
      modelUsed: params.model,
      error: err instanceof Error ? err.message : "تعذر الاتصال بنقطة الصور القياسية.",
    };
  }
}

export async function generateViaGeminiImage(params: {
  apiKey: string;
  model: string;
  prompt: string;
  referenceImage?: InlineImageReference | null;
}): Promise<ImageGenerationOutcome> {
  const parts: Array<Record<string, unknown>> = [{ text: params.prompt }];
  if (params.referenceImage?.data) {
    parts.push({ inlineData: params.referenceImage });
  }

  try {
    const genRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-goog-api-key": params.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(45_000),
      },
    );

    if (!genRes.ok) {
      const errBody = (await genRes.json().catch(() => ({}))) as { error?: { message?: string } };
      const msg = errBody?.error?.message ?? `HTTP ${genRes.status}`;
      return {
        ok: false,
        providerUsed: "gemini",
        modelUsed: params.model,
        error: msg,
        requiresPaidOrAltProvider: msg.includes("limit: 0") || genRes.status === 429,
      };
    }

    const genJson = (await genRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
      }>;
    };
    const imagePart = genJson.candidates?.[0]?.content?.parts?.find((p) => Boolean(p.inlineData?.data));
    if (!imagePart?.inlineData?.data) {
      return {
        ok: false,
        providerUsed: "gemini",
        modelUsed: params.model,
        error: "لم يرجع Gemini صورة مرفقة.",
      };
    }

    return {
      ok: true,
      providerUsed: "gemini",
      modelUsed: params.model,
      imageBuffer: Buffer.from(imagePart.inlineData.data, "base64"),
      mimeType: imagePart.inlineData.mimeType || "image/png",
    };
  } catch (err: unknown) {
    return {
      ok: false,
      providerUsed: "gemini",
      modelUsed: params.model,
      error: err instanceof Error ? err.message : "تعذر الاتصال بـ Gemini.",
    };
  }
}

export async function dispatchMultiProviderImageGeneration(params: {
  config: ImageStudioProviderConfig;
  geminiApiKey?: string;
  prompt: string;
  referenceImage?: InlineImageReference | null;
}): Promise<ImageGenerationOutcome> {
  const order = resolveProviderOrder({
    config: params.config,
    hasGeminiKey: Boolean(params.geminiApiKey?.trim()),
  });

  if (order.length === 0) {
    return {
      ok: false,
      requiresPaidOrAltProvider: true,
      error: "لا يوجد مزوّد صور مُفعّل. فعّل Cloudflare Workers AI مجاناً من إعدادات الذكاء الاصطناعي.",
    };
  }

  let lastFailure: ImageGenerationOutcome | null = null;
  for (const provider of order) {
    let outcome: ImageGenerationOutcome;
    if (provider === "cloudflare") {
      outcome = await generateViaCloudflareWorkersAi({
        accountId: params.config.cloudflare.accountId,
        apiToken: params.config.cloudflare.apiToken ?? "",
        model: params.config.cloudflare.model,
        prompt: params.prompt,
        referenceImage: params.referenceImage,
      });
    } else if (provider === "openai_compatible") {
      outcome = await generateViaOpenAiCompatible({
        baseUrl: params.config.openaiCompatible.baseUrl,
        apiKey: params.config.openaiCompatible.apiKey ?? "",
        model: params.config.openaiCompatible.model,
        prompt: params.prompt,
        referenceImage: params.referenceImage,
      });
    } else {
      outcome = await generateViaGeminiImage({
        apiKey: params.geminiApiKey ?? "",
        model: process.env.GEMINI_IMAGE_MODEL?.trim() || params.config.gemini.model || "gemini-2.5-flash-image",
        prompt: params.prompt,
        referenceImage: params.referenceImage,
      });
    }

    if (outcome.ok && outcome.imageBuffer) {
      return outcome;
    }
    lastFailure = outcome;
  }

  return lastFailure ?? { ok: false, error: "تعذر توليد الصورة من جميع المزودين." };
}
