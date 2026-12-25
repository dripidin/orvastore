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
  const compact = trimmed.replace(/\s+/g, "");
  // Reject very short names (< 3 non-space chars)
  if (compact.length < 3) return true;
  // Reject strings with no letters (pure digits/symbols/punctuation/emojis)
  if (!/\p{L}/u.test(trimmed)) return true;
  // Reject mixed digits inside customer names (e.g. "ahmed123", "user99")
  if (/\d/.test(trimmed)) return true;
  // Reject 3+ identical consecutive characters (e.g. "aaa", "أأأأ", "xxx")
  if (/(.)\1{2,}/u.test(compact)) return true;
  // Reject common placeholder/test tokens (whole-name or space-separated token match)
  const normalizedLower = trimmed.toLowerCase();
  if (
    /^(test|testing|fake|spam|bot|xxx|aaa|azd|sdf|asdf|qwerty|azerty|تجربة|تجريب|تيست|وهمي|بلا)$/iu.test(
      normalizedLower,
    )
  ) {
    return true;
  }
  const tokens = normalizedLower.split(" ").filter(Boolean);
  if (
    tokens.some((tok) =>
      /^(test|testing|fake|spam|bot|xxx+|aaa+|asdf|qwerty|azerty|تجربة|تجريب|تيست|وهمي)$/iu.test(tok),
    )
  ) {
    return true;
  }
  return false;
}

function hasSequentialDigitRun(digits: string, minRun = 6): boolean {
  if (digits.length < minRun) return false;
  let asc = 1;
  let desc = 1;
  for (let i = 1; i < digits.length; i += 1) {
    const prev = digits.charCodeAt(i - 1) - 48;
    const curr = digits.charCodeAt(i) - 48;
    if (curr === prev + 1) {
      asc += 1;
      desc = 1;
    } else if (curr === prev - 1) {
      desc += 1;
      asc = 1;
    } else {
      asc = 1;
      desc = 1;
    }
    if (asc >= minRun || desc >= minRun) return true;
  }
  return false;
}

export function isRepeatedDigitFakePhone(normalizedPhone: string): boolean {
  // 1. All identical tail digits (e.g. 0555555555)
  if (/^0[567](\d)\1{7}$/.test(normalizedPhone)) return true;
  const tail = normalizedPhone.slice(2);
  // 2. Ascending/descending sequential runs of 6+ digits (e.g. 0551234567, 0669876543, 0550123456)
  if (hasSequentialDigitRun(tail, 6)) return true;
  // 3. Repeating 2-digit alternating pattern (e.g. 0550505050)
  if (/(\d{2})\1{2,}/.test(tail)) return true;
  // 4. Heavy digit repetition: 6+ identical consecutive digits, or two separate triples (e.g. 0551112223)
  if (/(\d)\1{5,}/.test(tail)) return true;
  if (/(\d)\1{2}.*(\d)\2{2}/.test(tail)) return true;
  return false;
}

function classifyScore(score: number): { level: RiskLevel; decision: RiskDisposition; isSpam: boolean } {
  if (score >= 80) {
    return { level: "CRITICAL", decision: "BLOCK", isSpam: true };
  }
  if (score >= 50) {
    return { level: "HIGH", decision: "SPAM", isSpam: true };
  }
  if (score >= 30) {
    // Flag as MEDIUM for visual review in Orders Management without hiding real buyers
    // or silencing Telegram / Meta CAPI Purchase alerts.
    return { level: "MEDIUM", decision: "ALLOW", isSpam: false };
  }
  return { level: "LOW", decision: "ALLOW", isSpam: false };
}

