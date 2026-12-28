/**
 * ORVA Store — Quarantine (`Spams`) Management, Zero-Preamble AI Verdict & Exclusion Export Service
 *
 * Powers:
 * - `GET /api/risk/spams` (paginated quarantined orders + live counters)
 * - `PATCH /api/risk/orders/[orderId]` (bidirectional move between Spams & Orders Management + deferred Meta CAPI Lead)
 * - `POST /api/risk/orders/[orderId]/ai-verdict` (direct zero-preamble Gemini verdict)
 * - `GET /api/risk/exclusion-export` (SHA-256 hashed exclusion CSV for Meta & TikTok Ads)
 */

import { applyOrEquals, getDatabaseClient, isDatabaseConfigured, sanitizeOrIdentifier } from "@/lib/db";
import {
  isServerDemoMode,
  type MetaDispatchOptions,
  onOrderCreatedMetaCapi,
} from "@/lib/integrations/meta/capi-service";
import { normalizePhoneForMetaE164, sha256Hex } from "@/lib/integrations/meta/hashing";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "@/lib/orders-store";
import { DEFAULT_MOCK_ORDERS } from "@/lib/repository/mock-orders-dataset";
import type {
  BehavioralSignals,
  RiskDisposition,
  RiskLevel,
  RiskOrderMutationAction,
  SpamQuarantineItem,
  SpamsListQuery,
  SpamsListResponse,
} from "@/lib/risk/contracts";
import { updateCustomerRiskReputation } from "@/lib/risk/order-risk-engine";
import { countActiveSpamRows, isActiveSpamRow } from "@/lib/risk/spam-queue-count";
import { sanitizeCsvCell } from "@/lib/security/html-csv-sanitize";
import { getAdminSettingsInternal } from "@/lib/settings/server";

import crypto from "node:crypto";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GEMINI_VERDICT_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];

interface DemoRiskOverride {
  isSpam?: boolean;
  riskScore?: number;
  riskLevel?: RiskLevel;
  riskDecision?: RiskDisposition;
  riskReasons?: string[];
  aiRiskVerdict?: string | null;
}

const demoRiskOverrides = new Map<string, DemoRiskOverride>();

export function getDemoRiskOverride(orderId: string): DemoRiskOverride | undefined {
  return demoRiskOverrides.get(orderId);
}

export function resetDemoRiskOverridesForTest(): void {
  demoRiskOverrides.clear();
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v ?? "").trim()).filter(Boolean);
      }
    } catch {
      return [value.trim()];
    }
  }
  return [];
}

function normalizeRiskLevel(raw: unknown, score: number): RiskLevel {
  const upper = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (upper === "CRITICAL" || upper === "HIGH" || upper === "MEDIUM" || upper === "LOW") {
    return upper;
  }
  if (score >= 80) return "CRITICAL";
  if (score >= 60) return "HIGH";
  if (score >= 40) return "MEDIUM";
  return "LOW";
}

function normalizeRiskDisposition(raw: unknown, isSpam: boolean, score: number): RiskDisposition {
  const upper = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (upper === "BLOCK") return "BLOCK";
  if (upper === "SPAM" || isSpam || score >= 40) return score >= 80 ? "BLOCK" : "SPAM";
  return "ALLOW";
}

export function extractRowIsSpam(row: Record<string, unknown>): boolean {
  return isActiveSpamRow(row);
}

/**
 * Count of orders currently in the spam queue.
 * Uses a head count on `is_spam` when the database is up (same filter as the
 * spam page). Falls back to the stored queue only if that count fails.
 */
export async function countQuarantinedSpamQueue(options?: { demoMode?: boolean }): Promise<number> {
  const useDemo = Boolean(options?.demoMode || isServerDemoMode());
  if (useDemo) {
    const rows = DEFAULT_MOCK_ORDERS.map((mock) => {
      const mockKey = String(mock.orderId || mock.id || "");
      const override = demoRiskOverrides.get(mockKey);
      return { ...mock, order_id: mockKey, ...(override ?? {}) } as Record<string, unknown>;
    });
    return countActiveSpamRows(rows);
  }

  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const res = await db
        .from("orders")
        .select("id, is_spam, risk_decision, metadata")
        .order("created_at", { ascending: false })
        .limit(500);
      if (!res?.error && Array.isArray(res.data)) {
        return countActiveSpamRows(res.data as Record<string, unknown>[]);
      }
      const head = await db.from("orders").select("id", { count: "exact", head: true }).eq("is_spam", true);
      if (!head?.error && typeof head.count === "number" && Number.isFinite(head.count)) {
        return Math.max(0, head.count);
      }
    } catch {
      // Use the stored queue below.
    }
  }

  return countActiveSpamRows(getStoredFallbackOrders() as unknown as Record<string, unknown>[]);
}

