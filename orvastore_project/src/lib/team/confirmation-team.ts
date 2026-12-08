import type { NextRequest } from "next/server";

import { isStaffSessionRevoked, readStaffSession, revokeAllSessionsForMember } from "@/lib/auth/staff-auth";
import { getCourierProviderManager, listCourierConfigsPublic } from "@/lib/couriers";
import {
  applyOrEquals,
  executeSql,
  getDatabaseClient,
  isDatabaseConfigured,
  queryRows,
  resolveMysqlConfig,
} from "@/lib/db";
import { mapCourierStatusRich } from "@/lib/delivery/courier-status-mapper";
import { computeCourierStatusBridgeUpdate } from "@/lib/delivery/status-bridge";
import { extractWilayaCode69 } from "@/lib/geo/algeria-69";
import { normalizeOrderItemsPayload, recalculateOrderTotalsWithItems } from "@/lib/order-items";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "@/lib/orders-store";
import { DEFAULT_MOCK_ORDERS } from "@/lib/repository/mock-orders-dataset";
import { isFakeOrderArchived, isQuarantinedOrder } from "@/lib/risk/order-list-visibility";
import {
  confirmationPayout,
  DEFAULT_CONFIRMATION_PAYOUT_DZD,
  filterStaffQueueScope,
  type StaffQueueScope,
  stripAdSourceFields,
  stripMetaAdFields,
} from "@/lib/team/confirmation-payout";
import type { ChatOrderMentionSummary } from "@/lib/team/order-mentions";
import {
  normalizeMaxDiscountPercent,
  resolveStaffDiscountChoice,
  STAFF_DISCOUNT_BASE_DZD,
  staffDiscountOptions,
} from "@/lib/team/staff-discount";
import {
  filterManagementScope,
  type StaffManagementScope,
  toStaffManagementRawOrder,
} from "@/lib/team/staff-management-dto";
import { parseStrictCustomerName } from "@/lib/validation/customer-name";

import crypto from "node:crypto";

export type ConfirmationOutcomeValue = "confirmed" | "rejected" | "no_answer";

export interface ConfirmationMember {
  id: string;
  storeId: string;
  name: string;
  username: string;
  passwordHash: string;
  active: boolean;
  createdAt: string;
  tokensValidAfter?: number | null;
  payoutRateDzd?: number | null;
  maxDiscountPercent?: number;
}

export interface PublicConfirmationMember {
  id: string;
  name: string;
  username: string;
  active: boolean;
  createdAt: string;
  payoutRateDzd: number | null;
  maxDiscountPercent: number;
}

export interface TeamAuditEntry {
  id: string;
  memberId: string;
  memberName?: string;
  orderId: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface PhoneReveal {
  orderId: string;
  memberId: string;
  revealedAt: string;
}

export interface TeamMessage {
  id: string;
  memberId: string;
  from: "member" | "admin";
  body: string;
  createdAt: string;
}

export interface ConfirmationOutcome {
  orderId: string;
  memberId: string;
  outcome: ConfirmationOutcomeValue;
  at: string;
}

export interface StaffOrderQueueItem {
  id: string;
  orderNumber: string;
  customerName: string;
  wilaya: string;
  wilayaCode: number;
  commune: string;
  deliveryType: string;
  deliveryAddress: string;
  productName: string;
  quantity: number;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  status: string;
  createdAt: string;
  phone: string;
  phoneRevealed: boolean;
  myOutcome: ConfirmationOutcomeValue | null;
  trackingCode: string | null;
  courierId: string | null;
  courierName: string | null;
  carrierStatus: string | null;
  carrierStatusAr: string | null;
  remarks: unknown[];
  isSpam: boolean;
  staffDiscountMaxPercent?: number;
  staffDiscountBaseDzd?: number;
}

export interface VerifiedStaffContext {
  sub: string;
  sid: string;
  name: string;
  username: string;
}

export class TeamValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

interface TeamState {
  members: ConfirmationMember[];
  reveals: PhoneReveal[];
  messages: TeamMessage[];
  outcomes: ConfirmationOutcome[];
  payoutRateDzd?: number;
  orderDiscountCaps: Record<string, number>;
  audit: TeamAuditEntry[];
}

function getOrCreateTeamStore(): TeamState {
  const globalTeamStore = globalThis as { __orvaConfirmTeam?: TeamState };
  if (globalTeamStore.__orvaConfirmTeam) return globalTeamStore.__orvaConfirmTeam;
  const created: TeamState = {
    members: [],
    reveals: [],
    messages: [],
    outcomes: [],
    orderDiscountCaps: {},
    audit: [],
  };
  globalTeamStore.__orvaConfirmTeam = created;
  return created;
}
const memState: TeamState = getOrCreateTeamStore();
memState.orderDiscountCaps ??= {};
memState.audit ??= [];

function getOrCreateInFlightPushes(): Set<string> {
  const g = globalThis as { __orvaStaffInFlightPushes?: Set<string> };
  g.__orvaStaffInFlightPushes ??= new Set<string>();
  return g.__orvaStaffInFlightPushes;
}
const inFlightPushes: Set<string> = getOrCreateInFlightPushes();

let schemaReadyPromise: Promise<void> | null = null;
let devMysqlUnavailable = false;

function currentStoreId(): string {
  return (process.env.STORE_ID || "orva").trim() || "orva";
}

function isDevMysqlConnectionFailure(err: unknown): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const errObj = typeof err === "object" && err !== null ? (err as { code?: string; message?: string }) : null;
  const code = String(errObj?.code ?? "");
  const msg = String(errObj?.message ?? err ?? "");
  return (
    code === "ER_ACCESS_DENIED_ERROR" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    code === "PROTOCOL_CONNECTION_LOST" ||
    msg.includes("Access denied for user") ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ETIMEDOUT")
  );
}

/**
 * Throws a 500 TeamValidationError for real database failures, while letting local dev MySQL
 * connection denials fall through to the in-memory/dev fallback store.
 */
function throwUnlessDevMysqlConnectionError(err: unknown, message: string): void {
  if (isDevMysqlConnectionFailure(err)) {
    return;
  }
  throw new TeamValidationError(message, 500);
}

async function addMysqlColumnIfMissing(sql: string): Promise<void> {
  try {
    await executeSql(sql);
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err ? String((err as { code?: unknown }).code) : "";
    const msg = err instanceof Error ? err.message : String(err ?? "");
    if (code !== "ER_DUP_FIELDNAME" && !msg.includes("Duplicate column name")) {
      throw err;
    }
  }
}

function toPublicMember(input: {
  id: string;
  name: string;
  username: string;
  active: boolean;
  createdAt: string;
  payoutRateDzd?: number | null;
  maxDiscountPercent?: number | null;
}): PublicConfirmationMember {
  const payout =
    input.payoutRateDzd != null && Number.isFinite(Number(input.payoutRateDzd)) && Number(input.payoutRateDzd) >= 0
      ? Math.round(Number(input.payoutRateDzd))
      : null;
  return {
    id: input.id,
    name: input.name,
    username: input.username,
    active: input.active,
    createdAt: input.createdAt,
    payoutRateDzd: payout,
    maxDiscountPercent: input.maxDiscountPercent == null ? 10 : normalizeMaxDiscountPercent(input.maxDiscountPercent),
  };
}

