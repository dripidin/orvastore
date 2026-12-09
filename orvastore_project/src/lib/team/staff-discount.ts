export const STAFF_DISCOUNT_BASE_DZD = 800;
export const STAFF_DISCOUNT_PERCENTS = [5, 10] as const;

export type StaffDiscountPercent = (typeof STAFF_DISCOUNT_PERCENTS)[number];

export function normalizeMaxDiscountPercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 10) return 10;
  return 5;
}

export function discountDzdFromPercent(percent: number, baseDzd = STAFF_DISCOUNT_BASE_DZD): number {
  const p = Number(percent);
  if (!Number.isFinite(p) || p <= 0) return 0;
  return Math.round((baseDzd * p) / 10);
}

export function allowedStaffDiscountPercents(maxPercent: number): StaffDiscountPercent[] {
  const cap = normalizeMaxDiscountPercent(maxPercent);
  return STAFF_DISCOUNT_PERCENTS.filter((percent) => percent <= cap);
}

export function resolveStaffDiscountChoice(
  requestedPercent: unknown,
  maxPercent: number,
  baseDzd = STAFF_DISCOUNT_BASE_DZD,
): { percent: number; dzd: number } {
  const requested = Number(requestedPercent);
  if (requested === 0) return { percent: 0, dzd: 0 };
  const allowed = allowedStaffDiscountPercents(maxPercent);
  const match = allowed.find((percent) => percent === requested);
  if (!match) {
    throw new Error("نسبة الخصم غير مسموحة لهذا العضو أو لهذه الطلبية.");
  }
  return { percent: match, dzd: discountDzdFromPercent(match, baseDzd) };
}

export function staffDiscountOptions(maxPercent: number, baseDzd = STAFF_DISCOUNT_BASE_DZD) {
  return allowedStaffDiscountPercents(maxPercent).map((percent) => ({
    percent,
    dzd: discountDzdFromPercent(percent, baseDzd),
  }));
}

export function percentFromDiscountDzd(dzd: number, baseDzd = STAFF_DISCOUNT_BASE_DZD): number {
  const amount = Math.round(Number(dzd) || 0);
  if (amount <= 0) return 0;
  const ten = discountDzdFromPercent(10, baseDzd);
  const five = discountDzdFromPercent(5, baseDzd);
  if (amount === ten) return 10;
  if (amount === five) return 5;
  if (amount >= ten) return 10;
  if (amount >= five) return 5;
  return 0;
}
