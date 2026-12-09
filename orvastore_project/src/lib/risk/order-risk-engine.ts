import type { CheckoutWilayaRiskEvaluation } from "@/lib/analytics/wilaya-risk-guardrails";
import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import type {
  BehavioralSignals,
  CustomerTrustStatus,
  OrderRiskAssessment,
  RiskDisposition,
  RiskLevel,
} from "@/lib/risk/contracts";
import { normalizeAlgerianPhone } from "@/lib/types/checkout";

import crypto from "node:crypto";

export interface EvaluateOrderRiskInput {
  customerName: string;
  customerPhone: string;
  wilayaCode: number;
  packId: string;
  clientIp?: string | null;
  vpnReasons?: string[];
  behavioralSignals?: BehavioralSignals | null;
  wilayaRisk: CheckoutWilayaRiskEvaluation;
  now?: Date;
}

interface RiskProfileRow {
  id: string;
  phone_normalized: string;
  last_device_id?: string | null;
  last_ip_hash?: string | null;
  trust_status?: string | null;
  delivered_count?: number | null;
  returned_count?: number | null;
  cancelled_count?: number | null;
  spam_count?: number | null;
}

interface RecentOrderRow {
  order_id?: string | null;
  customer_phone?: string | null;
  phone?: string | null;
  device_id?: string | null;
  status?: string | null;
  created_at?: string | null;
}

export function hashClientIp(ip?: string | null): string | null {
  const clean = String(ip ?? "")
    .trim()
    .toLowerCase();
  if (!clean || clean === "unknown") return null;
  const pepper = process.env.ADMIN_JWT_SECRET?.slice(0, 16) || "orva-ip-pepper-v1";
  return crypto.createHash("sha256").update(`ip:${pepper}:${clean}`, "utf8").digest("hex");
}

export function isGibberishOrPlaceholderName(rawName: string): boolean {
  const trimmed = rawName.trim().replace(/\s+/g, " ");
  if (!trimmed) return true;
  if (/^\d+$/.test(trimmed)) return true;
  if (/(.)\1{4,}/u.test(trimmed.replace(/\s+/g, ""))) return true;
  if (/^(test|testing|fake|spam|asdf|qwerty|azerty|تجربة|تيست|وهمي)$/iu.test(trimmed)) {
    return true;
  }
  return false;
}

export function isRepeatedDigitFakePhone(normalizedPhone: string): boolean {
  return /^0[567](\d)\1{7}$/.test(normalizedPhone);
}

function classifyScore(score: number): { level: RiskLevel; decision: RiskDisposition; isSpam: boolean } {
  if (score >= 80) {
    return { level: "CRITICAL", decision: "BLOCK", isSpam: true };
  }
  if (score >= 60) {
    return { level: "HIGH", decision: "SPAM", isSpam: true };
  }
  if (score >= 40) {
    return { level: "MEDIUM", decision: "SPAM", isSpam: true };
  }
  return { level: "LOW", decision: "ALLOW", isSpam: false };
}

