import { resolveOperationalOrderBucket } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";

/**
 * Pending-order Telegram reminder.
 *
 * "قيد الانتظار" is the count of orders whose real operational status is still
 * Pending (not confirmed, shipped, delivered, returned, or cancelled), that are
 * not spam and not an archived converted duplicate, whose pending-since time
 * (`created_at`) is on or after the stored epoch, and whose confirmation
 * outcome is not already confirmed or rejected. `no_answer` stays in this
 * count because the order is still waiting.
 *
 * "Old orders without a clear status" are that same pending set with no
 * confirmation outcome row at all. They are listed as order number + tracking
 * number. No tracking code is invented.
 *
 * Schedule: at most two sends per Africa/Algiers day, with at least 6 hours
 * between them. Nothing is eligible before the epoch, so days before publish
 * are not backfilled.
 */

export const REMINDER_GAP_MS = 6 * 60 * 60 * 1000;
export const REMINDER_DAILY_CAP = 2;
export const REMINDER_TIME_ZONE = "Africa/Algiers";
export const REMINDER_LIST_CAP = 8;

export type ConfirmationOutcome = "confirmed" | "rejected" | "no_answer";

export type PendingReminderCandidate = {
  orderId: string;
  wilaya: string;
  tracking: string | null;
  status: string | null;
  carrierStatus: string | null;
  inRedex: boolean;
  isSpam: boolean;
  conversionArchived: boolean;
  /** ISO time the order entered the queue. `created_at` is the pending-since field. */
  pendingSince: string | null;
  confirmationOutcome: ConfirmationOutcome | null;
};

export type ReminderLinkOrder = {
  orderId: string;
  wilaya: string;
  tracking: string | null;
};

export type ReminderSelection = {
  /** Orders still قيد الانتظار that this alert is about. */
  pending: ReminderLinkOrder[];
  /** Pending since the epoch with no confirmation outcome. */
  oldUnclear: ReminderLinkOrder[];
};

export type ReminderGateReason = "no-epoch" | "before-epoch" | "daily-cap" | "too-soon" | "ok";

export function calendarDayKey(date: Date, timeZone = REMINDER_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function confirmDeskOrderPath(orderId: string): string {
  return `/confirm-desk/orders?orderId=${encodeURIComponent(orderId)}`;
}

/** Public site origin from env. Returns null instead of guessing a domain. */
export function resolvePublicSiteOrigin(env: {
  NEXT_PUBLIC_APP_URL?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  APP_URL?: string;
}): string | null {
  const raw = [env.NEXT_PUBLIC_APP_URL, env.NEXT_PUBLIC_SITE_URL, env.APP_URL]
    .map((value) => (value ?? "").trim())
    .find((value) => value.length > 0);
  if (!raw) return null;
  return raw.replace(/\/$/, "");
}

export function parseEpochIso(raw: string | null | undefined): Date | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms);
}

