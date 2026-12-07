/**
 * ORVA Store — Security Hardening Verification Suite (Task 1)
 * Verifies:
 * 1. sanitizeSettingsForClient() strips ALL secret values and populates has* / *Mask.
 * 2. Direct Server Actions ("use server") reject unauthenticated Next-Action requests.
 * 3. getRedexSettingsAction and getMediaBridgeConfigAction are NOT exported from src/app/actions/settings.ts.
 * 4. Encryption at rest (enc:v1:) for sensitive integration tokens + secret preservation on empty/masked saves.
 * 5. GET /api/admin-settings returns 200 with accurate configured flags and ZERO raw secrets.
 *
 * Run: npx tsx tests/security/server-actions-and-secrets.test.ts
 */

import { NextRequest } from "next/server";

import * as aiAgentActions from "../../src/app/actions/ai-agent";
import * as settingsActions from "../../src/app/actions/settings";
import { GET as adminSettingsGET, POST as adminSettingsPOST } from "../../src/app/api/admin-settings/route";
import { __testSetServerActionContext, generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import { getCourierProviderManager } from "../../src/lib/couriers";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import {
  getAdminSettingsInternal,
  getRedexSettingsInternal,
  saveSettingsInternal,
} from "../../src/lib/settings/server";
import {
  type AdminSettingsRecord,
  fallbackSettingsStore,
  sanitizeSettingsForClient,
} from "../../src/lib/settings/settings-store";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SYNTHETIC_SECRETS = {
  metaCapiToken: "SYNTH_META_CAPI_TOKEN_9988776655",
  tiktokEventsToken: "SYNTH_TIKTOK_EVENTS_TOKEN_44332211",
  telegramBotToken: "987654321:SYNTH_TELEGRAM_BOT_TOKEN_AABBCC",
  geminiApiKey: "AIzaSySYNTH_GEMINI_KEY_1122334455",
  vercelToken: "vcp_SYNTH_VERCEL_TOKEN_66778899",
  yalidineToken: "yal_SYNTH_TOKEN_55443322",
  zrKey: "zr_SYNTH_KEY_88776655",
  zrSecret: "zr_SYNTH_SECRET_99001122",
  redexToken: "rdx_SYNTH_TOKEN_77665544",
  mediaBridgeSecret: "synth_media_bridge_secret_min_32_characters_ok",
};

function createInMemorySettingsSupabase() {
  const siteSettingsRow: Record<string, unknown> = {
    id: 1,
    integrations: {},
    telegram_bot_token: "",
    telegram_chat_id: "",
    telegram_alerts_enabled: true,
    active_courier_provider: "mock",
    meta_pixel_id: "",
    meta_capi_token: "",
    meta_capi_token_encrypted: "",
    updated_at: new Date().toISOString(),
  };
  const courierRows = new Map<string, Record<string, unknown>>();

  return {
    siteSettingsRow,
    courierRows,
    from(table: string) {
      if (table === "site_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: structuredClone(siteSettingsRow), error: null }),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: async () => {
              Object.assign(siteSettingsRow, structuredClone(payload));
              return { error: null };
            },
          }),
          upsert: async (payload: Record<string, unknown>) => {
            Object.assign(siteSettingsRow, structuredClone(payload));
            return { error: null };
          },
        };
      }
      if (table === "courier_configurations") {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({ data: courierRows.get(id) ?? null, error: null }),
            }),
            order: () => ({
              order: async () => ({ data: Array.from(courierRows.values()), error: null }),
            }),
          }),
          upsert: async (payload: Record<string, unknown>) => {
            const id = String(payload.id || "");
            if (id) {
              courierRows.set(id, { ...(courierRows.get(id) ?? {}), ...structuredClone(payload) });
            }
            return { error: null };
          },
          update: (payload: Record<string, unknown>) => ({
            eq: async (_col: string, id: string) => {
              const prev = courierRows.get(id) ?? { id };
              courierRows.set(id, { ...prev, ...structuredClone(payload) });
              return { error: null };
            },
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
        upsert: async () => ({ error: null }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    },
  };
}

function makeAdminRequest(pathname: string, options?: { method?: string; token?: string; body?: unknown }) {
  const url = `https://www.orva-store.com${pathname}`;
  const headers = new Headers({
    host: "www.orva-store.com",
    origin: "https://www.orva-store.com",
  });
  if (options?.token) {
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${options.token}`);
  }
  const init: RequestInit = {
    method: options?.method ?? "GET",
    headers,
  };
  if (options?.body !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(options.body);
  }
  return new NextRequest(url, init as never);
}

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`✅ PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`❌ FAIL: ${name}`);
    console.error(err);
  }
}