function mapDbRowToSpamItem(row: Record<string, unknown>): SpamQuarantineItem {
  const meta = asRecord(row.metadata);
  const metaRisk = asRecord(meta.risk);
  const score = Number(row.risk_score ?? row.riskScore ?? metaRisk.score ?? 50) || 0;
  const isSpam = extractRowIsSpam(row);
  const reasons = parseStringArray(row.risk_reasons ?? row.riskReasons ?? metaRisk.reasons);
  const behavioralRaw = asRecord(row.behavioral_signals ?? row.behavioralSignals ?? metaRisk.behavioralSignals);
  const behavioralSignals: BehavioralSignals | null =
    Object.keys(behavioralRaw).length > 0 ? (behavioralRaw as unknown as BehavioralSignals) : null;

  const orderId = String(row.order_id ?? row.order_number ?? row.orderNumber ?? row.id ?? "").trim();
  const wilayaCode = row.wilaya_code ?? row.wilayaCode;
  const wilayaName = String(row.wilaya_name ?? row.wilaya ?? "").trim();
  const wilayaDisplay =
    wilayaCode && wilayaName && !wilayaName.startsWith(String(wilayaCode))
      ? `${String(wilayaCode).padStart(2, "0")} - ${wilayaName}`
      : wilayaName || (wilayaCode ? String(wilayaCode) : "غير محدد");

  return {
    orderId,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    customerName: String(row.customer_name ?? row.customerName ?? row.customer ?? "زبون"),
    phone: String(row.customer_phone ?? row.customerPhone ?? row.phone ?? ""),
    wilaya: wilayaDisplay,
    commune: String(row.commune ?? row.commune_name ?? row.communeName ?? ""),
    productName: String(row.product_name ?? row.productName ?? row.product_title ?? row.items ?? "طلب متجر ORVA"),
    totalDzd: Number(row.total ?? row.total_payable ?? row.grandTotalDzd ?? row.subtotal ?? 0) || 0,
    status: String(row.status ?? "pending"),
    riskScore: score,
    riskLevel: normalizeRiskLevel(row.risk_level ?? row.riskLevel ?? metaRisk.level, score),
    riskDecision: normalizeRiskDisposition(row.risk_decision ?? row.riskDecision ?? metaRisk.decision, isSpam, score),
    riskReasons: reasons.length > 0 ? reasons : ["تم عزله تلقائياً بواسطة محرك فحص السلوك والمخاطر."],
    wilayaWarning: Boolean(row.wilaya_warning ?? row.wilayaWarning ?? metaRisk.wilayaWarning),
    wilayaDeliveryRate:
      row.wilaya_delivery_rate != null
        ? Number(row.wilaya_delivery_rate)
        : row.wilayaDeliveryRate != null
          ? Number(row.wilayaDeliveryRate)
          : null,
    aiRiskVerdict:
      typeof (row.ai_risk_verdict ?? row.aiRiskVerdict ?? metaRisk.aiRiskVerdict) === "string"
        ? String(row.ai_risk_verdict ?? row.aiRiskVerdict ?? metaRisk.aiRiskVerdict)
        : null,
    deviceId:
      typeof (row.device_id ?? row.deviceId ?? behavioralSignals?.deviceId) === "string"
        ? String(row.device_id ?? row.deviceId ?? behavioralSignals?.deviceId)
        : null,
    behavioralSignals,
    attributionSource:
      typeof (row.attribution_source ?? row.attributionSource) === "string"
        ? String(row.attribution_source ?? row.attributionSource)
        : null,
  };
}

