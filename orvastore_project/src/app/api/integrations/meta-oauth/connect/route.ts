import type { NextRequest } from "next/server";

import { z } from "zod";

import { resolveAdminCookieDomain } from "@/lib/auth/admin-auth";
import {
  buildMetaOAuthAuthorizationUrl,
  getMetaOAuthReadiness,
  META_OAUTH_CALLBACK_PATH,
  META_OAUTH_STATE_COOKIE_NAME,
} from "@/lib/integrations/meta/oauth";
import {
  deleteMetaAdsCredentialsInternal,
  disconnectWhatsappAccountInternal,
  getAdminSettingsInternal,
} from "@/lib/settings/server";

import {
  jsonNoStore,
  parseValidatedJsonBody,
  requireAdminRouteSession,
  resolveCanonicalAppOrigin,
} from "../../tiktok/_lib/route-helpers";

export const dynamic = "force-dynamic";

const postBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), target: z.enum(["whatsapp", "ads"]) }).strict(),
  z.object({ action: z.literal("disconnect"), target: z.enum(["whatsapp", "ads"]) }).strict(),
]);

export async function GET(request: NextRequest) {
  const auth = await requireAdminRouteSession(request);
  if (!auth.ok) return auth.response;

  const [readiness, settings] = await Promise.all([getMetaOAuthReadiness(), getAdminSettingsInternal()]);
  const callbackUrl = `${resolveCanonicalAppOrigin(request)}${META_OAUTH_CALLBACK_PATH}`;

  return jsonNoStore({
    success: true,
    readiness: {
      ...readiness,
      callbackUrl,
    },
    whatsapp: {
      connected: Boolean(settings.whatsapp.cloudPhoneNumberId && settings.whatsapp.hasCloudAccessToken),
      wabaId: settings.whatsapp.wabaId ?? "",
      phoneNumberId: settings.whatsapp.cloudPhoneNumberId ?? "",
      connectedAccountName: settings.whatsapp.connectedAccountName ?? "",
      connectedVia: settings.whatsapp.connectedVia ?? "",
    },
    ads: {
      connected: Boolean(settings.metaPixel.metaAdAccountId && settings.metaPixel.hasMetaAdsToken),
      adAccountId: settings.metaPixel.metaAdAccountId ?? "",
      connectedAccountName: settings.metaPixel.connectedAdsAccountName ?? "",
      connectedVia: settings.metaPixel.adsConnectedVia ?? "",
    },
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminRouteSession(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedJsonBody(request, postBodySchema);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.action === "disconnect") {
    if (parsed.data.target === "whatsapp") {
      const result = await disconnectWhatsappAccountInternal();
      return jsonNoStore({ ...result, target: "whatsapp" });
    }
    const result = await deleteMetaAdsCredentialsInternal({ revokeUpstream: true });
    return jsonNoStore({ ...result, target: "ads" });
  }

  try {
    const redirectUri = `${resolveCanonicalAppOrigin(request)}${META_OAUTH_CALLBACK_PATH}`;
    const { authorizeUrl, state } = await buildMetaOAuthAuthorizationUrl({
      target: parsed.data.target,
      redirectUri,
    });

    const response = jsonNoStore({
      success: true,
      authorizeUrl,
      redirectUri,
      target: parsed.data.target,
    });
    const domain = resolveAdminCookieDomain(request);
    response.cookies.set({
      name: META_OAUTH_STATE_COOKIE_NAME,
      value: state,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
      ...(domain ? { domain } : {}),
    });
    return response;
  } catch (err: unknown) {
    return jsonNoStore(
      {
        success: false,
        error: err instanceof Error ? err.message : "تعذر بدء ربط حساب Meta.",
      },
      400,
    );
  }
}
