export const DEFAULT_CONFIRMATION_PAYOUT_DZD = 100;

export type StaffQueueScope = "active" | "spam" | "all";

export interface ConfirmationPayoutOrderInput {
  status?: string | null;
}

export interface ConfirmationPayoutSummary {
  deliveredCount: number;
  openCount: number;
  payoutDzd: number;
  rateDzd: number;
}

export interface StaffQueueScopeOrder {
  isSpam?: boolean;
  archived?: boolean;
}

const CLOSED_NON_DELIVERED_STATUSES = new Set(["CANCELLED", "CANCELED", "RETURNED"]);

const AD_SOURCE_KEYS = new Set<string>([
  "fbclid",
  "fbc",
  "fbp",
  "fb_campaign_id",
  "fbCampaignId",
  "fb_adset_id",
  "fbAdsetId",
  "fb_ad_id",
  "fbAdId",
  "utm_campaign",
  "utmCampaign",
  "utm_source",
  "utmSource",
  "utm_medium",
  "utmMedium",
  "utm_content",
  "utmContent",
  "utm_term",
  "utmTerm",
  "attribution",
  "attribution_source",
  "attributionSource",
  "ttclid",
  "ttp",
  "gclid",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isAdSourceKey(key: string): boolean {
  return AD_SOURCE_KEYS.has(key);
}

export function confirmationPayout(
  rateDzd: number,
  orders: ReadonlyArray<ConfirmationPayoutOrderInput>,
): ConfirmationPayoutSummary {
  const effectiveRate =
    Number.isFinite(rateDzd) && rateDzd >= 0 ? Math.round(rateDzd) : DEFAULT_CONFIRMATION_PAYOUT_DZD;

  let deliveredCount = 0;
  let openCount = 0;

  for (const order of orders) {
    const normalizedStatus = String(order?.status ?? "")
      .trim()
      .toUpperCase();
    if (normalizedStatus === "DELIVERED") {
      deliveredCount += 1;
    } else if (!CLOSED_NON_DELIVERED_STATUSES.has(normalizedStatus)) {
      openCount += 1;
    }
  }

  return {
    deliveredCount,
    openCount,
    payoutDzd: deliveredCount * effectiveRate,
    rateDzd: effectiveRate,
  };
}

export function filterStaffQueueScope<T extends StaffQueueScopeOrder>(
  orders: ReadonlyArray<T>,
  scope: StaffQueueScope = "active",
): T[] {
  if (scope === "spam") {
    return orders.filter((order) => !order.archived && Boolean(order.isSpam));
  }
  if (scope === "all") {
    return orders.filter((order) => !order.archived);
  }
  return orders.filter((order) => !order.archived && !order.isSpam);
}

function stripAdSourceInternal(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (Array.isArray(value)) {
    const existing = seen.get(value);
    if (existing) return existing;
    const result: unknown[] = [];
    seen.set(value, result);
    for (const item of value) {
      result.push(stripAdSourceInternal(item, seen));
    }
    return result;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const existing = seen.get(value);
  if (existing) return existing;

  const result: Record<string, unknown> = {};
  seen.set(value, result);

  for (const [key, nested] of Object.entries(value)) {
    if (isAdSourceKey(key)) {
      continue;
    }
    result[key] = stripAdSourceInternal(nested, seen);
  }

  return result;
}

export function stripAdSourceFields<T>(value: T): T {
  return stripAdSourceInternal(value, new WeakMap<object, unknown>()) as T;
}

export function stripMetaAdFields<T>(value: T): T {
  return stripAdSourceFields(value);
}

function containsAdSourceKeyInternal(value: unknown, seen: WeakSet<object>): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.some((item) => containsAdSourceKeyInternal(item, seen));
  }

  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (isAdSourceKey(key)) {
      return true;
    }
    if (containsAdSourceKeyInternal(nested, seen)) {
      return true;
    }
  }

  return false;
}

export function jsonContainsAdSourceKey(value: unknown): boolean {
  return containsAdSourceKeyInternal(value, new WeakSet<object>());
}