async function main() {
  await check("1. sanitizeSettingsForClient strips ALL raw secrets and sets has* / *Mask", () => {
    const dirty: AdminSettingsRecord & { redex?: { enabled: boolean; baseUrl: string; apiToken: string } } = {
      ...structuredClone(fallbackSettingsStore),
      metaPixel: {
        ...fallbackSettingsStore.metaPixel,
        capiToken: SYNTHETIC_SECRETS.metaCapiToken,
        hasCapiToken: false,
        capiTokenMask: "",
      },
      tiktokPixel: {
        ...fallbackSettingsStore.tiktokPixel,
        eventsApiToken: SYNTHETIC_SECRETS.tiktokEventsToken,
        hasEventsApiToken: false,
        eventsApiTokenMask: "",
      },
      telegram: {
        ...fallbackSettingsStore.telegram,
        botToken: SYNTHETIC_SECRETS.telegramBotToken,
        chatId: "-100123456789",
      },
      couriers: {
        activeProvider: "yalidine",
        yalidine: {
          apiId: "yal_public_id_123",
          apiToken: SYNTHETIC_SECRETS.yalidineToken,
          defaultDeliveryType: "DOMICILE",
        },
        zrExpress: {
          apiKey: SYNTHETIC_SECRETS.zrKey,
          apiSecret: SYNTHETIC_SECRETS.zrSecret,
        },
      },
      geminiAi: {
        ...fallbackSettingsStore.geminiAi,
        apiKey: SYNTHETIC_SECRETS.geminiApiKey,
      },
      vercelAnalytics: {
        ...fallbackSettingsStore.vercelAnalytics,
        token: SYNTHETIC_SECRETS.vercelToken,
      },
      redex: {
        enabled: true,
        baseUrl: "https://redex.ecotrack.dz",
        apiToken: SYNTHETIC_SECRETS.redexToken,
      },
    };

    const sanitized = sanitizeSettingsForClient(dirty);
    const serialized = JSON.stringify(sanitized);

    for (const [label, secret] of Object.entries(SYNTHETIC_SECRETS)) {
      assert.equal(serialized.includes(secret), false, `Sanitized payload must NOT contain ${label}`);
    }

    assert.equal(sanitized.metaPixel.capiToken, "");
    assert.equal(sanitized.metaPixel.hasCapiToken, true);
    assert.ok(sanitized.metaPixel.capiTokenMask.includes("••••"));

    assert.equal(sanitized.tiktokPixel.eventsApiToken, "");
    assert.equal(sanitized.tiktokPixel.hasEventsApiToken, true);
    assert.ok(sanitized.tiktokPixel.eventsApiTokenMask?.includes("••••"));

    assert.equal(sanitized.telegram.botToken, "");
    assert.equal(sanitized.telegram.hasBotToken, true);
    assert.ok(sanitized.telegram.botTokenMask?.includes("••••"));

    assert.equal(sanitized.geminiAi.apiKey, "");
    assert.equal(sanitized.geminiAi.hasApiKey, true);
    assert.ok(sanitized.geminiAi.apiKeyMask?.includes("••••"));

    assert.equal(sanitized.vercelAnalytics.token, "");
    assert.equal(sanitized.vercelAnalytics.hasToken, true);
    assert.ok(sanitized.vercelAnalytics.tokenMask?.includes("••••"));

    assert.equal(sanitized.couriers.yalidine.apiId, "yal_public_id_123");
    assert.equal(sanitized.couriers.yalidine.apiToken, "");
    assert.equal(sanitized.couriers.yalidine.hasApiToken, true);
    assert.ok(sanitized.couriers.yalidine.apiTokenMask?.includes("••••"));

    assert.equal(sanitized.couriers.zrExpress.apiKey, "");
    assert.equal(sanitized.couriers.zrExpress.apiSecret, "");
    assert.equal(sanitized.couriers.zrExpress.hasCredentials, true);

    assert.equal((sanitized as unknown as { redex?: { apiToken?: string } }).redex?.apiToken ?? "", "");
    assert.equal((sanitized as unknown as { redex?: { hasApiToken?: boolean } }).redex?.hasApiToken, true);

    const doubleSanitized = sanitizeSettingsForClient(sanitized);
    const doubleRedex = (
      doubleSanitized as unknown as {
        redex?: { apiToken?: string; hasApiToken?: boolean; apiTokenMask?: string };
      }
    ).redex;
    assert.equal(doubleRedex?.apiToken ?? "", "");
    assert.equal(doubleRedex?.hasApiToken, true);
    assert.ok(doubleRedex?.apiTokenMask?.includes("••••"));
  });

  await check(
    "2. Direct Server Actions reject unauthenticated Next-Action & progressive-enhancement form POST invocations",
    async () => {
      const prevBypass = process.env.DEV_BYPASS_ADMIN_AUTH;
      delete process.env.DEV_BYPASS_ADMIN_AUTH;

      try {
        __testSetServerActionContext({ headers: { "next-action": "abc" }, cookies: {} });
        await assert.rejects(
          () => settingsActions.saveSettingsAction({ store: { brandName: "Hack" } }),
          /Unauthorized/,
        );
        await assert.rejects(() => settingsActions.getAdminSettingsAction(), /Unauthorized/);
        await assert.rejects(() => settingsActions.deleteRedexTokenAction(), /Unauthorized/);
        await assert.rejects(() => settingsActions.deleteGeminiApiKeyAction(), /Unauthorized/);
        await assert.rejects(() => settingsActions.deleteVercelTokenAction(), /Unauthorized/);
        await assert.rejects(() => settingsActions.deleteMetaCapiTokenAction(), /Unauthorized/);
        await assert.rejects(() => settingsActions.testTelegramNotificationAction("t", "c"), /Unauthorized/);
        await assert.rejects(() => aiAgentActions.getDashboardSettingsFallbackAction(), /Unauthorized/);
        await assert.rejects(
          () => aiAgentActions.mutateDashboardSettingsFallbackAction({ action: "delete", integration: "redex" }),
          /Unauthorized/,
        );
        await assert.rejects(
          () => aiAgentActions.sendAiChatMessageFallbackAction({ message: "hello" }),
          /Unauthorized/,
        );
        await assert.rejects(() => aiAgentActions.probeAiChatConnectionFallbackAction(false), /Unauthorized/);

        // Progressive-enhancement form POST without next-action header
        __testSetServerActionContext({
          headers: { "content-type": "application/x-www-form-urlencoded" },
          cookies: {},
        });
        await assert.rejects(() => settingsActions.deleteRedexTokenAction(), /Unauthorized/);
        await assert.rejects(
          () => aiAgentActions.mutateDashboardSettingsFallbackAction({ action: "delete", integration: "redex" }),
          /Unauthorized/,
        );
        await assert.rejects(() => settingsActions.getAdminSettingsAction(), /Unauthorized/);

        // Request context with no next-action and no form content-type:
        // mutating/admin actions reject, while SSR GET getAdminSettingsAction returns sanitized settings.
        __testSetServerActionContext({ headers: {}, cookies: {} });
        await assert.rejects(() => settingsActions.deleteRedexTokenAction(), /Unauthorized/);
        await assert.rejects(() => aiAgentActions.getDashboardSettingsFallbackAction(), /Unauthorized/);
        const ssrSettings = await settingsActions.getAdminSettingsAction();
        assert.equal(ssrSettings.telegram.botToken, "");
      } finally {
        __testSetServerActionContext(null);
        if (prevBypass !== undefined) process.env.DEV_BYPASS_ADMIN_AUTH = prevBypass;
      }
    },
  );

  await check(
    "3. getRedexSettingsAction and getMediaBridgeConfigAction are removed from src/app/actions/settings.ts",
    () => {
      const exportedKeys = Object.keys(settingsActions);
      assert.equal(exportedKeys.includes("getRedexSettingsAction"), false);
      assert.equal(exportedKeys.includes("getMediaBridgeConfigAction"), false);

      const source = fs.readFileSync(path.join(process.cwd(), "src/app/actions/settings.ts"), "utf8");
      assert.equal(source.includes("getRedexSettingsAction"), false);
      assert.equal(source.includes("getMediaBridgeConfigAction"), false);
    },
  );

  await check(
    "4. Encryption at rest + preservation on empty/masked updates + GET /api/admin-settings strips all secrets",
    async () => {
      const db = createInMemorySettingsSupabase();
      __testSetDatabaseClient(db);

      try {
        await saveSettingsInternal({
          telegram: { botToken: SYNTHETIC_SECRETS.telegramBotToken, chatId: "-100998877", enabled: true },
          geminiAi: { apiKey: SYNTHETIC_SECRETS.geminiApiKey, enabled: true },
          vercelAnalytics: { token: SYNTHETIC_SECRETS.vercelToken, enabled: true },
          media: { bridgeSecret: SYNTHETIC_SECRETS.mediaBridgeSecret },
          redex: { enabled: true, baseUrl: "https://redex.ecotrack.dz", apiToken: SYNTHETIC_SECRETS.redexToken },
          couriers: {
            activeProvider: "yalidine",
            yalidine: { apiId: "yal_id_777", apiToken: SYNTHETIC_SECRETS.yalidineToken },
            zrExpress: { apiKey: SYNTHETIC_SECRETS.zrKey, apiSecret: SYNTHETIC_SECRETS.zrSecret },
          },
        });

        const dbSerialized = JSON.stringify(db.siteSettingsRow) + JSON.stringify(Array.from(db.courierRows.values()));
        assert.equal(
          dbSerialized.includes(SYNTHETIC_SECRETS.telegramBotToken),
          false,
          "telegram token must be encrypted in DB",
        );
        assert.equal(
          dbSerialized.includes(SYNTHETIC_SECRETS.geminiApiKey),
          false,
          "gemini key must be encrypted in DB",
        );
        assert.equal(
          dbSerialized.includes(SYNTHETIC_SECRETS.vercelToken),
          false,
          "vercel token must be encrypted in DB",
        );
        assert.equal(
          dbSerialized.includes(SYNTHETIC_SECRETS.mediaBridgeSecret),
          false,
          "media bridgeSecret must be encrypted in DB",
        );
        assert.equal(dbSerialized.includes(SYNTHETIC_SECRETS.redexToken), false, "redex token must be encrypted in DB");
        assert.equal(
          dbSerialized.includes(SYNTHETIC_SECRETS.yalidineToken),
          false,
          "yalidine token must be encrypted in DB",
        );
        assert.equal(dbSerialized.includes(SYNTHETIC_SECRETS.zrKey), false, "zrExpress key must be encrypted in DB");
        assert.equal(
          dbSerialized.includes(SYNTHETIC_SECRETS.zrSecret),
          false,
          "zrExpress secret must be encrypted in DB",
        );

        const integrations = db.siteSettingsRow.integrations as Record<string, Record<string, unknown>>;
        assert.ok(String(db.siteSettingsRow.telegram_bot_token).startsWith("enc:v1:"));
        assert.ok(String(integrations.gemini_ai.api_key).startsWith("enc:v1:"));
        assert.ok(String(integrations.vercel_analytics.token).startsWith("enc:v1:"));
        assert.ok(String(integrations.media.bridge_secret).startsWith("enc:v1:"));
        assert.ok(String(integrations.redex.api_token).startsWith("enc:v1:"));

        // Internal getter returns decrypted values
        const internal = await getAdminSettingsInternal();
        assert.equal(internal.telegram.botToken, SYNTHETIC_SECRETS.telegramBotToken);
        assert.equal(internal.geminiAi.apiKey, SYNTHETIC_SECRETS.geminiApiKey);
        assert.equal(internal.vercelAnalytics.token, SYNTHETIC_SECRETS.vercelToken);
        assert.equal(internal.couriers.yalidine.apiToken, SYNTHETIC_SECRETS.yalidineToken);
        assert.equal(internal.couriers.zrExpress.apiKey, SYNTHETIC_SECRETS.zrKey);
        assert.equal(internal.couriers.zrExpress.apiSecret, SYNTHETIC_SECRETS.zrSecret);
        const redexInternal = await getRedexSettingsInternal();
        assert.equal(redexInternal.apiToken, SYNTHETIC_SECRETS.redexToken);

        // Saving empty or masked values preserves stored secrets
        await saveSettingsInternal({
          telegram: { botToken: "", chatId: "-100998877" },
          geminiAi: { apiKey: "••••••" },
          vercelAnalytics: { token: "****" },
          redex: { apiToken: "" },
          couriers: {
            yalidine: { apiToken: "yal_••••3322" },
            zrExpress: { apiKey: "", apiSecret: "****" },
          },
        });
        const afterEmptySave = await getAdminSettingsInternal();
        assert.equal(afterEmptySave.telegram.botToken, SYNTHETIC_SECRETS.telegramBotToken);
        assert.equal(afterEmptySave.geminiAi.apiKey, SYNTHETIC_SECRETS.geminiApiKey);
        assert.equal(afterEmptySave.vercelAnalytics.token, SYNTHETIC_SECRETS.vercelToken);
        assert.equal(afterEmptySave.couriers.yalidine.apiToken, SYNTHETIC_SECRETS.yalidineToken);
        assert.equal(afterEmptySave.couriers.zrExpress.apiKey, SYNTHETIC_SECRETS.zrKey);
        assert.equal(afterEmptySave.couriers.zrExpress.apiSecret, SYNTHETIC_SECRETS.zrSecret);
        assert.equal((await getRedexSettingsInternal()).apiToken, SYNTHETIC_SECRETS.redexToken);

        // Cold-worker CourierProviderManager sync: wipe in-memory creds, save with empty token -> preserved from DB
        fallbackSettingsStore.couriers.yalidine.apiToken = "";
        const courierMgr = getCourierProviderManager();
        courierMgr.setCredentials("yalidine", { apiId: "yal_id_777", apiToken: "" });
        await saveSettingsInternal({
          couriers: {
            activeProvider: "yalidine",
            yalidine: { apiId: "yal_id_777", apiToken: "" },
          },
        });
        const syncedYalidineCreds = courierMgr.getCredentials("yalidine");
        assert.equal(syncedYalidineCreds?.apiToken, SYNTHETIC_SECRETS.yalidineToken);

        // TikTok Events API token encryption failure fails closed in production
        const prevNodeEnv = process.env.NODE_ENV;
        const prevMetaEncKey = process.env.META_TOKEN_ENCRYPTION_KEY;
        const prevTtEncKey = process.env.TIKTOK_TOKEN_ENCRYPTION_KEY;
        try {
          (process.env as Record<string, string | undefined>).NODE_ENV = "production";
          delete process.env.META_TOKEN_ENCRYPTION_KEY;
          delete process.env.TIKTOK_TOKEN_ENCRYPTION_KEY;
          const ttFailRes = await saveSettingsInternal({
            tiktokPixel: { eventsApiToken: SYNTHETIC_SECRETS.tiktokEventsToken },
          });
          assert.equal(ttFailRes.success, false);
        } finally {
          (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
          if (prevMetaEncKey !== undefined) process.env.META_TOKEN_ENCRYPTION_KEY = prevMetaEncKey;
          if (prevTtEncKey !== undefined) process.env.TIKTOK_TOKEN_ENCRYPTION_KEY = prevTtEncKey;
        }

        // GET /api/admin-settings with valid admin cookie returns 200 and ZERO raw secrets
        const adminToken = generateSessionToken("sid_sec_task1_admin");
        const getRes = await adminSettingsGET(makeAdminRequest("/api/admin-settings", { token: adminToken }));
        assert.equal(getRes.status, 200);
        const rawBody = await getRes.text();
        for (const [label, secret] of Object.entries(SYNTHETIC_SECRETS)) {
          assert.equal(rawBody.includes(secret), false, `GET /api/admin-settings must NEVER expose ${label}`);
        }
        const parsed = JSON.parse(rawBody) as {
          success: boolean;
          settings: {
            telegram: { isConfigured: boolean; hasBotToken: boolean; botToken: string };
            geminiAi: { isConfigured: boolean; hasApiKey: boolean; apiKey: string };
            redex: { isConfigured: boolean };
            vercelAnalytics: { isConfigured: boolean };
            couriers: {
              yalidine: { apiToken: string; hasApiToken: boolean };
              zrExpress: { apiKey: string; apiSecret: string; hasCredentials: boolean };
            };
          };
        };
        assert.equal(parsed.success, true);
        assert.equal(parsed.settings.telegram.isConfigured, true);
        assert.equal(parsed.settings.telegram.hasBotToken, true);
        assert.equal(parsed.settings.telegram.botToken, "");
        assert.equal(parsed.settings.geminiAi.isConfigured, true);
        assert.equal(parsed.settings.geminiAi.hasApiKey, true);
        assert.equal(parsed.settings.geminiAi.apiKey, "");
        assert.equal(parsed.settings.redex.isConfigured, true);
        assert.equal(parsed.settings.vercelAnalytics.isConfigured, true);
        assert.equal(parsed.settings.couriers.yalidine.apiToken, "");
        assert.equal(parsed.settings.couriers.yalidine.hasApiToken, true);
        assert.equal(parsed.settings.couriers.zrExpress.apiKey, "");
        assert.equal(parsed.settings.couriers.zrExpress.apiSecret, "");
        assert.equal(parsed.settings.couriers.zrExpress.hasCredentials, true);

        // POST /api/admin-settings delete telegram token explicitly clears it
        const delRes = await adminSettingsPOST(
          makeAdminRequest("/api/admin-settings", {
            method: "POST",
            token: adminToken,
            body: { action: "delete", integration: "telegram", field: "botToken" },
          }),
        );
        assert.equal(delRes.status, 200);
        const afterDelete = await getAdminSettingsInternal();
        assert.equal(afterDelete.telegram.botToken, "");
      } finally {
        __testResetDatabaseInstance();
      }
    },
  );

  console.log(`\nSecurity Task 1 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Security Task 1 test crashed:", err);
  process.exit(1);
});
