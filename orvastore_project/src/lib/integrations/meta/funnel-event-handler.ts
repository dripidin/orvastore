/**
 * ORVA Store — Direct Server CAPI Funnel Event Handler (`ViewContent` / `InitiateCheckout`)
 *
 * Strictly zero DB writes to `meta_conversion_events`: keeps the durable outbox dedicated to
 * high-value `Purchase` / `OrderDelivered` events while enabling real-time browser + server
 * deduplication on funnel events via shared `event_id` (`vc:<uuid>` / `ic:<uuid>`).
 *
 * SERVER-ONLY MODULE.
 */

import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { HEADLESS_USER_AGENT_REGEX, passesInitiateCheckoutHumanGate } from "@/lib/analytics/meta-pixel";
import { getServerMetaConfig, type ServerMetaConfig } from "@/lib/integrations/meta/capi-service";
import { buildMetaFunnelCustomData } from "@/lib/integrations/meta/custom-data";
import {
  buildMetaUserData,
  isValidMetaFbp,
  sanitizeEventSourceUrl,
  validateMetaFbcPayload,
} from "@/lib/integrations/meta/hashing";
import { type MetaCookieToSet, resolveServerMetaParams } from "@/lib/integrations/meta/param-builder";
import { extractTrustedClientIp, resolvePreferredPublicIp } from "@/lib/security/client-ip";

const FUNNEL_RATE_WINDOW_MS = 60_000;
const FUNNEL_RATE_MAX_REQ = 60;
const FUNNEL_RATE_MAX_BUCKETS = 2_000;

const FUNNEL_DEDUP_WINDOW_MS = 10 * 60_000;
const FUNNEL_DEDUP_MAX_ENTRIES = 5_000;

const META_FUNNEL_HTTP_TIMEOUT_MS = 4_000;
const EVENT_ID_PATTERN = /^(vc|ic):[A-Za-z0-9_-]{8,96}$/;
const VISITOR_ID_PATTERN = /^[a-zA-Z0-9_-]{12,64}$/;

const funnelEventSchema = z.object({
  eventName: z.enum(["ViewContent", "InitiateCheckout"]),
  eventId: z.string().trim().min(11).max(100).regex(EVENT_ID_PATTERN),
  contentId: z.string().trim().min(1).max(128),
  contentName: z.string().trim().max(240).optional(),
  valueDzd: z.number().finite().min(0).max(50_000_000).optional(),
  eventSourceUrl: z.string().trim().max(1024).optional(),
  visitorId: z.string().trim().max(64).optional(),
  fbp: z.string().trim().max(255).optional(),
  queryFbclid: z.string().trim().max(2000).optional(),
  honeypot: z.string().max(200).optional(),
  gateSignals: z
    .object({
      honeypot: z.string().max(200).optional(),
      keystrokeCount: z.number().finite().min(0).max(100_000).optional(),
      pointerOrScrollCount: z.number().finite().min(0).max(100_000).optional(),
      pageDwellMs: z.number().finite().min(0).max(86_400_000).optional(),
    })
    .optional(),
});

function getRateMap(): Map<string, number[]> {
  const g = globalThis as { __orvaMetaFunnelRateMap?: Map<string, number[]> };
  g.__orvaMetaFunnelRateMap ??= new Map();
  return g.__orvaMetaFunnelRateMap;
}

function getDedupMap(): Map<string, number> {
  const g = globalThis as { __orvaMetaFunnelDedupMap?: Map<string, number> };
  g.__orvaMetaFunnelDedupMap ??= new Map();
  return g.__orvaMetaFunnelDedupMap;
}

function isRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const cutoff = now - FUNNEL_RATE_WINDOW_MS;
  const store = getRateMap();

  for (const [key, timestamps] of store.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) store.delete(key);
    else if (fresh.length !== timestamps.length) store.set(key, fresh);
  }

  if (!store.has(ipKey) && store.size >= FUNNEL_RATE_MAX_BUCKETS) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }

  const existing = (store.get(ipKey) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= FUNNEL_RATE_MAX_REQ) {
    store.set(ipKey, existing);
    return true;
  }
  existing.push(now);
  store.set(ipKey, existing);
  return false;
}

