/**
 * ORVA Store — Abandoned Checkout Capture & Recovery Engine
 *
 * Captures incomplete COD checkout drafts once a valid mobile prefix/number is typed,
 * auto-marks drafts as recovered when an order completes, and exposes masked phone views
 * to Confirmation Staff while giving Admin recovery controls.
 */

import { executeSql, queryRows, resolveMysqlConfig } from "@/lib/db";
import { maskPhoneForPrivacy } from "@/lib/types/checkout";

import crypto from "node:crypto";

export type AbandonedOrderStatus = "abandoned" | "recovered" | "dismissed";

export interface AbandonedOrderRecord {
  id: string;
  storeId: string;
  draftKey: string;
  customerName: string;
  customerPhone: string;
  customerPhoneMasked: string;
  wilayaCode: number;
  wilayaName: string;
  communeName: string;
  packId: string;
  productName: string;
  variantLabel: string;
  estimatedTotalDzd: number;
  status: AbandonedOrderStatus;
  recoveredOrderId: string | null;
  sourceUrl: string | null;
  utmCampaign: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecordAbandonedDraftInput {
  storeId?: string;
  draftKey: string;
  customerName?: string;
  customerPhone: string;
  wilayaCode?: number;
  wilayaName?: string;
  communeName?: string;
  packId?: string;
  productName?: string;
  variantLabel?: string;
  estimatedTotalDzd?: number;
  sourceUrl?: string;
  utmCampaign?: string;
}

const g = globalThis as {
  __orvaAbandonedMemory?: Map<string, AbandonedOrderRecord>;
  __orvaAbandonedMysqlDisabled?: boolean;
};

function seedDevAbandonedOrders(store: Map<string, AbandonedOrderRecord>): void {
  if (process.env.NODE_ENV !== "development" || store.size > 0) return;
  const now = Date.now();
  const samples: Array<{
    id: string;
    name: string;
    phone: string;
    wilayaCode: number;
    wilayaName: string;
    communeName: string;
    packId: string;
    productName: string;
    total: number;
    status: AbandonedOrderStatus;
    recoveredOrderId: string | null;
    utm: string;
    hoursAgo: number;
  }> = [
    {
      id: "abn-dev-101",
      name: "حسام بلعيد",
      phone: "0554128934",
      wilayaCode: 16,
      wilayaName: "الجزائر (Alger)",
      communeName: "باب الزوار",
      packId: "pack3",
      productName: "Pack 3 Ultra",
      total: 16550,
      status: "abandoned",
      recoveredOrderId: null,
      utm: "pack3_dec_scale",
      hoursAgo: 2,
    },
    {
      id: "abn-dev-102",
      name: "نذير عمراوي",
      phone: "0663419082",
      wilayaCode: 31,
      wilayaName: "وهران (Oran)",
      communeName: "السانية",
      packId: "pack2",
      productName: "Pack 2 Elite 6-in-1",
      total: 13650,
      status: "abandoned",
      recoveredOrderId: null,
      utm: "pack2_ugc_video",
      hoursAgo: 6,
    },
    {
      id: "abn-dev-103",
      name: "كمال بن يونس",
      phone: "0771884520",
      wilayaCode: 25,
      wilayaName: "قسنطينة (Constantine)",
      communeName: "الخروب",
      packId: "pack1",
      productName: "Pack 1 Pro 4-in-1",
      total: 5650,
      status: "abandoned",
      recoveredOrderId: null,
      utm: "pack1_retarget",
      hoursAgo: 11,
    },
    {
      id: "abn-dev-104",
      name: "أسامة دحمان",
      phone: "0559672310",
      wilayaCode: 19,
      wilayaName: "سطيف (Sétif)",
      communeName: "العلمة",
      packId: "pack3",
      productName: "Pack 3 Ultra",
      total: 16650,
      status: "abandoned",
      recoveredOrderId: null,
      utm: "pack3_dec_scale",
      hoursAgo: 18,
    },
    {
      id: "abn-dev-105",
      name: "يونس فرحات",
      phone: "0669301174",
      wilayaCode: 9,
      wilayaName: "البليدة (Blida)",
      communeName: "بوفاريك",
      packId: "pack4",
      productName: "Sac Banane Moto Yamaha",
      total: 5000,
      status: "abandoned",
      recoveredOrderId: null,
      utm: "tiktok_workshop_q4",
      hoursAgo: 26,
    },
    {
      id: "abn-dev-106",
      name: "منير زيتوني",
      phone: "0778450912",
      wilayaCode: 7,
      wilayaName: "بسكرة (Biskra)",
      communeName: "طولقة",
      packId: "pack2",
      productName: "Pack 2 Elite 6-in-1",
      total: 13450,
      status: "recovered",
      recoveredOrderId: "ORVA-11028",
      utm: "pack2_ugc_video",
      hoursAgo: 32,
    },
    {
      id: "abn-dev-107",
      name: "رضا مسعودي",
      phone: "0551987345",
      wilayaCode: 6,
      wilayaName: "بجاية (Béjaïa)",
      communeName: "أقبو",
      packId: "pack1",
      productName: "Pack 1 Pro 4-in-1",
      total: 5700,
      status: "recovered",
      recoveredOrderId: "ORVA-11021",
      utm: "pack1_retarget",
      hoursAgo: 44,
    },
    {
      id: "abn-dev-108",
      name: "إبراهيم قاسي",
      phone: "0660114422",
      wilayaCode: 13,
      wilayaName: "تلمسان (Tlemcen)",
      communeName: "مغنية",
      packId: "pack3",
      productName: "Pack 3 Ultra",
      total: 16750,
      status: "dismissed",
      recoveredOrderId: null,
      utm: "direct",
      hoursAgo: 60,
    },
  ];
  for (const s of samples) {
    const ts = new Date(now - s.hoursAgo * 3600 * 1000).toISOString();
    const record: AbandonedOrderRecord = {
      id: s.id,
      storeId: "orva",
      draftKey: `orva:${s.id}`,
      customerName: s.name,
      customerPhone: s.phone,
      customerPhoneMasked: maskPhoneForPrivacy(s.phone),
      wilayaCode: s.wilayaCode,
      wilayaName: s.wilayaName,
      communeName: s.communeName,
      packId: s.packId,
      productName: s.productName,
      variantLabel: "الباك الكامل",
      estimatedTotalDzd: s.total,
      status: s.status,
      recoveredOrderId: s.recoveredOrderId,
      sourceUrl: `https://orva-store.com/${s.packId}/`,
      utmCampaign: s.utm,
      createdAt: ts,
      updatedAt: ts,
    };
    store.set(record.draftKey, record);
  }
}

function getMemoryStore(): Map<string, AbandonedOrderRecord> {
  g.__orvaAbandonedMemory ??= new Map();
  seedDevAbandonedOrders(g.__orvaAbandonedMemory);
  return g.__orvaAbandonedMemory;
}

export function __testResetAbandonedMemoryStore(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("__testResetAbandonedMemoryStore is forbidden in production");
  }
  getMemoryStore().clear();
}