function pendingSinceMs(value: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function isStillPending(order: PendingReminderCandidate): boolean {
  if (order.isSpam || order.conversionArchived) return false;
  if (order.confirmationOutcome === "confirmed" || order.confirmationOutcome === "rejected") return false;
  // Tracking is not a status. A pending order can already have a tracking
  // number, and that number is only the link label — it must not move the
  // order out of قيد الانتظار.
  const bucket = resolveOperationalOrderBucket({
    status: order.status,
    carrier_status: order.carrierStatus,
    in_redex: false,
    redex_tracking_code: null,
    redex_tracking_id: null,
  });
  return bucket === "Pending";
}

export function selectReminderOrders(orders: readonly PendingReminderCandidate[], epoch: Date): ReminderSelection {
  const epochMs = epoch.getTime();
  const pending: ReminderLinkOrder[] = [];
  const oldUnclear: ReminderLinkOrder[] = [];
  for (const order of orders) {
    const since = pendingSinceMs(order.pendingSince);
    if (since === null || since < epochMs) continue;
    if (!isStillPending(order)) continue;
    const link = {
      orderId: order.orderId.trim(),
      wilaya: order.wilaya.trim(),
      tracking: order.tracking?.trim() ? order.tracking.trim() : null,
    };
    if (!link.orderId) continue;
    pending.push(link);
    if (order.confirmationOutcome === null) oldUnclear.push(link);
  }
  return { pending, oldUnclear };
}

/**
 * Twice a day, 6 hours apart, only once `now` is on or after the epoch.
 * Sends before the epoch do not count, so a restart cannot backfill old days.
 */
export function evaluateReminderGate(input: { now: Date; epoch: Date | null; sentAt: readonly string[] }): {
  allow: boolean;
  reason: ReminderGateReason;
} {
  if (!input.epoch) return { allow: false, reason: "no-epoch" };
  const epochMs = input.epoch.getTime();
  if (input.now.getTime() < epochMs) return { allow: false, reason: "before-epoch" };

  const sentMs = input.sentAt
    .map((value) => Date.parse(value))
    .filter((ms) => Number.isFinite(ms) && ms >= epochMs)
    .sort((a, b) => a - b);
  const today = calendarDayKey(input.now);
  const sentToday = sentMs.filter((ms) => calendarDayKey(new Date(ms)) === today);
  if (sentToday.length >= REMINDER_DAILY_CAP) return { allow: false, reason: "daily-cap" };

  const last = sentMs[sentMs.length - 1];
  if (last !== undefined && input.now.getTime() - last < REMINDER_GAP_MS) {
    return { allow: false, reason: "too-soon" };
  }
  return { allow: true, reason: "ok" };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function linkLabel(origin: string | null, orderId: string, label: string): string {
  const safe = escapeHtml(label);
  if (!origin) return safe;
  const href = `${origin}${confirmDeskOrderPath(orderId)}`;
  return `<a href="${escapeHtml(href)}">${safe}</a>`;
}

function listLines(
  origin: string | null,
  orders: readonly ReminderLinkOrder[],
  labelOf: (order: ReminderLinkOrder) => string,
): string[] {
  const shown = orders.slice(0, REMINDER_LIST_CAP);
  const lines = shown.map((order) => linkLabel(origin, order.orderId, labelOf(order)));
  if (orders.length > shown.length) {
    lines.push(`و ${orders.length - shown.length} طلبية أخرى.`);
  }
  return lines;
}

/**
 * Short Arabic reminder written by this function.
 * Pending count is the قيد الانتظار count. Each pending order is linked as
 * "order wilaya". Each old unclear order is linked as "order tracking",
 * or the order number alone when tracking is absent.
 */
export function buildPendingReminderMessage(input: {
  pending: readonly ReminderLinkOrder[];
  oldUnclear: readonly ReminderLinkOrder[];
  origin: string | null;
}): string {
  const pendingCount = input.pending.length;
  const oldCount = input.oldUnclear.length;
  const lines = [
    `فريق التأكيد، الطابور ما زال مفتوحاً.`,
    `قيد الانتظار: ${pendingCount}`,
    `${pendingCount} طلبية ما زالت قيد الانتظار بلا قرار. افتحها واتخذ القرار اليوم.`,
    ...listLines(input.origin, input.pending, (order) =>
      `${order.orderId} ${order.wilaya || "ولاية غير محددة"}`.trim(),
    ),
    `بلا حالة واضحة: ${oldCount}`,
    oldCount === 0
      ? `لا توجد طلبية قديمة بلا نتيجة تأكيد.`
      : `${oldCount} طلبية تنتظر منذ بدء المتابعة وما زالت بلا نتيجة تأكيد.`,
    ...listLines(input.origin, input.oldUnclear, (order) =>
      order.tracking ? `${order.orderId} ${order.tracking}` : order.orderId,
    ),
    `الخطوة الآن: افتح الطلبية، اتصل بالزبون، ثم أكّد أو ارفض. لا تؤجل الطابور.`,
  ];
  return lines.filter(Boolean).join("\n");
}