export async function listQuarantinedSpams(
  query: SpamsListQuery,
  options?: { demoMode?: boolean },
): Promise<SpamsListResponse> {
  const useDemo = Boolean(options?.demoMode || isServerDemoMode());
  let allSpamRows: SpamQuarantineItem[] = [];

  if (useDemo) {
    allSpamRows = DEFAULT_MOCK_ORDERS.map((mock) => {
      const mockKey = String(mock.orderId || mock.id || "");
      const override = demoRiskOverrides.get(mockKey);
      const merged: Record<string, unknown> = {
        ...mock,
        order_id: mockKey,
        ...(override ?? {}),
      };
      return { merged, isSpam: extractRowIsSpam(merged) };
    })
      .filter((entry) => entry.isSpam)
      .map((entry) => mapDbRowToSpamItem(entry.merged));
  } else if (isDatabaseConfigured()) {
    const db = getDatabaseClient() as any;
    let rawRows: Record<string, unknown>[] = [];
    try {
      const { data, error } = await db.from("orders").select("*").order("created_at", { ascending: false }).limit(500);
      if (!error && Array.isArray(data)) {
        rawRows = (data as Record<string, unknown>[]).filter((r) => extractRowIsSpam(r));
      } else if (error) {
        const fallback = await db.from("orders").select("*").eq("is_spam", true).limit(500);
        if (Array.isArray(fallback.data)) {
          rawRows = fallback.data as Record<string, unknown>[];
        }
      }
    } catch {
      rawRows = [];
    }
    allSpamRows = rawRows.map((r) => mapDbRowToSpamItem(r));
  } else {
    allSpamRows = getStoredFallbackOrders()
      .filter((fb) => extractRowIsSpam(fb as unknown as Record<string, unknown>))
      .map((fb) => mapDbRowToSpamItem(fb as unknown as Record<string, unknown>));
  }

  allSpamRows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const summary = {
    totalSpams: allSpamRows.length,
    blockedSignalsCount: allSpamRows.length,
    criticalCount: allSpamRows.filter((item) => item.riskLevel === "CRITICAL" || item.riskScore >= 80).length,
    todaySpamsCount: allSpamRows.filter((item) => item.createdAt.startsWith(todayPrefix)).length,
  };

  let filtered = allSpamRows;
  if (query.level !== "ALL") {
    filtered = filtered.filter((item) => item.riskLevel === query.level);
  }
  if (query.search) {
    const needle = query.search.toLowerCase();
    filtered = filtered.filter(
      (item) =>
        item.orderId.toLowerCase().includes(needle) ||
        item.customerName.toLowerCase().includes(needle) ||
        item.phone.includes(needle) ||
        item.wilaya.toLowerCase().includes(needle),
    );
  }

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize));
  const safePage = Math.min(query.page, totalPages);
  const start = (safePage - 1) * query.pageSize;
  const pageData = filtered.slice(start, start + query.pageSize);

  return {
    success: true,
    data: pageData,
    summary,
    pagination: {
      page: safePage,
      pageSize: query.pageSize,
      totalItems,
      totalPages,
    },
  };
}

function normalizeMutationAction(
  action: RiskOrderMutationAction,
): "MOVE_TO_ORDERS" | "MOVE_TO_SPAMS" | "BLOCK_SENDER" | "TRUST_SENDER" {
  switch (action) {
    case "TRUST":
    case "TRUST_SENDER":
      return "TRUST_SENDER";
    case "BLOCK":
    case "BLOCK_SENDER":
      return "BLOCK_SENDER";
    case "UNBLOCK":
    case "MOVE_TO_ORDERS":
      return "MOVE_TO_ORDERS";
    case "MOVE_TO_SPAMS":
      return "MOVE_TO_SPAMS";
  }
}