async function ensureMysqlReady(): Promise<boolean> {
  if (devMysqlUnavailable || resolveMysqlConfig() === null) return false;
  schemaReadyPromise ??= (async () => {
    await executeSql(`
        CREATE TABLE IF NOT EXISTS confirmation_members (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          store_id VARCHAR(64) NOT NULL DEFAULT 'orva',
          name VARCHAR(120) NOT NULL,
          username VARCHAR(80) NOT NULL UNIQUE,
          password_hash VARCHAR(255) NOT NULL,
          active TINYINT(1) NOT NULL DEFAULT 1,
          tokens_valid_after BIGINT NULL DEFAULT NULL,
          created_at VARCHAR(40) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
    await addMysqlColumnIfMissing(
      "ALTER TABLE confirmation_members ADD COLUMN tokens_valid_after BIGINT NULL DEFAULT NULL",
    );
    await addMysqlColumnIfMissing("ALTER TABLE confirmation_members ADD COLUMN payout_rate_dzd INT NULL DEFAULT NULL");
    await addMysqlColumnIfMissing(
      "ALTER TABLE confirmation_members ADD COLUMN max_discount_percent INT NOT NULL DEFAULT 10",
    );
    await executeSql(`
        CREATE TABLE IF NOT EXISTS confirmation_order_discount_caps (
          order_id VARCHAR(120) NOT NULL PRIMARY KEY,
          max_discount_percent INT NOT NULL,
          updated_at VARCHAR(40) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
    await executeSql(`
        CREATE TABLE IF NOT EXISTS confirmation_audit (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          member_id VARCHAR(64) NOT NULL,
          order_id VARCHAR(120) NOT NULL DEFAULT '',
          action VARCHAR(40) NOT NULL,
          detail VARCHAR(500) NOT NULL DEFAULT '',
          created_at VARCHAR(40) NOT NULL,
          INDEX idx_confirm_audit_member (member_id),
          INDEX idx_confirm_audit_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
    await executeSql(`
        CREATE TABLE IF NOT EXISTS confirmation_phone_reveals (
          order_id VARCHAR(120) NOT NULL,
          member_id VARCHAR(64) NOT NULL,
          revealed_at VARCHAR(40) NOT NULL,
          PRIMARY KEY (order_id, member_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
    await executeSql(`
        CREATE TABLE IF NOT EXISTS confirmation_outcomes (
          order_id VARCHAR(120) NOT NULL PRIMARY KEY,
          member_id VARCHAR(64) NOT NULL,
          outcome VARCHAR(24) NOT NULL,
          recorded_at VARCHAR(40) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
    await executeSql(`
        CREATE TABLE IF NOT EXISTS confirmation_messages (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          member_id VARCHAR(64) NOT NULL,
          sender VARCHAR(16) NOT NULL,
          body VARCHAR(1000) NOT NULL,
          created_at VARCHAR(40) NOT NULL,
          INDEX idx_confirm_msg_member (member_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });
  try {
    await schemaReadyPromise;
    return true;
  } catch (err) {
    if (isDevMysqlConnectionFailure(err)) {
      devMysqlUnavailable = true;
      console.warn("[confirmation-team] Remote MySQL unreachable in local dev; using in-memory team store.");
      return false;
    }
    throw err;
  }
}

function hashPassword(password: string, salt = crypto.randomBytes(16).toString("hex")): string {
  const digest = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${digest}`;
}

function passwordMatches(password: string, stored: string): boolean {
  const [salt, digest] = stored.split(":");
  if (!salt || !digest) return false;
  const next = crypto.scryptSync(password, salt, 32);
  const prev = Buffer.from(digest, "hex");
  return prev.length === next.length && crypto.timingSafeEqual(prev, next);
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  const digits = String(phone ?? "")
    .replace(/\s+/g, "")
    .trim();
  if (digits.length < 6) return "••••••••••";
  return `${digits.slice(0, 3)}•••••${digits.slice(-2)}`;
}

export function __testResetConfirmationTeamMemory(): void {
  memState.members = [];
  memState.reveals = [];
  memState.messages = [];
  memState.outcomes = [];
  memState.orderDiscountCaps = {};
  memState.audit = [];
  inFlightPushes.clear();
  devMysqlUnavailable = false;
  schemaReadyPromise = null;
}

const ALGERIAN_PHONE_IN_TEXT_RE = /(?<!\d)(?:\+?2130?|002130?|0)[567]\d{8}(?!\d)/g;

function redactPhonesInText(text: string): string {
  return text
    .replace(/(Tel:\s*)([^\s|]+)/gi, (_m, prefix: string, val: string) => `${prefix}${maskPhoneNumber(val)}`)
    .replace(ALGERIAN_PHONE_IN_TEXT_RE, (m) => maskPhoneNumber(m));
}

export function sanitizeRemarksForStaff(remarks: unknown[], phoneRevealed: boolean): unknown[] {
  if (!Array.isArray(remarks)) return [];
  if (phoneRevealed) return stripAdSourceFields(remarks);
  const redacted = remarks.map((entry) => {
    if (typeof entry === "string") {
      return redactPhonesInText(entry);
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return entry;
    }
    const obj = { ...(entry as Record<string, unknown>) };
    for (const field of ["note", "text", "description", "formattedCourierNote", "compact_maj", "remarque"]) {
      if (typeof obj[field] === "string") {
        obj[field] = redactPhonesInText(obj[field] as string);
      }
    }
    for (const phoneField of ["phone", "customerPhone", "newCustomerPhone"]) {
      if (typeof obj[phoneField] === "string") {
        obj[phoneField] = maskPhoneNumber(obj[phoneField] as string);
      }
    }
    if (obj.diff && typeof obj.diff === "object" && !Array.isArray(obj.diff)) {
      const diff = { ...(obj.diff as Record<string, unknown>) };
      if (diff.phone && typeof diff.phone === "object" && !Array.isArray(diff.phone)) {
        const phoneDiff = { ...(diff.phone as Record<string, unknown>) };
        if (phoneDiff.from != null) phoneDiff.from = maskPhoneNumber(String(phoneDiff.from));
        if (phoneDiff.to != null) phoneDiff.to = maskPhoneNumber(String(phoneDiff.to));
        diff.phone = phoneDiff;
      }
      obj.diff = diff;
    }
    return obj;
  });
  return stripAdSourceFields(redacted);
}

const STAFF_MANUAL_STATUSES = new Set(["PENDING", "CONFIRMED", "CANCELLED", "DELIVERED", "RETURNED"]);

async function assertOrderInActiveStaffQueue(cleanOrderId: string): Promise<OperationalRawOrder> {
  const rawOrders = await loadOperationalRawOrders();
  const match = rawOrders.find((o) => o.id === cleanOrderId || o.orderNumber === cleanOrderId);
  if (!match) {
    throw new TeamValidationError("الطلبية غير متاحة في قائمة التأكيد النشطة.", 404);
  }
  return match;
}

function canonicalOrderKeys(order: Pick<OperationalRawOrder, "id" | "orderNumber">, fallbackKey: string): string[] {
  return Array.from(new Set([order.orderNumber, order.id, fallbackKey].map((v) => v.trim()).filter(Boolean)));
}

const NON_EDITABLE_STAFF_STATUSES = new Set(["SHIPPED", "DELIVERED", "RETURNED", "CANCELLED", "RECONCILED", "PUSHED"]);

async function getConfirmationMemberAuthRecordById(
  id: string,
): Promise<(PublicConfirmationMember & { tokensValidAfter: number | null }) | null> {
  const cleanId = String(id || "").trim();
  if (!cleanId) return null;

  if (await ensureMysqlReady()) {
    const rows = await queryRows<{
      id: string;
      name: string;
      username: string;
      active: number;
      created_at: string;
      tokens_valid_after: number | string | null;
      payout_rate_dzd?: number | null;
      max_discount_percent?: number | null;
    }>(
      "SELECT id, name, username, active, created_at, tokens_valid_after, payout_rate_dzd, max_discount_percent FROM confirmation_members WHERE id = ? LIMIT 1",
      [cleanId],
    );
    const r = rows[0];
    if (!r) return null;
    const validAfterNum = r.tokens_valid_after != null ? Number(r.tokens_valid_after) : null;
    return {
      ...toPublicMember({
        id: r.id,
        name: r.name,
        username: r.username,
        active: Boolean(r.active),
        createdAt: r.created_at,
        payoutRateDzd: r.payout_rate_dzd,
        maxDiscountPercent: r.max_discount_percent,
      }),
      tokensValidAfter: validAfterNum !== null && Number.isFinite(validAfterNum) ? validAfterNum : null,
    };
  }

  const found = memState.members.find((m) => m.id === cleanId);
  if (!found) return null;
  return {
    ...toPublicMember({
      id: found.id,
      name: found.name,
      username: found.username,
      active: found.active,
      createdAt: found.createdAt,
      payoutRateDzd: found.payoutRateDzd,
      maxDiscountPercent: found.maxDiscountPercent,
    }),
    tokensValidAfter: found.tokensValidAfter ?? null,
  };
}

export async function getConfirmationMemberById(id: string): Promise<PublicConfirmationMember | null> {
  const rec = await getConfirmationMemberAuthRecordById(id);
  if (!rec) return null;
  return toPublicMember(rec);
}

export async function verifyActiveStaffSession(
  request: Pick<NextRequest, "cookies">,
): Promise<VerifiedStaffContext | null> {
  const payload = readStaffSession(request);
  if (!payload) return null;
  const member = await getConfirmationMemberAuthRecordById(payload.sub);
  if (!member?.active) {
    return null;
  }
  if (await isStaffSessionRevoked(payload.sid, payload.sub, payload.iat, member.tokensValidAfter)) {
    return null;
  }
  return {
    sub: member.id,
    sid: payload.sid,
    name: member.name,
    username: member.username,
  };
}

export async function listConfirmationMembers(): Promise<PublicConfirmationMember[]> {
  if (await ensureMysqlReady()) {
    const rows = await queryRows<{
      id: string;
      name: string;
      username: string;
      active: number;
      created_at: string;
      payout_rate_dzd?: number | null;
      max_discount_percent?: number | null;
    }>(
      "SELECT id, name, username, active, created_at, payout_rate_dzd, max_discount_percent FROM confirmation_members WHERE store_id = ? ORDER BY created_at ASC",
      [currentStoreId()],
    );
    return rows.map((r) =>
      toPublicMember({
        id: r.id,
        name: r.name,
        username: r.username,
        active: Boolean(r.active),
        createdAt: r.created_at,
        payoutRateDzd: r.payout_rate_dzd,
        maxDiscountPercent: r.max_discount_percent,
      }),
    );
  }

  return memState.members.map((member) =>
    toPublicMember({
      id: member.id,
      name: member.name,
      username: member.username,
      active: member.active,
      createdAt: member.createdAt,
      payoutRateDzd: member.payoutRateDzd,
      maxDiscountPercent: member.maxDiscountPercent,
    }),
  );
}

export async function createConfirmationMember(input: {
  name: string;
  username: string;
  password: string;
}): Promise<PublicConfirmationMember> {
  const name = String(input.name || "").trim();
  const username = String(input.username || "")
    .trim()
    .toLowerCase();
  const password = String(input.password || "");

  if (username.length < 3 || password.length < 6 || name.length < 2) {
    throw new TeamValidationError("الاسم (حرفان)، واسم الدخول (3 أحرف)، وكلمة المرور (6 أحرف) مطلوبة.", 400);
  }

  const createdAt = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const storeId = currentStoreId();

  if (await ensureMysqlReady()) {
    const existing = await queryRows<{ id: string }>("SELECT id FROM confirmation_members WHERE username = ? LIMIT 1", [
      username,
    ]);
    if (existing.length > 0) {
      throw new TeamValidationError("اسم الدخول مستخدم مسبقاً.", 409);
    }
    await executeSql(
      "INSERT INTO confirmation_members (id, store_id, name, username, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
      [id, storeId, name, username, passwordHash, createdAt],
    );
    return toPublicMember({ id, name, username, active: true, createdAt, payoutRateDzd: null, maxDiscountPercent: 10 });
  }

  if (memState.members.some((m) => m.username === username)) {
    throw new TeamValidationError("اسم الدخول مستخدم مسبقاً.", 409);
  }
  const member: ConfirmationMember = {
    id,
    storeId,
    name,
    username,
    passwordHash,
    active: true,
    createdAt,
    payoutRateDzd: null,
    maxDiscountPercent: 10,
  };
  memState.members.push(member);
  return toPublicMember(member);
}

export async function setConfirmationMemberActive(
  id: string,
  active: boolean,
): Promise<{ id: string; active: boolean }> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new TeamValidationError("معرّف العضو مطلوب.", 400);

  if (!active) {
    if (await ensureMysqlReady()) {
      const existingRows = await queryRows<{ tokens_valid_after: number | string | null }>(
        "SELECT tokens_valid_after FROM confirmation_members WHERE id = ? LIMIT 1",
        [cleanId],
      );
      if (existingRows.length === 0) throw new TeamValidationError("العضو غير موجود.", 404);
      const prev = Number(existingRows[0].tokens_valid_after ?? 0) || 0;
      const cutoff = Math.max(Date.now(), prev + 1);
      revokeAllSessionsForMember(cleanId, cutoff);
      const res = await executeSql(
        "UPDATE confirmation_members SET active = 0, tokens_valid_after = GREATEST(COALESCE(tokens_valid_after, 0), ?) WHERE id = ?",
        [cutoff, cleanId],
      );
      if (res.affectedRows === 0) throw new TeamValidationError("العضو غير موجود.", 404);
      return { id: cleanId, active: false };
    }

    const member = memState.members.find((item) => item.id === cleanId);
    if (!member) throw new TeamValidationError("العضو غير موجود.", 404);
    const cutoff = Math.max(Date.now(), (member.tokensValidAfter ?? 0) + 1);
    revokeAllSessionsForMember(cleanId, cutoff);
    member.active = false;
    member.tokensValidAfter = cutoff;
    return { id: member.id, active: false };
  }

  // Reactivation: DO NOT clear tokensValidAfter or revokeAllSessionsForMember!
  // Pre-deactivation tokens remain permanently revoked until member performs a fresh login.
  if (await ensureMysqlReady()) {
    const res = await executeSql("UPDATE confirmation_members SET active = 1 WHERE id = ?", [cleanId]);
    if (res.affectedRows === 0) throw new TeamValidationError("العضو غير موجود.", 404);
    return { id: cleanId, active: true };
  }

  const member = memState.members.find((item) => item.id === cleanId);
  if (!member) throw new TeamValidationError("العضو غير موجود.", 404);
  member.active = true;
  return { id: member.id, active: true };
}

export async function authenticateConfirmationMember(
  username: string,
  password: string,
): Promise<{ id: string; name: string; username: string; tokensValidAfter: number | null } | null> {
  const cleanUser = String(username || "")
    .trim()
    .toLowerCase();
  const rawPass = String(password || "");
  if (!cleanUser || !rawPass) return null;

  if (await ensureMysqlReady()) {
    const rows = await queryRows<{
      id: string;
      name: string;
      username: string;
      password_hash: string;
      active: number;
      tokens_valid_after: number | string | null;
    }>(
      "SELECT id, name, username, password_hash, active, tokens_valid_after FROM confirmation_members WHERE username = ? LIMIT 1",
      [cleanUser],
    );
    const row = rows[0];
    if (!row?.active || !passwordMatches(rawPass, row.password_hash)) return null;
    const validAfterNum = row.tokens_valid_after != null ? Number(row.tokens_valid_after) : null;
    return {
      id: row.id,
      name: row.name,
      username: row.username,
      tokensValidAfter: validAfterNum !== null && Number.isFinite(validAfterNum) ? validAfterNum : null,
    };
  }

  const member = memState.members.find((item) => item.username === cleanUser && item.active);
  if (!member || !passwordMatches(rawPass, member.passwordHash)) return null;
  return {
    id: member.id,
    name: member.name,
    username: member.username,
    tokensValidAfter: member.tokensValidAfter ?? null,
  };
}

export async function revealOrderPhone(
  memberId: string,
  orderId: string,
): Promise<{ reveal: PhoneReveal; phone: string | null }> {
  const cleanMember = String(memberId || "").trim();
  const cleanOrder = String(orderId || "").trim();
  if (!cleanMember || !cleanOrder) {
    throw new TeamValidationError("معرّف العضو والطلبية مطلوبان.", 400);
  }

  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (NON_EDITABLE_STAFF_STATUSES.has(activeOrder.status)) {
    throw new TeamValidationError("لا يمكن كشف رقم هاتف لطلبية مشحونة أو منتهية.", 409);
  }
  const keys = canonicalOrderKeys(activeOrder, cleanOrder);
  const canonicalKey = activeOrder.orderNumber || cleanOrder;

  const now = new Date().toISOString();
  let reveal: PhoneReveal;

  if (await ensureMysqlReady()) {
    const placeholders = keys.map(() => "?").join(", ");
    const existingRows = await queryRows<{ order_id: string; member_id: string; revealed_at: string }>(
      `SELECT order_id, member_id, revealed_at FROM confirmation_phone_reveals WHERE member_id = ? AND order_id IN (${placeholders}) LIMIT 1`,
      [cleanMember, ...keys],
    );
    if (existingRows[0]) {
      reveal = {
        orderId: existingRows[0].order_id,
        memberId: existingRows[0].member_id,
        revealedAt: existingRows[0].revealed_at,
      };
    } else {
      await executeSql(
        "INSERT IGNORE INTO confirmation_phone_reveals (order_id, member_id, revealed_at) VALUES (?, ?, ?)",
        [canonicalKey, cleanMember, now],
      );
      const rows = await queryRows<{ order_id: string; member_id: string; revealed_at: string }>(
        "SELECT order_id, member_id, revealed_at FROM confirmation_phone_reveals WHERE order_id = ? AND member_id = ? LIMIT 1",
        [canonicalKey, cleanMember],
      );
      reveal = rows[0]
        ? { orderId: rows[0].order_id, memberId: rows[0].member_id, revealedAt: rows[0].revealed_at }
        : { orderId: canonicalKey, memberId: cleanMember, revealedAt: now };
    }
  } else {
    const existing = memState.reveals.find((item) => item.memberId === cleanMember && keys.includes(item.orderId));
    if (existing) {
      reveal = existing;
    } else {
      reveal = { orderId: canonicalKey, memberId: cleanMember, revealedAt: now };
      memState.reveals.push(reveal);
    }
  }

  const phone = activeOrder.customerPhone || (await lookupRawOrderPhone(canonicalKey));
  void appendTeamAudit({
    memberId: cleanMember,
    orderId: canonicalKey,
    action: "reveal",
    detail: "كشف رقم الهاتف",
  });
  return { reveal, phone };
}

export async function hasRevealedPhone(memberId: string, orderId: string): Promise<boolean> {
  const cleanMember = String(memberId || "").trim();
  const cleanOrder = String(orderId || "").trim();
  if (!cleanMember || !cleanOrder) return false;

  if (await ensureMysqlReady()) {
    const rows = await queryRows<{ order_id: string }>(
      "SELECT order_id FROM confirmation_phone_reveals WHERE order_id = ? AND member_id = ? LIMIT 1",
      [cleanOrder, cleanMember],
    );
    return rows.length > 0;
  }

  return memState.reveals.some((item) => item.memberId === cleanMember && item.orderId === cleanOrder);
}

export async function recordConfirmationOutcome(input: ConfirmationOutcome): Promise<void> {
  const cleanOrder = String(input.orderId || "").trim();
  const cleanMember = String(input.memberId || "").trim();
  if (!cleanOrder || !cleanMember) {
    throw new TeamValidationError("معرّف الطلبية والعضو مطلوبان.", 400);
  }
  if (input.outcome !== "confirmed" && input.outcome !== "rejected" && input.outcome !== "no_answer") {
    throw new TeamValidationError("نتيجة التأكيد غير صالحة.", 400);
  }

  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (NON_EDITABLE_STAFF_STATUSES.has(activeOrder.status) || activeOrder.trackingCode) {
    throw new TeamValidationError("لا يمكن تعديل حالة طلبية مشحونة أو منتهية.", 409);
  }
  const keys = canonicalOrderKeys(activeOrder, cleanOrder);
  const at = input.at || new Date().toISOString();

  if (await ensureMysqlReady()) {
    const placeholders = keys.map(() => "?").join(", ");
    const existingRows = await queryRows<{ order_id: string; member_id: string; outcome: ConfirmationOutcomeValue }>(
      `SELECT order_id, member_id, outcome FROM confirmation_outcomes WHERE order_id IN (${placeholders}) LIMIT 1`,
      keys,
    );
    const existing = existingRows[0];
    if (
      existing &&
      existing.member_id !== cleanMember &&
      (existing.outcome === "confirmed" || existing.outcome === "rejected")
    ) {
      throw new TeamValidationError("تم حسم نتيجة هذه الطلبية مسبقاً من طرف مؤكد آخر.", 409);
    }
    const targetOrderKey = existing?.order_id || activeOrder.orderNumber || cleanOrder;
    await executeSql(
      `INSERT INTO confirmation_outcomes (order_id, member_id, outcome, recorded_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE member_id = VALUES(member_id), outcome = VALUES(outcome), recorded_at = VALUES(recorded_at)`,
      [targetOrderKey, cleanMember, input.outcome, at],
    );
  } else {
    const existingIdx = memState.outcomes.findIndex((o) => keys.includes(o.orderId));
    const existing = existingIdx >= 0 ? memState.outcomes[existingIdx] : undefined;
    if (
      existing &&
      existing.memberId !== cleanMember &&
      (existing.outcome === "confirmed" || existing.outcome === "rejected")
    ) {
      throw new TeamValidationError("تم حسم نتيجة هذه الطلبية مسبقاً من طرف مؤكد آخر.", 409);
    }
    const targetOrderKey = existing?.orderId || activeOrder.orderNumber || cleanOrder;
    if (existingIdx >= 0) {
      memState.outcomes[existingIdx] = { orderId: targetOrderKey, memberId: cleanMember, outcome: input.outcome, at };
    } else {
      memState.outcomes.push({ orderId: targetOrderKey, memberId: cleanMember, outcome: input.outcome, at });
    }
  }

  await syncOrderStatusFromOutcome(activeOrder.orderNumber || cleanOrder, cleanMember, input.outcome, at);
  void appendTeamAudit({
    memberId: cleanMember,
    orderId: activeOrder.orderNumber || cleanOrder,
    action: input.outcome,
    detail: input.outcome === "confirmed" ? "تأكيد الطلبية" : input.outcome === "rejected" ? "رفض الطلبية" : "لا يرد",
  });
}

async function syncOrderStatusFromOutcome(
  orderId: string,
  memberId: string,
  outcome: ConfirmationOutcomeValue,
  at: string,
): Promise<void> {
  const nextStatus = outcome === "confirmed" ? "CONFIRMED" : outcome === "rejected" ? "CANCELLED" : null;
  const note = {
    event: "STAFF_CONFIRMATION_OUTCOME",
    outcome,
    memberId,
    timestamp_utc: at,
  };

  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const clean = orderId.trim();
      const { data: row, error: readErr } = await applyOrEquals(db.from("orders").select("id, status, remarks"), [
        ["id", clean],
        ["order_id", clean],
        ["order_number", clean],
      ]).maybeSingle();
      if (readErr) {
        throwUnlessDevMysqlConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
      } else if (row) {
        const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
        const { error: updErr } = await db
          .from("orders")
          .update({
            ...(nextStatus ? { status: nextStatus } : {}),
            remarks,
          })
          .eq("id", row.id);
        if (updErr) {
          throwUnlessDevMysqlConnectionError(updErr, "تعذر تحديث حالة الطلبية في قاعدة البيانات.");
        } else {
          return;
        }
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevMysqlConnectionError(err, "تعذر تحديث حالة الطلبية في قاعدة البيانات.");
    }
  }

  const all = getStoredFallbackOrders();
  if (all.length === 0 && process.env.NODE_ENV === "development") {
    seedDevFallbackOrdersFromMocks(all);
  }
  let changed = false;
  for (const fb of all) {
    if (fb.id === orderId || fb.orderNumber === orderId) {
      if (nextStatus) fb.status = nextStatus;
      fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
      changed = true;
    }
  }
  if (changed && process.env.NODE_ENV !== "production") {
    saveAllFallbackOrders(all);
  }
}

const VALID_MOCK_ORDER_STATUSES = new Set(["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"]);

function normalizeFallbackStatus(
  raw: unknown,
): "PENDING" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "RETURNED" {
  const upper = String(raw || "PENDING").toUpperCase();
  if (VALID_MOCK_ORDER_STATUSES.has(upper)) {
    return upper as "PENDING" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "RETURNED";
  }
  return "PENDING";
}

function seedDevFallbackOrdersFromMocks(all: ReturnType<typeof getStoredFallbackOrders>): void {
  for (const mock of DEFAULT_MOCK_ORDERS) {
    const mAny = mock as Record<string, any>;
    const oid = String(mAny.orderId || mAny.id || "");
    if (!oid) continue;
    const wLabel = String(mAny.wilaya || "—");
    const tracking = mAny.redex_tracking_code || mAny.tracking_code || null;
    const shippingNum = Number(String(mAny.shippingFee || "0").replace(/[^\d]/g, "")) || 0;
    const productNum = Number(mAny.priceNum || 0);
    const grandNum = Number(String(mAny.grandTotal || "0").replace(/[^\d]/g, "")) || productNum + shippingNum;
    all.push({
      id: oid,
      orderNumber: oid,
      customerName: String(mAny.fullName || "زبون"),
      customerPhone: String(mAny.phone || ""),
      customerPhone2: null,
      wilayaCode: extractWilayaCode69(wLabel) || 16,
      wilayaName: wLabel,
      communeName: String(mAny.commune || "—"),
      deliveryType: String(mAny.deliveryType || "").includes("مكتب") ? "STOP_DESK" : "DOMICILE",
      deliveryAddress: String(mAny.deliveryAddress || mAny.commune || ""),
      packId: "custom",
      productName: String(mAny.productName || "Pack ORVA"),
      productPrice: productNum,
      shippingFee: shippingNum,
      totalPayable: grandNum,
      metadata: { quantity: Number(mAny.quantity || 1) },
      status: normalizeFallbackStatus(mAny.status),
      originHub: "BISKRA_07",
      createdAt: String(mAny.created_at || new Date().toISOString()),
      redexTrackingId: tracking ? String(tracking) : null,
      trackingCode: tracking ? String(tracking) : null,
      courierId: tracking ? "redex" : null,
      courierName: tracking ? "Redex / EcoTrack" : null,
      carrierStatus: mAny.carrier_status ? String(mAny.carrier_status) : tracking ? "en_livraison" : null,
      carrierStatusAr: mAny.carrier_status_ar ? String(mAny.carrier_status_ar) : tracking ? "قيد التوصيل" : null,
      remarks: Array.isArray(mAny.remarks) ? mAny.remarks : [],
    });
  }
}

export async function addTeamMessage(input: Omit<TeamMessage, "id" | "createdAt">): Promise<TeamMessage> {
  const memberId = String(input.memberId || "").trim();
  const body = String(input.body || "")
    .trim()
    .slice(0, 1000);
  if (!memberId) throw new TeamValidationError("العضو المستهدف مطلوب.", 400);
  if (!body) throw new TeamValidationError("الرسالة فارغة.", 400);

  const message: TeamMessage = {
    id: crypto.randomUUID(),
    memberId,
    from: input.from === "admin" ? "admin" : "member",
    body,
    createdAt: new Date().toISOString(),
  };

  if (await ensureMysqlReady()) {
    await executeSql(
      "INSERT INTO confirmation_messages (id, member_id, sender, body, created_at) VALUES (?, ?, ?, ?, ?)",
      [message.id, message.memberId, message.from, message.body, message.createdAt],
    );
    return message;
  }

  memState.messages.push(message);
  return message;
}

export async function listTeamMessages(memberId?: string): Promise<TeamMessage[]> {
  const cleanMember = memberId?.trim();
  if (await ensureMysqlReady()) {
    const rows = cleanMember
      ? await queryRows<{
          id: string;
          member_id: string;
          sender: "member" | "admin";
          body: string;
          created_at: string;
        }>(
          "SELECT id, member_id, sender, body, created_at FROM confirmation_messages WHERE member_id = ? ORDER BY created_at ASC LIMIT 200",
          [cleanMember],
        )
      : await queryRows<{
          id: string;
          member_id: string;
          sender: "member" | "admin";
          body: string;
          created_at: string;
        }>(
          "SELECT id, member_id, sender, body, created_at FROM confirmation_messages ORDER BY created_at ASC LIMIT 300",
        );
    return rows.map((r) => ({
      id: r.id,
      memberId: r.member_id,
      from: r.sender,
      body: r.body,
      createdAt: r.created_at,
    }));
  }

  return memState.messages.filter((m) => !cleanMember || m.memberId === cleanMember);
}

export async function confirmationKpi() {
  const members = await listConfirmationMembers();

  let reveals: PhoneReveal[] = memState.reveals;
  let outcomes: ConfirmationOutcome[] = memState.outcomes;

  if (await ensureMysqlReady()) {
    const rRows = await queryRows<{ order_id: string; member_id: string; revealed_at: string }>(
      "SELECT order_id, member_id, revealed_at FROM confirmation_phone_reveals",
    );
    const oRows = await queryRows<{
      order_id: string;
      member_id: string;
      outcome: ConfirmationOutcomeValue;
      recorded_at: string;
    }>("SELECT order_id, member_id, outcome, recorded_at FROM confirmation_outcomes");
    reveals = rRows.map((r) => ({ orderId: r.order_id, memberId: r.member_id, revealedAt: r.revealed_at }));
    outcomes = oRows.map((o) => ({
      orderId: o.order_id,
      memberId: o.member_id,
      outcome: o.outcome,
      at: o.recorded_at,
    }));
  }

  return members.map((member) => {
    const memberReveals = reveals.filter((item) => item.memberId === member.id);
    const memberOutcomes = outcomes.filter((item) => item.memberId === member.id);
    const confirmed = memberOutcomes.filter((item) => item.outcome === "confirmed").length;
    const rejected = memberOutcomes.filter((item) => item.outcome === "rejected").length;
    const noAnswer = memberOutcomes.filter((item) => item.outcome === "no_answer").length;
    const decided = confirmed + rejected + noAnswer;
    return {
      memberId: member.id,
      name: member.name,
      active: member.active,
      revealed: memberReveals.length,
      confirmed,
      rejected,
      noAnswer,
      confirmationRate: decided > 0 ? Math.round((confirmed / decided) * 100) : 0,
      payoutRateDzd: member.payoutRateDzd,
      maxDiscountPercent: member.maxDiscountPercent,
    };
  });
}

export interface ConfirmationMemberReport {
  memberId: string;
  name: string;
  username: string;
  active: boolean;
  revealed: number;
  confirmed: number;
  rejected: number;
  noAnswer: number;
  confirmationRate: number;
  deliveredCount: number;
  openCount: number;
  payoutDzd: number;
  payoutRateDzd: number;
  maxDiscountPercent: number;
}

async function loadOrderDiscountCapMap(): Promise<Record<string, number>> {
  const caps: Record<string, number> = { ...memState.orderDiscountCaps };
  if (await ensureMysqlReady()) {
    const capRows = await queryRows<{ order_id: string; max_discount_percent: number }>(
      "SELECT order_id, max_discount_percent FROM confirmation_order_discount_caps",
    );
    for (const row of capRows) caps[row.order_id] = normalizeMaxDiscountPercent(row.max_discount_percent);
  }
  return caps;
}

function staffMaxPercentForOrder(
  memberMax: number,
  caps: Record<string, number>,
  orderId: string,
  orderNumber: string,
): number {
  const orderCap = caps[orderId] ?? caps[orderNumber];
  return orderCap == null ? memberMax : Math.min(memberMax, orderCap);
}

export async function listConfirmationMemberReports(): Promise<ConfirmationMemberReport[]> {
  const [kpi, members, orders] = await Promise.all([
    confirmationKpi(),
    listConfirmationMembers(),
    loadOperationalRawOrders({ limit: null }),
  ]);

  let reveals: PhoneReveal[] = memState.reveals;
  let outcomes: ConfirmationOutcome[] = memState.outcomes;
  if (await ensureMysqlReady()) {
    const rRows = await queryRows<{ order_id: string; member_id: string }>(
      "SELECT order_id, member_id FROM confirmation_phone_reveals",
    );
    const oRows = await queryRows<{ order_id: string; member_id: string }>(
      "SELECT order_id, member_id FROM confirmation_outcomes",
    );
    reveals = rRows.map((row) => ({ orderId: row.order_id, memberId: row.member_id, revealedAt: "" }));
    outcomes = oRows.map((row) => ({
      orderId: row.order_id,
      memberId: row.member_id,
      outcome: "confirmed",
      at: "",
    }));
  }

  const orderByKey = new Map<string, OperationalRawOrder>();
  for (const order of orders) {
    orderByKey.set(order.id, order);
    orderByKey.set(order.orderNumber, order);
  }

  const defaultRate = getConfirmationPayoutRate();
  return kpi.map((row) => {
    const member = members.find((item) => item.id === row.memberId);
    const rate = member?.payoutRateDzd ?? defaultRate;
    const touchedIds = new Set<string>();
    for (const item of reveals) {
      if (item.memberId === row.memberId) touchedIds.add(item.orderId);
    }
    for (const item of outcomes) {
      if (item.memberId === row.memberId) touchedIds.add(item.orderId);
    }
    const touched = [...touchedIds]
      .map((id) => orderByKey.get(id))
      .filter((order): order is OperationalRawOrder => Boolean(order));
    const payout = confirmationPayout(rate, touched);
    return {
      memberId: row.memberId,
      name: row.name,
      username: member?.username ?? "",
      active: Boolean(member?.active ?? row.active),
      revealed: row.revealed,
      confirmed: row.confirmed,
      rejected: row.rejected,
      noAnswer: row.noAnswer,
      confirmationRate: row.confirmationRate,
      deliveredCount: payout.deliveredCount,
      openCount: payout.openCount,
      payoutDzd: payout.payoutDzd,
      payoutRateDzd: rate,
      maxDiscountPercent: member?.maxDiscountPercent ?? 10,
    };
  });
}

async function lookupRawOrderPhone(orderId: string): Promise<string | null> {
  try {
    const db = getDatabaseClient() as any;
    const clean = orderId.trim();
    const { data } = await applyOrEquals(db.from("orders").select("customer_phone, phone"), [
      ["id", clean],
      ["order_id", clean],
      ["order_number", clean],
    ]).maybeSingle();
    if (data) {
      const p = String(data.customer_phone || data.phone || "").trim();
      if (p) return p;
    }
  } catch {
    // Fallback below
  }
  const fb = getStoredFallbackOrders().find((o) => o.id === orderId || o.orderNumber === orderId);
  if (fb?.customerPhone) return fb.customerPhone;
  if (process.env.NODE_ENV === "development") {
    const mock = DEFAULT_MOCK_ORDERS.find(
      (m) => String(m.orderId || m.id) === orderId || String(m.id || "") === orderId,
    );
    if (mock?.phone) return String(mock.phone);
  }
  return null;
}

interface OperationalRawOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  wilayaCode: number;
  commune: string;
  deliveryType: string;
  deliveryAddress: string;
  productName: string;
  quantity: number;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  status: string;
  createdAt: string;
  isSpam: boolean;
  archived: boolean;
  fakeOrderArchived: boolean;
  trackingCode: string | null;
  courierId: string | null;
  courierName: string | null;
  carrierStatus: string | null;
  carrierStatusAr: string | null;
  remarks: unknown[];
}

async function loadOperationalRawOrders(options?: { limit?: number | null }): Promise<OperationalRawOrder[]> {
  const rawOrders: OperationalRawOrder[] = [];
  const limit = options?.limit === null ? null : (options?.limit ?? 120);

  try {
    const db = getDatabaseClient() as any;
    let query = db.from("orders").select("*").order("created_at", { ascending: false });
    if (limit != null) query = query.limit(limit);
    const { data } = await query;
    if (Array.isArray(data)) {
      for (const r of data) {
        const meta = r.metadata && typeof r.metadata === "object" ? r.metadata : {};
        const oid = String(r.order_id || r.order_number || r.id || "");
        if (!oid) continue;
        const wLabel = String(r.wilaya_name || r.wilaya || "—");
        const wCode = Number(r.wilaya_code) || extractWilayaCode69(wLabel) || 16;
        const tracking = r.redex_tracking_id || r.tracking_code || r.redex_tracking_code || null;
        rawOrders.push({
          id: String(r.id || oid),
          orderNumber: oid,
          customerName: String(r.customer_name || r.full_name || "زبون"),
          customerPhone: String(r.customer_phone || r.phone || ""),
          wilaya: wLabel,
          wilayaCode: wCode,
          commune: String(r.commune_name || r.commune || "—"),
          deliveryType: String(r.delivery_type || r.delivery_method || "DOMICILE"),
          deliveryAddress: String(r.delivery_address || r.address || r.notes || ""),
          productName: String(r.product_title || r.product_name || meta.productName || "منتج"),
          quantity: Number(r.quantity ?? 1) || 1,
          productPrice:
            Number(r.subtotal) ||
            Number(r.price_num) ||
            Math.max(0, Number(r.total ?? r.total_payable) - Number(r.delivery_fee ?? r.shipping_fee ?? 0)) ||
            0,
          shippingFee: Number(r.delivery_fee ?? r.shipping_fee ?? 0) || 0,
          totalPayable: Number(r.total ?? r.total_payable ?? 0) || 0,
          status: String(r.status || "PENDING").toUpperCase(),
          createdAt: String(r.created_at || ""),
          isSpam: isQuarantinedOrder(r),
          archived: Boolean(meta.conversionArchived),
          fakeOrderArchived: isFakeOrderArchived(r),
          trackingCode: tracking ? String(tracking) : null,
          courierId: r.courier_id ? String(r.courier_id) : r.courier ? String(r.courier).toLowerCase() : null,
          courierName: r.courier_name ? String(r.courier_name) : r.courier ? String(r.courier) : null,
          carrierStatus: (r.courier_status ?? r.carrier_status) ? String(r.courier_status ?? r.carrier_status) : null,
          carrierStatusAr:
            (r.courier_status_ar ?? r.carrier_status_ar) ? String(r.courier_status_ar ?? r.carrier_status_ar) : null,
          remarks: Array.isArray(r.remarks) ? r.remarks : [],
        });
      }
    }
  } catch {
    // Fallback below
  }

  for (const fb of getStoredFallbackOrders()) {
    const fbAny = fb as any;
    if (rawOrders.some((x) => x.id === fb.id || x.orderNumber === fb.orderNumber)) continue;
    const tracking = fb.trackingCode || fb.redexTrackingId || fbAny.redex_tracking_code || fbAny.tracking_code || null;
    rawOrders.push({
      id: fb.id,
      orderNumber: fb.orderNumber,
      customerName: fb.customerName,
      customerPhone: fb.customerPhone,
      wilaya: fb.wilayaName,
      wilayaCode: fb.wilayaCode || extractWilayaCode69(fb.wilayaName) || 16,
      commune: fb.communeName,
      deliveryType: fb.deliveryType,
      deliveryAddress: fb.deliveryAddress || "",
      productName: fb.productName,
      quantity: Number(fbAny.quantity || fbAny.metadata?.quantity || 1),
      productPrice: Number(fb.productPrice || 0),
      shippingFee: Number(fb.shippingFee || 0),
      totalPayable: fb.totalPayable,
      status: String(fb.status || "PENDING").toUpperCase(),
      createdAt: fb.createdAt,
      isSpam: isQuarantinedOrder(fbAny),
      archived: Boolean(fbAny.conversionArchived || fbAny.metadata?.conversionArchived),
      fakeOrderArchived: isFakeOrderArchived(fbAny),
      trackingCode: tracking ? String(tracking) : null,
      courierId: fb.courierId ?? fbAny.courierId ?? (tracking ? "redex" : null),
      courierName: fb.courierName ?? fbAny.courierName ?? (tracking ? "Redex / EcoTrack" : null),
      carrierStatus: fb.carrierStatus ?? fbAny.carrier_status ?? null,
      carrierStatusAr: fb.carrierStatusAr ?? fbAny.carrier_status_ar ?? null,
      remarks: Array.isArray(fb.remarks) ? fb.remarks : [],
    });
  }

  if (rawOrders.length === 0 && process.env.NODE_ENV === "development") {
    for (const mock of DEFAULT_MOCK_ORDERS) {
      const mAny = mock as Record<string, any>;
      const oid = String(mAny.orderId || mAny.id || "");
      if (!oid) continue;
      const wLabel = String(mAny.wilaya || "—");
      const tracking = mAny.redex_tracking_code || mAny.tracking_code || null;
      const shippingNum = Number(String(mAny.shippingFee || "0").replace(/[^\d]/g, "")) || 0;
      const grandNum =
        Number(String(mAny.grandTotal || "0").replace(/[^\d]/g, "")) || Number(mAny.priceNum || 0) + shippingNum;
      rawOrders.push({
        id: oid,
        orderNumber: oid,
        customerName: String(mAny.fullName || "زبون"),
        customerPhone: String(mAny.phone || ""),
        wilaya: wLabel,
        wilayaCode: extractWilayaCode69(wLabel) || 16,
        commune: String(mAny.commune || "—"),
        deliveryType: String(mAny.deliveryType || "").includes("مكتب") ? "STOP_DESK" : "DOMICILE",
        deliveryAddress: String(mAny.deliveryAddress || mAny.commune || ""),
        productName: String(mAny.productName || "Pack ORVA"),
        quantity: Number(mAny.quantity || 1),
        productPrice: Number(mAny.priceNum || 0),
        shippingFee: shippingNum,
        totalPayable: grandNum,
        status: String(mAny.status || "PENDING").toUpperCase(),
        createdAt: String(mAny.created_at || new Date().toISOString()),
        isSpam: isQuarantinedOrder(mAny),
        archived: false,
        fakeOrderArchived: isFakeOrderArchived(mAny),
        trackingCode: tracking ? String(tracking) : null,
        courierId: tracking ? "redex" : null,
        courierName: tracking ? "Redex / EcoTrack" : null,
        carrierStatus: mAny.carrier_status ? String(mAny.carrier_status) : tracking ? "en_livraison" : null,
        carrierStatusAr: mAny.carrier_status_ar ? String(mAny.carrier_status_ar) : tracking ? "قيد التوصيل" : null,
        remarks: Array.isArray(mAny.remarks) ? mAny.remarks : [],
      });
    }
  }

  return rawOrders.filter((o) => !o.archived);
}

function toMentionSummary(item: {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  phoneRevealed: boolean;
  wilaya: string;
  commune: string;
  deliveryType: string;
  productName: string;
  quantity: number;
  totalPayable: number;
  status: string;
  trackingCode: string | null;
  courierName: string | null;
  carrierStatusAr: string | null;
  createdAt: string;
}): ChatOrderMentionSummary {
  return {
    id: item.id,
    orderNumber: item.orderNumber,
    customerName: item.customerName,
    phone: item.phone,
    phoneRevealed: item.phoneRevealed,
    wilaya: item.wilaya,
    commune: item.commune,
    deliveryType: item.deliveryType,
    productName: item.productName,
    quantity: item.quantity,
    totalPayable: item.totalPayable,
    status: item.status,
    trackingCode: item.trackingCode,
    courierName: item.courierName,
    carrierStatusAr: item.carrierStatusAr,
    createdAt: item.createdAt,
  };
}

export async function listAdminOperationalOrders(): Promise<ChatOrderMentionSummary[]> {
  const rawOrders = await loadOperationalRawOrders();
  return rawOrders.map((o) =>
    toMentionSummary({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      phone: o.customerPhone,
      phoneRevealed: true,
      wilaya: o.wilaya,
      commune: o.commune,
      deliveryType: o.deliveryType,
      productName: o.productName,
      quantity: o.quantity,
      totalPayable: o.totalPayable,
      status: o.status,
      trackingCode: o.trackingCode,
      courierName: o.courierName,
      carrierStatusAr: o.carrierStatusAr,
      createdAt: o.createdAt,
    }),
  );
}

export async function searchChatMentionOrders(params: {
  role: "admin" | "staff";
  memberId?: string;
  query?: string;
  limit?: number;
}): Promise<ChatOrderMentionSummary[]> {
  const cap = Math.max(1, Math.min(25, params.limit ?? 8));
  const items: ChatOrderMentionSummary[] =
    params.role === "staff"
      ? (await listStaffOrderQueue(params.memberId ?? "")).map((o) => toMentionSummary(o))
      : await listAdminOperationalOrders();

  const q = String(params.query ?? "")
    .trim()
    .toLowerCase();
  if (!q) return items.slice(0, cap);

  const matched = items.filter((item) => {
    const searchable = [
      item.orderNumber,
      item.id,
      item.customerName,
      item.wilaya,
      item.commune,
      item.productName,
      item.trackingCode ?? "",
      item.phoneRevealed ? item.phone : "",
    ]
      .join(" ")
      .toLowerCase();
    return searchable.includes(q);
  });

  // Prioritize exact order-number prefix matches first
  matched.sort((a, b) => {
    const aStarts = a.orderNumber.toLowerCase().startsWith(q) ? 0 : 1;
    const bStarts = b.orderNumber.toLowerCase().startsWith(q) ? 0 : 1;
    return aStarts - bStarts;
  });

  return matched.slice(0, cap);
}

export async function resolveChatMentionOrdersByCodes(params: {
  role: "admin" | "staff";
  memberId?: string;
  codes: string[];
}): Promise<Record<string, ChatOrderMentionSummary>> {
  const cleanCodes = Array.from(
    new Set(
      params.codes
        .map((c) =>
          String(c || "")
            .trim()
            .toUpperCase(),
        )
        .filter(Boolean),
    ),
  ).slice(0, 30);
  if (cleanCodes.length === 0) return {};

  const wanted = new Set(cleanCodes);
  const items: ChatOrderMentionSummary[] =
    params.role === "staff"
      ? (await listStaffOrderQueue(params.memberId ?? "")).map((o) => toMentionSummary(o))
      : await listAdminOperationalOrders();

  const byCode: Record<string, ChatOrderMentionSummary> = {};
  for (const item of items) {
    const numKey = item.orderNumber.toUpperCase();
    const idKey = item.id.toUpperCase();
    if (wanted.has(numKey)) byCode[numKey] = item;
    if (wanted.has(idKey)) byCode[idKey] = item;
  }
  return byCode;
}

export async function listStaffOrderQueue(
  memberId: string,
  scope: StaffQueueScope = "active",
): Promise<StaffOrderQueueItem[]> {
  const revealedSet = new Set<string>();
  const outcomeByOrder = new Map<string, ConfirmationOutcomeValue>();

  if (await ensureMysqlReady()) {
    const rRows = await queryRows<{ order_id: string }>(
      "SELECT order_id FROM confirmation_phone_reveals WHERE member_id = ?",
      [memberId],
    );
    for (const r of rRows) revealedSet.add(r.order_id);

    const oRows = await queryRows<{ order_id: string; outcome: ConfirmationOutcomeValue }>(
      "SELECT order_id, outcome FROM confirmation_outcomes WHERE member_id = ?",
      [memberId],
    );
    for (const o of oRows) outcomeByOrder.set(o.order_id, o.outcome);
  } else {
    for (const r of memState.reveals) {
      if (r.memberId === memberId) revealedSet.add(r.orderId);
    }
    for (const o of memState.outcomes) {
      if (o.memberId === memberId) outcomeByOrder.set(o.orderId, o.outcome);
    }
  }

  const rawOrders = filterStaffQueueScope(await loadOperationalRawOrders(), scope);
  const memberPolicy = await resolveStaffDiscountPolicy(memberId);
  const caps = await loadOrderDiscountCapMap();

  return rawOrders.map((o) => {
    const revealed = revealedSet.has(o.id) || revealedSet.has(o.orderNumber);
    const outcome = outcomeByOrder.get(o.id) || outcomeByOrder.get(o.orderNumber) || null;
    return stripAdSourceFields({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      wilaya: o.wilaya,
      wilayaCode: o.wilayaCode,
      commune: o.commune,
      deliveryType: o.deliveryType,
      deliveryAddress: o.deliveryAddress,
      productName: o.productName,
      quantity: o.quantity,
      productPrice: o.productPrice,
      shippingFee: o.shippingFee,
      totalPayable: o.totalPayable,
      status: o.status,
      createdAt: o.createdAt,
      phone: revealed ? o.customerPhone : maskPhoneNumber(o.customerPhone),
      phoneRevealed: revealed,
      myOutcome: outcome,
      trackingCode: o.trackingCode,
      courierId: o.courierId,
      courierName: o.courierName,
      carrierStatus: o.carrierStatus,
      carrierStatusAr: o.carrierStatusAr,
      remarks: sanitizeRemarksForStaff(o.remarks, revealed),
      isSpam: o.isSpam,
      staffDiscountMaxPercent: staffMaxPercentForOrder(memberPolicy.maxPercent, caps, o.id, o.orderNumber),
      staffDiscountBaseDzd: memberPolicy.baseDzd,
    });
  });
}

async function collectStaffRevealSets(memberId: string): Promise<{
  revealedSet: Set<string>;
  outcomeByOrder: Map<string, ConfirmationOutcomeValue>;
}> {
  const revealedSet = new Set<string>();
  const outcomeByOrder = new Map<string, ConfirmationOutcomeValue>();
  if (await ensureMysqlReady()) {
    const rRows = await queryRows<{ order_id: string }>(
      "SELECT order_id FROM confirmation_phone_reveals WHERE member_id = ?",
      [memberId],
    );
    for (const r of rRows) revealedSet.add(r.order_id);
    const oRows = await queryRows<{ order_id: string; outcome: ConfirmationOutcomeValue }>(
      "SELECT order_id, outcome FROM confirmation_outcomes WHERE member_id = ?",
      [memberId],
    );
    for (const o of oRows) outcomeByOrder.set(o.order_id, o.outcome);
  } else {
    for (const r of memState.reveals) {
      if (r.memberId === memberId) revealedSet.add(r.orderId);
    }
    for (const o of memState.outcomes) {
      if (o.memberId === memberId) outcomeByOrder.set(o.orderId, o.outcome);
    }
  }
  return { revealedSet, outcomeByOrder };
}

export async function listStaffManagementOrders(
  memberId: string,
  scope: StaffManagementScope = "active",
): Promise<Record<string, unknown>[]> {
  const { revealedSet } = await collectStaffRevealSets(memberId);
  const rawOrders = await loadOperationalRawOrders({ limit: null });
  const memberPolicy = await resolveStaffDiscountPolicy(memberId);
  const caps = await loadOrderDiscountCapMap();
  const mapped = rawOrders.map((order) => {
    const revealed = revealedSet.has(order.id) || revealedSet.has(order.orderNumber);
    const maxPercent = staffMaxPercentForOrder(memberPolicy.maxPercent, caps, order.id, order.orderNumber);
    return {
      ...toStaffManagementRawOrder({
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        phone: revealed ? order.customerPhone : maskPhoneNumber(order.customerPhone),
        wilaya: order.wilaya,
        commune: order.commune,
        deliveryType: order.deliveryType,
        productName: order.productName,
        quantity: order.quantity,
        productPrice: order.productPrice,
        shippingFee: order.shippingFee,
        totalPayable: order.totalPayable,
        status: order.status,
        createdAt: order.createdAt,
        trackingCode: order.trackingCode,
        courierId: order.courierId,
        courierName: order.courierName,
        carrierStatus: order.carrierStatus,
        carrierStatusAr: order.carrierStatusAr,
        remarks: sanitizeRemarksForStaff(order.remarks, revealed),
        isSpam: order.isSpam,
        archived: order.archived,
        phoneRevealed: revealed,
      }),
      fakeOrderArchived: order.fakeOrderArchived,
      staffDiscountMaxPercent: maxPercent,
      staffDiscountBaseDzd: memberPolicy.baseDzd,
    };
  });
  return filterManagementScope(mapped, scope);
}

export async function listStaffCouriersPublic() {
  try {
    const couriers = await listCourierConfigsPublic();
    return couriers.map((c) => ({
      id: c.id,
      name: c.name,
      nameAr: c.nameAr || c.name,
      isActive: c.isActive,
      isDefault: c.isDefault,
      supportsStopDesk: c.supportsStopDesk,
      weightPricing: c.weightPricing,
    }));
  } catch {
    return [
      {
        id: "redex",
        name: "Redex / EcoTrack",
        nameAr: "ريديكس (EcoTrack)",
        isActive: true,
        isDefault: true,
        supportsStopDesk: true,
      },
    ];
  }
}

export async function addStaffOrderRemark(orderId: string, operatorLabel: string, text: string): Promise<void> {
  const cleanOrder = String(orderId || "").trim();
  const cleanText = String(text || "")
    .trim()
    .slice(0, 500);
  if (!cleanOrder || !cleanText) {
    throw new TeamValidationError("معرّف الطلبية ونص الملاحظة مطلوبان.", 400);
  }
  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (["DELIVERED", "RETURNED", "RECONCILED"].includes(activeOrder.status)) {
    throw new TeamValidationError("لا يمكن إضافة ملاحظة لطلبية منتهية.", 409);
  }

  const now = new Date().toISOString();
  const note = {
    event: "STAFF_ORDER_REMARK",
    operator: operatorLabel,
    note: cleanText,
    timestamp_utc: now,
  };

  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const clean = (activeOrder.orderNumber || cleanOrder).trim();
      const { data: row, error: readErr } = await applyOrEquals(db.from("orders").select("id, remarks"), [
        ["id", activeOrder.id],
        ["order_id", clean],
        ["order_number", clean],
      ]).maybeSingle();
      if (readErr) {
        throwUnlessDevMysqlConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
      } else if (row) {
        const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
        const { error: updErr } = await db.from("orders").update({ remarks }).eq("id", row.id);
        if (updErr) {
          throwUnlessDevMysqlConnectionError(updErr, "تعذر حفظ الملاحظة في قاعدة البيانات.");
        } else {
          return;
        }
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevMysqlConnectionError(err, "تعذر حفظ الملاحظة في قاعدة البيانات.");
    }
  }

  const all = getStoredFallbackOrders();
  if (all.length === 0 && process.env.NODE_ENV === "development") {
    seedDevFallbackOrdersFromMocks(all);
  }
  let updated = false;
  for (const fb of all) {
    if (fb.id === activeOrder.id || fb.orderNumber === activeOrder.orderNumber) {
      fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
      updated = true;
    }
  }
  if (updated && process.env.NODE_ENV !== "production") {
    saveAllFallbackOrders(all);
  }
}

export async function pushStaffOrderToCourier(params: {
  memberId: string;
  operatorLabel: string;
  orderId: string;
  courierId?: string;
  deliveryType?: "DOMICILE" | "STOP_DESK";
  address?: string;
  note?: string;
}): Promise<{ trackingCode: string; courierId: string; courierName: string; carrierStatusAr: string }> {
  const cleanOrder = String(params.orderId || "").trim();
  if (!cleanOrder) throw new TeamValidationError("معرّف الطلبية مطلوب.", 400);

  const rawLockKey = cleanOrder.toLowerCase();
  if (inFlightPushes.has(rawLockKey)) {
    throw new TeamValidationError("جارٍ إرسال هذه الطلبية حالياً...", 409);
  }
  inFlightPushes.add(rawLockKey);
  let itemLockKey: string | null = null;

  try {
    const queue = await listStaffOrderQueue(params.memberId, "all");
    const item = queue.find((o) => o.id === cleanOrder || o.orderNumber === cleanOrder);
    if (!item) throw new TeamValidationError("الطلبية غير متاحة في قائمة التأكيد النشطة.", 404);

    if (item.id.toLowerCase() !== rawLockKey) {
      itemLockKey = item.id.toLowerCase();
      if (inFlightPushes.has(itemLockKey)) {
        throw new TeamValidationError("جارٍ إرسال هذه الطلبية حالياً...", 409);
      }
      inFlightPushes.add(itemLockKey);
    }

    if (item.trackingCode) {
      throw new TeamValidationError(`تم إرسال هذه الطلبية مسبقاً برقم التتبع (${item.trackingCode}).`, 409);
    }
    if (NON_EDITABLE_STAFF_STATUSES.has(item.status)) {
      throw new TeamValidationError("لا يمكن إرسال هذه الطلبية للتوصيل في حالتها الحالية.", 409);
    }

    const rawPhone = (await lookupRawOrderPhone(item.orderNumber)) ?? "";
    if (!rawPhone) throw new TeamValidationError("تعذر استرجاع رقم هاتف الزبون لإرسال الطرد.", 400);

    const targetCourierId = (params.courierId ?? "redex").trim().toLowerCase() || "redex";
    const deliveryType =
      params.deliveryType ??
      (item.deliveryType.includes("STOP") || item.deliveryType.includes("مكتب") ? "STOP_DESK" : "DOMICILE");
    const address = (
      params.address?.trim() ? params.address : item.deliveryAddress || item.commune || "الجزائر"
    ).trim();

    let trackingCode = "";
    let courierName = targetCourierId;
    const carrierStatus = "prete_a_expedier";
    const carrierStatusAr = "جاهز للإرسال";

    try {
      const { provider, credentials, config } =
        await getCourierProviderManager().resolveConfiguredProvider(targetCourierId);
      courierName =
        (config?.nameAr?.trim() ? config.nameAr : null) ??
        (config?.name?.trim() ? config.name : null) ??
        (provider.name?.trim() ? provider.name : null) ??
        targetCourierId;
      const hasCreds = Boolean(
        credentials.token || credentials.apiToken || credentials.apiKey || provider.id === "mock",
      );
      if (hasCreds) {
        const created = await provider.createParcel(
          {
            orderNumber: item.orderNumber,
            customerName: item.customerName,
            customerPhone: rawPhone,
            wilayaCode: item.wilayaCode || 16,
            wilayaName: item.wilaya,
            communeName: item.commune,
            address,
            deliveryType,
            amountToCollect: item.totalPayable,
            productDescription: item.productName,
            quantity: item.quantity || 1,
            remark: params.note,
          },
          credentials,
        );
        if (!created.success || !created.trackingCode) {
          throw new TeamValidationError(created.error ?? "رفضت شركة التوصيل إنشاء الطرد.", 400);
        }
        trackingCode = created.trackingCode;
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      if (process.env.NODE_ENV !== "development") {
        throw new TeamValidationError(err instanceof Error ? err.message : "تعذر الاتصال بشركة التوصيل.", 502);
      }
    }

    if (!trackingCode) {
      if (process.env.NODE_ENV === "development") {
        trackingCode = `DEV-${targetCourierId.toUpperCase().slice(0, 3)}-${Date.now().toString(36).toUpperCase()}`;
        courierName = courierName === targetCourierId ? "Redex (محاكاة محلية)" : courierName;
      } else {
        throw new TeamValidationError("بيانات ربط شركة التوصيل غير مكتملة على الخادم.", 400);
      }
    }

    const now = new Date().toISOString();
    const note = {
      event: "STAFF_PUSH_COURIER",
      operator: params.operatorLabel,
      courierId: targetCourierId,
      trackingCode,
      timestamp_utc: now,
    };

    if (isDatabaseConfigured()) {
      try {
        const db = getDatabaseClient() as any;
        const clean = (item.orderNumber || cleanOrder).trim();
        const { data: row, error: readErr } = await applyOrEquals(db.from("orders").select("id, remarks"), [
          ["id", item.id],
          ["order_id", clean],
          ["order_number", clean],
        ]).maybeSingle();
        if (readErr) {
          throwUnlessDevMysqlConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
        } else if (row) {
          const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
          const corePatch = {
            status: "SHIPPED",
            tracking_code: trackingCode,
            redex_tracking_code: trackingCode,
            courier: targetCourierId.toUpperCase(),
            remarks,
          };
          const fullPatch = {
            ...corePatch,
            in_redex: true,
            courier_id: targetCourierId,
            courier_name: courierName,
            courier_status: carrierStatus,
            courier_status_ar: carrierStatusAr,
          };
          let { error: updErr } = await db.from("orders").update(fullPatch).eq("id", row.id);
          if (
            updErr &&
            (updErr.code === "PGRST204" ||
              updErr.code === "42703" ||
              updErr.code === "ER_BAD_FIELD_ERROR" ||
              updErr.message?.includes("Unknown column"))
          ) {
            const retryRes = await db.from("orders").update(corePatch).eq("id", row.id);
            updErr = retryRes.error;
          }
          if (updErr) {
            console.error("[confirmation-team] pushStaffOrderToCourier orders update error:", updErr);
            throwUnlessDevMysqlConnectionError(updErr, "تعذر حفظ بيانات الشحن في قاعدة البيانات.");
          } else {
            try {
              const delivTable = db.from("deliveries");
              const delivFull = {
                order_id: item.orderNumber,
                tracking_number: trackingCode,
                courier: targetCourierId.toUpperCase(),
                provider: targetCourierId.toUpperCase(),
                status: "CREATED",
                carrier_status: carrierStatus,
                carrier_status_ar: carrierStatusAr,
                updated_at: now,
              };
              let delivRes: { error?: { code?: string; message?: string } | null } | null = null;
              if (typeof delivTable?.upsert === "function") {
                delivRes = await delivTable.upsert(delivFull, { onConflict: "tracking_number" });
                if (
                  delivRes?.error &&
                  (delivRes.error.code === "PGRST204" ||
                    delivRes.error.code === "42703" ||
                    delivRes.error.code === "ER_BAD_FIELD_ERROR" ||
                    delivRes.error.message?.includes("Unknown column"))
                ) {
                  delivRes = await delivTable.upsert(
                    {
                      order_id: item.orderNumber,
                      tracking_number: trackingCode,
                      provider: targetCourierId.toUpperCase(),
                      status: "CREATED",
                      updated_at: now,
                    },
                    { onConflict: "tracking_number" },
                  );
                }
              } else if (typeof delivTable?.insert === "function") {
                delivRes = await delivTable.insert(delivFull);
              }
              if (delivRes?.error) {
                console.warn("[confirmation-team] pushStaffOrderToCourier deliveries upsert warning:", delivRes.error);
              }
            } catch (delivErr) {
              console.warn("[confirmation-team] pushStaffOrderToCourier deliveries upsert skipped:", delivErr);
            }
          }
        }
      } catch (err) {
        if (err instanceof TeamValidationError) throw err;
        throwUnlessDevMysqlConnectionError(err, "تعذر حفظ بيانات الشحن في قاعدة البيانات.");
      }
    }

    const all = getStoredFallbackOrders();
    let foundInFb = false;
    for (const fb of all) {
      if (fb.id === item.id || fb.orderNumber === item.orderNumber) {
        fb.status = "SHIPPED";
        fb.redexTrackingId = trackingCode;
        fb.trackingCode = trackingCode;
        fb.courierId = targetCourierId;
        fb.courierName = courierName;
        fb.carrierStatus = carrierStatus;
        fb.carrierStatusAr = carrierStatusAr;
        fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
        foundInFb = true;
      }
    }
    if (!foundInFb && process.env.NODE_ENV === "development") {
      all.unshift({
        id: item.id,
        orderNumber: item.orderNumber,
        customerName: item.customerName,
        customerPhone: rawPhone,
        customerPhone2: null,
        wilayaCode: item.wilayaCode,
        wilayaName: item.wilaya,
        communeName: item.commune,
        deliveryType,
        deliveryAddress: address,
        packId: "custom",
        productName: item.productName,
        productPrice: item.productPrice,
        shippingFee: item.shippingFee,
        totalPayable: item.totalPayable,
        status: "SHIPPED",
        originHub: "BISKRA_07",
        createdAt: item.createdAt,
        redexTrackingId: trackingCode,
        trackingCode,
        courierId: targetCourierId,
        courierName,
        carrierStatus,
        carrierStatusAr,
        remarks: [...item.remarks, note],
      });
    }
    if (process.env.NODE_ENV !== "production") {
      saveAllFallbackOrders(all);
    }

    return { trackingCode, courierId: targetCourierId, courierName, carrierStatusAr };
  } finally {
    inFlightPushes.delete(rawLockKey);
    if (itemLockKey) inFlightPushes.delete(itemLockKey);
  }
}

export async function syncStaffOrderTracking(params: {
  memberId: string;
  orderId: string;
}): Promise<{ trackingCode: string; carrierStatus: string; carrierStatusAr: string }> {
  const queue = await listStaffOrderQueue(params.memberId, "all");
  const item = queue.find((o) => o.id === params.orderId || o.orderNumber === params.orderId);
  if (!item?.trackingCode) {
    throw new TeamValidationError("لا يوجد رقم تتبع مسجل لهذه الطلبية.", 404);
  }

  let rawStatus = item.carrierStatus || "prete_a_expedier";
  let statusAr = item.carrierStatusAr || "جاهز للإرسال";

  try {
    const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(
      item.courierId || "redex",
    );
    const hasCreds = Boolean(credentials.token || credentials.apiToken || credentials.apiKey);
    if (hasCreds && !item.trackingCode.startsWith("DEV-")) {
      const live = await provider.getTrackingStatus(item.trackingCode, credentials);
      if (live?.status) {
        const mapped = mapCourierStatusRich(live.status);
        rawStatus = mapped.rawStatus;
        statusAr = mapped.labelAr;
      }
    } else if (process.env.NODE_ENV === "development") {
      rawStatus = rawStatus === "prete_a_expedier" ? "en_livraison" : rawStatus;
      statusAr = rawStatus === "en_livraison" ? "قيد التوصيل (محدّث محلياً)" : statusAr;
    }
  } catch {
    if (process.env.NODE_ENV === "development") {
      statusAr = item.carrierStatusAr || "قيد التوصيل";
    }
  }

  const now = new Date().toISOString();
  const bridgePatch = computeCourierStatusBridgeUpdate({
    currentStoreStatus: item.status,
    courierStatusRaw: rawStatus,
    courierStatusAr: statusAr,
    statusSource: "courier_api",
  });

  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const orderPatch: Record<string, unknown> = {
        courier_status: bridgePatch.courier_status,
        courier_status_ar: bridgePatch.courier_status_ar,
        courier_last_synced_at: bridgePatch.courier_last_synced_at,
        updated_at: now,
      };
      if (bridgePatch.storeStatusChanged && bridgePatch.status) {
        orderPatch.status = bridgePatch.status.toUpperCase();
      }
      const { error: orderSyncErr } = await applyOrEquals(db.from("orders").update(orderPatch), [
        ["id", item.id],
        ["order_id", item.orderNumber],
        ["order_number", item.orderNumber],
      ]);
      if (orderSyncErr) {
        console.error("[confirmation-team] syncStaffOrderTracking orders update error:", orderSyncErr);
        throwUnlessDevMysqlConnectionError(orderSyncErr, "تعذر حفظ حالة التتبع في قاعدة البيانات.");
      } else {
        try {
          const delivTable = db.from("deliveries");
          if (typeof delivTable?.update === "function") {
            const { error: delivSyncErr } = await delivTable
              .update({
                carrier_status: bridgePatch.courier_status,
                carrier_status_ar: bridgePatch.courier_status_ar,
                updated_at: now,
              })
              .eq("tracking_number", item.trackingCode);
            if (delivSyncErr) {
              console.warn("[confirmation-team] syncStaffOrderTracking deliveries update warning:", delivSyncErr);
            }
          }
        } catch (delivEx) {
          console.warn("[confirmation-team] syncStaffOrderTracking deliveries update skipped:", delivEx);
        }
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevMysqlConnectionError(err, "تعذر حفظ حالة التتبع في قاعدة البيانات.");
    }
  }

  const all = getStoredFallbackOrders();
  let updated = false;
  for (const fb of all) {
    if (fb.id === item.id || fb.orderNumber === item.orderNumber) {
      fb.carrierStatus = rawStatus;
      fb.carrierStatusAr = statusAr;
      if (bridgePatch.storeStatusChanged && bridgePatch.status) {
        fb.status = normalizeFallbackStatus(bridgePatch.status);
      }
      updated = true;
    }
  }
  if (updated && process.env.NODE_ENV !== "production") {
    saveAllFallbackOrders(all);
  }

  return { trackingCode: item.trackingCode, carrierStatus: rawStatus, carrierStatusAr: statusAr };
}

export function getConfirmationPayoutRate(): number {
  const rate = memState.payoutRateDzd;
  return typeof rate === "number" && Number.isFinite(rate) && rate >= 0
    ? Math.round(rate)
    : DEFAULT_CONFIRMATION_PAYOUT_DZD;
}

export function setConfirmationPayoutRate(rateDzd: number): number {
  if (!Number.isFinite(rateDzd) || rateDzd < 0 || rateDzd > 100000) {
    throw new TeamValidationError("سعر التأكيد غير صالح.", 400);
  }
  memState.payoutRateDzd = Math.round(rateDzd);
  return memState.payoutRateDzd;
}

export async function getMemberPayoutRate(memberId: string): Promise<number> {
  const member = await getConfirmationMemberById(memberId);
  if (member?.payoutRateDzd != null) return member.payoutRateDzd;
  return getConfirmationPayoutRate();
}

export async function updateConfirmationMemberSettings(
  id: string,
  patch: { payoutRateDzd?: number | null; maxDiscountPercent?: number },
): Promise<PublicConfirmationMember> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new TeamValidationError("معرّف العضو مطلوب.", 400);
  const nextPayout =
    patch.payoutRateDzd === undefined ? undefined : patch.payoutRateDzd == null ? null : Number(patch.payoutRateDzd);
  if (
    nextPayout !== undefined &&
    nextPayout !== null &&
    (!Number.isFinite(nextPayout) || nextPayout < 0 || nextPayout > 100000)
  ) {
    throw new TeamValidationError("سعر التأكيد للعضو غير صالح.", 400);
  }
  const nextMax =
    patch.maxDiscountPercent === undefined ? undefined : normalizeMaxDiscountPercent(patch.maxDiscountPercent);

  if (await ensureMysqlReady()) {
    const current = await getConfirmationMemberById(cleanId);
    if (!current) throw new TeamValidationError("العضو غير موجود.", 404);
    const payout = nextPayout === undefined ? current.payoutRateDzd : nextPayout;
    const maxPercent = nextMax ?? current.maxDiscountPercent;
    const res = await executeSql(
      "UPDATE confirmation_members SET payout_rate_dzd = ?, max_discount_percent = ? WHERE id = ?",
      [payout, maxPercent, cleanId],
    );
    if (res.affectedRows === 0) throw new TeamValidationError("العضو غير موجود.", 404);
    return { ...current, payoutRateDzd: payout, maxDiscountPercent: maxPercent };
  }

  const member = memState.members.find((item) => item.id === cleanId);
  if (!member) throw new TeamValidationError("العضو غير موجود.", 404);
  if (nextPayout !== undefined) member.payoutRateDzd = nextPayout;
  if (nextMax !== undefined) member.maxDiscountPercent = nextMax;
  return toPublicMember(member);
}

export async function setOrderDiscountCap(
  orderId: string,
  maxPercent: number,
): Promise<{ orderId: string; maxPercent: number }> {
  const clean = String(orderId || "").trim();
  if (!clean) throw new TeamValidationError("معرّف الطلبية مطلوب.", 400);
  const cap = normalizeMaxDiscountPercent(maxPercent);
  const now = new Date().toISOString();
  if (await ensureMysqlReady()) {
    await executeSql(
      "INSERT INTO confirmation_order_discount_caps (order_id, max_discount_percent, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE max_discount_percent = VALUES(max_discount_percent), updated_at = VALUES(updated_at)",
      [clean, cap, now],
    );
  } else {
    memState.orderDiscountCaps[clean] = cap;
  }
  return { orderId: clean, maxPercent: cap };
}

export async function getOrderDiscountCap(orderId: string): Promise<number | null> {
  const clean = String(orderId || "").trim();
  if (!clean) return null;
  if (await ensureMysqlReady()) {
    const rows = await queryRows<{ max_discount_percent: number }>(
      "SELECT max_discount_percent FROM confirmation_order_discount_caps WHERE order_id = ? LIMIT 1",
      [clean],
    );
    if (!rows[0]) return null;
    return normalizeMaxDiscountPercent(rows[0].max_discount_percent);
  }
  const stored = memState.orderDiscountCaps[clean];
  return stored == null ? null : normalizeMaxDiscountPercent(stored);
}

export async function resolveStaffDiscountPolicy(memberId: string, orderId?: string) {
  const member = await getConfirmationMemberById(memberId);
  const memberMax = member?.maxDiscountPercent ?? 10;
  const orderCap = orderId ? await getOrderDiscountCap(orderId) : null;
  const maxPercent = orderCap == null ? memberMax : Math.min(memberMax, orderCap);
  return {
    baseDzd: STAFF_DISCOUNT_BASE_DZD,
    maxPercent,
    options: staffDiscountOptions(maxPercent),
  };
}

export async function appendTeamAudit(entry: {
  memberId: string;
  orderId?: string;
  action: string;
  detail?: string;
}): Promise<void> {
  const item: TeamAuditEntry = {
    id: crypto.randomUUID(),
    memberId: String(entry.memberId || "").trim(),
    orderId: String(entry.orderId || "").trim(),
    action: String(entry.action || "").trim() || "note",
    detail: String(entry.detail || "").slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  if (!item.memberId) return;
  memState.audit = [item, ...memState.audit].slice(0, 500);
  if (await ensureMysqlReady()) {
    try {
      await executeSql(
        "INSERT INTO confirmation_audit (id, member_id, order_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [item.id, item.memberId, item.orderId, item.action, item.detail, item.createdAt],
      );
    } catch {
      // Audit must not block the original action.
    }
  }
}

export async function listTeamAudit(memberId?: string, limit = 80): Promise<TeamAuditEntry[]> {
  const cap = Math.min(Math.max(Number(limit) || 80, 1), 200);
  const members = await listConfirmationMembers();
  const nameById = new Map(members.map((m) => [m.id, m.name]));
  if (await ensureMysqlReady()) {
    const rows = memberId
      ? await queryRows<{
          id: string;
          member_id: string;
          order_id: string;
          action: string;
          detail: string;
          created_at: string;
        }>(
          "SELECT id, member_id, order_id, action, detail, created_at FROM confirmation_audit WHERE member_id = ? ORDER BY created_at DESC LIMIT ?",
          [memberId, cap],
        )
      : await queryRows<{
          id: string;
          member_id: string;
          order_id: string;
          action: string;
          detail: string;
          created_at: string;
        }>(
          "SELECT id, member_id, order_id, action, detail, created_at FROM confirmation_audit ORDER BY created_at DESC LIMIT ?",
          [cap],
        );
    return rows.map((row) => ({
      id: row.id,
      memberId: row.member_id,
      memberName: nameById.get(row.member_id),
      orderId: row.order_id,
      action: row.action,
      detail: row.detail,
      createdAt: row.created_at,
    }));
  }
  return memState.audit
    .filter((item) => !memberId || item.memberId === memberId)
    .slice(0, cap)
    .map((item) => ({ ...item, memberName: nameById.get(item.memberId) }));
}

export async function summarizeMemberPayout(memberId: string, orders: StaffOrderQueueItem[]) {
  const rate = await getMemberPayoutRate(memberId);
  const touched = orders.filter((order) => order.phoneRevealed || order.myOutcome);
  const summary = confirmationPayout(rate, touched);
  return { ...summary, rateDzd: rate };
}

async function findStaffOperationalOrder(orderId: string): Promise<OperationalRawOrder> {
  const rawOrders = await loadOperationalRawOrders();
  const match = rawOrders.find((order) => order.id === orderId || order.orderNumber === orderId);
  if (!match) throw new TeamValidationError("الطلبية غير موجودة.", 404);
  return match;
}

export async function trackStaffOrder(orderId: string) {
  const match = await findStaffOperationalOrder(String(orderId || "").trim());
  return stripMetaAdFields({
    orderNumber: match.orderNumber,
    status: match.status,
    trackingCode: match.trackingCode,
    carrierStatus: match.carrierStatus,
    carrierStatusAr: match.carrierStatusAr,
    courierName: match.courierName,
    isSpam: match.isSpam,
  });
}

async function persistStaffOrderTotals(
  order: OperationalRawOrder,
  patch: {
    productName: string;
    quantity: number;
    productPrice: number;
    shippingFee: number;
    totalPayable: number;
    discountDzd: number;
    items?: unknown;
  },
): Promise<void> {
  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const idPairs = [
        ["id", order.id],
        ["order_id", order.orderNumber],
        ["order_number", order.orderNumber],
      ] as Array<[string, string]>;
      let metadata: Record<string, unknown> | undefined;
      try {
        const { data: existing } = await applyOrEquals(db.from("orders").select("id, metadata"), idPairs)
          .limit(1)
          .maybeSingle();
        const current =
          existing?.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
            ? { ...(existing.metadata as Record<string, unknown>) }
            : {};
        if (patch.items !== undefined) current.orderItems = patch.items;
        if (patch.discountDzd > 0) {
          current.orderDiscount = {
            amountDzd: patch.discountDzd,
            originalTotalDzd: patch.productPrice + patch.shippingFee,
            finalTotalDzd: patch.totalPayable,
          };
        } else {
          delete current.orderDiscount;
        }
        metadata = current;
      } catch {
        metadata = undefined;
      }
      const { error } = await applyOrEquals(
        db.from("orders").update({
          product_name: patch.productName,
          product_title: patch.productName,
          quantity: patch.quantity,
          subtotal: patch.productPrice,
          delivery_fee: patch.shippingFee,
          total: patch.totalPayable,
          total_payable: patch.totalPayable,
          grand_total: `${patch.totalPayable} د.ج`,
          ...(metadata ? { metadata } : {}),
        }),
        idPairs,
      );
      if (error) throwUnlessDevMysqlConnectionError(error, "تعذر حفظ تعديل الطلبية.");
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevMysqlConnectionError(err, "تعذر حفظ تعديل الطلبية.");
    }
  }
  const all = getStoredFallbackOrders();
  let updated = false;
  for (const fb of all) {
    if (fb.id === order.id || fb.orderNumber === order.orderNumber) {
      fb.productName = patch.productName;
      fb.productPrice = patch.productPrice;
      fb.shippingFee = patch.shippingFee;
      fb.totalPayable = patch.totalPayable;
      const fbAny = fb as { quantity?: number; metadata?: Record<string, unknown> };
      fbAny.quantity = patch.quantity;
      const nextMeta: Record<string, unknown> = { ...(fbAny.metadata ?? {}) };
      if (patch.items !== undefined) nextMeta.orderItems = patch.items;
      if (patch.discountDzd > 0) {
        nextMeta.orderDiscount = {
          amountDzd: patch.discountDzd,
          originalTotalDzd: patch.productPrice + patch.shippingFee,
          finalTotalDzd: patch.totalPayable,
        };
      } else {
        delete nextMeta.orderDiscount;
      }
      fbAny.metadata = nextMeta;
      updated = true;
    }
  }
  if (updated && process.env.NODE_ENV !== "production") saveAllFallbackOrders(all);
}

export async function applyStaffOrderDiscount(orderId: string, discountDzd: number) {
  if (!Number.isFinite(discountDzd) || discountDzd < 0) {
    throw new TeamValidationError("قيمة الخصم غير صالحة.", 400);
  }
  const order = await findStaffOperationalOrder(String(orderId || "").trim());
  const subtotalDzd =
    order.productPrice > 0 ? order.productPrice : Math.max(0, order.totalPayable - Math.max(0, order.shippingFee));
  const priced = recalculateOrderTotalsWithItems({
    subtotalDzd,
    shippingFeeDzd: order.shippingFee,
    discountDzd,
  });
  await persistStaffOrderTotals(order, {
    productName: order.productName,
    quantity: order.quantity,
    productPrice: priced.subtotalDzd,
    shippingFee: priced.shippingFeeDzd,
    totalPayable: priced.finalTotalDzd,
    discountDzd: priced.discountDzd,
  });
  return stripMetaAdFields({
    orderNumber: order.orderNumber,
    discountDzd: priced.discountDzd,
    totalPayable: priced.finalTotalDzd,
    finalTotalDzd: priced.finalTotalDzd,
    originalTotalDzd: priced.originalTotalDzd,
    status: order.status,
  });
}

export async function applyStaffMemberDiscount(memberId: string, orderId: string, discountPercent: unknown) {
  const policy = await resolveStaffDiscountPolicy(memberId, orderId);
  let choice: { percent: number; dzd: number };
  try {
    choice = resolveStaffDiscountChoice(discountPercent, policy.maxPercent, policy.baseDzd);
  } catch (err) {
    throw new TeamValidationError(err instanceof Error ? err.message : "نسبة الخصم غير مسموحة.", 400);
  }
  const result = await applyStaffOrderDiscount(orderId, choice.dzd);
  await appendTeamAudit({
    memberId,
    orderId,
    action: "discount",
    detail: choice.percent === 0 ? "إلغاء الخصم" : `خصم ${choice.percent}% = ${choice.dzd} د.ج`,
  });
  return { ...result, discountPercent: choice.percent, staffDiscount: policy };
}

export async function updateStaffOrderItems(orderId: string, items: unknown, discountDzd?: number) {
  const order = await findStaffOperationalOrder(String(orderId || "").trim());
  const summary = normalizeOrderItemsPayload(items);
  const existingDiscount = Math.max(0, order.productPrice + order.shippingFee - order.totalPayable);
  const priced = recalculateOrderTotalsWithItems({
    subtotalDzd: summary.subtotalDzd,
    shippingFeeDzd: order.shippingFee,
    discountDzd: discountDzd == null || !Number.isFinite(discountDzd) ? existingDiscount : discountDzd,
  });
  await persistStaffOrderTotals(order, {
    productName: summary.productName,
    quantity: summary.totalQuantity,
    productPrice: priced.subtotalDzd,
    shippingFee: priced.shippingFeeDzd,
    totalPayable: priced.finalTotalDzd,
    discountDzd: priced.discountDzd,
    items: summary.items,
  });
  return stripMetaAdFields({
    orderNumber: order.orderNumber,
    productName: summary.productName,
    quantity: summary.totalQuantity,
    totalPayable: priced.finalTotalDzd,
    discountDzd: priced.discountDzd,
    status: order.status,
  });
}

export async function updateStaffCustomerName(orderId: string, customerName: unknown, operatorLabel: string) {
  const cleanName = parseStrictCustomerName(customerName);
  if (!cleanName) {
    throw new TeamValidationError("اسم الزبون غير صالح.", 400);
  }
  const order = await findStaffOperationalOrder(String(orderId || "").trim());
  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const { error } = await applyOrEquals(
        db.from("orders").update({
          customer_name: cleanName,
          full_name: cleanName,
          updated_at: new Date().toISOString(),
        }),
        [
          ["id", order.id],
          ["order_id", order.orderNumber],
          ["order_number", order.orderNumber],
        ],
      );
      if (error) throwUnlessDevMysqlConnectionError(error, "تعذر حفظ اسم الزبون.");
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevMysqlConnectionError(err, "تعذر حفظ اسم الزبون.");
    }
  }
  const all = getStoredFallbackOrders();
  let updated = false;
  for (const fb of all) {
    if (fb.id === order.id || fb.orderNumber === order.orderNumber) {
      fb.customerName = cleanName;
      updated = true;
    }
  }
  if (updated && process.env.NODE_ENV !== "production") saveAllFallbackOrders(all);
  await addStaffOrderRemark(order.id, operatorLabel, `تعديل اسم الزبون إلى ${cleanName}`);
  return stripAdSourceFields({ orderNumber: order.orderNumber, customerName: cleanName });
}

export async function updateStaffOrderStatus(orderId: string, status: string, operatorLabel: string) {
  const normalized = String(status || "")
    .trim()
    .toUpperCase();
  if (!STAFF_MANUAL_STATUSES.has(normalized)) {
    throw new TeamValidationError("لا يمكن تعيين هذه الحالة يدوياً.", 400);
  }
  const order = await findStaffOperationalOrder(String(orderId || "").trim());
  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const { error } = await applyOrEquals(
        db.from("orders").update({
          status: normalized,
          updated_at: new Date().toISOString(),
        }),
        [
          ["id", order.id],
          ["order_id", order.orderNumber],
          ["order_number", order.orderNumber],
        ],
      );
      if (error) throwUnlessDevMysqlConnectionError(error, "تعذر حفظ حالة الطلبية.");
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevMysqlConnectionError(err, "تعذر حفظ حالة الطلبية.");
    }
  }
  const all = getStoredFallbackOrders();
  let updated = false;
  for (const fb of all) {
    if (fb.id === order.id || fb.orderNumber === order.orderNumber) {
      fb.status = normalizeFallbackStatus(normalized);
      updated = true;
    }
  }
  if (updated && process.env.NODE_ENV !== "production") saveAllFallbackOrders(all);
  await addStaffOrderRemark(order.id, operatorLabel, `تحديث الحالة إلى ${normalized}`);
  return stripAdSourceFields({
    orderNumber: order.orderNumber,
    status: normalized.toLowerCase(),
  });
}

export async function bulkUpdateStaffOrderStatus(orderIds: string[], status: string, operatorLabel: string) {
  const updatedOrderIds: string[] = [];
  const failed: { orderId: string; error: string }[] = [];
  for (const id of orderIds) {
    try {
      const result = await updateStaffOrderStatus(id, status, operatorLabel);
      updatedOrderIds.push(String(result.orderNumber || id));
    } catch (err) {
      failed.push({ orderId: id, error: err instanceof Error ? err.message : "تعذر التحديث" });
    }
  }
  return {
    updatedCount: updatedOrderIds.length,
    failedCount: failed.length,
    updatedOrderIds,
    failed,
  };
}

export async function syncStaffAllActiveTracking(memberId: string) {
  const queue = await listStaffOrderQueue(memberId, "all");
  const tracked = queue.filter((item) => Boolean(item.trackingCode));
  let updatedCount = 0;
  for (const item of tracked) {
    try {
      await syncStaffOrderTracking({ memberId, orderId: item.id });
      updatedCount += 1;
    } catch {
      // continue remaining parcels
    }
  }
  return { checkedCount: tracked.length, updatedCount };
}
