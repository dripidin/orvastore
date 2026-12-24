import { type NextRequest, NextResponse } from "next/server";

import { getVerifiedAdminSession } from "@/lib/auth/admin-auth";
import {
  claimAndFlushMetaCapiOutbox,
  getMetaCapiOutboxHealth,
  getServerMetaConfig,
  listMetaOutboxEvents,
  listMetaOutboxEventsBalanced,
  retryMetaOutboxEvent,
} from "@/lib/integrations/meta/capi-service";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

function jsonNoStore(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

async function authorizeAdmin(request: NextRequest) {
  const session = await getVerifiedAdminSession(request);
  if (!session?.sid) {
    return jsonNoStore({ success: false, error: "Unauthorized: Valid admin session required" }, 401);
  }
  if (session.role !== "admin") {
    return jsonNoStore({ success: false, error: "Forbidden: Admin role required" }, 403);
  }
  return null;
}

export async function GET(request: NextRequest) {
  const denied = await authorizeAdmin(request);
  if (denied) return denied;

  const rawLimit = Number(request.nextUrl.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 50;
  const eventName = request.nextUrl.searchParams.get("eventName")?.trim() || undefined;
  const balanced = request.nextUrl.searchParams.get("balanced") === "1";
  const rawPerEvent = Number(request.nextUrl.searchParams.get("perEventLimit") ?? 35);
  const perEventLimit = Number.isFinite(rawPerEvent) ? Math.max(1, Math.min(50, Math.floor(rawPerEvent))) : 35;

  const [events, config, outboxHealth] = await Promise.all([
    balanced && !eventName ? listMetaOutboxEventsBalanced(perEventLimit) : listMetaOutboxEvents(limit, eventName),
    getServerMetaConfig(),
    getMetaCapiOutboxHealth(),
  ]);

  const cronSecretConfigured = Boolean((process.env.CRON_SECRET || process.env.ADMIN_SESSION_SECRET || "").trim());

  return jsonNoStore({
    success: true,
    events,
    configSummary: {
      pixelId: config.pixelId,
      hasCapiToken: config.hasCapiToken,
      capiTokenMask: config.capiTokenMask,
      tokenSource: config.tokenSource,
      hasEncryptedTokenInDb: config.hasEncryptedTokenInDb,
      encryptionKeyConfigured: config.encryptionKeyConfigured,
      encryptionKeyStatus: config.encryptionKeyStatus,
      tokenDecryptionHealth: config.tokenDecryptionStatus,
      tokenDecryptionError: config.tokenDecryptionError,
      apiVersion: config.apiVersion,
      usdToDzdRate: config.usdToDzdRate,
      testEventCode: config.testEventCode,
      hasTestEventCode: Boolean(config.testEventCode),
      capiEnabled: config.capiEnabled,
      isDemoMode: config.isDemoMode,
    },
    outboxHealth,
    cronHealth: {
      cronSecretConfigured,
      endpoint: "/api/cron/reconcile-couriers/",
    },
  });
}

export async function POST(request: NextRequest) {
  const denied = await authorizeAdmin(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return jsonNoStore({ success: false, error: "Invalid JSON request body." }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";

  if (action === "retry") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return jsonNoStore({ success: false, error: "Outbox event id is required." }, 400);
    }

    const result = await retryMetaOutboxEvent(id);
    const status = result.error === "Outbox event not found." ? 404 : 200;
    return jsonNoStore(
      {
        success: result.success,
        alreadySent: result.alreadySent ?? false,
        error: result.error,
        event: result.event,
      },
      status,
    );
  }

  if (action === "flush") {
    const flushResult = await claimAndFlushMetaCapiOutbox({ limit: 25, timeBudgetMs: 12_000 });
    return jsonNoStore({ success: true, flushResult });
  }

  return jsonNoStore({ success: false, error: "Unsupported action. Expected 'retry' or 'flush'." }, 400);
}
