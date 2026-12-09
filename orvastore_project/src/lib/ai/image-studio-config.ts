/**
 * ORVA Store — Client-Safe Multi-Provider AI Image Studio Configuration
 *
 * Supports official sanctioned providers only:
 * - Cloudflare Workers AI (Free daily Neurons allowance; FLUX.1 schnell & FLUX.2 image-to-image)
 * - OpenAI-Compatible Official Endpoint (/v1/images/generations & /v1/images/edits)
 * - Google Gemini Image API (Paid Tier-1)
 *
 * Kept free of Node built-ins / DB clients so Next.js client components bundle cleanly.
 */

export type ImageStudioProviderId = "auto" | "cloudflare" | "openai_compatible" | "gemini";

export const CLOUDFLARE_IMAGE_MODELS = [
  {
    id: "@cf/black-forest-labs/flux-1-schnell",
    labelAr: "FLUX.1 Schnell (سريع — توليد من الوصف مجاناً)",
    supportsReferenceImage: false,
  },
  {
    id: "@cf/black-forest-labs/flux-2-dev",
    labelAr: "FLUX.2 Dev (يدعم صورة المنتج المرجعية والتعديل)",
    supportsReferenceImage: true,
  },
  {
    id: "@cf/black-forest-labs/flux-2-klein-4b",
    labelAr: "FLUX.2 Klein 4B (سريع ويدعم الصورة المرجعية)",
    supportsReferenceImage: true,
  },
  {
    id: "@cf/stabilityai/stable-diffusion-xl-base-1.0",
    labelAr: "Stable Diffusion XL 1.0 (استوديو قياسي)",
    supportsReferenceImage: false,
  },
] as const;

export interface ImageStudioProviderConfig {
  activeProvider: ImageStudioProviderId;
  cloudflare: {
    enabled: boolean;
    accountId: string;
    model: string;
    apiToken?: string;
    hasApiToken?: boolean;
    apiTokenMask?: string;
  };
  openaiCompatible: {
    enabled: boolean;
    baseUrl: string;
    model: string;
    apiKey?: string;
    hasApiKey?: boolean;
    apiKeyMask?: string;
  };
  gemini: {
    enabled: boolean;
    model: string;
  };
}

export const DEFAULT_IMAGE_STUDIO_CONFIG: ImageStudioProviderConfig = {
  activeProvider: "auto",
  cloudflare: {
    enabled: false,
    accountId: "",
    model: "@cf/black-forest-labs/flux-1-schnell",
    apiToken: "",
    hasApiToken: false,
    apiTokenMask: "",
  },
  openaiCompatible: {
    enabled: false,
    baseUrl: "",
    model: "gpt-image-1",
    apiKey: "",
    hasApiKey: false,
    apiKeyMask: "",
  },
  gemini: {
    enabled: true,
    model: "gemini-2.5-flash-image",
  },
};

function cleanPlain(raw: unknown, fallback: string, maxLen = 160): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[<>]/g, "").trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function cleanHttpsBaseUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return "";
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function sanitizeImageStudioConfig(
  raw: unknown,
  fallback: ImageStudioProviderConfig = DEFAULT_IMAGE_STUDIO_CONFIG,
): ImageStudioProviderConfig {
  if (!raw || typeof raw !== "object") {
    return {
      activeProvider: fallback.activeProvider,
      cloudflare: { ...fallback.cloudflare },
      openaiCompatible: { ...fallback.openaiCompatible },
      gemini: { ...fallback.gemini },
    };
  }

  const obj = raw as Record<string, unknown>;
  const providerRaw = typeof obj.activeProvider === "string" ? obj.activeProvider.trim() : fallback.activeProvider;
  const activeProvider: ImageStudioProviderId =
    providerRaw === "cloudflare" ||
    providerRaw === "openai_compatible" ||
    providerRaw === "gemini" ||
    providerRaw === "auto"
      ? providerRaw
      : fallback.activeProvider;

  const cf = obj.cloudflare && typeof obj.cloudflare === "object" ? (obj.cloudflare as Record<string, unknown>) : {};
  const cfModelRaw = cleanPlain(cf.model, fallback.cloudflare.model, 120);
  const cfModel = /^@[a-z0-9_-]+\/[a-z0-9._/-]+$/i.test(cfModelRaw) ? cfModelRaw : fallback.cloudflare.model;
  const cfAccountRaw = typeof cf.accountId === "string" ? cf.accountId.trim() : fallback.cloudflare.accountId;
  const cfAccount = /^[a-f0-9]{0,64}$/i.test(cfAccountRaw) ? cfAccountRaw : fallback.cloudflare.accountId;
  const cfToken = typeof cf.apiToken === "string" ? cf.apiToken.trim() : (fallback.cloudflare.apiToken ?? "");

  const oai =
    obj.openaiCompatible && typeof obj.openaiCompatible === "object"
      ? (obj.openaiCompatible as Record<string, unknown>)
      : {};
  const oaiBase = oai.baseUrl !== undefined ? cleanHttpsBaseUrl(oai.baseUrl) : fallback.openaiCompatible.baseUrl;
  const oaiModel = cleanPlain(oai.model, fallback.openaiCompatible.model, 100);
  const oaiKey = typeof oai.apiKey === "string" ? oai.apiKey.trim() : (fallback.openaiCompatible.apiKey ?? "");

  const gem = obj.gemini && typeof obj.gemini === "object" ? (obj.gemini as Record<string, unknown>) : {};
  const gemModelRaw = cleanPlain(gem.model, fallback.gemini.model, 100);
  const gemModel = /^[A-Za-z0-9._-]+$/.test(gemModelRaw) ? gemModelRaw : fallback.gemini.model;

  return {
    activeProvider,
    cloudflare: {
      enabled: cf.enabled !== undefined ? Boolean(cf.enabled) : fallback.cloudflare.enabled,
      accountId: cfAccount,
      model: cfModel,
      apiToken: cfToken,
      hasApiToken: Boolean(cfToken || fallback.cloudflare.hasApiToken),
      apiTokenMask: typeof cf.apiTokenMask === "string" ? cf.apiTokenMask : (fallback.cloudflare.apiTokenMask ?? ""),
    },
    openaiCompatible: {
      enabled: oai.enabled !== undefined ? Boolean(oai.enabled) : fallback.openaiCompatible.enabled,
      baseUrl: oaiBase,
      model: oaiModel,
      apiKey: oaiKey,
      hasApiKey: Boolean(oaiKey || fallback.openaiCompatible.hasApiKey),
      apiKeyMask: typeof oai.apiKeyMask === "string" ? oai.apiKeyMask : (fallback.openaiCompatible.apiKeyMask ?? ""),
    },
    gemini: {
      enabled: gem.enabled !== undefined ? Boolean(gem.enabled) : fallback.gemini.enabled,
      model: gemModel,
    },
  };
}