function checkAndMarkDedup(eventId: string): boolean {
  const now = Date.now();
  const cutoff = now - FUNNEL_DEDUP_WINDOW_MS;
  const store = getDedupMap();

  if (store.size >= FUNNEL_DEDUP_MAX_ENTRIES) {
    for (const [k, ts] of store.entries()) {
      if (ts <= cutoff) store.delete(k);
    }
    while (store.size >= FUNNEL_DEDUP_MAX_ENTRIES) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  }

  const seenAt = store.get(eventId);
  if (seenAt !== undefined && seenAt > cutoff) {
    return true;
  }
  store.set(eventId, now);
  return false;
}

function attachSafeMetaCookies(response: NextResponse, cookiesToSet: MetaCookieToSet[] | undefined, isSecure: boolean) {
  if (!Array.isArray(cookiesToSet) || cookiesToSet.length === 0) return;
  for (const cookie of cookiesToSet) {
    if (cookie.name !== "_fbc") continue;
    response.cookies.set(cookie.name, cookie.value, {
      path: "/",
      maxAge: cookie.maxAge,
      sameSite: "lax",
      secure: isSecure,
      httpOnly: false,
    });
  }
}

export interface HandleMetaFunnelEventOptions {
  fetchImpl?: typeof fetch;
  getConfig?: () => Promise<ServerMetaConfig>;
  skipRateLimit?: boolean;
}

