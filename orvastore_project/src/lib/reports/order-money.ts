import { resolveOperationalOrderBucket } from "@/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import { OrvaMoney } from "@/lib/money/orva-money";

/**
 * Delivered income and returned-order loss.
 * Status buckets come from `resolveOperationalOrderBucket` (delivered / livred /
 * livre* and returned / retour*). Arabic courier labels are normalized before
 * they are stored, so this report does not invent extra status strings.
 * Spam rows and archived converted duplicates are excluded so they are not
 * counted twice.
 */

export type ReportOrder = {
  orderId: string;
  status: string | null;
  carrierStatus: string | null;
  inRedex: boolean;
  trackingCode: string | null;
  isSpam: boolean;
  conversionArchived: boolean;
  grandTotalDzd: number;
  courierId: string | null;
  wilayaCode: number | null;
  wilayaLabel?: string | null;
  createdAt: string | null;
};

export type ReturnTariffBook = {
  /** Lowercase ids of shipping companies enabled in settings. */
  enabledCourierIds: readonly string[];
  courierNames: Readonly<Record<string, string>>;
  /** courierId -> wilaya code -> return fee DZD. Only saved prices above 0. */
  fees: Readonly<Record<string, Readonly<Record<number, number>>>>;
};

export type ReturnLossCompany = {
  courierId: string;
  courierName: string;
  returnedCount: number;
  lossDzd: number;
  missingTariffCount: number;
};

export type DeliveredIncomeSummary = {
  orderCount: number;
  totalDzd: number;
};

export type ReturnLossSummary = {
  returnedCount: number;
  totalLossDzd: number;
  missingTariffCount: number;
  byCompany: ReturnLossCompany[];
};

export type OrderMoneyReport = {
  income: DeliveredIncomeSummary;
  returnLoss: ReturnLossSummary;
};

function bucketOf(order: ReportOrder) {
  return resolveOperationalOrderBucket({
    status: order.status,
    carrier_status: order.carrierStatus,
    in_redex: order.inRedex,
    redex_tracking_code: order.trackingCode,
    redex_tracking_id: order.trackingCode,
  });
}

function createdMs(order: ReportOrder): number {
  const ms = Date.parse(order.createdAt ?? "");
  return Number.isFinite(ms) ? ms : 0;
}

/** Drops spam and archived conversions, then keeps one row per order id. */
export function dedupeBillableOrders(orders: readonly ReportOrder[]): ReportOrder[] {
  const byId = new Map<string, ReportOrder>();
  for (const order of orders) {
    if (order.isSpam || order.conversionArchived) continue;
    const id = order.orderId.trim();
    if (!id) continue;
    const previous = byId.get(id);
    if (!previous || createdMs(order) >= createdMs(previous)) {
      byId.set(id, order);
    }
  }
  return [...byId.values()];
}

export function summarizeDeliveredIncome(orders: readonly ReportOrder[]): DeliveredIncomeSummary {
  let orderCount = 0;
  let totalMoney = OrvaMoney.zero("DZD");
  for (const order of dedupeBillableOrders(orders)) {
    if (bucketOf(order) !== "Delivered") continue;
    orderCount += 1;
    const amount = Number(order.grandTotalDzd);
    if (Number.isFinite(amount) && amount > 0) {
      totalMoney = totalMoney.add(OrvaMoney.fromDzd(amount));
    }
  }
  return { orderCount, totalDzd: totalMoney.toDzdRounded() };
}

/**
 * Copies a mother-wilaya return price onto a wilaya that has no saved price
 * of its own. A missing or zero price stays missing when the mother is also
 * missing — nothing is invented.
 */
export function inheritReturnFees(
  feesByWilaya: Readonly<Record<number, number>>,
  motherOf: (wilayaCode: number) => number | null,
): Record<number, number> {
  const next: Record<number, number> = {};
  for (const [code, fee] of Object.entries(feesByWilaya)) {
    const wilaya = Number(code);
    if (wilaya >= 1 && wilaya <= 69 && fee > 0) next[wilaya] = fee;
  }
  for (let code = 1; code <= 69; code += 1) {
    if (next[code] > 0) continue;
    const mother = motherOf(code);
    if (mother && next[mother] > 0) next[code] = next[mother];
  }
  return next;
}

/** Saved return tariff for this company and wilaya, or null when it is not configured. */
export function lookupReturnTariff(
  book: ReturnTariffBook,
  courierId: string | null,
  wilayaCode: number | null,
): number | null {
  const id = (courierId ?? "").trim().toLowerCase();
  if (!id || !book.enabledCourierIds.includes(id)) return null;
  if (!wilayaCode || wilayaCode < 1 || wilayaCode > 69) return null;
  const fee = book.fees[id]?.[wilayaCode];
  return typeof fee === "number" && fee > 0 ? fee : null;
}

export function summarizeReturnLoss(orders: readonly ReportOrder[], book: ReturnTariffBook): ReturnLossSummary {
  const byCompany = new Map<string, ReturnLossCompany>();
  let returnedCount = 0;
  let totalLossMoney = OrvaMoney.zero("DZD");
  let missingTariffCount = 0;

  for (const order of dedupeBillableOrders(orders)) {
    if (bucketOf(order) !== "Returned") continue;
    returnedCount += 1;
    const courierId = (order.courierId || "").trim().toLowerCase() || "unknown";
    const row = byCompany.get(courierId) ?? {
      courierId,
      courierName: book.courierNames[courierId] || (courierId === "unknown" ? "غير محدد" : courierId),
      returnedCount: 0,
      lossDzd: 0,
      missingTariffCount: 0,
    };
    row.returnedCount += 1;
    const fee = lookupReturnTariff(book, order.courierId, order.wilayaCode);
    if (fee === null) {
      missingTariffCount += 1;
      row.missingTariffCount += 1;
    } else {
      const feeMoney = OrvaMoney.fromDzd(fee);
      totalLossMoney = totalLossMoney.add(feeMoney);
      row.lossDzd = OrvaMoney.fromDzd(row.lossDzd).add(feeMoney).toDzdRounded();
    }
    byCompany.set(courierId, row);
  }

  return {
    returnedCount,
    totalLossDzd: totalLossMoney.toDzdRounded(),
    missingTariffCount,
    byCompany: [...byCompany.values()].sort(
      (a, b) => b.lossDzd - a.lossDzd || a.courierName.localeCompare(b.courierName),
    ),
  };
}

export function buildOrderMoneyReport(orders: readonly ReportOrder[], book: ReturnTariffBook): OrderMoneyReport {
  return {
    income: summarizeDeliveredIncome(orders),
    returnLoss: summarizeReturnLoss(orders, book),
  };
}
