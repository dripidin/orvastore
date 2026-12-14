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
import {
  notifyOrderLifecycleStatusChange,
  type OrderLifecycleDispatchOptions,
} from "@/lib/integrations/order-lifecycle-signals";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "@/lib/orders-store";
import { DEFAULT_MOCK_ORDERS } from "@/lib/repository/mock-orders-dataset";
import type { ChatOrderMentionSummary } from "@/lib/team/order-mentions";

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
}

export interface PublicConfirmationMember {
  id: string;
  name: string;
  username: string;
  active: boolean;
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
  signalOptions?: OrderLifecycleDispatchOptions;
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
}

function getOrCreateTeamStore(): TeamState {
  const globalTeamStore = globalThis as { __orvaConfirmTeam?: TeamState };
  if (globalTeamStore.__orvaConfirmTeam) return globalTeamStore.__orvaConfirmTeam;
  const created: TeamState = {
    members: [],
    reveals: [],
    messages: [],
    outcomes: [],
  };
  globalTeamStore.__orvaConfirmTeam = created;
  return created;
}
const memState: TeamState = getOrCreateTeamStore();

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
    try {
      await executeSql("ALTER TABLE confirmation_members ADD COLUMN tokens_valid_after BIGINT NULL DEFAULT NULL");
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err ? String((err as { code?: unknown }).code) : "";
      const msg = err instanceof Error ? err.message : String(err ?? "");
      if (code !== "ER_DUP_FIELDNAME" && !msg.includes("Duplicate column name")) {
        throw err;
      }
    }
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
  if (phoneRevealed || !Array.isArray(remarks)) return Array.isArray(remarks) ? remarks : [];
  return remarks.map((entry) => {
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
}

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
    }>(
      "SELECT id, name, username, active, created_at, tokens_valid_after FROM confirmation_members WHERE id = ? LIMIT 1",
      [cleanId],
    );
    const r = rows[0];
    if (!r) return null;
    const validAfterNum = r.tokens_valid_after != null ? Number(r.tokens_valid_after) : null;
    return {
      id: r.id,
      name: r.name,
      username: r.username,
      active: Boolean(r.active),
      createdAt: r.created_at,
      tokensValidAfter: validAfterNum !== null && Number.isFinite(validAfterNum) ? validAfterNum : null,
    };
  }

  const found = memState.members.find((m) => m.id === cleanId);
  if (!found) return null;
  return {
    id: found.id,
    name: found.name,
    username: found.username,
    active: found.active,
    createdAt: found.createdAt,
    tokensValidAfter: found.tokensValidAfter ?? null,
  };
}

export async function getConfirmationMemberById(id: string): Promise<PublicConfirmationMember | null> {
  const rec = await getConfirmationMemberAuthRecordById(id);
  if (!rec) return null;
  return { id: rec.id, name: rec.name, username: rec.username, active: rec.active, createdAt: rec.createdAt };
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
    }>(
      "SELECT id, name, username, active, created_at FROM confirmation_members WHERE store_id = ? ORDER BY created_at ASC",
      [currentStoreId()],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      username: r.username,
      active: Boolean(r.active),
      createdAt: r.created_at,
    }));
  }

  return memState.members.map(({ passwordHash: _hash, storeId: _store, tokensValidAfter: _tva, ...member }) => member);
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
    return { id, name, username, active: true, createdAt };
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
  };
  memState.members.push(member);
  return { id, name, username, active: true, createdAt };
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

export async function resetConfirmationMemberPassword(
  id: string,
): Promise<{ id: string; newPassword: string }> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new TeamValidationError("معرّف العضو مطلوب.", 400);

  const newPassword = crypto.randomBytes(4).toString("hex").slice(0, 8);
  const passwordHash = hashPassword(newPassword);
  const cutoff = Date.now();

  if (await ensureMysqlReady()) {
    const res = await executeSql(
      "UPDATE confirmation_members SET password_hash = ?, tokens_valid_after = ? WHERE id = ?",
      [passwordHash, cutoff, cleanId],
    );
    if (res.affectedRows === 0) throw new TeamValidationError("العضو غير موجود.", 404);
    revokeAllSessionsForMember(cleanId, cutoff);
    return { id: cleanId, newPassword };
  }

  const member = memState.members.find((item) => item.id === cleanId);
  if (!member) throw new TeamValidationError("العضو غير موجود.", 404);
  member.passwordHash = passwordHash;
  member.tokensValidAfter = cutoff;
  revokeAllSessionsForMember(cleanId, cutoff);
  return { id: member.id, newPassword };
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

  await syncOrderStatusFromOutcome(
    activeOrder.orderNumber || cleanOrder,
    cleanMember,
    input.outcome,
    at,
    activeOrder.status,
    input.signalOptions,
  );
}

