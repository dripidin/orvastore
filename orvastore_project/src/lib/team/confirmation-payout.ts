export const DEFAULT_CONFIRMATION_PAYOUT_DZD = 100;

export interface PayoutOrder {
  status: string;
}

export interface ConfirmationPayoutSummary {
  deliveredCount: number;
  openCount: number;
  payoutDzd: number;
}

export function confirmationPayout(rateDzd: number, orders: PayoutOrder[]): ConfirmationPayoutSummary {
  const rate = Number.isFinite(rateDzd) && rateDzd >= 0 ? Math.round(rateDzd) : DEFAULT_CONFIRMATION_PAYOUT_DZD;
  let deliveredCount = 0;
  let openCount = 0;
  for (const order of orders) {
    if (String(order.status || "").toUpperCase() === "DELIVERED") deliveredCount += 1;
    else openCount += 1;
  }
  return { deliveredCount, openCount, payoutDzd: deliveredCount * rate };
}

export type StaffQueueScope = "active" | "spam" | "all";

export function filterStaffQueueScope<
  T extends { isSpam: boolean; archived: boolean; fakeOrderArchived?: boolean },
>(orders: T[], scope: StaffQueueScope): T[] {
  const visible = orders.filter((order) => !order.archived && !order.fakeOrderArchived);
  if (scope === "spam") return visible.filter((order) => order.isSpam);
  return visible.filter((order) => !order.isSpam);
}

export const AD_SOURCE_KEYS = [
  "fbclid",
  "fb_campaign_id",
  "fbCampaignId",
  "fb_adset_id",
  "fbAdsetId",
  "fb_ad_id",
  "fbAdId",
  "utm_campaign",
  "utmCampaign",
  "attribution",
  "attribution_source",
  "attributionSource",
  "ttclid",
  "ttp",
] as const;

const AD_SOURCE_KEY_SET = new Set<string>(AD_SOURCE_KEYS);

export function stripAdSourceFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripAdSourceFields(item)) as T;
  }
  if (!value || typeof value !== "object") return value;
  const next: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (AD_SOURCE_KEY_SET.has(key)) continue;
    next[key] = stripAdSourceFields(nested);
  }
  return next as T;
}

/** @deprecated Use stripAdSourceFields. Kept as a recursive alias. */
export function stripMetaAdFields<T>(value: T): T {
  return stripAdSourceFields(value);
}

export function jsonContainsAdSourceKey(value: unknown): boolean {
  const json = JSON.stringify(value);
  return AD_SOURCE_KEYS.some((key) => json.includes(`"${key}"`));
}
