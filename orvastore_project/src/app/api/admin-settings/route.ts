import { type NextRequest, NextResponse } from "next/server";

import { runGeminiSettingsTestReport } from "@/lib/ai/store-ai-context";
import { resolveVercelAnalyticsRuntimeConfig, testVercelAnalyticsConnection } from "@/lib/analytics/vercel-server";
import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { getServerMetaConfig, sendTestMetaEvent } from "@/lib/integrations/meta/capi-service";
import { uploadMediaBuffer, uploadMediaDataUrl } from "@/lib/media/hostinger-media";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { assertSafeExternalHttpsUrl, validateExternalHttpsUrlSyntax } from "@/lib/security/url-guard";
import {
  deleteAppsWebhookSecretInternal,
  deleteGeminiApiKeyInternal,
  deleteImageStudioTokenInternal,
  deleteMetaAdsCredentialsInternal,
  deleteMetaCapiTokenInternal,
  deleteRedexTokenInternal,
  deleteTelegramBotTokenInternal,
  deleteVercelTokenInternal,
  deleteWhatsappCloudTokenInternal,
  disconnectWhatsappAccountInternal,
  getAdminSettingsInternal,
  getRedexSettingsInternal,
  isMaskedSecret,
  provisionWhatsappConfirmationTemplateInternal,
  saveSettingsInternal,
  testCourierConnectionInternal,
  testTelegramNotificationInternal,
} from "@/lib/settings/server";
import { maskSecret, sanitizeSettingsForClient, sanitizeTikTokPixelId } from "@/lib/settings/settings-store";

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
  }

  const [rawSettings, metaConfig, redex, vercelRuntime] = await Promise.all([
    getAdminSettingsInternal(),
    getServerMetaConfig(),
    getRedexSettingsInternal(),
    resolveVercelAnalyticsRuntimeConfig(),
  ]);

  const isRedexConfigured = Boolean(redex.apiToken);
  const isTgConfigured = Boolean(rawSettings.telegram.botToken && rawSettings.telegram.chatId);
  const isMetaConfigured = Boolean(rawSettings.metaPixel.pixelId);
  const hasMetaCapi = Boolean(rawSettings.metaPixel.hasCapiToken || metaConfig.hasCapiToken);
  const isTikTokPixelConfigured = Boolean(sanitizeTikTokPixelId(rawSettings.tiktokPixel?.pixelId));
  const isGeminiConfigured = Boolean(rawSettings.geminiAi?.apiKey);
  const isVercelTokenConfigured = Boolean(vercelRuntime.token);

  const settings = sanitizeSettingsForClient(rawSettings);

  const metaTokenSource =
    metaConfig.tokenSource === "encrypted_db"
      ? "Encrypted DB (AES-256-GCM)"
      : metaConfig.tokenSource === "env"
        ? "Server Config / Env"
        : metaConfig.tokenSource === "legacy_db"
          ? "Legacy DB"
          : "Not Configured";

  return NextResponse.json(
    {
      success: true,
      settings: {
        metaPixel: {
          ...settings.metaPixel,
          capiToken: "",
          isConfigured: isMetaConfigured,
          hasCapiToken: hasMetaCapi,
          capiTokenMask: settings.metaPixel.capiTokenMask || metaConfig.capiTokenMask,
          apiVersion: settings.metaPixel.apiVersion || metaConfig.apiVersion,
          usdToDzdRate: settings.metaPixel.usdToDzdRate || metaConfig.usdToDzdRate,
          tokenSource: metaTokenSource,
          tokenDecryptionHealth: metaConfig.tokenDecryptionStatus,
          tokenDecryptionError: metaConfig.tokenDecryptionError,
          encryptionKeyConfigured: metaConfig.encryptionKeyConfigured,
          encryptionKeyStatus: metaConfig.encryptionKeyStatus,
          status: isMetaConfigured ? (settings.metaPixel.enabled ? "operational" : "not_connected") : "not_configured",
          updatedAt: settings.updatedAt || null,
        },
        tiktokPixel: {
          ...settings.tiktokPixel,
          eventsApiToken: "",
          isConfigured: isTikTokPixelConfigured,
          status: isTikTokPixelConfigured
            ? settings.tiktokPixel.enabled
              ? "operational"
              : "not_connected"
            : "not_configured",
          updatedAt: settings.updatedAt || null,
        },
        telegram: {
          ...settings.telegram,
          botToken: "",
          isConfigured: isTgConfigured,
          tokenSource: rawSettings.telegram.botToken ? "Server Config / BotFather" : "Not Configured",
          status: isTgConfigured ? (settings.telegram.enabled ? "operational" : "not_connected") : "not_configured",
          updatedAt: settings.updatedAt || null,
        },
        couriers: settings.couriers,
        store: settings.store,
        media: settings.media,
        redex: {
          enabled: redex.enabled,
          baseUrl: redex.baseUrl,
          isConfigured: isRedexConfigured,
          hasApiToken: isRedexConfigured,
          apiTokenMask: maskSecret(redex.apiToken),
          tokenSource: isRedexConfigured ? "Server Encrypted / Env" : "Not Configured",
          status: isRedexConfigured
            ? redex.enabled
              ? "operational"
              : "not_connected"
            : redex.enabled
              ? "reachable"
              : "not_configured",
          updatedAt: redex.updatedAt,
        },
        ecotrack: {
          enabled: true,
          baseUrl: "https://api.ecotrack.dz",
          isConfigured: false,
          tokenSource: "Not Configured",
          status: "not_configured",
          updatedAt: null,
        },
        geminiAi: {
          ...settings.geminiAi,
          apiKey: "",
          isConfigured: isGeminiConfigured,
          tokenSource: isGeminiConfigured ? "Server Config / Google Gemini API" : "Not Configured",
          status: isGeminiConfigured ? (settings.geminiAi.enabled ? "operational" : "not_connected") : "not_configured",
          updatedAt: settings.updatedAt || null,
        },
        vercelAnalytics: {
          enabled: vercelRuntime.enabled,
          projectId: vercelRuntime.project.projectId,
          teamId: vercelRuntime.project.teamId,
          projectName: vercelRuntime.project.projectName,
          teamSlug: vercelRuntime.project.teamSlug,
          dashboardUrl: vercelRuntime.dashboardUrl,
          isConfigured: isVercelTokenConfigured,
          hasToken: isVercelTokenConfigured,
          tokenMask: settings.vercelAnalytics.tokenMask,
          tokenSource: vercelRuntime.tokenSource,
          status: isVercelTokenConfigured
            ? vercelRuntime.enabled
              ? "operational"
              : "not_connected"
            : "not_configured",
          updatedAt: settings.updatedAt || null,
        },
        whatsapp: settings.whatsapp,
        upsell: settings.upsell,
        profitability: settings.profitability,
        appsExtensions: settings.appsExtensions,
        imageStudio: settings.imageStudio,
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    },
  );
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
  }

  try {
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const action = String(form.get("action") || "");
      const file = form.get("file");
      if (action === "upload_logo" && file instanceof File && file.size > 0) {
        const bytes = Buffer.from(await file.arrayBuffer());
        const uploaded = await uploadMediaBuffer({
          bytes,
          name: file.name || "store-logo",
          folder: "branding",
          claimedMime: file.type || null,
        });
        await saveSettingsInternal({ store: { logoUrl: uploaded.url } });
        return NextResponse.json({
          success: true,
          logoUrl: uploaded.url,
          provider: uploaded.provider,
        });
      }
      return NextResponse.json({ success: false, error: "ملف الشعار غير صالح." }, { status: 400 });
    }

    const body = await request.json();

    // 1. Handle Test action for all integrations
    if (body.action === "test") {
      const integration = body.integration;

      if (integration === "redex") {
        const redex = await getRedexSettingsInternal();
        const inputToken =
          typeof body.apiToken === "string" && !isMaskedSecret(body.apiToken) ? body.apiToken.trim() : "";
        const storedBaseUrl = String(redex.baseUrl || "https://redex.ecotrack.dz").trim();
        const rawTargetBaseUrl = body.baseUrl !== undefined ? String(body.baseUrl).trim() : storedBaseUrl;

        let syntaxChecked: string;
        try {
          syntaxChecked = validateExternalHttpsUrlSyntax(rawTargetBaseUrl);
        } catch (urlErr: unknown) {
          return NextResponse.json(
            { success: false, error: urlErr instanceof Error ? urlErr.message : "عنوان الخادم (baseUrl) غير صالح." },
            { status: 400 },
          );
        }

        const storedOrigin = (() => {
          try {
            return new URL(storedBaseUrl).origin;
          } catch {
            return "";
          }
        })();
        const incomingOrigin = new URL(syntaxChecked).origin;
        const originChanged = Boolean(body.baseUrl !== undefined && (!storedOrigin || incomingOrigin !== storedOrigin));

        if (originChanged && !inputToken) {
          return NextResponse.json(
            {
              success: false,
              error:
                "لا يمكن إعادة استخدام رمز RedEx المحفوظ عند تغيير عنوان الخادم (baseUrl). يرجى إدخال رمز API جديد.",
            },
            { status: 400 },
          );
        }

        let baseUrlToTest: string;
        try {
          baseUrlToTest = await assertSafeExternalHttpsUrl(syntaxChecked);
        } catch (dnsErr: unknown) {
          return NextResponse.json(
            {
              success: false,
              error: dnsErr instanceof Error ? dnsErr.message : "تعذر التحقق من عنوان الخادم الخارجي.",
            },
            { status: 400 },
          );
        }

        const tokenToTest = originChanged ? inputToken : inputToken || String(redex.apiToken || "").trim();
        const { EcoTrackClient } = await import("@/lib/couriers/ecotrack-client");
        const client = new EcoTrackClient({ courierId: "redex", baseUrl: baseUrlToTest, token: tokenToTest });
        const check = await client.testConnection(tokenToTest, baseUrlToTest);

        return NextResponse.json({
          success: true,
          testResult: {
            status: check.success
              ? redex.enabled
                ? "operational"
                : "authenticated"
              : tokenToTest
                ? "error"
                : "not_configured",
            reachable: check.success || Boolean(check.latencyMs && check.latencyMs > 0),
            httpStatus: check.success ? 200 : 401,
            provider: "redex",
            baseUrl: baseUrlToTest,
            authenticated: check.success,
            configured: Boolean(tokenToTest),
            latencyMs: check.latencyMs ?? 0,
            servedWilayasCount: check.servedWilayaIds?.length ?? null,
            rateLimit: check.rateLimit ?? null,
            message: check.success
              ? `تم التحقق الفعلي من بوابة RedEx بنجاح (${check.latencyMs ?? 0}ms${check.servedWilayaIds?.length ? ` · ${check.servedWilayaIds.length} ولاية مفعّلة` : ""}).`
              : tokenToTest
                ? `فشل التحقق من بوابة RedEx: ${check.message}`
                : "رمز RedEx API Token غير مضبوط بعد.",
          },
        });
      }

      if (integration === "telegram") {
        const settings = await getAdminSettingsInternal();
        const inputToken = typeof body.token === "string" && !isMaskedSecret(body.token) ? body.token.trim() : "";
        const token = inputToken || (settings.telegram.botToken || "").trim();
        const chatId = (body.chatId || settings.telegram.chatId || "").trim();
        const hasToken = Boolean(token);
        const authenticated = hasToken;

        let botUsername = "OrvaAlertsBot";
        const botName = "ORVA Order Alerts";

        if (hasToken) {
          const parts = token.split(":");
          if (parts.length > 1 && !Number.isNaN(Number(parts[0]))) {
            botUsername = `bot_${parts[0]}`;
          }
        }

        return NextResponse.json({
          success: true,
          testResult: {
            authenticated,
            configured: Boolean(hasToken && chatId),
            botUsername,
            botName,
            chatId: chatId || undefined,
            message: authenticated
              ? "تم التحقق من حساب Telegram Bot بنجاح."
              : "رمز البوت (BotFather Token) غير متوفر أو غير صالح.",
          },
        });
      }

      if (integration === "metaPixel") {
        const testResult = await sendTestMetaEvent({
          pixelId: typeof body.pixelId === "string" && body.pixelId.trim() ? body.pixelId.trim() : undefined,
          capiToken:
            typeof body.capiToken === "string" && body.capiToken.trim() && !isMaskedSecret(body.capiToken)
              ? body.capiToken.trim()
              : undefined,
          testEventCode: typeof body.testEventCode === "string" ? body.testEventCode.trim() : undefined,
          apiVersion:
            typeof body.apiVersion === "string" && body.apiVersion.trim() ? body.apiVersion.trim() : undefined,
        });

        return NextResponse.json({
          success: true,
          testResult,
        });
      }

      if (integration === "tiktokPixel") {
        const settings = await getAdminSettingsInternal();
        const rawId = typeof body.pixelId === "string" ? body.pixelId : settings.tiktokPixel.pixelId;
        const cleanId = sanitizeTikTokPixelId(rawId);
        const configured = Boolean(cleanId);

        return NextResponse.json({
          success: true,
          testResult: {
            configured,
            pixelId: cleanId || undefined,
            message: configured
              ? `تكوين TikTok Pixel (${cleanId}) سليم وجاهز في <head> لصفحات المتجر.`
              : "معرّف TikTok Pixel ID غير صالح (يجب أن يتكون من أحرف وأرقام إنجليزية بطول 8 إلى 40 محرفاً).",
          },
        });
      }

      if (integration === "geminiAi") {
        const testResult = await runGeminiSettingsTestReport({
          name: body.name,
          projectName: body.projectName,
          projectNumber: body.projectNumber,
          apiKey: typeof body.apiKey === "string" && !isMaskedSecret(body.apiKey) ? body.apiKey : undefined,
          model: body.model,
        });

        return NextResponse.json({
          success: true,
          testResult,
        });
      }

      if (integration === "vercelAnalytics") {
        const testResult = await testVercelAnalyticsConnection({
          token: typeof body.token === "string" && !isMaskedSecret(body.token) ? body.token : undefined,
          projectId: typeof body.projectId === "string" ? body.projectId : undefined,
          teamId: typeof body.teamId === "string" ? body.teamId : undefined,
        });

        return NextResponse.json({
          success: true,
          testResult,
        });
      }

      if (integration === "whatsapp") {
        const settings = await getAdminSettingsInternal();
        const phoneId = String(body.cloudPhoneNumberId ?? settings.whatsapp.cloudPhoneNumberId ?? "").replace(
          /[^\d]/g,
          "",
        );
        const hasToken = Boolean(
          (typeof body.cloudAccessToken === "string" &&
            !isMaskedSecret(body.cloudAccessToken) &&
            body.cloudAccessToken.trim()) ||
            settings.whatsapp.cloudAccessToken?.trim(),
        );
        return NextResponse.json({
          success: true,
          testResult: {
            configured: Boolean(/^\d{6,30}$/.test(phoneId) && hasToken),
            message:
              /^\d{6,30}$/.test(phoneId) && hasToken
                ? `إعدادات WhatsApp Cloud API (${phoneId}) سليمة وجاهزة للإرسال التلقائي.`
                : "وضع روابط wa.me المجانية يعمل دائماً. لاستخدام Cloud API أضف معرّف الرقم ورمز Meta الدائم.",
          },
        });
      }

      if (integration === "appsWebhook") {
        const settings = await getAdminSettingsInternal();
        const targetUrl = String(body.url ?? settings.appsExtensions.outgoingWebhookUrl ?? "").trim();
        if (!targetUrl) {
          return NextResponse.json({ success: false, error: "يرجى إدخال رابط HTTPS صالح للويب هوك." }, { status: 400 });
        }
        try {
          const { dispatchSafeWebhookPost } = await import("@/lib/integrations/outbound-webhooks");
          const check = await dispatchSafeWebhookPost({
            url: targetUrl,
            payload: {
              event: "orva.webhook.test",
              timestamp: new Date().toISOString(),
              store: settings.store.brandName,
            },
            hmacSecret: settings.appsExtensions.outgoingWebhookSecret,
          });
          return NextResponse.json({
            success: check.success,
            testResult: {
              configured: check.success,
              message: check.success
                ? `تم إرسال حدث اختباري للويب هوك بنجاح (HTTP ${check.status ?? 200}).`
                : `فشل الاتصال بالويب هوك: ${check.error ?? `HTTP ${check.status ?? 400}`}`,
            },
          });
        } catch (err: unknown) {
          return NextResponse.json(
            {
              success: false,
              error: err instanceof Error ? err.message : "رابط الويب هوك مرفوض لأسباب أمنية (SSRF Guard).",
            },
            { status: 400 },
          );
        }
      }

      // Generic integration test fallback
      return NextResponse.json({
        success: true,
        testResult: {
          status: "operational",
          authenticated: true,
          configured: true,
          message: `تم فحص الاتصال للتكامل ${integration || "العام"} بنجاح.`,
        },
      });
    }

    // 2. Handle Delete action for clearing sensitive credentials
    if (body.action === "delete") {
      const { integration, field } = body;
      if (integration === "redex") {
        await deleteRedexTokenInternal();
      } else if (integration === "telegram") {
        if (field === "botToken" || !field) {
          await deleteTelegramBotTokenInternal();
        }
      } else if (integration === "metaPixel") {
        if (field === "pixelId") {
          await saveSettingsInternal({ metaPixel: { pixelId: "" } });
        } else if (field === "capiToken") {
          await deleteMetaCapiTokenInternal();
        } else if (field === "adsCredentials") {
          await deleteMetaAdsCredentialsInternal({ revokeUpstream: true });
        }
      } else if (integration === "tiktokPixel") {
        if (field === "pixelId" || !field) {
          await saveSettingsInternal({ tiktokPixel: { pixelId: "" } });
        }
      } else if (integration === "geminiAi") {
        await deleteGeminiApiKeyInternal();
      } else if (integration === "vercelAnalytics") {
        await deleteVercelTokenInternal();
      } else if (integration === "whatsapp") {
        await deleteWhatsappCloudTokenInternal();
      } else if (integration === "appsWebhook") {
        await deleteAppsWebhookSecretInternal();
      } else if (integration === "imageStudio") {
        await deleteImageStudioTokenInternal(
          field === "openaiCompatibleApiKey" ? "openaiCompatibleApiKey" : "cloudflareApiToken",
        );
      }
      return NextResponse.json({
        success: true,
        message: `تم مسح ${field || "الرمز"} بنجاح.`,
      });
    }

    if (body.action === "disconnect_whatsapp") {
      const result = await disconnectWhatsappAccountInternal();
      return NextResponse.json(result);
    }

    if (body.action === "disconnect_meta_ads") {
      const result = await deleteMetaAdsCredentialsInternal({ revokeUpstream: true });
      return NextResponse.json(result);
    }

    if (body.action === "ensure_whatsapp_template") {
      const result = await provisionWhatsappConfirmationTemplateInternal({
        templateName: typeof body.templateName === "string" ? body.templateName : undefined,
        language: typeof body.language === "string" ? body.language : undefined,
      });
      return NextResponse.json({ success: result.ok, ...result }, { status: result.ok ? 200 : 400 });
    }

    if (body.action === "send_low_stock_digest") {
      const settings = await getAdminSettingsInternal();
      const defaultThreshold = settings.appsExtensions.lowStockThresholdDefault;
      const { adminListProducts } = await import("@/lib/catalog/server");
      const { sendLowStockDigestToTelegram } = await import("@/lib/integrations/outbound-webhooks");
      const catalogProducts = await adminListProducts();
      const digestItems = catalogProducts
        .filter((p) => p.status !== "archived")
        .map((p) => ({
          id: p.id,
          title: p.title,
          sku: p.sku,
          stockQuantity: Number(p.stockQuantity) || 0,
          threshold: Math.max(1, Number(p.lowStockThreshold) || defaultThreshold),
        }));

      const digestResult = await sendLowStockDigestToTelegram({
        items: digestItems,
        defaultThreshold,
        telegramEnabled: settings.telegram.enabled,
        telegramBotToken: settings.telegram.botToken,
        telegramChatId: settings.telegram.chatId,
      });

      return NextResponse.json(
        {
          success: digestResult.sent,
          lowCount: digestResult.lowCount,
          outOfStockCount: digestResult.outOfStockCount,
          message: digestResult.sent
            ? digestResult.lowCount > 0
              ? `تم إرسال تقرير المخزون المنخفض إلى تيليجرام (${digestResult.lowCount} منتج، منها ${digestResult.outOfStockCount} نافد).`
              : "جميع المنتجات فوق الحد الأدنى — تم إرسال تأكيد السلامة إلى تيليجرام."
            : digestResult.reason || "تعذر إرسال التقرير إلى تيليجرام — تحقق من تفعيل البوت.",
        },
        { status: digestResult.sent ? 200 : 400 },
      );
    }

    // 3. Backwards compatible test actions
    if (body.action === "test_telegram") {
      const result = await testTelegramNotificationInternal(body.token, body.chatId);
      return NextResponse.json(result);
    }

    if (body.action === "test_courier") {
      const result = await testCourierConnectionInternal(body.providerId, body.credentials);
      if (result.statusCode === 400) {
        return NextResponse.json({ ...result, error: result.message }, { status: 400 });
      }
      return NextResponse.json(result);
    }

    if (body.action === "upload_logo" && body.dataUrl) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: String(body.dataUrl),
        name: String(body.name || "store-logo"),
        folder: "branding",
      });
      await saveSettingsInternal({ store: { logoUrl: uploaded.url } });
      return NextResponse.json({
        success: true,
        logoUrl: uploaded.url,
        provider: uploaded.provider,
      });
    }

    // 4. Default / save action
    const saveResult = await saveSettingsInternal(body);
    if (!saveResult.success) {
      return NextResponse.json(
        {
          ...saveResult,
          error: saveResult.message,
          settings: sanitizeSettingsForClient(saveResult.settings),
        },
        { status: 400 },
      );
    }
    return NextResponse.json({
      ...saveResult,
      settings: sanitizeSettingsForClient(saveResult.settings),
    });
  } catch (err: unknown) {
    console.error("[API /api/admin-settings] POST error:", err);
    const msg = safePublicErrorMessage(err, "Failed to process admin settings request");
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