async function emitStaffLifecycleSignal(
  orderId: string,
  previousStatus: string | null | undefined,
  nextStatus: string | null | undefined,
  signalOptions?: OrderLifecycleDispatchOptions,
  extra?: { occurredAt?: string; orderSnapshot?: Record<string, unknown> },
): Promise<void> {
  const nextUpper = String(nextStatus ?? "")
    .trim()
    .toUpperCase();
  if (!nextUpper) return;
  try {
    await notifyOrderLifecycleStatusChange(
      {
        orderId,
        previousStatus,
        nextStatus: nextUpper,
        occurredAt: extra?.occurredAt,
        orderSnapshot: extra?.orderSnapshot,
      },
      signalOptions,
    );
  } catch (err) {
    const safeMsg = (err instanceof Error ? err.message : String(err ?? "unknown")).replace(
      /EAA[A-Za-z0-9_-]{8,}/g,
      "[REDACTED_TOKEN]",
    );
    console.warn("[confirmation-team] Order lifecycle signal hook warning:", safeMsg);
  }
}

async function syncOrderStatusFromOutcome(
  orderId: string,
  memberId: string,
  outcome: ConfirmationOutcomeValue,
  at: string,
  fallbackPreviousStatus?: string | null,
  signalOptions?: OrderLifecycleDispatchOptions,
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
        const previousStatus = String(row.status ?? fallbackPreviousStatus ?? "");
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
          if (nextStatus) {
            await emitStaffLifecycleSignal(orderId, previousStatus, nextStatus, signalOptions, {
              occurredAt: at,
              ...(nextStatus === "CONFIRMED" ? { orderSnapshot: { confirmed_at: at } } : {}),
            });
          }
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
  let fbPrevStatus = fallbackPreviousStatus ?? null;
  for (const fb of all) {
    if (fb.id === orderId || fb.orderNumber === orderId) {
      if (!fbPrevStatus && fb.status) fbPrevStatus = fb.status;
      if (nextStatus) fb.status = nextStatus;
      fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
      changed = true;
    }
  }
  if (changed && process.env.NODE_ENV !== "production") {
    saveAllFallbackOrders(all);
  }
  if (changed && nextStatus) {
    await emitStaffLifecycleSignal(orderId, fbPrevStatus, nextStatus, signalOptions, {
      occurredAt: at,
      ...(nextStatus === "CONFIRMED" ? { orderSnapshot: { confirmed_at: at } } : {}),
    });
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
  trackingCode: string | null;
  courierId: string | null;
  courierName: string | null;
  carrierStatus: string | null;
  carrierStatusAr: string | null;
  remarks: unknown[];
}

async function loadOperationalRawOrders(): Promise<OperationalRawOrder[]> {
  const rawOrders: OperationalRawOrder[] = [];

  try {
    const db = getDatabaseClient() as any;
    const { data } = await db.from("orders").select("*").order("created_at", { ascending: false }).limit(120);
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
          productPrice: Number(r.subtotal ?? r.price_num ?? r.total ?? 0) || 0,
          shippingFee: Number(r.delivery_fee ?? r.shipping_fee ?? 0) || 0,
          totalPayable: Number(r.total ?? r.total_payable ?? 0) || 0,
          status: String(r.status || "PENDING").toUpperCase(),
          createdAt: String(r.created_at || ""),
          isSpam: Boolean(r.is_spam || r.risk_decision === "QUARANTINE" || r.risk_decision === "BLOCK"),
          archived: Boolean(meta.conversionArchived),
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
      isSpam: Boolean(fbAny.isSpam || fbAny.is_spam),
      archived: Boolean(fbAny.conversionArchived || fbAny.metadata?.conversionArchived),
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
        isSpam: Boolean(mAny.is_spam || mAny.isSpam),
        archived: false,
        trackingCode: tracking ? String(tracking) : null,
        courierId: tracking ? "redex" : null,
        courierName: tracking ? "Redex / EcoTrack" : null,
        carrierStatus: mAny.carrier_status ? String(mAny.carrier_status) : tracking ? "en_livraison" : null,
        carrierStatusAr: mAny.carrier_status_ar ? String(mAny.carrier_status_ar) : tracking ? "قيد التوصيل" : null,
        remarks: Array.isArray(mAny.remarks) ? mAny.remarks : [],
      });
    }
  }

  return rawOrders.filter((o) => !o.isSpam && !o.archived);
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