async function fetchProfileAndHistory(params: {
  normalizedPhone: string;
  deviceId: string | null;
  clientIpHash: string | null;
  oneHourAgoIso: string;
}): Promise<{
  phoneProfile: RiskProfileRow | null;
  deviceBlocked: boolean;
  recentDeviceOrders: RecentOrderRow[];
  recentIpOrders: RecentOrderRow[];
  recentPhoneOrders: RecentOrderRow[];
  historicalPhoneOrders: RecentOrderRow[];
}> {
  const empty = {
    phoneProfile: null,
    deviceBlocked: false,
    recentDeviceOrders: [] as RecentOrderRow[],
    recentIpOrders: [] as RecentOrderRow[],
    recentPhoneOrders: [] as RecentOrderRow[],
    historicalPhoneOrders: [] as RecentOrderRow[],
  };
  if (!isDatabaseConfigured()) return empty;

  const db = getDatabaseClient() as any;
  let phoneProfile: RiskProfileRow | null = null;
  let deviceBlocked = false;
  let recentDeviceOrders: RecentOrderRow[] = [];
  let recentIpOrders: RecentOrderRow[] = [];
  let recentPhoneOrders: RecentOrderRow[] = [];
  let historicalPhoneOrders: RecentOrderRow[] = [];

  try {
    const profQuery = db.from("customer_risk_profiles")?.select?.("*");
    if (profQuery?.eq) {
      const { data } = await profQuery.eq("phone_normalized", params.normalizedPhone).maybeSingle();
      if (data) phoneProfile = data as RiskProfileRow;
    }
    if (params.deviceId) {
      const devProfQuery = db.from("customer_risk_profiles")?.select?.("trust_status");
      if (devProfQuery?.eq) {
        const { data: devRows } = await devProfQuery
          .eq("last_device_id", params.deviceId)
          .eq("trust_status", "BLOCKED")
          .limit(1);
        if (Array.isArray(devRows) && devRows.length > 0) {
          deviceBlocked = true;
        }
      }
    }
  } catch {
    // Graceful pre-migration fallback when customer_risk_profiles does not exist yet
  }

  try {
    if (params.deviceId) {
      const q = db
        .from("orders")
        ?.select?.("order_id, customer_phone, phone, device_id, status, created_at")
        ?.eq?.("device_id", params.deviceId)
        ?.gte?.("created_at", params.oneHourAgoIso)
        ?.limit?.(10);
      if (q) {
        const { data } = await q;
        if (Array.isArray(data)) recentDeviceOrders = data as RecentOrderRow[];
      }
    }
  } catch {
    // Ignore mock/missing column
  }

  try {
    if (params.clientIpHash) {
      const q = db
        .from("orders")
        ?.select?.("order_id, customer_phone, phone, status, created_at")
        ?.eq?.("client_ip_hash", params.clientIpHash)
        ?.gte?.("created_at", params.oneHourAgoIso)
        ?.limit?.(10);
      if (q) {
        const { data } = await q;
        if (Array.isArray(data)) recentIpOrders = data as RecentOrderRow[];
      }
    }
  } catch {
    // Ignore mock/missing column
  }

  try {
    const q = db
      .from("orders")
      ?.select?.("order_id, customer_phone, phone, status, created_at")
      ?.eq?.("customer_phone", params.normalizedPhone)
      ?.limit?.(25);
    if (q) {
      const { data } = await q;
      if (Array.isArray(data)) {
        historicalPhoneOrders = data as RecentOrderRow[];
        recentPhoneOrders = historicalPhoneOrders.filter((r) => r.created_at && r.created_at >= params.oneHourAgoIso);
      }
    }
  } catch {
    // Ignore mock/missing column
  }

  return {
    phoneProfile,
    deviceBlocked,
    recentDeviceOrders,
    recentIpOrders,
    recentPhoneOrders,
    historicalPhoneOrders,
  };
}

/**
 * Evaluates behavioral, velocity, customer reputation, and wilaya signals.
 *
 * Key Invariant:
 * - A low-delivery-rate wilaya (<70%) ALONE never routes an order to Spams; it stays in
 *   Orders Management (`isSpam = false`, `wilayaWarning = true`) with an exclamation (!) alert
 *   and a single-line Telegram rate note.
 * - If a low-delivery-rate wilaya combines with suspicious behavior, velocity, or return history,
 *   the order escalates directly into Spams (`isSpam = true`).
 */