export async function findOrderInDb(orderId: string): Promise<Record<string, unknown> | null> {
  if (!isDatabaseConfigured()) return null;
  const clean = sanitizeOrIdentifier(orderId);
  if (!clean) return null;

  try {
    const db = getDatabaseClient() as any;
    const pairs: Array<[string, string]> = [
      ["order_id", clean],
      ["order_number", clean],
    ];
    if (UUID_REGEX.test(clean)) pairs.unshift(["id", clean]);
    const q = applyOrEquals(db.from("orders").select("*"), pairs);
    const res = await (typeof q.limit === "function" ? q.limit(1).maybeSingle() : q.maybeSingle());
    if (res?.data && typeof res.data === "object") {
      return res.data as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export async function mutateOrderRiskDisposition(params: {
  orderId: string;
  action: RiskOrderMutationAction;
  reason?: string;
  actor: string;
  demoMode?: boolean;
  metaOptions?: MetaDispatchOptions;
}): Promise<{
  found: boolean;
  orderId: string;
  isSpam: boolean;
  riskScore: number;
  riskLevel: RiskLevel;
  riskDecision: RiskDisposition;
  leadSignalDispatched: boolean;
}> {
  const canonicalAction = normalizeMutationAction(params.action);
  const useDemo = Boolean(params.demoMode || isServerDemoMode());

  if (useDemo) {
    const mock = DEFAULT_MOCK_ORDERS.find((o) => String(o.orderId || o.id || "") === params.orderId);
    if (!mock) {
      return {
        found: false,
        orderId: params.orderId,
        isSpam: false,
        riskScore: 0,
        riskLevel: "LOW",
        riskDecision: "ALLOW",
        leadSignalDispatched: false,
      };
    }
    const mockKey = String(mock.orderId || mock.id || params.orderId);
    const prevOverride = demoRiskOverrides.get(mockKey);
    const prevScore = Number(prevOverride?.riskScore ?? (mock as any).riskScore ?? (mock as any).risk_score ?? 0);
    const nextIsSpam = canonicalAction === "MOVE_TO_SPAMS" || canonicalAction === "BLOCK_SENDER";
    const nextScore =
      canonicalAction === "TRUST_SENDER"
        ? 0
        : canonicalAction === "MOVE_TO_ORDERS"
          ? Math.min(20, prevScore)
          : canonicalAction === "BLOCK_SENDER"
            ? 95
            : Math.max(50, prevScore);
    const nextLevel: RiskLevel =
      canonicalAction === "BLOCK_SENDER"
        ? "CRITICAL"
        : canonicalAction === "MOVE_TO_SPAMS"
          ? nextScore >= 60
            ? "HIGH"
            : "MEDIUM"
          : "LOW";
    const nextDecision: RiskDisposition = canonicalAction === "BLOCK_SENDER" ? "BLOCK" : nextIsSpam ? "SPAM" : "ALLOW";

    demoRiskOverrides.set(mockKey, {
      ...prevOverride,
      isSpam: nextIsSpam,
      riskScore: nextScore,
      riskLevel: nextLevel,
      riskDecision: nextDecision,
    });

    return {
      found: true,
      orderId: mockKey,
      isSpam: nextIsSpam,
      riskScore: nextScore,
      riskLevel: nextLevel,
      riskDecision: nextDecision,
      leadSignalDispatched: false,
    };
  }

  const dbRow = await findOrderInDb(params.orderId);
  if (!dbRow) {
    // Check fallback store in non-DB environments
    const fbAll = getStoredFallbackOrders();
    const fbTarget = fbAll.find((o) => o.id === params.orderId || o.orderNumber === params.orderId);
    if (!fbTarget) {
      return {
        found: false,
        orderId: params.orderId,
        isSpam: false,
        riskScore: 0,
        riskLevel: "LOW",
        riskDecision: "ALLOW",
        leadSignalDispatched: false,
      };
    }
    const nextIsSpam = canonicalAction === "MOVE_TO_SPAMS" || canonicalAction === "BLOCK_SENDER";
    const nextScore = canonicalAction === "BLOCK_SENDER" ? 95 : nextIsSpam ? 50 : 0;
    const nextLevel: RiskLevel = canonicalAction === "BLOCK_SENDER" ? "CRITICAL" : nextIsSpam ? "MEDIUM" : "LOW";
    const nextDecision: RiskDisposition = canonicalAction === "BLOCK_SENDER" ? "BLOCK" : nextIsSpam ? "SPAM" : "ALLOW";
    (fbTarget as any).isSpam = nextIsSpam;
    (fbTarget as any).is_spam = nextIsSpam;
    (fbTarget as any).riskScore = nextScore;
    (fbTarget as any).riskLevel = nextLevel;
    (fbTarget as any).riskDecision = nextDecision;
    saveAllFallbackOrders(fbAll);
    return {
      found: true,
      orderId: fbTarget.orderNumber || fbTarget.id,
      isSpam: nextIsSpam,
      riskScore: nextScore,
      riskLevel: nextLevel,
      riskDecision: nextDecision,
      leadSignalDispatched: false,
    };
  }

  const wasSpam = extractRowIsSpam(dbRow);
  const prevScore = Number(dbRow.risk_score ?? 0) || 0;
  const prevReasons = parseStringArray(dbRow.risk_reasons);
  const nextIsSpam = canonicalAction === "MOVE_TO_SPAMS" || canonicalAction === "BLOCK_SENDER";

  let nextScore = prevScore;
  let nextLevel: RiskLevel = "LOW";
  let nextDecision: RiskDisposition = "ALLOW";
  const updatedReasons = [...prevReasons];

  if (canonicalAction === "TRUST_SENDER") {
    nextScore = 0;
    nextLevel = "LOW";
    nextDecision = "ALLOW";
    if (params.reason) updatedReasons.push(`توثيق يدوي: ${params.reason}`);
  } else if (canonicalAction === "MOVE_TO_ORDERS") {
    nextScore = Math.min(20, prevScore);
    nextLevel = "LOW";
    nextDecision = "ALLOW";
    if (params.reason) updatedReasons.push(`استعادة لإدارة الطلبيات: ${params.reason}`);
  } else if (canonicalAction === "MOVE_TO_SPAMS") {
    nextScore = Math.max(50, prevScore);
    nextLevel = nextScore >= 60 ? "HIGH" : "MEDIUM";
    nextDecision = "SPAM";
    updatedReasons.push(
      params.reason ? `نقل يدوي للسبام: ${params.reason}` : "تم نقلها يدوياً إلى جدول السبام من قبل الأدمين.",
    );
  } else if (canonicalAction === "BLOCK_SENDER") {
    nextScore = Math.max(95, prevScore);
    nextLevel = "CRITICAL";
    nextDecision = "BLOCK";
    updatedReasons.push(params.reason ? `حظر إداري: ${params.reason}` : "حظر نهائي من قبل الأدمين.");
  }

  const nowIso = new Date().toISOString();
  const db = getDatabaseClient() as any;
  const meta = asRecord(dbRow.metadata);
  const nextMetadata = {
    ...meta,
    risk: {
      ...asRecord(meta.risk),
      isSpam: nextIsSpam,
      score: nextScore,
      level: nextLevel,
      decision: nextDecision,
      releasedByAdmin: !nextIsSpam,
      reasons: updatedReasons,
      updatedBy: params.actor,
      updatedAt: nowIso,
    },
  };

  const primaryPatch: Record<string, unknown> = {
    is_spam: nextIsSpam,
    risk_score: nextScore,
    risk_level: nextLevel,
    risk_decision: nextDecision,
    risk_reasons: updatedReasons,
    metadata: nextMetadata,
    updated_at: nowIso,
  };

  const targetRowId = String(dbRow.id ?? "");
  const canonicalOrderNumber = String(dbRow.order_id ?? dbRow.order_number ?? params.orderId).trim();

  const updRes = targetRowId
    ? await db.from("orders").update(primaryPatch).eq("id", targetRowId)
    : await db.from("orders").update(primaryPatch).eq("order_id", canonicalOrderNumber);

  if (updRes?.error) {
    // Never drop is_spam on schema fallback; drop only optional risk_reasons column if it errored.
    const { risk_reasons: _omitReasons, ...safePatch } = primaryPatch;
    if (targetRowId) {
      await db.from("orders").update(safePatch).eq("id", targetRowId);
    } else {
      await db.from("orders").update(safePatch).eq("order_id", canonicalOrderNumber);
    }
  }

  // Update customer reputation profile
  const customerPhone = String(dbRow.customer_phone ?? dbRow.phone ?? "");
  const deviceId = (dbRow.device_id ?? null) as string | null;
  const clientIpHash = (dbRow.client_ip_hash ?? null) as string | null;

  if (canonicalAction === "TRUST_SENDER") {
    await updateCustomerRiskReputation({
      phone: customerPhone,
      deviceId,
      clientIpHash,
      event: "ADMIN_TRUST",
      notes: params.reason || `Trusted via order ${canonicalOrderNumber}`,
    });
  } else if (canonicalAction === "BLOCK_SENDER") {
    await updateCustomerRiskReputation({
      phone: customerPhone,
      deviceId,
      clientIpHash,
      event: "ADMIN_BLOCK",
      notes: params.reason || `Blocked via order ${canonicalOrderNumber}`,
    });
  } else if (canonicalAction === "MOVE_TO_SPAMS") {
    await updateCustomerRiskReputation({
      phone: customerPhone,
      deviceId,
      clientIpHash,
      event: "SPAM_QUARANTINED",
      notes: params.reason || `Moved to Spams (${canonicalOrderNumber})`,
    });
  } else if (canonicalAction === "MOVE_TO_ORDERS" && wasSpam) {
    await updateCustomerRiskReputation({
      phone: customerPhone,
      deviceId,
      clientIpHash,
      event: "ADMIN_UNBLOCK",
      notes: params.reason || `Restored from Spams (${canonicalOrderNumber})`,
    });
  }

  // Non-blocking audit log
  try {
    await db.from("audit_logs").insert({
      id: crypto.randomUUID(),
      entity_type: "order_risk",
      entity_id: canonicalOrderNumber,
      action: canonicalAction,
      actor: params.actor,
      details: {
        previousIsSpam: wasSpam,
        nextIsSpam,
        nextScore,
        nextDecision,
        reason: params.reason ?? null,
      },
      created_at: nowIso,
    });
  } catch {
    // Non-blocking
  }

  // Rescue deferred Meta CAPI `Purchase` signal once when moving an order OUT of Spams into Orders Management
  let leadSignalDispatched = false;
  if (wasSpam && !nextIsSpam) {
    try {
      const metaAttribution = asRecord(meta.attribution);
      const metaTelemetry = asRecord(meta.metaTelemetry);
      const purchaseRes = await onOrderCreatedMetaCapi(
        {
          orderNumber: canonicalOrderNumber,
          orderId: targetRowId || canonicalOrderNumber,
          customerName: String(dbRow.customer_name ?? ""),
          customerPhone,
          wilayaCode: Number(dbRow.wilaya_code ?? 0) || null,
          wilayaName: String(dbRow.wilaya_name ?? ""),
          communeName: String(dbRow.commune ?? ""),
          email: (meta.customerEmail ?? null) as string | null,
          visitorId: (metaTelemetry.visitorId ?? null) as string | null,
          packId: String(dbRow.pack_id ?? meta.packId ?? ""),
          productName: String(dbRow.product_name ?? ""),
          subtotal: (dbRow.subtotal ?? null) as number | null,
          totalPayable: (dbRow.total ?? dbRow.total_price ?? null) as number | null,
          fbclid: (dbRow.fbclid ?? metaTelemetry.fbclid ?? metaAttribution.fbclid ?? null) as string | null,
          fbp: (dbRow.fbp ?? metaTelemetry.fbp ?? metaAttribution.fbp ?? null) as string | null,
          fbc: (dbRow.fbc ?? metaTelemetry.fbc ?? metaAttribution.fbc ?? null) as string | null,
          clientIp: (dbRow.client_ip ?? metaTelemetry.clientIp ?? null) as string | null,
          clientUserAgent: (dbRow.client_user_agent ?? metaTelemetry.clientUserAgent ?? null) as string | null,
          eventSourceUrl: (dbRow.event_source_url ?? metaTelemetry.eventSourceUrl ?? null) as string | null,
          createdAt: (dbRow.created_at ?? null) as string | null,
          attributionSource: (dbRow.attribution_source ?? null) as string | null,
          isSpam: false,
          metadata: nextMetadata,
        },
        params.metaOptions,
      );
      if (purchaseRes.skipped) {
        console.warn(
          "[Meta CAPI Rescue Purchase Skipped]",
          JSON.stringify({
            orderNumber: canonicalOrderNumber,
            eventId: purchaseRes.eventId ?? `purchase:${canonicalOrderNumber}`,
            reason: purchaseRes.reason ?? "unknown",
          }),
        );
      }
      leadSignalDispatched = Boolean(purchaseRes.enqueued || purchaseRes.duplicate);
    } catch (rescueErr) {
      console.error(
        "[Meta CAPI Rescue Purchase Error]",
        JSON.stringify({
          orderNumber: canonicalOrderNumber,
          error: (rescueErr instanceof Error ? rescueErr.message : String(rescueErr ?? "unknown")).replace(
            /EAA[A-Za-z0-9_-]{8,}/g,
            "[REDACTED_TOKEN]",
          ),
        }),
      );
      leadSignalDispatched = false;
    }
  }

  return {
    found: true,
    orderId: canonicalOrderNumber,
    isSpam: nextIsSpam,
    riskScore: nextScore,
    riskLevel: nextLevel,
    riskDecision: nextDecision,
    leadSignalDispatched,
  };
}

/**
 * Strips any accidental LLM preamble, greetings, markdown fences, or filler phrases
 * so the returned verdict ALWAYS begins immediately with the direct verdict (`القرار:`).
 */
export function sanitizeZeroPreambleVerdict(rawText: string, fallbackVerdict: string): string {
  const singleLine = String(rawText ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!singleLine) return fallbackVerdict;

  const directIdx = singleLine.indexOf("القرار:");
  if (directIdx >= 0) {
    return singleLine.slice(directIdx).trim().slice(0, 480);
  }

  const altIdx = singleLine.indexOf("الحكم:");
  if (altIdx >= 0) {
    return singleLine
      .slice(altIdx)
      .replace(/^الحكم:/, "القرار:")
      .trim()
      .slice(0, 480);
  }

  // Strip common Arabic conversational preambles if the model omitted the exact label
  const stripped = singleLine
    .replace(
      /^(?:مرحبا[ً]?|أهلا[ً]?|بالتأكيد|طبعاً|بناءً على[^،:]*[،:]|بعد مراجعة[^،:]*[،:]|إليك[^،:]*[،:]|نتيجة التحليل[،:]?)\s*/iu,
      "",
    )
    .trim();

  if (!stripped) return fallbackVerdict;
  return `القرار: ${stripped}`.slice(0, 480);
}

function buildDeterministicDirectVerdict(item: SpamQuarantineItem): string {
  const mainReason = item.riskReasons[0] || "مؤشرات سلوكية غير اعتيادية أثناء الطلب";
  if (item.riskScore >= 75 || item.riskDecision === "BLOCK") {
    return `القرار: سبام مؤكد (${item.riskScore}/100) — السبب: ${mainReason} — التوصية: إبقاء في السبام وحظر الرقم.`;
  }
  if (item.riskScore >= 40 || item.riskDecision === "SPAM") {
    return `القرار: طلب مشبوه عالي المخاطر (${item.riskScore}/100) — السبب: ${mainReason} — التوصية: إبقاء في السبام أو التحقق الهاتفي الصارم قبل الإخراج.`;
  }
  if (item.wilayaWarning && item.wilayaDeliveryRate !== null) {
    return `القرار: زبون بسلوك طبيعي من ولاية منخفضة التسليم (${item.wilayaDeliveryRate}%) — السبب: لا توجد مؤشرات بوت أو تكرار — التوصية: إبقاء في إدارة الطلبيات مع تأكيد هاتفي واضح.`;
  }
  return `القرار: طلب طبيعي منخفض الخطورة (${item.riskScore}/100) — السبب: سلوك التصفح والملء بشري وسليم — التوصية: معالجة الطلبية بشكل اعتيادي.`;
}

export async function generateDirectAiRiskVerdict(params: {
  orderId: string;
  demoMode?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ found: boolean; orderId: string; verdict: string }> {
  const useDemo = Boolean(params.demoMode || isServerDemoMode());

  let targetItem: SpamQuarantineItem | null = null;
  let dbRowId: string | null = null;
  let existingMetadata: Record<string, unknown> = {};

  if (useDemo) {
    const mock = DEFAULT_MOCK_ORDERS.find((o) => String(o.orderId || o.id || "") === params.orderId);
    if (!mock) return { found: false, orderId: params.orderId, verdict: "" };
    const mockKey = String(mock.orderId || mock.id || params.orderId);
    const override = demoRiskOverrides.get(mockKey);
    targetItem = mapDbRowToSpamItem({ ...mock, order_id: mockKey, ...(override ?? {}) });
  } else {
    const dbRow = await findOrderInDb(params.orderId);
    if (dbRow) {
      dbRowId = typeof dbRow.id === "string" ? dbRow.id : null;
      existingMetadata = asRecord(dbRow.metadata);
      targetItem = mapDbRowToSpamItem(dbRow);
    } else {
      const fb = getStoredFallbackOrders().find((o) => o.id === params.orderId || o.orderNumber === params.orderId);
      if (fb) {
        targetItem = mapDbRowToSpamItem(fb as unknown as Record<string, unknown>);
      }
    }
  }

  if (!targetItem) {
    return { found: false, orderId: params.orderId, verdict: "" };
  }

  const fallbackVerdict = buildDeterministicDirectVerdict(targetItem);
  let finalVerdict = fallbackVerdict;

  // Attempt live Gemini zero-preamble analysis when API key is available
  let apiKey = (process.env.GEMINI_API_KEY || "").trim();
  let geminiEnabled = true;
  try {
    const settings = await getAdminSettingsInternal();
    if (settings.geminiAi.apiKey) apiKey = settings.geminiAi.apiKey.trim();
    geminiEnabled = settings.geminiAi.enabled !== false;
  } catch {
    // Ignore settings lookup error
  }

  const isAutomatedTestWithoutMock = process.env.NODE_ENV === "test" && !params.fetchImpl;

  if (apiKey && geminiEnabled && !isAutomatedTestWithoutMock && !useDemo) {
    const systemPrompt = [
      "أنت وكيل فحص الطلبيات الوهمية في نظام ORVA Store.",
      "قاعدة صارمة لا استثناء فيها: ممنوع منعاً باتاً كتابة أي مقدمات أو تحيات أو تمهيد (مثل مرحباً، إليك التحليل، بناءً على البيانات، بالتأكيد).",
      "أعطِ النتيجة النهائية مباشرة في سطر واحد فقط باللغة العربية يبدأ فوراً بصيغة:",
      "القرار: [التصنيف المختصر] (الدرجة/100) — السبب: [السبب الحاسم باختصار] — التوصية: [الإجراء المباشر للأدمين].",
    ].join("\n");

    const userPrompt = JSON.stringify({
      orderId: targetItem.orderId,
      customerName: targetItem.customerName,
      phone: targetItem.phone,
      wilaya: targetItem.wilaya,
      totalDzd: targetItem.totalDzd,
      riskScore: targetItem.riskScore,
      riskLevel: targetItem.riskLevel,
      riskReasons: targetItem.riskReasons,
      wilayaDeliveryRatePct: targetItem.wilayaDeliveryRate,
      behavioralSignals: targetItem.behavioralSignals,
    });

    const fetchFn = params.fetchImpl ?? globalThis.fetch;
    for (const model of GEMINI_VERDICT_MODELS) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const res = await fetchFn(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              role: "system",
              parts: [{ text: systemPrompt }],
            },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.15,
              maxOutputTokens: 220,
            },
          }),
          signal: AbortSignal.timeout(5_000),
        });
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as any;
          const rawCandidate = json?.candidates?.[0]?.content?.parts
            ?.filter((p: any) => p?.thought !== true)
            ?.map((p: any) => String(p?.text ?? ""))
            ?.join(" ")
            ?.trim();
          if (rawCandidate) {
            finalVerdict = sanitizeZeroPreambleVerdict(rawCandidate, fallbackVerdict);
            break;
          }
        }
      } catch {
        // Try next model or deterministic fallback
      }
    }
  }

  // Persist verdict
  if (useDemo) {
    const prev = demoRiskOverrides.get(targetItem.orderId) ?? {};
    demoRiskOverrides.set(targetItem.orderId, {
      ...prev,
      aiRiskVerdict: finalVerdict,
    });
  } else if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const nowIso = new Date().toISOString();
      const nextMeta = {
        ...existingMetadata,
        risk: {
          ...asRecord(existingMetadata.risk),
          aiRiskVerdict: finalVerdict,
        },
      };
      const upd = dbRowId
        ? await db
            .from("orders")
            .update({ ai_risk_verdict: finalVerdict, metadata: nextMeta, updated_at: nowIso })
            .eq("id", dbRowId)
        : await db
            .from("orders")
            .update({ ai_risk_verdict: finalVerdict, metadata: nextMeta, updated_at: nowIso })
            .eq("order_id", targetItem.orderId);
      if (upd?.error) {
        if (dbRowId) {
          await db.from("orders").update({ metadata: nextMeta, updated_at: nowIso }).eq("id", dbRowId);
        } else {
          await db.from("orders").update({ metadata: nextMeta, updated_at: nowIso }).eq("order_id", targetItem.orderId);
        }
      }
    } catch {
      // Non-blocking persistence
    }
  }

  return {
    found: true,
    orderId: targetItem.orderId,
    verdict: finalVerdict,
  };
}