export async function listStaffOrderQueue(memberId: string): Promise<StaffOrderQueueItem[]> {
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

  const rawOrders = await loadOperationalRawOrders();

  return rawOrders.map((o) => {
    const revealed = revealedSet.has(o.id) || revealedSet.has(o.orderNumber);
    const outcome = outcomeByOrder.get(o.id) || outcomeByOrder.get(o.orderNumber) || null;
    return {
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
    };
  });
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
  signalOptions?: OrderLifecycleDispatchOptions;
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
    const queue = await listStaffOrderQueue(params.memberId);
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

    const shipKeys = canonicalOrderKeys(item, cleanOrder);
    let qualifyingConfirmedAt: string | undefined;
    try {
      if (await ensureMysqlReady()) {
        const placeholders = shipKeys.map(() => "?").join(", ");
        const confRows = await queryRows<{ recorded_at: string }>(
          `SELECT recorded_at FROM confirmation_outcomes WHERE order_id IN (${placeholders}) AND outcome = 'confirmed' LIMIT 1`,
          shipKeys,
        );
        if (confRows[0]?.recorded_at) qualifyingConfirmedAt = String(confRows[0].recorded_at);
      } else {
        const confMem = memState.outcomes.find((o) => shipKeys.includes(o.orderId) && o.outcome === "confirmed");
        if (confMem?.at) qualifyingConfirmedAt = confMem.at;
      }
    } catch {
      // Non-fatal confirmation outcome timestamp lookup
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
        const { data: row, error: readErr } = await applyOrEquals(db.from("orders").select("id, status, remarks"), [
          ["id", item.id],
          ["order_id", clean],
          ["order_number", clean],
        ]).maybeSingle();
        if (readErr) {
          throwUnlessDevMysqlConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
        } else if (row) {
          const previousStatus = String(row.status ?? item.status ?? "");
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
            await emitStaffLifecycleSignal(
              item.orderNumber || cleanOrder,
              previousStatus,
              "SHIPPED",
              params.signalOptions,
              {
                occurredAt: qualifyingConfirmedAt ?? now,
                orderSnapshot: {
                  ...(qualifyingConfirmedAt ? { confirmed_at: qualifyingConfirmedAt } : {}),
                  shipped_at: now,
                },
              },
            );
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
    if (!isDatabaseConfigured()) {
      await emitStaffLifecycleSignal(
        item.orderNumber || cleanOrder,
        item.status,
        "SHIPPED",
        params.signalOptions,
        {
          occurredAt: qualifyingConfirmedAt ?? now,
          orderSnapshot: {
            ...(qualifyingConfirmedAt ? { confirmed_at: qualifyingConfirmedAt } : {}),
            shipped_at: now,
          },
        },
      );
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
  signalOptions?: OrderLifecycleDispatchOptions;
}): Promise<{ trackingCode: string; carrierStatus: string; carrierStatusAr: string }> {
  const queue = await listStaffOrderQueue(params.memberId);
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
        if (bridgePatch.storeStatusChanged && bridgePatch.status) {
          await emitStaffLifecycleSignal(
            item.orderNumber,
            item.status,
            bridgePatch.status.toUpperCase(),
            params.signalOptions,
          );
        }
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
  if (!isDatabaseConfigured() && bridgePatch.storeStatusChanged && bridgePatch.status) {
    await emitStaffLifecycleSignal(
      item.orderNumber,
      item.status,
      bridgePatch.status.toUpperCase(),
      params.signalOptions,
    );
  }

  return { trackingCode: item.trackingCode, carrierStatus: rawStatus, carrierStatusAr: statusAr };
}