export async function handleMetaFunnelEventRequest(
  request: NextRequest | Request,
  options: HandleMetaFunnelEventOptions = {},
): Promise<NextResponse> {
  const nextReq = request as NextRequest;
  const ipBucket =
    typeof nextReq.headers?.get === "function"
      ? extractTrustedClientIp({ headers: nextReq.headers } as NextRequest)
      : "unattributed-client";

  if (!options.skipRateLimit && isRateLimited(ipBucket)) {
    return NextResponse.json({ accepted: false, reason: "rate_limited" }, { status: 429 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ accepted: false, reason: "invalid_json" }, { status: 400 });
  }

  const parsed = funnelEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ accepted: false, reason: "invalid_payload" }, { status: 400 });
  }

  const data = parsed.data;
  const expectedPrefix = data.eventName === "ViewContent" ? "vc:" : "ic:";
  if (!data.eventId.startsWith(expectedPrefix)) {
    return NextResponse.json({ accepted: false, reason: "event_id_prefix_mismatch" }, { status: 400 });
  }

  const ua = request.headers.get("user-agent")?.trim() ?? "";
  if (ua && HEADLESS_USER_AGENT_REGEX.test(ua)) {
    return NextResponse.json(
      { accepted: false, reason: "headless_user_agent", eventId: data.eventId },
      { status: 200 },
    );
  }

  const honeypotValue = data.honeypot ?? data.gateSignals?.honeypot ?? "";
  if (honeypotValue.trim().length > 0) {
    return NextResponse.json({ accepted: false, reason: "honeypot_filled", eventId: data.eventId }, { status: 200 });
  }

  if (data.eventName === "InitiateCheckout") {
    const gate = passesInitiateCheckoutHumanGate({
      honeypot: honeypotValue,
      userAgent: ua,
      keystrokeCount: data.gateSignals?.keystrokeCount ?? 0,
      pointerOrScrollCount: data.gateSignals?.pointerOrScrollCount ?? 0,
      pageDwellMs: data.gateSignals?.pageDwellMs ?? 0,
    });
    if (!gate.allowed) {
      return NextResponse.json(
        { accepted: false, reason: gate.reason ?? "gate_rejected", eventId: data.eventId },
        { status: 200 },
      );
    }
  }

  if (checkAndMarkDedup(data.eventId)) {
    return NextResponse.json({ accepted: true, duplicate: true, eventId: data.eventId }, { status: 200 });
  }

  const getConfig = options.getConfig ?? getServerMetaConfig;
  let config: ServerMetaConfig;
  try {
    config = await getConfig();
  } catch {
    return NextResponse.json({ accepted: false, reason: "config_unavailable", eventId: data.eventId }, { status: 200 });
  }

  if (!config.enabled || !config.capiEnabled || !config.pixelId || !config.capiToken) {
    return NextResponse.json({ accepted: false, reason: "capi_disabled", eventId: data.eventId }, { status: 200 });
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  const readCookie = (name: string): string | undefined => {
    if (!cookieHeader) return undefined;
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    return match?.[1] ? decodeURIComponent(match[1].trim()) : undefined;
  };

  const clientIp = typeof nextReq.headers?.get === "function" ? resolvePreferredPublicIp(nextReq.headers) : undefined;
  const refererUrl = request.headers.get("referer")?.trim() ?? undefined;
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").trim();
  const cookieVid = readCookie("_orva_vid");
  const candidateVid =
    cookieVid && VISITOR_ID_PATTERN.test(cookieVid)
      ? cookieVid
      : data.visitorId && VISITOR_ID_PATTERN.test(data.visitorId)
        ? data.visitorId
        : undefined;

  const rawCookieFbp = readCookie("_fbp");
  const rawBodyFbp = typeof data.fbp === "string" ? data.fbp.trim() : "";
  const effectiveFbp =
    rawCookieFbp && isValidMetaFbp(rawCookieFbp)
      ? rawCookieFbp
      : rawBodyFbp && isValidMetaFbp(rawBodyFbp)
        ? rawBodyFbp
        : undefined;

  const resolvedParams = resolveServerMetaParams({
    host,
    refererUrl: data.eventSourceUrl || refererUrl,
    cookies: {
      _fbc: readCookie("_fbc"),
      _fbp: effectiveFbp,
    },
    queryFbclid: data.queryFbclid,
    clientIp,
  });

  const userData = buildMetaUserData({
    country: "dz",
    visitorId: candidateVid,
    fbp: effectiveFbp,
    fbc: resolvedParams.fbc,
    fbclid: resolvedParams.fbclid,
    clientIpAddress: clientIp,
    clientUserAgent: ua ? ua.slice(0, 512) : undefined,
  });

  if (userData.fbc) {
    const fbcCheck = validateMetaFbcPayload(userData.fbc);
    if (!fbcCheck.ok) {
      delete userData.fbc;
      console.warn(
        "[Meta CAPI Funnel fbc Omitted]",
        JSON.stringify({ eventName: data.eventName, eventId: data.eventId, reason: fbcCheck.reason }),
      );
    } else {
      userData.fbc = fbcCheck.value;
    }
  }

  const customData = buildMetaFunnelCustomData({
    contentId: data.contentId,
    contentName: data.contentName,
    valueDzd: data.valueDzd,
    usdToDzdRate: config.usdToDzdRate,
  });

  const eventSourceUrl = sanitizeEventSourceUrl(data.eventSourceUrl || refererUrl);
  const payload = {
    data: [
      {
        event_name: data.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: data.eventId,
        action_source: "website",
        event_source_url: eventSourceUrl,
        user_data: userData,
        custom_data: customData,
      },
    ],
    ...(config.testEventCode ? { test_event_code: config.testEventCode } : {}),
  };

  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = `https://graph.facebook.com/${config.apiVersion}/${config.pixelId}/events`;
  const reqProto = request.headers.get("x-forwarded-proto") || (request.url.startsWith("https://") ? "https" : "http");
  const isSecure = reqProto === "https";

  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.capiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(META_FUNNEL_HTTP_TIMEOUT_MS),
    });

    const response = NextResponse.json({ accepted: res.ok, eventId: data.eventId }, { status: 200 });
    attachSafeMetaCookies(response, resolvedParams.cookiesToSet, isSecure);
    return response;
  } catch {
    const response = NextResponse.json(
      { accepted: false, reason: "dispatch_error", eventId: data.eventId },
      { status: 200 },
    );
    attachSafeMetaCookies(response, resolvedParams.cookiesToSet, isSecure);
    return response;
  }
}
