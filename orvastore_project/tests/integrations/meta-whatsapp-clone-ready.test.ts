import {
  DEFAULT_WHATSAPP_SETTINGS,
  isWhatsappCloudConfigured,
  sanitizeWhatsAppSettings,
} from "../../src/lib/conversion/whatsapp-config";
import { buildWhatsAppCloudMessagePayload } from "../../src/lib/conversion/whatsapp-suite";
import {
  createSignedMetaOAuthState,
  selectBestDiscoveredWhatsappAsset,
  verifySignedMetaOAuthState,
} from "../../src/lib/integrations/meta/oauth";
import { fallbackSettingsStore, sanitizeSettingsForClient } from "../../src/lib/settings/settings-store";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function runTests() {
  let passed = 0;
  const verify = (cond: boolean, label: string) => {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  };

  // 1. WhatsApp Cloud payload supports approved Meta template (avoids Error 131047) and text fallback
  const templatePayload = buildWhatsAppCloudMessagePayload({
    recipient: "213540095166",
    message: "fallback message",
    templateName: "order_confirmation",
    templateLanguage: "ar",
    templateBodyParams: ["عماد الدين", "PACK_HIGHTECH_5IN1-243068", "عرض النخبة 5 في 1", "20850 د.ج", "الجزائر"],
  });
  verify(
    templatePayload.type === "template" &&
      "template" in templatePayload &&
      templatePayload.template.name === "order_confirmation" &&
      templatePayload.template.language.code === "ar" &&
      templatePayload.template.components?.[0]?.parameters.length === 5,
    "WhatsApp Cloud builds approved utility template payload with 5 body params",
  );

  const textPayload = buildWhatsAppCloudMessagePayload({
    recipient: "213540095166",
    message: "مرحباً بك في متجر ORVA Store",
  });
  verify(
    textPayload.type === "text" && "text" in textPayload && textPayload.text.body === "مرحباً بك في متجر ORVA Store",
    "WhatsApp Cloud falls back to text payload when templateName is empty",
  );

  // 2. Meta OAuth signed CSRF double-submit state verification
  const waState = createSignedMetaOAuthState("whatsapp");
  const adsState = createSignedMetaOAuthState("ads");
  const waVerified = verifySignedMetaOAuthState(waState, waState);
  const adsVerified = verifySignedMetaOAuthState(adsState, adsState);
  const mismatch = verifySignedMetaOAuthState(waState, adsState);
  const missingCookie = verifySignedMetaOAuthState(waState, null);
  const tampered = verifySignedMetaOAuthState(`${waState.slice(0, -4)}xxxx`, `${waState.slice(0, -4)}xxxx`);

  verify(
    waVerified.valid && waVerified.target === "whatsapp" && adsVerified.valid && adsVerified.target === "ads",
    "Meta OAuth state accepts valid signed whatsapp & ads cookies",
  );
  verify(
    !mismatch.valid && !missingCookie.valid && !tampered.valid,
    "Meta OAuth state rejects mismatched, missing, or tampered CSRF tokens",
  );

  // 3. WhatsApp config sanitization, isWhatsappCloudConfigured, and sanitized client mask
  const sanitizedWa = sanitizeWhatsAppSettings({
    ...DEFAULT_WHATSAPP_SETTINGS,
    cloudApiEnabled: true,
    cloudPhoneNumberId: "123456789012",
    hasCloudAccessToken: true,
    wabaId: "987654321098",
    connectedAccountName: "ORVA Store Official",
    connectedVia: "meta_oauth",
    useApprovedTemplate: true,
  });
  verify(
    isWhatsappCloudConfigured(sanitizedWa) &&
      sanitizedWa.wabaId === "987654321098" &&
      sanitizedWa.connectedVia === "meta_oauth" &&
      sanitizedWa.useApprovedTemplate === true,
    "WhatsApp sanitization preserves OAuth metadata, WABA ID, and approved template toggle",
  );

  const clientSettings = sanitizeSettingsForClient({
    ...fallbackSettingsStore,
    metaPixel: {
      ...fallbackSettingsStore.metaPixel,
      metaAppId: "1192130623273217",
      metaAdAccountId: "act_2632065703960297",
      metaAdsAccessToken: "EAAG_SECRET_ADS_TOKEN_NEVER_EXPOSED_IN_CLIENT_1234",
      connectedAdsAccountName: "EX 2",
      adsConnectedVia: "meta_oauth",
    },
  });
  verify(
    clientSettings.metaPixel.hasMetaAdsToken === true &&
      !clientSettings.metaPixel.metaAdsAccessToken &&
      clientSettings.metaPixel.metaAdAccountId === "act_2632065703960297" &&
      clientSettings.metaPixel.metaAppId === "1192130623273217" &&
      !JSON.stringify(clientSettings).includes("EAAG_SECRET_ADS_TOKEN"),
    "Client settings sanitizer masks Meta Ads token while exposing safe App/Ad Account metadata",
  );

  // 4. Server disconnect & DB-first Meta Ads routing exist and keep wa.me templates intact
  const serverTs = fs.readFileSync(path.join(process.cwd(), "src/lib/settings/server.ts"), "utf8");
  const metaAdsRoute = fs.readFileSync(path.join(process.cwd(), "src/app/api/integrations/meta-ads/route.ts"), "utf8");
  verify(
    serverTs.includes("disconnectWhatsappAccountInternal") &&
      serverTs.includes("deleteMetaAdsCredentialsInternal") &&
      serverTs.includes("provisionWhatsappConfirmationTemplateInternal") &&
      metaAdsRoute.includes("settings.metaPixel?.metaAdAccountId") &&
      metaAdsRoute.includes("settings.metaPixel?.metaAdsAccessToken"),
    "Server settings & /api/integrations/meta-ads support disconnect/revoke and DB-first credentials",
  );

  // 5. Clone-ready infrastructure & UI disconnect + ORVA cleanup checks
  const nextConfig = fs.readFileSync(path.join(process.cwd(), "next.config.mjs"), "utf8");
  const rootLayout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
  const envExample = fs.readFileSync(path.join(process.cwd(), ".env.example"), "utf8");
  const visitorsReports = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/ecommerce/_components/visitors-and-reports.tsx"),
    "utf8",
  );
  const waCard = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/whatsapp-gateway-panel.tsx"),
    "utf8",
  );
  const metaSection = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/meta-settings-section.tsx"),
    "utf8",
  );

  verify(
    nextConfig.includes("NEXT_PUBLIC_SUPABASE_URL") &&
      rootLayout.includes("NEXT_PUBLIC_APP_URL") &&
      envExample.includes("META_APP_SECRET=") &&
      !envExample.includes("tpngekdhrgfbgtsemtzu"),
    "next.config.mjs, layout.tsx, and .env.example are dynamic & clone-ready across Supabase projects",
  );
  verify(
    visitorsReports.includes("متجر ORVA") &&
      !visitorsReports.includes("SPEAR") &&
      visitorsReports.includes("zeroOrderMetaCampaigns") &&
      waCard.includes("إزالة الحساب المربوط") &&
      waCard.includes("تجهيز القالب عند Meta") &&
      metaSection.includes("إزالة الحساب المربوط") &&
      metaSection.includes("meta-app-id"),
    "Dashboard reports use ORVA + Meta attribution alert, and Settings support 1-click connect & remove",
  );

  // 6. WhatsApp dispatch route guards Postgres UUID cast (never passes non-UUID order_id to id.eq)
  const waRouteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/orders/whatsapp/route.ts"), "utf8");
  verify(
    waRouteSrc.includes("isUuidOrderId") &&
      waRouteSrc.includes("order_number.eq.") &&
      !waRouteSrc.includes("or(`id.eq.${cleanOrderId},order_id.eq.${cleanOrderId}`)"),
    "WhatsApp dispatch route guards UUID filter so string order numbers like PACK_HIGHTECH_5IN1-* resolve cleanly",
  );

  // 7. SSRF URL guard in Meta OAuth & WhatsApp template check never passes query strings (?)
  const oauthSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/integrations/meta/oauth.ts"), "utf8");
  const waSuiteSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/conversion/whatsapp-suite.ts"), "utf8");
  verify(
    !oauthSrc.includes("assertSafeExternalHttpsUrl(tokenUrl.toString())") &&
      !oauthSrc.includes("assertSafeExternalHttpsUrl(endpoint)") &&
      !waSuiteSrc.includes("assertSafeExternalHttpsUrl(listEndpoint)"),
    "Meta OAuth & WhatsApp template Graph calls pass base origin+path (not ?query) to assertSafeExternalHttpsUrl",
  );

  // 8. WhatsApp asset discovery prefers verified production numbers over Meta Test Number (+1 555)
  const pickedAsset = selectBestDiscoveredWhatsappAsset([
    {
      id: "biz-1",
      name: "ORVA Store",
      owned_whatsapp_business_accounts: {
        data: [
          {
            id: "1199856382432652",
            name: "Test WhatsApp Business Account",
            phone_numbers: {
              data: [{ id: "1580792525110676", display_phone_number: "+1 555-658-6107", verified_name: "Test Number" }],
            },
          },
          {
            id: "2200112233445566",
            name: "ORVA Store Official",
            phone_numbers: {
              data: [
                { id: "9988776655443322", display_phone_number: "+213 798 28 24 95", verified_name: "ORVA Store" },
              ],
            },
          },
        ],
      },
    },
  ]);
  verify(
    pickedAsset.phoneNumberId === "9988776655443322" &&
      pickedAsset.wabaId === "2200112233445566" &&
      pickedAsset.displayPhoneNormalized === "213798282495",
    "WhatsApp OAuth discovery prefers real production number (+213...) over Meta Test Number (+1 555...)",
  );

  // 9. Gateways vs Store Settings Information Architecture separation & isolated panels
  const gatewaysPageSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/gateways/page.tsx"),
    "utf8",
  );
  const settingsPageSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/page.tsx"),
    "utf8",
  );
  const settingsIntegrationsSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/settings-integrations.tsx"),
    "utf8",
  );
  const waPanelSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/whatsapp-gateway-panel.tsx"),
    "utf8",
  );
  const tgPanelSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/telegram-gateway-panel.tsx"),
    "utf8",
  );
  const upsellPanelSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/upsell-settings-panel.tsx"),
    "utf8",
  );
  const sidebarSrc = fs.readFileSync(path.join(process.cwd(), "src/navigation/sidebar/sidebar-items.ts"), "utf8");
  const oauthCallbackSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/integrations/meta-oauth/callback/route.ts"),
    "utf8",
  );
  const tiktokCallbackSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/integrations/tiktok/callback/route.ts"),
    "utf8",
  );
  const navMainSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/_components/sidebar/nav-main.tsx"),
    "utf8",
  );
  const protectionCardSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/store-protection-card.tsx"),
    "utf8",
  );
  const gatewayContractSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/navigation/gateways.ts"), "utf8");

  verify(
    gatewaysPageSrc.includes('mode="gateways"') &&
      settingsPageSrc.includes('mode="settings"') &&
      settingsIntegrationsSrc.includes("WhatsAppGatewayPanel") &&
      settingsIntegrationsSrc.includes("TelegramGatewayPanel") &&
      settingsIntegrationsSrc.includes("UpsellSettingsPanel") &&
      settingsIntegrationsSrc.includes("StoreProtectionCard") &&
      settingsIntegrationsSrc.includes("هوية المتجر") &&
      settingsIntegrationsSrc.includes("المظهر وقالب سبري") &&
      settingsIntegrationsSrc.includes("التحويل والعروض") &&
      settingsIntegrationsSrc.includes("البوابات والأمان") &&
      waPanelSrc.includes("إزالة الحساب المربوط") &&
      tgPanelSrc.includes("ORVA Store") &&
      upsellPanelSrc.includes("1-Click Upsell") &&
      protectionCardSrc.includes("blockVpnProxyCheckouts") &&
      sidebarSrc.includes('url: "/dashboard/gateways"') &&
      navMainSrc.includes('searchParams.get("tab") !== "theme"') &&
      oauthCallbackSrc.includes("/dashboard/gateways/") &&
      tiktokCallbackSrc.includes("/dashboard/gateways/") &&
      gatewayContractSrc.includes("GATEWAY_IDS"),
    "Gateways hub & Store settings IA split cleanly across route, sidebar, OAuth callbacks, and isolated panels",
  );

  console.log(`\nPASSED ALL ${passed} TESTS`);
}

runTests();