export async function exportExclusionAudienceCsv(options?: { demoMode?: boolean }): Promise<string> {
  const useDemo = Boolean(options?.demoMode || isServerDemoMode());
  const entries = new Map<
    string,
    { phoneMetaHash: string; phoneTikTokHash: string; externalIdHash: string; reason: string }
  >();

  const registerPhone = (rawPhone: string, refId: string, reason: string) => {
    const e164Digits = normalizePhoneForMetaE164(rawPhone);
    if (!e164Digits) return;
    if (entries.has(e164Digits)) return;
    entries.set(e164Digits, {
      phoneMetaHash: sha256Hex(e164Digits),
      phoneTikTokHash: sha256Hex(`+${e164Digits}`),
      externalIdHash: sha256Hex(refId || e164Digits),
      reason,
    });
  };

  if (useDemo) {
    for (const mock of DEFAULT_MOCK_ORDERS) {
      const mockKey = String(mock.orderId || mock.id || "");
      const override = demoRiskOverrides.get(mockKey);
      const merged = { ...mock, order_id: mockKey, ...(override ?? {}) } as Record<string, unknown>;
      if (extractRowIsSpam(merged)) {
        registerPhone(String(mock.phone ?? ""), mockKey, "DEMO_SPAM_QUARANTINE");
      }
    }
  } else if (isDatabaseConfigured()) {
    const db = getDatabaseClient() as any;
    try {
      const { data: profiles } = await db.from("customer_risk_profiles").select("*").limit(2000);
      if (Array.isArray(profiles)) {
        for (const p of profiles) {
          const status = String(p.trust_status ?? "").toUpperCase();
          const ret = Number(p.returned_count ?? 0);
          const del = Number(p.delivered_count ?? 0);
          const spam = Number(p.spam_count ?? 0);
          if (status === "BLOCKED") {
            registerPhone(String(p.phone_normalized ?? ""), String(p.id ?? ""), "BLOCKED_PROFILE");
          } else if (spam >= 1) {
            registerPhone(String(p.phone_normalized ?? ""), String(p.id ?? ""), "SPAM_QUARANTINE");
          } else if (del === 0 && ret >= 2) {
            registerPhone(String(p.phone_normalized ?? ""), String(p.id ?? ""), "REPEAT_RETURNED_NO_DELIVERY");
          }
        }
      }
    } catch {
      // Pre-migration fallback
    }

    try {
      const { data: spamOrders } = await db
        .from("orders")
        .select("order_id, customer_phone, phone, is_spam, risk_decision, metadata")
        .limit(1000);
      if (Array.isArray(spamOrders)) {
        for (const o of spamOrders as Record<string, unknown>[]) {
          if (extractRowIsSpam(o)) {
            registerPhone(
              String(o.customer_phone ?? o.phone ?? ""),
              String(o.order_id ?? ""),
              String(o.risk_decision ?? "SPAM").toUpperCase(),
            );
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  const lines = ["phone,phone_e164_plus,external_id,reason"];
  for (const row of entries.values()) {
    lines.push(`${row.phoneMetaHash},${row.phoneTikTokHash},${row.externalIdHash},${sanitizeCsvCell(row.reason)}`);
  }
  return `${lines.join("\n")}\n`;
}
