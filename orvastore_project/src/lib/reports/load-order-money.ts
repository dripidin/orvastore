import { listCourierConfigsPublic } from "@/lib/couriers/credentials-store";
import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import { getMotherWilayaCode, parseWilayaCode69 } from "@/lib/geo/algeria-69";
import { getStoredFallbackOrders } from "@/lib/orders-store";
import { readDzdAmount } from "@/lib/orva-api";
import { isActiveSpamRow } from "@/lib/risk/spam-queue-count";

import {
  buildOrderMoneyReport,
  inheritReturnFees,
  type OrderMoneyReport,
  type ReportOrder,
  type ReturnTariffBook,
} from "./order-money";

const ORDER_COLUMNS = [
  "id",
  "order_id",
  "order_number",
  "status",
  "courier_status",
  "is_spam",
  "risk_decision",
  "grand_total",
  "total",
  "total_payable",
  "wilaya",
  "wilaya_name",
  "wilaya_code",
  "courier_id",
  "courier",
  "metadata",
  "created_at",
  "tracking_code",
  "redex_tracking_code",
  "redex_tracking_id",
  "in_redex",
].join(", ");

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function readText(raw: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function collectedDzd(raw: Record<string, unknown>): number {
  const amount = readDzdAmount(
    raw.grand_total ?? raw.grandTotal ?? raw.total_payable ?? raw.totalPayable ?? raw.total ?? raw.price_num,
  );
  return amount ?? 0;
}

export function mapRawOrderToReportOrder(raw: Record<string, unknown>): ReportOrder | null {
  const orderId = readText(raw, "order_id", "orderId", "order_number", "orderNumber", "id");
  if (!orderId) return null;
  const meta = asRecord(raw.metadata);
  const wilayaLabel = readText(raw, "wilaya", "wilaya_name", "wilayaName") ?? "";
  const wilayaCodeRaw = raw.wilaya_code ?? raw.wilayaCode;
  const numericCode = typeof wilayaCodeRaw === "number" ? wilayaCodeRaw : Number(wilayaCodeRaw);
  const wilayaCode = numericCode >= 1 && numericCode <= 69 ? Math.trunc(numericCode) : parseWilayaCode69(wilayaLabel);
  return {
    orderId,
    status: readText(raw, "status"),
    carrierStatus: readText(raw, "courier_status", "courierStatus", "carrier_status", "carrierStatus"),
    inRedex: raw.in_redex === true || raw.in_redex === 1 || raw.inRedex === true,
    trackingCode: readText(raw, "tracking_code", "trackingCode", "redex_tracking_code", "redex_tracking_id"),
    isSpam: isActiveSpamRow(raw),
    conversionArchived:
      raw.conversionArchived === true || raw.conversion_archived === true || meta.conversionArchived === true,
    grandTotalDzd: collectedDzd(raw),
    courierId: readText(raw, "courier_id", "courierId", "courier", "courier_provider"),
    wilayaCode,
    wilayaLabel,
    createdAt: readText(raw, "created_at", "createdAt"),
  };
}

async function loadOrderRows(): Promise<Record<string, unknown>[]> {
  if (!isDatabaseConfigured()) {
    return getStoredFallbackOrders() as unknown as Record<string, unknown>[];
  }
  const db = getDatabaseClient() as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        order: (
          column: string,
          options: { ascending: boolean },
        ) => Promise<{ data: unknown; error: { message?: string } | null }>;
      };
    };
  };
  const selected = await db.from("orders").select(ORDER_COLUMNS).order("created_at", { ascending: false });
  if (!selected.error && Array.isArray(selected.data)) return selected.data as Record<string, unknown>[];
  const fallback = await db.from("orders").select("*").order("created_at", { ascending: false });
  if (!fallback.error && Array.isArray(fallback.data)) return fallback.data as Record<string, unknown>[];
  return getStoredFallbackOrders() as unknown as Record<string, unknown>[];
}

export async function loadOperationalOrders(): Promise<ReportOrder[]> {
  const rows = await loadOrderRows();
  const orders: ReportOrder[] = [];
  for (const row of rows) {
    const mapped = mapRawOrderToReportOrder(row);
    if (mapped) orders.push(mapped);
  }
  return orders;
}

export async function loadReturnTariffBook(): Promise<ReturnTariffBook> {
  const couriers = await listCourierConfigsPublic();
  const enabled = couriers.filter((courier) => courier.isActive);
  const enabledCourierIds = enabled.map((courier) => courier.id.trim().toLowerCase());
  const courierNames: Record<string, string> = {};
  for (const courier of enabled) {
    const id = courier.id.trim().toLowerCase();
    courierNames[id] = courier.nameAr || courier.name || id;
  }

  const fees: Record<string, Record<number, number>> = {};
  if (!isDatabaseConfigured() || enabledCourierIds.length === 0) {
    return { enabledCourierIds, courierNames, fees };
  }

  try {
    const db = getDatabaseClient() as unknown as {
      from: (table: string) => {
        select: (columns: string) => Promise<{ data: unknown; error: { message?: string } | null }>;
      };
    };
    const { data, error } = await db
      .from("courier_wilaya_coverage")
      .select("courier_id, wilaya_code, tarif_retour, is_active");
    if (error || !Array.isArray(data)) return { enabledCourierIds, courierNames, fees };

    const grouped: Record<string, Record<number, number>> = {};
    for (const row of data as Record<string, unknown>[]) {
      if (row.is_active === false || row.is_active === 0) continue;
      const courierId = String(row.courier_id || "")
        .trim()
        .toLowerCase();
      if (!enabledCourierIds.includes(courierId)) continue;
      const wilaya = Number(row.wilaya_code);
      const fee = Number(row.tarif_retour);
      if (wilaya < 1 || wilaya > 69 || !(fee > 0)) continue;
      grouped[courierId] = grouped[courierId] ?? {};
      grouped[courierId][wilaya] = fee;
    }
    for (const [courierId, table] of Object.entries(grouped)) {
      fees[courierId] = inheritReturnFees(table, getMotherWilayaCode);
    }
  } catch {
    // Coverage table may be missing in a fresh install. Orders then show as missing tariff.
  }

  return { enabledCourierIds, courierNames, fees };
}

export async function loadOrderMoneyReport(): Promise<OrderMoneyReport> {
  const [orders, book] = await Promise.all([loadOperationalOrders(), loadReturnTariffBook()]);
  return buildOrderMoneyReport(orders, book);
}