export async function evaluateOrderRiskForCheckout(input: EvaluateOrderRiskInput): Promise<OrderRiskAssessment> {
  const now = input.now ?? new Date();
  const oneHourAgoIso = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const normalizedPhone = normalizeAlgerianPhone(input.customerPhone);
  const signals = input.behavioralSignals ?? null;
  const deviceId = signals?.deviceId?.trim() || null;
  const clientIpHash = hashClientIp(input.clientIp);

  const history = await fetchProfileAndHistory({
    normalizedPhone,
    deviceId,
    clientIpHash,
    oneHourAgoIso,
  });

  let rawBehavioralAndHistoryScore = 0;
  let trustBonus = 0;
  const reasons: string[] = [];

  // 1. Explicit Blocklist / Verified Buyer Reputation
  const trustStatus = (history.phoneProfile?.trust_status ?? "NEUTRAL").toUpperCase();
  if (trustStatus === "BLOCKED") {
    rawBehavioralAndHistoryScore += 95;
    reasons.push("رقم الهاتف محظور مسبقاً في سجل المخاطر (BLOCKED).");
  }
  if (history.deviceBlocked) {
    rawBehavioralAndHistoryScore += 90;
    reasons.push("بصمة الجهاز مرتبطة بحساب محظور مسبقاً.");
  }

  const profileDelivered = Number(history.phoneProfile?.delivered_count ?? 0);
  const histDelivered = history.historicalPhoneOrders.filter(
    (r) => String(r.status ?? "").toUpperCase() === "DELIVERED",
  ).length;
  const totalDelivered = Math.max(profileDelivered, histDelivered);

  const profileReturned = Number(history.phoneProfile?.returned_count ?? 0);
  const histReturned = history.historicalPhoneOrders.filter(
    (r) => String(r.status ?? "").toUpperCase() === "RETURNED",
  ).length;
  const totalReturned = Math.max(profileReturned, histReturned);

  if (trustStatus === "TRUSTED_BUYER" || totalDelivered >= 1) {
    trustBonus = 35;
  }

  if (totalDelivered === 0 && totalReturned >= 2) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`سجل مرتجعات متكرر لنفس الرقم (${totalReturned} طلبيات روتور سابقة بدون استلام).`);
  } else if (totalDelivered === 0 && totalReturned === 1) {
    rawBehavioralAndHistoryScore += 25;
    reasons.push("سابقة طرد مرتجع (روتور) على نفس رقم الهاتف.");
  }

  // 2. Velocity & Multi-Phone Device Burst
  if (history.recentDeviceOrders.length >= 3) {
    rawBehavioralAndHistoryScore += 55;
    reasons.push(`تكرار مكثف: ${history.recentDeviceOrders.length + 1} طلبيات من نفس الجهاز خلال ساعة واحدة.`);
  } else if (history.recentDeviceOrders.length >= 1) {
    const distinctPhones = new Set(
      history.recentDeviceOrders
        .map((r) => normalizeAlgerianPhone(String(r.customer_phone ?? r.phone ?? "")))
        .filter(Boolean),
    );
    distinctPhones.add(normalizedPhone);
    if (distinctPhones.size >= 2) {
      rawBehavioralAndHistoryScore += 45;
      reasons.push(`استخدام ${distinctPhones.size} أرقام هواتف مختلفة من نفس الجهاز خلال أقل من ساعة.`);
    }
  }

  if (history.recentIpOrders.length >= 4) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`تدفق غير طبيعي من نفس عنوان الشبكة (${history.recentIpOrders.length + 1} طلبيات خلال ساعة).`);
  }

  if (history.recentPhoneOrders.length >= 2) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`تكرار إرسال ${history.recentPhoneOrders.length + 1} طلبيات بنفس رقم الهاتف خلال ساعة.`);
  }

  // 3. Storefront Behavioral Telemetry & Input Pattern Checks
  if (isGibberishOrPlaceholderName(input.customerName)) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`اسم زبون تجريبي أو غير حقيقي ("${input.customerName.trim().slice(0, 30)}").`);
  }

  if (isRepeatedDigitFakePhone(normalizedPhone)) {
    rawBehavioralAndHistoryScore += 50;
    reasons.push(`رقم هاتف بنمط أرقام مكررة وهمية (${normalizedPhone}).`);
  }

  if (Array.isArray(input.vpnReasons) && input.vpnReasons.length > 0) {
    rawBehavioralAndHistoryScore += 45;
    for (const r of input.vpnReasons) {
      reasons.push(r);
    }
  }

  if (signals) {
    const fillMs = signals.formFillDurationMs;
    const keys = signals.keystrokeCount ?? 0;
    const phoneChanges = signals.phoneChangeCount ?? 0;

    if (typeof fillMs === "number" && fillMs > 0 && fillMs < 2_500 && keys < 2) {
      rawBehavioralAndHistoryScore += 45;
      reasons.push(`ملء وإرسال آلي فائق السرعة (${(fillMs / 1000).toFixed(1)} ثانية بدون كتابة طبيعية).`);
    } else if (
      typeof fillMs === "number" &&
      fillMs > 0 &&
      fillMs < 4_500 &&
      signals.namePasted &&
      signals.phonePasted &&
      keys === 0
    ) {
      rawBehavioralAndHistoryScore += 25;
      reasons.push("لصق آلي كامل للاسم والهاتف مع إرسال سريع بدون تفاعل.");
    }

    if (phoneChanges >= 3) {
      rawBehavioralAndHistoryScore += 25;
      reasons.push(`تبديل رقم الهاتف ${phoneChanges} مرات داخل نفس الجلسة قبل الإرسال.`);
    }
  }

  // 4. Combine with Wilaya Delivery Rate Rule
  const wilayaFlagged = Boolean(input.wilayaRisk.warningTriggered);
  const wilayaRate = wilayaFlagged ? input.wilayaRisk.deliveryRatePct : null;

  let combinedScore = Math.max(0, rawBehavioralAndHistoryScore - trustBonus);

  if (wilayaFlagged) {
    if (rawBehavioralAndHistoryScore >= 20 && combinedScore > 0) {
      // Combined rule: Low-delivery wilaya + suspicious behavior/velocity/return -> escalate to Spams
      combinedScore = Math.min(100, Math.max(45, combinedScore + 25));
      reasons.push(
        `اجتماع مؤشر اشتباه مع ولاية منخفضة التسليم (${input.wilayaCode} - ${input.wilayaRisk.wilayaName}: ${input.wilayaRisk.deliveryRatePct}%).`,
      );
    } else {
      // Standalone low-delivery wilaya: keep out of Spams, surface (!) alert in Orders Management
      reasons.push(
        `ولاية منخفضة التسليم (${input.wilayaCode} - ${input.wilayaRisk.wilayaName}: نسبة التسليم ${input.wilayaRisk.deliveryRatePct}%).`,
      );
    }
  }

  combinedScore = Math.min(100, Math.round(combinedScore));
  const classification = classifyScore(combinedScore);

  return {
    score: combinedScore,
    level: classification.level,
    decision: classification.decision,
    isSpam: classification.isSpam,
    wilayaWarning: wilayaFlagged,
    wilayaDeliveryRate: wilayaRate,
    wilayaReturnedOrders: input.wilayaRisk.returnedOrders,
    wilayaOutcomesCount: input.wilayaRisk.outcomesCount,
    reasons,
    telegramWarningLine: wilayaFlagged ? input.wilayaRisk.telegramWarningLine : null,
    clientIpHash,
    deviceId,
    behavioralSignals: signals,
  };
}

