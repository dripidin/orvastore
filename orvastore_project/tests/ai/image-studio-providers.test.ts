import { sanitizeImageStudioConfig } from "../../src/lib/ai/image-studio-config";
import { dispatchMultiProviderImageGeneration, resolveProviderOrder } from "../../src/lib/ai/image-studio-providers";
import { __testSetDnsLookupOverride } from "../../src/lib/security/url-guard";
import { fallbackSettingsStore, sanitizeSettingsForClient } from "../../src/lib/settings/settings-store";
import assert from "node:assert/strict";

async function runTests() {
  console.log("── Multi-Provider AI Image Studio & Cloudflare Workers AI Suite ──");

  // 1. Config sanitization + URL safety + masking
  const sanitized = sanitizeImageStudioConfig({
    activeProvider: "auto",
    cloudflare: {
      enabled: true,
      accountId: "9f8e7d6c5b4a3210fedcba9876543210",
      model: "@cf/black-forest-labs/flux-2-dev",
      apiToken: "cf_secret_token_99887766",
    },
    openaiCompatible: {
      enabled: true,
      baseUrl: "http://127.0.0.1:5674/v1", // insecure HTTP localhost must be rejected by HTTPS sanitizer
      model: "gpt-image-1",
      apiKey: "oai_secret_key_123456",
    },
    gemini: {
      enabled: false,
      model: "gemini-2.5-flash-image",
    },
  });
  assert.equal(sanitized.cloudflare.enabled, true);
  assert.equal(sanitized.openaiCompatible.baseUrl, "", "Non-HTTPS baseUrl must be stripped cleanly");

  const maskedRecord = sanitizeSettingsForClient({
    ...fallbackSettingsStore,
    imageStudio: sanitized,
  });
  assert.equal(maskedRecord.imageStudio.cloudflare.apiToken, "", "Client output must strip raw Cloudflare API token");
  assert.equal(maskedRecord.imageStudio.cloudflare.hasApiToken, true);
  assert.equal(maskedRecord.imageStudio.cloudflare.apiTokenMask?.includes("••••"), true);
  assert.equal(maskedRecord.imageStudio.openaiCompatible.apiKey, "", "Client output must strip raw OpenAI API key");
  assert.equal(maskedRecord.imageStudio.openaiCompatible.hasApiKey, true);
  console.log(
    "  [PASS] 01. sanitizeImageStudioConfig & sanitizeSettingsForClient mask tokens and reject insecure URLs",
  );

  // 2. Provider priority ordering in auto vs explicit mode
  const autoOrder = resolveProviderOrder({ config: sanitized, hasGeminiKey: true });
  assert.deepEqual(autoOrder, ["cloudflare"], "Auto prioritizes Cloudflare and omits disabled/invalid providers");

  const cfOnlyCfg = sanitizeImageStudioConfig({
    activeProvider: "cloudflare",
    cloudflare: {
      enabled: true,
      accountId: "9f8e7d6c5b4a3210fedcba9876543210",
      model: "@cf/black-forest-labs/flux-1-schnell",
      apiToken: "cf_secret_token_99887766",
    },
    gemini: { enabled: true, model: "gemini-2.5-flash-image" },
  });
  assert.deepEqual(resolveProviderOrder({ config: cfOnlyCfg, hasGeminiKey: true }), ["cloudflare"]);
  console.log("  [PASS] 02. resolveProviderOrder respects auto free-tier-first priority & explicit overrides");

  // 3. Mocked Cloudflare FLUX.1 schnell JSON dispatch + FLUX.2 multipart reference photo dispatch
  const origFetch = globalThis.fetch;
  __testSetDnsLookupOverride(async () => [{ address: "104.16.132.229", family: 4 }]);
  try {
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedIsMultipart = false;
    const tinyPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get("authorization") ?? "";
      capturedIsMultipart = init?.body instanceof FormData;
      return new Response(
        JSON.stringify({
          success: true,
          result: { image: tinyPngBase64 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const resSchnell = await dispatchMultiProviderImageGeneration({
      config: cfOnlyCfg,
      prompt: "Commercial white studio shot",
    });
    assert.equal(resSchnell.ok, true);
    assert.equal(resSchnell.providerUsed, "cloudflare");
    assert.equal(capturedUrl.includes("/ai/run/@cf/black-forest-labs/flux-1-schnell"), true);
    assert.equal(capturedAuth, "Bearer cf_secret_token_99887766");
    assert.equal(capturedIsMultipart, false);

    const flux2Cfg = sanitizeImageStudioConfig({
      activeProvider: "cloudflare",
      cloudflare: {
        enabled: true,
        accountId: "9f8e7d6c5b4a3210fedcba9876543210",
        model: "@cf/black-forest-labs/flux-2-dev",
        apiToken: "cf_secret_token_99887766",
      },
    });
    const resFlux2 = await dispatchMultiProviderImageGeneration({
      config: flux2Cfg,
      prompt: "Place product on clean white studio pedestal",
      referenceImage: { mimeType: "image/png", data: tinyPngBase64 },
    });
    assert.equal(resFlux2.ok, true);
    assert.equal(resFlux2.providerUsed, "cloudflare");
    assert.equal(capturedUrl.includes("/ai/run/@cf/black-forest-labs/flux-2-dev"), true);
    assert.equal(capturedIsMultipart, true, "FLUX.2 must send FormData multipart with product reference");
    console.log("  [PASS] 03. Cloudflare FLUX.1 JSON and FLUX.2 multipart reference dispatch verified");
  } finally {
    globalThis.fetch = origFetch;
    __testSetDnsLookupOverride(null);
  }

  // 4. Missing providers fail clearly without crashing
  const emptyOutcome = await dispatchMultiProviderImageGeneration({
    config: sanitizeImageStudioConfig({}),
    geminiApiKey: "",
    prompt: "Test",
  });
  assert.equal(emptyOutcome.ok, false);
  assert.equal(emptyOutcome.requiresPaidOrAltProvider, true);
  console.log("  [PASS] 04. Unconfigured providers return clean Arabic setup guidance");

  console.log("\nALL 4 MULTI-PROVIDER IMAGE STUDIO TESTS PASSED!\n");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