async function fetchProfileAndHistory(params: {
  normalizedPhone: string;
  deviceId: string | null;
  clientIpHash: string | null;
  oneHourAgoIso: string;
  twentyFourHoursAgoIso: string;
}): Promise<{
  phoneProfile: RiskProfileRow | null;
  deviceBlocked: boolean;
  recentDeviceOrders: RecentOrderRow[];
  recentDeviceOrders24h: RecentOrderRow[];
  recentIpOrders: RecentOrderRow[];
  recentIpOrders24h: RecentOrderRow[];
  recentPhoneOrders: RecentOrderRow[];
  recentPhoneOrders24h: RecentOrderRow[];
  historicalPhoneOrders: RecentOrderRow[];
}> {
  const empty = {
    phoneProfile: null,
    deviceBlocked: false,
    recentDeviceOrders: [] as RecentOrderRow[],
    recentDeviceOrders24h: [] as RecentOrderRow[],
    recentIpOrders: [] as RecentOrderRow[],
    recentIpOrders24h: [] as RecentOrderRow[],
    recentPhoneOrders: [] as RecentOrderRow[],
    recentPhoneOrders24h: [] as RecentOrderRow[],
    historicalPhoneOrders: [] as RecentOrderRow[],
  };
  if (!isDatabaseConfigured()) return empty;

  const db = getDatabaseClient() as any;
  let phoneProfile: RiskProfileRow | null = null;
  let deviceBlocked = false;
  let recentDeviceOrders: RecentOrderRow[] = [];
  let recentDeviceOrders24h: RecentOrderRow[] = [];
  let recentIpOrders: RecentOrderRow[] = [];
  let recentIpOrders24h: RecentOrderRow[] = [];
  let recentPhoneOrders: RecentOrderRow[] = [];
  let recentPhoneOrders24h: RecentOrderRow[] = [];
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
        ?.gte?.("created_at", params.twentyFourHoursAgoIso)
        ?.limit?.(25);
      if (q) {
        const { data } = await q;
        if (Array.isArray(data)) {
          recentDeviceOrders24h = data as RecentOrderRow[];
          recentDeviceOrders = recentDeviceOrders24h.filter(
            (r) => r.created_at && r.created_at >= params.oneHourAgoIso,
          );
        }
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
        ?.gte?.("created_at", params.twentyFourHoursAgoIso)
        ?.limit?.(25);
      if (q) {
        const { data } = await q;
        if (Array.isArray(data)) {
          recentIpOrders24h = data as RecentOrderRow[];
          recentIpOrders = recentIpOrders24h.filter((r) => r.created_at && r.created_at >= params.oneHourAgoIso);
        }
      }
    }
  } catch {
    // Ignore mock/missing column
  }

  try {
    const digitsAfterZero = params.normalizedPhone.startsWith("0")
      ? params.normalizedPhone.slice(1)
      : params.normalizedPhone;
    const phoneVariants = Array.from(
      new Set([params.normalizedPhone, `+213${digitsAfterZero}`, `213${digitsAfterZero}`, `00213${digitsAfterZero}`]),
    ).filter(Boolean);
    const ordersTable = db.from("orders")?.select?.("order_id, customer_phone, phone, status, created_at");
    const orExpr = phoneVariants.flatMap((v) => [`customer_phone.eq.${v}`, `phone.eq.${v}`]).join(",");
    const q = ordersTable?.or
      ? ordersTable.or(orExpr)?.limit?.(50)
      : ordersTable?.eq?.("customer_phone", params.normalizedPhone)?.limit?.(50);
    if (q) {
      const { data } = await q;
      if (Array.isArray(data)) {
        historicalPhoneOrders = data as RecentOrderRow[];
        recentPhoneOrders24h = historicalPhoneOrders.filter(
          (r) => r.created_at && r.created_at >= params.twentyFourHoursAgoIso,
        );
        recentPhoneOrders = recentPhoneOrders24h.filter((r) => r.created_at && r.created_at >= params.oneHourAgoIso);
      }
    }
  } catch {
    // Ignore mock/missing column
  }

  return {
    phoneProfile,
    deviceBlocked,
    recentDeviceOrders,
    recentDeviceOrders24h,
    recentIpOrders,
    recentIpOrders24h,
    recentPhoneOrders,
    recentPhoneOrders24h,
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
  const twentyFourHoursAgoIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const normalizedPhone = normalizeAlgerianPhone(input.customerPhone);
  const signals = input.behavioralSignals ?? null;
  const deviceId = signals?.deviceId?.trim() || null;
  const clientIpHash = hashClientIp(input.clientIp);

  const history = await fetchProfileAndHistory({
    normalizedPhone,
    deviceId,
    clientIpHash,
    oneHourAgoIso,
    twentyFourHoursAgoIso,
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
    trustBonus = 15;
  }

  if (totalDelivered === 0 && totalReturned >= 2) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`سجل مرتجعات متكرر لنفس الرقم (${totalReturned} طلبيات روتور سابقة بدون استلام).`);
  } else if (totalDelivered === 0 && totalReturned === 1) {
    rawBehavioralAndHistoryScore += 25;
    reasons.push("سابقة طرد مرتجع (روتور) على نفس رقم الهاتف.");
  }

  // 2. Strict Velocity & Multi-Phone Device Burst (1h + 24h windows)
  if (history.recentDeviceOrders.length >= 2) {
    rawBehavioralAndHistoryScore += 60;
    reasons.push(`تكرار مكثف: ${history.recentDeviceOrders.length + 1} طلبيات من نفس الجهاز خلال ساعة واحدة.`);
  } else if (history.recentDeviceOrders.length >= 1) {
    const distinctPhones = new Set(
      history.recentDeviceOrders
        .map((r) => normalizeAlgerianPhone(String(r.customer_phone ?? r.phone ?? "")))
        .filter(Boolean),
    );
    distinctPhones.add(normalizedPhone);
    if (distinctPhones.size >= 2) {
      rawBehavioralAndHistoryScore += 55;
      reasons.push(`استخدام ${distinctPhones.size} أرقام هواتف مختلفة من نفس الجهاز خلال أقل من ساعة.`);
    } else if (history.recentDeviceOrders24h.length >= 3) {
      rawBehavioralAndHistoryScore += 45;
      reasons.push(`تكرار ${history.recentDeviceOrders24h.length + 1} طلبيات من نفس الجهاز خلال 24 ساعة.`);
    }
  } else if (history.recentDeviceOrders24h.length >= 3) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`تكرار ${history.recentDeviceOrders24h.length + 1} طلبيات من نفس الجهاز خلال 24 ساعة.`);
  }

  if (history.recentIpOrders.length >= 2) {
    rawBehavioralAndHistoryScore += 50;
    reasons.push(`تدفق غير طبيعي من نفس عنوان الشبكة (${history.recentIpOrders.length + 1} طلبيات خلال ساعة).`);
  } else if (history.recentIpOrders24h.length >= 4) {
    rawBehavioralAndHistoryScore += 45;
    reasons.push(`تدفق غير طبيعي من نفس عنوان الشبكة (${history.recentIpOrders24h.length + 1} طلبيات خلال 24 ساعة).`);
  }

  const nonCompletedPhone1h = history.recentPhoneOrders.filter(
    (r) => !["DELIVERED", "COMPLETED"].includes(String(r.status ?? "").toUpperCase()),
  );
  const nonCompletedPhone24h = history.recentPhoneOrders24h.filter(
    (r) => !["DELIVERED", "COMPLETED"].includes(String(r.status ?? "").toUpperCase()),
  );
  if (nonCompletedPhone1h.length >= 1) {
    rawBehavioralAndHistoryScore += 50;
    reasons.push(`تكرار إرسال طلب غير مكتمل بنفس رقم الهاتف خلال ساعة (${nonCompletedPhone1h.length + 1} طلبيات).`);
  } else if (nonCompletedPhone24h.length >= 2) {
    rawBehavioralAndHistoryScore += 55;
    reasons.push(`تكرار إرسال ${nonCompletedPhone24h.length + 1} طلبيات غير مكتملة بنفس رقم الهاتف خلال 24 ساعة.`);
  }

  // 3. Storefront Behavioral Telemetry & Input Pattern Checks
  if (isGibberishOrPlaceholderName(input.customerName)) {
    rawBehavioralAndHistoryScore += 50;
    reasons.push(`اسم زبون تجريبي أو غير حقيقي ("${input.customerName.trim().slice(0, 30)}").`);
  }

  if (isRepeatedDigitFakePhone(normalizedPhone)) {
    rawBehavioralAndHistoryScore += 50;
    reasons.push(`رقم هاتف بنمط أرقام وهمية أو متسلسلة (${normalizedPhone}).`);
  }

  if (Array.isArray(input.vpnReasons) && input.vpnReasons.length > 0) {
    // Crossing the >= 50 spam threshold ensures explicit VPN/Tor or foreign-IP quarantines route to Spams.
    rawBehavioralAndHistoryScore += 55;
    for (const r of input.vpnReasons) {
      reasons.push(r);
    }
  }

  if (signals) {
    const fillMs = signals.formFillDurationMs;
    const keys = signals.keystrokeCount ?? 0;
    const phoneChanges = signals.phoneChangeCount ?? 0;

    if (typeof fillMs === "number" && fillMs > 0 && fillMs < 4_000 && keys < 3) {
      rawBehavioralAndHistoryScore += 55;
      reasons.push(`ملء وإرسال آلي سريع جداً (${(fillMs / 1000).toFixed(1)} ثانية بدون كتابة طبيعية).`);
    } else if (signals.namePasted && signals.phonePasted && keys === 0) {
      rawBehavioralAndHistoryScore += 50;
      reasons.push("لصق آلي كامل للاسم والهاتف بدون تفاعل لوحة المفاتيح.");
    }

    if (phoneChanges >= 3) {
      // Helper signal only: never quarantines a legitimate buyer by itself.
      rawBehavioralAndHistoryScore += 20;
      reasons.push(`تبديل رقم الهاتف الكامل ${phoneChanges} مرات داخل نفس الجلسة قبل الإرسال.`);
    }
  }

  // 4. Combine with Wilaya Delivery Rate Rule
  const wilayaFlagged = Boolean(input.wilayaRisk.warningTriggered);
  const wilayaRate = wilayaFlagged ? input.wilayaRisk.deliveryRatePct : null;

  let combinedScore = Math.max(0, rawBehavioralAndHistoryScore - trustBonus);

  if (wilayaFlagged) {
    if (rawBehavioralAndHistoryScore >= 25 && combinedScore > 0) {
      // Combined rule: Low-delivery wilaya + return history / substantial suspicion -> escalate to Spams
      // (phoneChanges >= 3 is only +20, so it never triggers escalation on its own).
      combinedScore = Math.min(100, Math.max(50, combinedScore + 25));
      reasons.push(
        `اجتماع مؤشر اشتباه مع ولاية منخفضة التسليم (${input.wilayaCode} - ${input.wilayaRisk.wilayaName}: ${input.wilayaRisk.deliveryRatePct}%).`,
      );
    } else {
      // Standalone low-delivery wilaya (or minor signal): keep out of Spams, surface (!) alert in Orders Management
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

export interface UpdatedCustomerRiskProfileSummary {
  trustStatus: CustomerTrustStatus;
  deliveredCount: number;
  returnedCount: number;
  cancelledCount: number;
  spamCount: number;
}

/**
 * Inserts an audit trail record into `risk_events` for lifecycle outcomes & risk scoring.
 * Never throws when table or insert mock is absent.
 */
export async function recordRiskEvent(params: {
  eventType: "CHECKOUT_SCORED" | "ORDER_DELIVERED" | "ORDER_RETURNED" | "ORDER_CANCELLED" | "SPAM_QUARANTINED";
  orderId?: string | null;
  phone?: string | null;
  deviceId?: string | null;
  clientIpHash?: string | null;
  score: number;
  reasons?: string[];
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    const db = getDatabaseClient() as any;
    const table = db.from("risk_events");
    if (typeof table?.insert !== "function") return;
    const normalizedPhone = normalizeAlgerianPhone(String(params.phone ?? "")) || null;
    const cleanOrderId = String(params.orderId ?? "").trim() || "unknown";
    const eventId = `${params.eventType.toLowerCase()}:${cleanOrderId}:${Date.now()}`;
    await table.insert({
      id: crypto.randomUUID(),
      event_id: eventId,
      event_type: params.eventType,
      store_id: "orvastore",
      order_id: cleanOrderId,
      actor_phone: normalizedPhone,
      device_id: params.deviceId ?? null,
      ip_hash: params.clientIpHash ?? null,
      score: Math.max(0, Math.min(100, Math.round(Number(params.score ?? 0) || 0))),
      reasons: Array.isArray(params.reasons) && params.reasons.length > 0 ? params.reasons.join(" | ") : null,
      metadata: params.metadata ?? {},
      created_at: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit logging
  }
}

/**
 * Updates `customer_risk_profiles` on verified actual delivery (`DELIVERED`), returns (`RETURNED`),
 * cancellations (`CANCELLED`), or explicit admin trust/block actions. Never throws on pre-migration environments.
 */
export async function updateCustomerRiskReputation(params: {
  phone?: string | null;
  deviceId?: string | null;
  clientIpHash?: string | null;
  event: "DELIVERED" | "RETURNED" | "CANCELLED" | "SPAM_QUARANTINED" | "ADMIN_TRUST" | "ADMIN_BLOCK" | "ADMIN_UNBLOCK";
  notes?: string;
}): Promise<UpdatedCustomerRiskProfileSummary | null> {
  if (!isDatabaseConfigured()) return null;
  const normalizedPhone = normalizeAlgerianPhone(String(params.phone ?? ""));
  if (!normalizedPhone) return null;

  try {
    const db = getDatabaseClient() as any;
    const selectCall = db.from("customer_risk_profiles")?.select?.("*");
    if (!selectCall?.eq) return null;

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
        if (nextDelivered === 0 && nextCancelled >= 3 && prevStatus === "NEUTRAL") {
          nextStatus = "WATCHLIST";
        }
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

    return {
      trustStatus: nextStatus,
      deliveredCount: nextDelivered,
      returnedCount: nextReturned,
      cancelledCount: nextCancelled,
      spamCount: nextSpam,
    };
  } catch {
    return null;
  }
}