/**
 * Updates `customer_risk_profiles` on verified actual delivery (`DELIVERED`), returns (`RETURNED`),
 * or explicit admin trust/block actions. Never throws on pre-migration environments.
 */
export async function updateCustomerRiskReputation(params: {
  phone?: string | null;
  deviceId?: string | null;
  clientIpHash?: string | null;
  event: "DELIVERED" | "RETURNED" | "CANCELLED" | "SPAM_QUARANTINED" | "ADMIN_TRUST" | "ADMIN_BLOCK" | "ADMIN_UNBLOCK";
  notes?: string;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const normalizedPhone = normalizeAlgerianPhone(String(params.phone ?? ""));
  if (!normalizedPhone) return;

  try {
    const db = getDatabaseClient() as any;
    const selectCall = db.from("customer_risk_profiles")?.select?.("*");
    if (!selectCall?.eq) return;

    const { data: existing } = await selectCall.eq("phone_normalized", normalizedPhone).maybeSingle();
    const nowIso = new Date().toISOString();

    const prevDelivered = Number(existing?.delivered_count ?? 0);
    const prevReturned = Number(existing?.returned_count ?? 0);
    const prevCancelled = Number(existing?.cancelled_count ?? 0);
    const prevSpam = Number(existing?.spam_count ?? 0);
    const prevStatus = (String(existing?.trust_status ?? "NEUTRAL").toUpperCase() || "NEUTRAL") as CustomerTrustStatus;

    let nextStatus: CustomerTrustStatus = prevStatus;
    let nextDelivered = prevDelivered;
    let nextReturned = prevReturned;
    let nextCancelled = prevCancelled;
    let nextSpam = prevSpam;
    let lastDeliveredAt: string | null = existing?.last_delivered_at ?? null;

    switch (params.event) {
      case "DELIVERED":
        nextDelivered += 1;
        lastDeliveredAt = nowIso;
        if (prevStatus !== "BLOCKED") {
          nextStatus = "TRUSTED_BUYER";
        }
        break;
      case "RETURNED":
        nextReturned += 1;
        if (nextDelivered === 0 && nextReturned >= 2 && prevStatus !== "BLOCKED") {
          nextStatus = "WATCHLIST";
        }
        break;
      case "CANCELLED":
        nextCancelled += 1;
        break;
      case "SPAM_QUARANTINED":
        nextSpam += 1;
        if (prevStatus === "NEUTRAL") nextStatus = "WATCHLIST";
        break;
      case "ADMIN_TRUST":
        nextStatus = "TRUSTED_BUYER";
        break;
      case "ADMIN_BLOCK":
        nextStatus = "BLOCKED";
        break;
      case "ADMIN_UNBLOCK":
        nextStatus = nextDelivered > 0 ? "TRUSTED_BUYER" : "NEUTRAL";
        break;
    }

    const rowPayload = {
      phone_normalized: normalizedPhone,
      last_device_id: params.deviceId ?? existing?.last_device_id ?? null,
      last_ip_hash: params.clientIpHash ?? existing?.last_ip_hash ?? null,
      trust_status: nextStatus,
      delivered_count: nextDelivered,
      returned_count: nextReturned,
      cancelled_count: nextCancelled,
      spam_count: nextSpam,
      last_delivered_at: lastDeliveredAt,
      ...(params.notes ? { notes: params.notes.slice(0, 250) } : {}),
      updated_at: nowIso,
    };

    if (existing?.id) {
      await db.from("customer_risk_profiles").update(rowPayload).eq("id", existing.id);
    } else {
      await db.from("customer_risk_profiles").insert({
        id: crypto.randomUUID(),
        ...rowPayload,
        created_at: nowIso,
      });
    }
  } catch {
    // Non-blocking when table is absent in mock/unit test environments
  }
}