let tableReadyPromise: Promise<void> | null = null;

function isDevMysqlConnectionFailure(err: unknown): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code?: unknown }).code) : "";
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    code === "ER_ACCESS_DENIED_ERROR" ||
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
    msg.includes("Access denied for user") ||
    msg.includes("ECONNREFUSED")
  );
}

async function ensureMysqlReady(): Promise<boolean> {
  if (g.__orvaAbandonedMysqlDisabled || resolveMysqlConfig() === null) {
    return false;
  }
  tableReadyPromise ??= (async () => {
    await executeSql(`
      CREATE TABLE IF NOT EXISTS abandoned_orders (
        id VARCHAR(80) NOT NULL PRIMARY KEY,
        store_id VARCHAR(64) NOT NULL DEFAULT 'orva',
        draft_key VARCHAR(128) NOT NULL,
        customer_name VARCHAR(120) NOT NULL DEFAULT '',
        customer_phone VARCHAR(32) NOT NULL,
        wilaya_code INT NOT NULL DEFAULT 16,
        wilaya_name VARCHAR(80) NOT NULL DEFAULT '',
        commune_name VARCHAR(80) NOT NULL DEFAULT '',
        pack_id VARCHAR(80) NOT NULL DEFAULT '',
        product_name VARCHAR(200) NOT NULL DEFAULT '',
        variant_label VARCHAR(160) NOT NULL DEFAULT '',
        estimated_total_dzd INT NOT NULL DEFAULT 0,
        status VARCHAR(24) NOT NULL DEFAULT 'abandoned',
        recovered_order_id VARCHAR(120) NULL DEFAULT NULL,
        source_url VARCHAR(512) NULL DEFAULT NULL,
        utm_campaign VARCHAR(255) NULL DEFAULT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_abandoned_store_draft (store_id, draft_key),
        INDEX idx_abandoned_store_status (store_id, status),
        INDEX idx_abandoned_phone (customer_phone)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
  })().catch((err) => {
    tableReadyPromise = null;
    throw err;
  });

  try {
    await tableReadyPromise;
    return true;
  } catch (err) {
    if (isDevMysqlConnectionFailure(err)) {
      g.__orvaAbandonedMysqlDisabled = true;
      return false;
    }
    throw err;
  }
}

export function normalizeCapturedPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (/^(05|06|07)\d{6,8}$/.test(digits)) {
    return digits;
  }
  return null;
}

function cleanText(raw: unknown, maxLen: number): string {
  return String(raw ?? "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLen);
}

function mapDbRowToRecord(row: Record<string, unknown>): AbandonedOrderRecord {
  const phone = String(row.customer_phone ?? "");
  const statusRaw = String(row.status ?? "abandoned");
  let status: AbandonedOrderStatus = "abandoned";
  if (statusRaw === "recovered" || statusRaw === "dismissed") {
    status = statusRaw;
  }

  return {
    id: String(row.id),
    storeId: String(row.store_id ?? "orva"),
    draftKey: String(row.draft_key ?? ""),
    customerName: String(row.customer_name ?? ""),
    customerPhone: phone,
    customerPhoneMasked: maskPhoneForPrivacy(phone),
    wilayaCode: Number(row.wilaya_code ?? 16),
    wilayaName: String(row.wilaya_name ?? ""),
    communeName: String(row.commune_name ?? ""),
    packId: String(row.pack_id ?? ""),
    productName: String(row.product_name ?? ""),
    variantLabel: String(row.variant_label ?? ""),
    estimatedTotalDzd: Number(row.estimated_total_dzd ?? 0),
    status,
    recoveredOrderId: row.recovered_order_id ? String(row.recovered_order_id) : null,
    sourceUrl: row.source_url ? String(row.source_url) : null,
    utmCampaign: row.utm_campaign ? String(row.utm_campaign) : null,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

export async function recordAbandonedDraft(input: RecordAbandonedDraftInput): Promise<AbandonedOrderRecord | null> {
  const cleanPhone = normalizeCapturedPhone(input.customerPhone);
  const cleanDraftKey = input.draftKey.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
  if (!cleanPhone || cleanDraftKey.length < 8) {
    return null;
  }

  const storeId = cleanText(input.storeId ?? "orva", 64) || "orva";
  const now = new Date().toISOString();
  const wilayaCode = Math.max(1, Math.min(69, Math.round(Number(input.wilayaCode ?? 16) || 16)));
  const estimatedTotalDzd = Math.max(0, Math.min(10_000_000, Math.round(Number(input.estimatedTotalDzd ?? 0) || 0)));

  const record: AbandonedOrderRecord = {
    id: `abd_${crypto.randomBytes(8).toString("hex")}`,
    storeId,
    draftKey: cleanDraftKey,
    customerName: cleanText(input.customerName, 120),
    customerPhone: cleanPhone,
    customerPhoneMasked: maskPhoneForPrivacy(cleanPhone),
    wilayaCode,
    wilayaName: cleanText(input.wilayaName, 80),
    communeName: cleanText(input.communeName, 80),
    packId: cleanText(input.packId, 80),
    productName: cleanText(input.productName, 200),
    variantLabel: cleanText(input.variantLabel, 160),
    estimatedTotalDzd,
    status: "abandoned",
    recoveredOrderId: null,
    sourceUrl: input.sourceUrl ? cleanText(input.sourceUrl, 512) : null,
    utmCampaign: input.utmCampaign ? cleanText(input.utmCampaign, 255) : null,
    createdAt: now,
    updatedAt: now,
  };

  const mysqlReady = await ensureMysqlReady();
  if (!mysqlReady) {
    const store = getMemoryStore();
    const mapKey = `${storeId}:${cleanDraftKey}`;
    const existing = store.get(mapKey);
    if (existing?.status === "recovered") {
      return existing;
    }
    const merged: AbandonedOrderRecord = {
      ...record,
      id: existing?.id ?? record.id,
      createdAt: existing?.createdAt ?? now,
    };
    store.set(mapKey, merged);
    return merged;
  }

  const existingRows = await queryRows<Record<string, unknown>>(
    "SELECT * FROM abandoned_orders WHERE store_id = ? AND draft_key = ? LIMIT 1",
    [storeId, cleanDraftKey],
  );
  if (existingRows.length > 0) {
    const existing = mapDbRowToRecord(existingRows[0]);
    if (existing.status === "recovered") {
      return existing;
    }
    await executeSql(
      `UPDATE abandoned_orders
       SET customer_name = ?, customer_phone = ?, wilaya_code = ?, wilaya_name = ?, commune_name = ?,
           pack_id = ?, product_name = ?, variant_label = ?, estimated_total_dzd = ?,
           status = 'abandoned', updated_at = ?
       WHERE id = ? AND store_id = ?`,
      [
        record.customerName,
        record.customerPhone,
        record.wilayaCode,
        record.wilayaName,
        record.communeName,
        record.packId,
        record.productName,
        record.variantLabel,
        record.estimatedTotalDzd,
        now,
        existing.id,
        storeId,
      ],
    );
    return { ...record, id: existing.id, createdAt: existing.createdAt };
  }

  await executeSql(
    `INSERT INTO abandoned_orders
      (id, store_id, draft_key, customer_name, customer_phone, wilaya_code, wilaya_name, commune_name,
       pack_id, product_name, variant_label, estimated_total_dzd, status, recovered_order_id,
       source_url, utm_campaign, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'abandoned', NULL, ?, ?, ?, ?)`,
    [
      record.id,
      record.storeId,
      record.draftKey,
      record.customerName,
      record.customerPhone,
      record.wilayaCode,
      record.wilayaName,
      record.communeName,
      record.packId,
      record.productName,
      record.variantLabel,
      record.estimatedTotalDzd,
      record.sourceUrl,
      record.utmCampaign,
      record.createdAt,
      record.updatedAt,
    ],
  );

  return record;
}

export async function markAbandonedConverted(params: {
  phone: string;
  idempotencyKey?: string;
  orderId: string;
  storeId?: string;
}): Promise<number> {
  const storeId = cleanText(params.storeId ?? "orva", 64) || "orva";
  const cleanPhone = params.phone.replace(/[^\d]/g, "");
  const cleanKey = (params.idempotencyKey ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
  const now = new Date().toISOString();

  let updatedCount = 0;
  const store = getMemoryStore();
  for (const [k, row] of store.entries()) {
    if (row.storeId !== storeId || row.status !== "abandoned") continue;
    if ((cleanKey && row.draftKey === cleanKey) || (cleanPhone && row.customerPhone === cleanPhone)) {
      store.set(k, {
        ...row,
        status: "recovered",
        recoveredOrderId: params.orderId,
        updatedAt: now,
      });
      updatedCount += 1;
    }
  }

  const mysqlReady = await ensureMysqlReady();
  if (mysqlReady && (cleanKey || cleanPhone)) {
    const res = await executeSql(
      `UPDATE abandoned_orders
       SET status = 'recovered', recovered_order_id = ?, updated_at = ?
       WHERE store_id = ? AND status = 'abandoned' AND (draft_key = ? OR customer_phone = ?)`,
      [params.orderId, now, storeId, cleanKey || "__none__", cleanPhone || "__none__"],
    );
    const affected =
      typeof res === "object" && res !== null && "affectedRows" in res
        ? Number((res as { affectedRows?: number }).affectedRows ?? 0)
        : 0;
    updatedCount = Math.max(updatedCount, affected);
  }

  return updatedCount;
}

export async function listAbandonedOrders(
  opts: { storeId?: string; status?: AbandonedOrderStatus | "all"; maskPhones?: boolean; limit?: number } = {},
): Promise<AbandonedOrderRecord[]> {
  const storeId = cleanText(opts.storeId ?? "orva", 64) || "orva";
  const statusFilter = opts.status ?? "all";
  const maskPhones = opts.maskPhones === true;
  const limit = Math.max(1, Math.min(200, Math.round(opts.limit ?? 80)));

  const sanitizeOut = (rec: AbandonedOrderRecord): AbandonedOrderRecord => ({
    ...rec,
    customerPhone: maskPhones ? rec.customerPhoneMasked : rec.customerPhone,
  });

  const mysqlReady = await ensureMysqlReady();
  if (!mysqlReady) {
    const rows = Array.from(getMemoryStore().values())
      .filter((r) => r.storeId === storeId && (statusFilter === "all" || r.status === statusFilter))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
    return rows.map(sanitizeOut);
  }

  const sql =
    statusFilter === "all"
      ? "SELECT * FROM abandoned_orders WHERE store_id = ? ORDER BY updated_at DESC LIMIT ?"
      : "SELECT * FROM abandoned_orders WHERE store_id = ? AND status = ? ORDER BY updated_at DESC LIMIT ?";
  const sqlParams = statusFilter === "all" ? [storeId, limit] : [storeId, statusFilter, limit];
  const rows = await queryRows<Record<string, unknown>>(sql, sqlParams);
  return rows.map((row) => sanitizeOut(mapDbRowToRecord(row)));
}

export async function updateAbandonedOrderStatus(params: {
  id: string;
  status: AbandonedOrderStatus;
  recoveredOrderId?: string | null;
  storeId?: string;
}): Promise<AbandonedOrderRecord | null> {
  const storeId = cleanText(params.storeId ?? "orva", 64) || "orva";
  const now = new Date().toISOString();

  const store = getMemoryStore();
  for (const [k, row] of store.entries()) {
    if (row.storeId === storeId && row.id === params.id) {
      const updated: AbandonedOrderRecord = {
        ...row,
        status: params.status,
        recoveredOrderId: params.recoveredOrderId ?? row.recoveredOrderId,
        updatedAt: now,
      };
      store.set(k, updated);
      if (!(await ensureMysqlReady())) {
        return updated;
      }
      break;
    }
  }

  const mysqlReady = await ensureMysqlReady();
  if (!mysqlReady) return null;

  await executeSql(
    `UPDATE abandoned_orders
     SET status = ?, recovered_order_id = COALESCE(?, recovered_order_id), updated_at = ?
     WHERE id = ? AND store_id = ?`,
    [params.status, params.recoveredOrderId ?? null, now, params.id, storeId],
  );
  const rows = await queryRows<Record<string, unknown>>(
    "SELECT * FROM abandoned_orders WHERE id = ? AND store_id = ? LIMIT 1",
    [params.id, storeId],
  );
  return rows.length > 0 ? mapDbRowToRecord(rows[0]) : null;
}

export async function getAbandonedOrderById(params: {
  id: string;
  storeId?: string;
}): Promise<AbandonedOrderRecord | null> {
  const storeId = cleanText(params.storeId ?? "orva", 64) || "orva";
  for (const row of getMemoryStore().values()) {
    if (row.storeId === storeId && row.id === params.id) {
      return row;
    }
  }
  const mysqlReady = await ensureMysqlReady();
  if (!mysqlReady) return null;
  const rows = await queryRows<Record<string, unknown>>(
    "SELECT * FROM abandoned_orders WHERE id = ? AND store_id = ? LIMIT 1",
    [params.id, storeId],
  );
  return rows.length > 0 ? mapDbRowToRecord(rows[0]) : null;
}
