import type { NextRequest } from "next/server";

import { isStaffSessionRevoked, readStaffSession, revokeAllSessionsForMember } from "@/lib/auth/staff-auth";
import { getCourierProviderManager, listCourierConfigsPublic } from "@/lib/couriers";
import { applyOrEquals, getDatabaseClient, isDatabaseConfigured, isUsingMockDatabaseClient } from "@/lib/db";
import { mapCourierStatusRich } from "@/lib/delivery/courier-status-mapper";
import { resolveStaffAuthoritativeItems } from "@/lib/delivery/reroute-service";
import { computeCourierStatusBridgeUpdate } from "@/lib/delivery/status-bridge";
import { extractWilayaCode69 } from "@/lib/geo/algeria-69";
import {
  notifyOrderLifecycleStatusChange,
  type OrderLifecycleDispatchOptions,
} from "@/lib/integrations/order-lifecycle-signals";
import { normalizeOrderItemsPayload, recalculateOrderTotalsWithItems } from "@/lib/order-items";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "@/lib/orders-store";
import { DEFAULT_MOCK_ORDERS } from "@/lib/repository/mock-orders-dataset";
import { isOrderInSpamQueue } from "@/lib/risk/spam-queue-count";
import {
  type ConfirmationPayoutSummary,
  confirmationPayout,
  DEFAULT_CONFIRMATION_PAYOUT_DZD,
  filterStaffQueueScope,
  type StaffQueueScope,
  stripAdSourceFields,
} from "@/lib/team/confirmation-payout";
import type { ChatOrderMentionSummary } from "@/lib/team/order-mentions";
import {
  allowedStaffDiscountPercents,
  discountDzdFromPercent,
  normalizeMaxDiscountPercent,
  percentFromDiscountDzd,
  resolveStaffDiscountChoice,
  STAFF_DISCOUNT_BASE_DZD,
  staffDiscountOptions,
} from "@/lib/team/staff-discount";
import {
  filterManagementScope,
  type StaffManagementRawOrder,
  type StaffManagementScope,
  toStaffManagementRawOrder,
} from "@/lib/team/staff-management-dto";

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
  payoutRateDzd?: number | null;
  maxDiscountPercent?: number;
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
  isSpam?: boolean;
  archived?: boolean;
  staffDiscountMaxPercent?: number;
  staffDiscountBaseDzd?: number;
  metadata?: Record<string, unknown>;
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

export interface StaffDiscountPolicy {
  maxPercent: number;
  baseDzd: number;
  allowedPercents: number[];
  options: Array<{ percent: number; dzd: number }>;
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
  globalPayoutRateDzd: number;
  memberSettings: Record<string, { payoutRateDzd?: number | null; maxDiscountPercent?: number }>;
  orderDiscountCaps: Record<string, number>;
  audit: TeamAuditEntry[];
}

function getOrCreateTeamStore(): TeamState {
  const globalTeamStore = globalThis as { __orvaConfirmTeam?: TeamState };
  if (globalTeamStore.__orvaConfirmTeam) {
    globalTeamStore.__orvaConfirmTeam.globalPayoutRateDzd ??= DEFAULT_CONFIRMATION_PAYOUT_DZD;
    globalTeamStore.__orvaConfirmTeam.memberSettings ??= {};
    globalTeamStore.__orvaConfirmTeam.orderDiscountCaps ??= {};
    globalTeamStore.__orvaConfirmTeam.audit ??= [];
    return globalTeamStore.__orvaConfirmTeam;
  }
  const created: TeamState = {
    members: [],
    reveals: [],
    messages: [],
    outcomes: [],
    globalPayoutRateDzd: DEFAULT_CONFIRMATION_PAYOUT_DZD,
    memberSettings: {},
    orderDiscountCaps: {},
    audit: [],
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

let devDbUnavailable = false;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function currentStoreId(): string {
  return (process.env.NEXT_PUBLIC_STORE_ID || process.env.STORE_ID || "orvastore").trim() || "orvastore";
}

function buildOrderLookupPairs(idOrNumber: string, extraId?: string): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const clean = idOrNumber.trim();
  const cleanExtra = extraId?.trim();
  if (cleanExtra && UUID_RE.test(cleanExtra)) {
    pairs.push(["id", cleanExtra]);
  } else if (UUID_RE.test(clean)) {
    pairs.push(["id", clean]);
  }
  if (clean) {
    pairs.push(["order_id", clean], ["order_number", clean]);
  }
  return pairs;
}

function isDevDbConnectionFailure(err: unknown): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const errObj = typeof err === "object" && err !== null ? (err as { code?: string; message?: string }) : null;
  const code = String(errObj?.code ?? "");
  const msg = String(errObj?.message ?? err ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    /Access denied for user|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|fetch failed|Database connection is not configured|does not exist|Could not find the table/i.test(
      msg,
    )
  );
}

/**
 * Throws a 500 TeamValidationError for real database failures, while letting local dev
 * connection denials fall through to the in-memory/dev fallback store.
 */
function throwUnlessDevDbConnectionError(err: unknown, message: string): void {
  if (isDevDbConnectionFailure(err)) {
    return;
  }
  throw new TeamValidationError(message, 500);
}

function isDbReady(): boolean {
  return !devDbUnavailable && !isUsingMockDatabaseClient() && isDatabaseConfigured();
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
  memState.globalPayoutRateDzd = DEFAULT_CONFIRMATION_PAYOUT_DZD;
  memState.memberSettings = {};
  memState.orderDiscountCaps = {};
  memState.audit = [];
  inFlightPushes.clear();
  devDbUnavailable = false;
}

function recordTeamAudit(entry: Omit<TeamAuditEntry, "id" | "createdAt"> & { createdAt?: string }): void {
  memState.audit.unshift({
    id: crypto.randomUUID(),
    memberId: entry.memberId,
    ...(entry.memberName ? { memberName: entry.memberName } : {}),
    orderId: entry.orderId,
    action: entry.action,
    detail: entry.detail,
    createdAt: entry.createdAt || new Date().toISOString(),
  });
  if (memState.audit.length > 500) {
    memState.audit.length = 500;
  }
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

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: r, error } = await db
        .from("confirmation_members")
        .select("id, name, username, active, created_at, tokens_valid_after")
        .eq("id", cleanId)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!r) return null;
      const validAfterNum = r.tokens_valid_after != null ? Number(r.tokens_valid_after) : null;
      return {
        id: String(r.id),
        name: String(r.name),
        username: String(r.username),
        active: Boolean(r.active),
        createdAt: String(r.created_at),
        tokensValidAfter: validAfterNum !== null && Number.isFinite(validAfterNum) ? validAfterNum : null,
      };
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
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

function withMemberSettings(member: PublicConfirmationMember): PublicConfirmationMember {
  const settings = memState.memberSettings[member.id];
  return {
    ...member,
    payoutRateDzd:
      settings && "payoutRateDzd" in settings ? (settings.payoutRateDzd ?? null) : (member.payoutRateDzd ?? null),
    maxDiscountPercent:
      settings?.maxDiscountPercent != null
        ? normalizeMaxDiscountPercent(settings.maxDiscountPercent)
        : normalizeMaxDiscountPercent(member.maxDiscountPercent ?? 10),
  };
}

export function getConfirmationPayoutRate(): number {
  const rate = Number(memState.globalPayoutRateDzd);
  return Number.isFinite(rate) && rate >= 0 ? Math.round(rate) : DEFAULT_CONFIRMATION_PAYOUT_DZD;
}

export function setConfirmationPayoutRate(rateDzd: number): number {
  if (!Number.isFinite(rateDzd) || rateDzd < 0 || rateDzd > 100000) {
    throw new TeamValidationError("سعر التأكيد يجب أن يكون رقماً موجباً صالحاً.", 400);
  }
  const cleanRate = Math.round(rateDzd);
  memState.globalPayoutRateDzd = cleanRate;
  return cleanRate;
}

export async function getMemberPayoutRate(memberId: string): Promise<number> {
  const cleanId = String(memberId || "").trim();
  const settings = cleanId ? memState.memberSettings[cleanId] : undefined;
  if (settings?.payoutRateDzd != null && Number.isFinite(settings.payoutRateDzd) && settings.payoutRateDzd >= 0) {
    return Math.round(settings.payoutRateDzd);
  }
  const mem = cleanId ? memState.members.find((m) => m.id === cleanId) : undefined;
  if (mem?.payoutRateDzd != null && Number.isFinite(mem.payoutRateDzd) && mem.payoutRateDzd >= 0) {
    return Math.round(mem.payoutRateDzd);
  }
  return getConfirmationPayoutRate();
}

export async function summarizeMemberPayout(
  memberId: string,
  orders: ReadonlyArray<{ status?: string | null }>,
): Promise<ConfirmationPayoutSummary> {
  const rateDzd = await getMemberPayoutRate(memberId);
  return confirmationPayout(rateDzd, orders);
}

export async function updateConfirmationMemberSettings(
  id: string,
  patch: { payoutRateDzd?: number | null; maxDiscountPercent?: number },
): Promise<PublicConfirmationMember> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new TeamValidationError("معرّف العضو مطلوب.", 400);

  const member = await getConfirmationMemberById(cleanId);
  if (!member) throw new TeamValidationError("العضو غير موجود.", 404);

  const prev = memState.memberSettings[cleanId] ?? {};
  const nextSettings: { payoutRateDzd?: number | null; maxDiscountPercent?: number } = { ...prev };

  if ("payoutRateDzd" in patch) {
    if (patch.payoutRateDzd === null || patch.payoutRateDzd === undefined) {
      nextSettings.payoutRateDzd = null;
    } else {
      const rate = Number(patch.payoutRateDzd);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100000) {
        throw new TeamValidationError("سعر المسلّمة للعضو يجب أن يكون رقماً موجباً صالحاً.", 400);
      }
      nextSettings.payoutRateDzd = Math.round(rate);
    }
  }

  if (patch.maxDiscountPercent !== undefined) {
    nextSettings.maxDiscountPercent = normalizeMaxDiscountPercent(patch.maxDiscountPercent);
  }

  memState.memberSettings[cleanId] = nextSettings;
  const memInList = memState.members.find((m) => m.id === cleanId);
  if (memInList) {
    if ("payoutRateDzd" in nextSettings) memInList.payoutRateDzd = nextSettings.payoutRateDzd;
    if (nextSettings.maxDiscountPercent !== undefined) memInList.maxDiscountPercent = nextSettings.maxDiscountPercent;
  }

  return withMemberSettings(member);
}

export async function listConfirmationMembers(): Promise<PublicConfirmationMember[]> {
  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: rows, error } = await db
        .from("confirmation_members")
        .select("id, name, username, active, created_at")
        .eq("store_id", currentStoreId())
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (rows ?? []).map((r: any) =>
        withMemberSettings({
          id: String(r.id),
          name: String(r.name),
          username: String(r.username),
          active: Boolean(r.active),
          createdAt: String(r.created_at),
        }),
      );
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  return memState.members.map(({ passwordHash: _hash, storeId: _store, tokensValidAfter: _tva, ...member }) =>
    withMemberSettings(member),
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

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: existing, error: readErr } = await db
        .from("confirmation_members")
        .select("id")
        .eq("username", username)
        .limit(1)
        .maybeSingle();
      if (readErr) throw readErr;
      if (existing) {
        throw new TeamValidationError("اسم الدخول مستخدم مسبقاً.", 409);
      }
      const { error: insErr } = await db.from("confirmation_members").insert({
        id,
        store_id: storeId,
        name,
        username,
        password_hash: passwordHash,
        active: true,
        created_at: createdAt,
      });
      if (insErr) {
        if (
          insErr.code === "23505" ||
          String(insErr.message || "")
            .toLowerCase()
            .includes("duplicate")
        ) {
          throw new TeamValidationError("اسم الدخول مستخدم مسبقاً.", 409);
        }
        throw insErr;
      }
      return { id, name, username, active: true, createdAt };
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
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
    if (isDbReady()) {
      try {
        const db = getDatabaseClient();
        const { data: existing, error: readErr } = await db
          .from("confirmation_members")
          .select("tokens_valid_after")
          .eq("id", cleanId)
          .limit(1)
          .maybeSingle();
        if (readErr) throw readErr;
        if (!existing) throw new TeamValidationError("العضو غير موجود.", 404);
        const prev = Number(existing.tokens_valid_after ?? 0) || 0;
        const cutoff = Math.max(Date.now(), prev + 1);
        revokeAllSessionsForMember(cleanId, cutoff);
        const { data: updated, error: updErr } = await db
          .from("confirmation_members")
          .update({ active: false, tokens_valid_after: cutoff })
          .eq("id", cleanId)
          .select("id");
        if (updErr) throw updErr;
        if (!Array.isArray(updated) || updated.length === 0) {
          throw new TeamValidationError("العضو غير موجود.", 404);
        }
        return { id: cleanId, active: false };
      } catch (err) {
        if (err instanceof TeamValidationError) throw err;
        if (!isDevDbConnectionFailure(err)) throw err;
        devDbUnavailable = true;
      }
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
  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: updated, error: updErr } = await db
        .from("confirmation_members")
        .update({ active: true })
        .eq("id", cleanId)
        .select("id");
      if (updErr) throw updErr;
      if (!Array.isArray(updated) || updated.length === 0) {
        throw new TeamValidationError("العضو غير موجود.", 404);
      }
      return { id: cleanId, active: true };
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  const member = memState.members.find((item) => item.id === cleanId);
  if (!member) throw new TeamValidationError("العضو غير موجود.", 404);
  member.active = true;
  return { id: member.id, active: true };
}

async function assertStaffOrderOwnership(
  memberId: string | undefined,
  order: Pick<OperationalRawOrder, "id" | "orderNumber">,
  fallbackKey: string,
): Promise<void> {
  const cleanMember = String(memberId || "").trim();
  if (!cleanMember) return;
  const keys = canonicalOrderKeys(order, fallbackKey);

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: existingRows, error: readErr } = await db
        .from("confirmation_outcomes")
        .select("order_id, member_id, outcome")
        .in("order_id", keys)
        .limit(1);
      if (readErr) throw readErr;
      const existing = existingRows?.[0] as
        | { order_id: string; member_id: string; outcome: ConfirmationOutcomeValue }
        | undefined;
      if (
        existing &&
        existing.member_id !== cleanMember &&
        (existing.outcome === "confirmed" || existing.outcome === "rejected")
      ) {
        throw new TeamValidationError("تم حسم نتيجة هذه الطلبية مسبقاً من طرف مؤكد آخر.", 409);
      }
      return;
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  const existing = memState.outcomes.find((o) => keys.includes(o.orderId));
  if (
    existing &&
    existing.memberId !== cleanMember &&
    (existing.outcome === "confirmed" || existing.outcome === "rejected")
  ) {
    throw new TeamValidationError("تم حسم نتيجة هذه الطلبية مسبقاً من طرف مؤكد آخر.", 409);
  }
}

export async function resetConfirmationMemberPassword(id: string): Promise<{ id: string; newPassword: string }> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new TeamValidationError("معرّف العضو مطلوب.", 400);

  const newPassword = crypto.randomBytes(12).toString("base64url");
  const passwordHash = hashPassword(newPassword);
  const cutoff = Date.now();

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: updated, error: updErr } = await db
        .from("confirmation_members")
        .update({ password_hash: passwordHash, tokens_valid_after: cutoff })
        .eq("id", cleanId)
        .select("id");
      if (updErr) throw updErr;
      if (!Array.isArray(updated) || updated.length === 0) {
        throw new TeamValidationError("العضو غير موجود.", 404);
      }
      revokeAllSessionsForMember(cleanId, cutoff);
      return { id: cleanId, newPassword };
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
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

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: row, error } = await db
        .from("confirmation_members")
        .select("id, name, username, password_hash, active, tokens_valid_after")
        .eq("username", cleanUser)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!row?.active || !passwordMatches(rawPass, String(row.password_hash))) return null;
      const validAfterNum = row.tokens_valid_after != null ? Number(row.tokens_valid_after) : null;
      return {
        id: String(row.id),
        name: String(row.name),
        username: String(row.username),
        tokensValidAfter: validAfterNum !== null && Number.isFinite(validAfterNum) ? validAfterNum : null,
      };
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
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
  let reveal: PhoneReveal | undefined;

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: existingRows, error: readErr } = await db
        .from("confirmation_phone_reveals")
        .select("order_id, member_id, revealed_at")
        .eq("member_id", cleanMember)
        .in("order_id", keys)
        .limit(1);
      if (readErr) throw readErr;
      if (existingRows?.[0]) {
        reveal = {
          orderId: String(existingRows[0].order_id),
          memberId: String(existingRows[0].member_id),
          revealedAt: String(existingRows[0].revealed_at),
        };
      } else {
        const { error: upsertErr } = await db
          .from("confirmation_phone_reveals")
          .upsert(
            { order_id: canonicalKey, member_id: cleanMember, revealed_at: now },
            { onConflict: "order_id,member_id", ignoreDuplicates: true },
          );
        if (upsertErr) throw upsertErr;
        const { data: row, error: refErr } = await db
          .from("confirmation_phone_reveals")
          .select("order_id, member_id, revealed_at")
          .eq("order_id", canonicalKey)
          .eq("member_id", cleanMember)
          .limit(1)
          .maybeSingle();
        if (refErr) throw refErr;
        reveal = row
          ? {
              orderId: String(row.order_id),
              memberId: String(row.member_id),
              revealedAt: String(row.revealed_at),
            }
          : { orderId: canonicalKey, memberId: cleanMember, revealedAt: now };
      }
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  if (!reveal) {
    const existing = memState.reveals.find((item) => item.memberId === cleanMember && keys.includes(item.orderId));
    if (existing) {
      reveal = existing;
    } else {
      reveal = { orderId: canonicalKey, memberId: cleanMember, revealedAt: now };
      memState.reveals.push(reveal);
    }
  }

  const phone = activeOrder.customerPhone || (await lookupRawOrderPhone(canonicalKey));
  recordTeamAudit({
    memberId: cleanMember,
    orderId: canonicalKey,
    action: "reveal",
    detail: "كشف رقم هاتف الزبون",
    createdAt: reveal.revealedAt,
  });
  return { reveal, phone };
}

export async function hasRevealedPhone(memberId: string, orderId: string): Promise<boolean> {
  const cleanMember = String(memberId || "").trim();
  const cleanOrder = String(orderId || "").trim();
  if (!cleanMember || !cleanOrder) return false;

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: row, error } = await db
        .from("confirmation_phone_reveals")
        .select("order_id")
        .eq("order_id", cleanOrder)
        .eq("member_id", cleanMember)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return Boolean(row);
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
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

  let savedToDb = false;
  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data: existingRows, error: readErr } = await db
        .from("confirmation_outcomes")
        .select("order_id, member_id, outcome")
        .in("order_id", keys)
        .limit(1);
      if (readErr) throw readErr;
      const existing = existingRows?.[0] as
        | { order_id: string; member_id: string; outcome: ConfirmationOutcomeValue }
        | undefined;
      if (
        existing &&
        existing.member_id !== cleanMember &&
        (existing.outcome === "confirmed" || existing.outcome === "rejected")
      ) {
        throw new TeamValidationError("تم حسم نتيجة هذه الطلبية مسبقاً من طرف مؤكد آخر.", 409);
      }
      const targetOrderKey = existing?.order_id ?? (activeOrder.orderNumber || cleanOrder);
      const { error: upsertErr } = await db.from("confirmation_outcomes").upsert(
        {
          order_id: targetOrderKey,
          member_id: cleanMember,
          outcome: input.outcome,
          recorded_at: at,
        },
        { onConflict: "order_id" },
      );
      if (upsertErr) throw upsertErr;
      savedToDb = true;
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  if (!savedToDb) {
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
  recordTeamAudit({
    memberId: cleanMember,
    orderId: activeOrder.orderNumber || cleanOrder,
    action: input.outcome,
    detail: `تحديث نتيجة التأكيد: ${input.outcome}`,
    createdAt: at,
  });
}

async function emitStaffLifecycleSignal(
  orderId: string,
  previousStatus: string | null | undefined,
  nextStatus: string | null | undefined,
  signalOptions?: OrderLifecycleDispatchOptions,
  extra?: { occurredAt?: string; statusSource?: string; orderSnapshot?: Record<string, unknown> },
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
        statusSource: extra?.statusSource,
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
      const { data: row, error: readErr } = await applyOrEquals(
        db.from("orders").select("id, status, remarks"),
        buildOrderLookupPairs(orderId),
      ).maybeSingle();
      if (readErr) {
        throwUnlessDevDbConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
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
          throwUnlessDevDbConnectionError(updErr, "تعذر تحديث حالة الطلبية في قاعدة البيانات.");
        } else {
          if (nextStatus) {
            await emitStaffLifecycleSignal(orderId, previousStatus, nextStatus, signalOptions, {
              occurredAt: at,
              statusSource: "confirmation_staff",
              ...(nextStatus === "CONFIRMED" ? { orderSnapshot: { confirmed_at: at } } : {}),
            });
          }
          return;
        }
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevDbConnectionError(err, "تعذر تحديث حالة الطلبية في قاعدة البيانات.");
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
      statusSource: "confirmation_staff",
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

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { error } = await db.from("confirmation_messages").insert({
        id: message.id,
        member_id: message.memberId,
        sender: message.from,
        body: message.body,
        created_at: message.createdAt,
      });
      if (error) throw error;
      return message;
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  memState.messages.push(message);
  return message;
}

export async function listTeamMessages(memberId?: string): Promise<TeamMessage[]> {
  const cleanMember = memberId?.trim();
  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      let query = db
        .from("confirmation_messages")
        .select("id, member_id, sender, body, created_at")
        .order("created_at", { ascending: true });
      if (cleanMember) {
        query = query.eq("member_id", cleanMember).limit(200);
      } else {
        query = query.limit(300);
      }
      const { data: rows, error } = await query;
      if (error) throw error;
      return (rows ?? []).map((r: any) => ({
        id: String(r.id),
        memberId: String(r.member_id),
        from: r.sender === "admin" ? "admin" : "member",
        body: String(r.body),
        createdAt: String(r.created_at),
      }));
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  return memState.messages.filter((m) => !cleanMember || m.memberId === cleanMember);
}

export async function confirmationKpi() {
  const members = await listConfirmationMembers();

  let reveals: PhoneReveal[] = memState.reveals;
  let outcomes: ConfirmationOutcome[] = memState.outcomes;

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const [rRes, oRes] = await Promise.all([
        db.from("confirmation_phone_reveals").select("order_id, member_id, revealed_at"),
        db.from("confirmation_outcomes").select("order_id, member_id, outcome, recorded_at"),
      ]);
      if (rRes.error) throw rRes.error;
      if (oRes.error) throw oRes.error;
      reveals = (rRes.data ?? []).map((r: any) => ({
        orderId: String(r.order_id),
        memberId: String(r.member_id),
        revealedAt: String(r.revealed_at),
      }));
      outcomes = (oRes.data ?? []).map((o: any) => ({
        orderId: String(o.order_id),
        memberId: String(o.member_id),
        outcome: o.outcome as ConfirmationOutcomeValue,
        at: String(o.recorded_at),
      }));
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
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
    const { data } = await applyOrEquals(
      db.from("orders").select("customer_phone, phone"),
      buildOrderLookupPairs(orderId),
    ).maybeSingle();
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
  staffDiscountMaxPercent?: number;
  staffDiscountBaseDzd?: number;
  metadata?: Record<string, unknown>;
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

export interface StaffDiscountPolicy {
  maxPercent: number;
  baseDzd: number;
  allowedPercents: number[];
  options: Array<{ percent: number; dzd: number }>;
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

function readOrderDiscountCapFromMeta(
  orderId: string,
  extraId: string,
  meta: Record<string, unknown>,
  raw?: Record<string, unknown>,
): number | undefined {
  if (memState.orderDiscountCaps[orderId] !== undefined) {
    return normalizeMaxDiscountPercent(memState.orderDiscountCaps[orderId]);
  }
  if (memState.orderDiscountCaps[extraId] !== undefined) {
    return normalizeMaxDiscountPercent(memState.orderDiscountCaps[extraId]);
  }
  const rawCap = meta.staffDiscountMaxPercent ?? meta.staff_discount_max_percent ?? raw?.staff_discount_max_percent;
  if (rawCap !== undefined && rawCap !== null && rawCap !== "" && Number.isFinite(Number(rawCap))) {
    return normalizeMaxDiscountPercent(rawCap);
  }
  return undefined;
}

function readOrderDiscountBaseFromMeta(meta: Record<string, unknown>, raw?: Record<string, unknown>): number {
  const n = Number(meta.staffDiscountBaseDzd ?? meta.staff_discount_base_dzd ?? raw?.staff_discount_base_dzd);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : STAFF_DISCOUNT_BASE_DZD;
}

async function loadAllRawOrders(): Promise<OperationalRawOrder[]> {
  const rawOrders: OperationalRawOrder[] = [];

  try {
    const db = getDatabaseClient() as any;
    const { data } = await db.from("orders").select("*").order("created_at", { ascending: false }).limit(120);
    if (Array.isArray(data)) {
      for (const r of data) {
        const meta = r.metadata && typeof r.metadata === "object" && !Array.isArray(r.metadata) ? r.metadata : {};
        const oid = String(r.order_id || r.order_number || r.id || "");
        if (!oid) continue;
        const id = String(r.id || oid);
        const wLabel = String(r.wilaya_name || r.wilaya || "—");
        const wCode = Number(r.wilaya_code) || extractWilayaCode69(wLabel) || 16;
        const tracking = r.redex_tracking_id || r.tracking_code || r.redex_tracking_code || null;
        rawOrders.push({
          id,
          orderNumber: oid,
          customerName: String(r.customer_name || r.full_name || "زبون"),
          customerPhone: String(r.customer_phone || r.phone || ""),
          wilaya: wLabel,
          wilayaCode: wCode,
          commune: String(r.commune_name || r.commune || "—"),
          deliveryType: String(r.delivery_type || r.delivery_method || "DOMICILE"),
          deliveryAddress: String(r.delivery_address || r.address || r.notes || ""),
          productName: String(r.product_title || r.product_name || meta.productName || "منتج"),
          quantity: Number(r.quantity ?? meta.quantity ?? 1) || 1,
          productPrice: Number(r.subtotal ?? r.price_num ?? r.total ?? 0) || 0,
          shippingFee: Number(r.delivery_fee ?? r.shipping_fee ?? 0) || 0,
          totalPayable: Number(r.total ?? r.total_payable ?? 0) || 0,
          status: String(r.status || "PENDING").toUpperCase(),
          createdAt: String(r.created_at || ""),
          isSpam: isOrderInSpamQueue(r),
          archived: Boolean(meta.conversionArchived),
          trackingCode: tracking ? String(tracking) : null,
          courierId: r.courier_id ? String(r.courier_id) : r.courier ? String(r.courier).toLowerCase() : null,
          courierName: r.courier_name ? String(r.courier_name) : r.courier ? String(r.courier) : null,
          carrierStatus: (r.courier_status ?? r.carrier_status) ? String(r.courier_status ?? r.carrier_status) : null,
          carrierStatusAr:
            (r.courier_status_ar ?? r.carrier_status_ar) ? String(r.courier_status_ar ?? r.carrier_status_ar) : null,
          remarks: Array.isArray(r.remarks) ? r.remarks : [],
          staffDiscountMaxPercent: readOrderDiscountCapFromMeta(oid, id, meta, r),
          staffDiscountBaseDzd: readOrderDiscountBaseFromMeta(meta, r),
          metadata: meta as Record<string, unknown>,
        });
      }
    }
  } catch {
    // Fallback below
  }

  for (const fb of getStoredFallbackOrders()) {
    const fbAny = fb as any;
    if (rawOrders.some((x) => x.id === fb.id || x.orderNumber === fb.orderNumber)) continue;
    const meta =
      fbAny.metadata && typeof fbAny.metadata === "object" && !Array.isArray(fbAny.metadata)
        ? (fbAny.metadata as Record<string, unknown>)
        : {};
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
      quantity: Number(fbAny.quantity || meta.quantity || 1),
      productPrice: Number(fb.productPrice || 0),
      shippingFee: Number(fb.shippingFee || 0),
      totalPayable: fb.totalPayable,
      status: String(fb.status || "PENDING").toUpperCase(),
      createdAt: fb.createdAt,
      isSpam: Boolean(fbAny.isSpam || fbAny.is_spam),
      archived: Boolean(fbAny.conversionArchived || meta.conversionArchived),
      trackingCode: tracking ? String(tracking) : null,
      courierId: fb.courierId ?? fbAny.courierId ?? (tracking ? "redex" : null),
      courierName: fb.courierName ?? fbAny.courierName ?? (tracking ? "Redex / EcoTrack" : null),
      carrierStatus: fb.carrierStatus ?? fbAny.carrier_status ?? null,
      carrierStatusAr: fb.carrierStatusAr ?? fbAny.carrier_status_ar ?? null,
      remarks: Array.isArray(fb.remarks) ? fb.remarks : [],
      staffDiscountMaxPercent: readOrderDiscountCapFromMeta(fb.orderNumber, fb.id, meta, fbAny),
      staffDiscountBaseDzd: readOrderDiscountBaseFromMeta(meta, fbAny),
      metadata: meta,
    });
  }

  if (rawOrders.length === 0 && process.env.NODE_ENV === "development") {
    for (const mock of DEFAULT_MOCK_ORDERS) {
      const mAny = mock as Record<string, any>;
      const oid = String(mAny.orderId || mAny.id || "");
      if (!oid) continue;
      const meta =
        mAny.metadata && typeof mAny.metadata === "object" && !Array.isArray(mAny.metadata)
          ? (mAny.metadata as Record<string, unknown>)
          : {};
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
        staffDiscountMaxPercent: readOrderDiscountCapFromMeta(oid, oid, meta, mAny),
        staffDiscountBaseDzd: readOrderDiscountBaseFromMeta(meta, mAny),
        metadata: meta,
      });
    }
  }

  return rawOrders;
}

async function loadOperationalRawOrders(): Promise<OperationalRawOrder[]> {
  const all = await loadAllRawOrders();
  return all.filter((o) => !o.isSpam && !o.archived);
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

async function loadStaffMemberOrderAnnotations(memberId: string): Promise<{
  revealedSet: Set<string>;
  outcomeByOrder: Map<string, ConfirmationOutcomeValue>;
}> {
  const revealedSet = new Set<string>();
  const outcomeByOrder = new Map<string, ConfirmationOutcomeValue>();

  let loadedFromDb = false;
  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const [rRes, oRes] = await Promise.all([
        db.from("confirmation_phone_reveals").select("order_id").eq("member_id", memberId),
        db.from("confirmation_outcomes").select("order_id, outcome").eq("member_id", memberId),
      ]);
      if (rRes.error) throw rRes.error;
      if (oRes.error) throw oRes.error;
      for (const r of rRes.data ?? []) revealedSet.add(String(r.order_id));
      for (const o of oRes.data ?? []) outcomeByOrder.set(String(o.order_id), o.outcome as ConfirmationOutcomeValue);
      loadedFromDb = true;
    } catch (err) {
      if (!isDevDbConnectionFailure(err)) throw err;
      devDbUnavailable = true;
    }
  }

  if (!loadedFromDb) {
    for (const r of memState.reveals) {
      if (r.memberId === memberId) revealedSet.add(r.orderId);
    }
    for (const o of memState.outcomes) {
      if (o.memberId === memberId) outcomeByOrder.set(o.orderId, o.outcome);
    }
  }

  return { revealedSet, outcomeByOrder };
}

function resolveEffectiveMemberMaxDiscount(memberId: string): number {
  const cleanId = String(memberId || "").trim();
  const settings = cleanId ? memState.memberSettings[cleanId] : undefined;
  if (settings?.maxDiscountPercent !== undefined) {
    return normalizeMaxDiscountPercent(settings.maxDiscountPercent);
  }
  const member = cleanId ? memState.members.find((m) => m.id === cleanId) : undefined;
  if (member?.maxDiscountPercent !== undefined) {
    return normalizeMaxDiscountPercent(member.maxDiscountPercent);
  }
  return 10;
}

export async function listStaffOrderQueue(
  memberId: string,
  scope: StaffQueueScope = "active",
): Promise<StaffOrderQueueItem[]> {
  const [{ revealedSet, outcomeByOrder }, rawOrders] = await Promise.all([
    loadStaffMemberOrderAnnotations(memberId),
    loadAllRawOrders(),
  ]);
  const memberMaxDiscount = resolveEffectiveMemberMaxDiscount(memberId);

  const items: StaffOrderQueueItem[] = rawOrders.map((o) => {
    const revealed = revealedSet.has(o.id) || revealedSet.has(o.orderNumber);
    const outcome = outcomeByOrder.get(o.id) || outcomeByOrder.get(o.orderNumber) || null;
    const orderCap =
      o.staffDiscountMaxPercent !== undefined ? normalizeMaxDiscountPercent(o.staffDiscountMaxPercent) : 10;
    const effectiveCap = Math.min(memberMaxDiscount, orderCap);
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
      isSpam: o.isSpam,
      archived: o.archived,
      staffDiscountMaxPercent: effectiveCap,
      staffDiscountBaseDzd: o.staffDiscountBaseDzd ?? STAFF_DISCOUNT_BASE_DZD,
      metadata: stripAdSourceFields(o.metadata ?? {}),
    };
  });

  return filterStaffQueueScope(items, scope);
}

export async function listStaffManagementOrders(
  memberId: string,
  scope: StaffManagementScope = "active",
): Promise<StaffManagementRawOrder[]> {
  const [{ revealedSet, outcomeByOrder }, rawOrders] = await Promise.all([
    loadStaffMemberOrderAnnotations(memberId),
    loadAllRawOrders(),
  ]);
  const memberMaxDiscount = resolveEffectiveMemberMaxDiscount(memberId);

  const mapped = rawOrders.map((o) => {
    const revealed = revealedSet.has(o.id) || revealedSet.has(o.orderNumber);
    const outcome = outcomeByOrder.get(o.id) || outcomeByOrder.get(o.orderNumber) || null;
    const orderCap =
      o.staffDiscountMaxPercent !== undefined ? normalizeMaxDiscountPercent(o.staffDiscountMaxPercent) : 10;
    const effectiveCap = Math.min(memberMaxDiscount, orderCap);
    return toStaffManagementRawOrder({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      phone: revealed ? o.customerPhone : maskPhoneNumber(o.customerPhone),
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
      trackingCode: o.trackingCode,
      courierId: o.courierId,
      courierName: o.courierName,
      carrierStatus: o.carrierStatus,
      carrierStatusAr: o.carrierStatusAr,
      remarks: sanitizeRemarksForStaff(o.remarks, revealed),
      isSpam: o.isSpam,
      archived: o.archived,
      phoneRevealed: revealed,
      myOutcome: outcome,
      metadata: stripAdSourceFields({
        ...(o.metadata ?? {}),
        staffDiscountMaxPercent: effectiveCap,
        staffDiscountBaseDzd: o.staffDiscountBaseDzd ?? STAFF_DISCOUNT_BASE_DZD,
      }),
    });
  });

  return filterManagementScope(mapped, scope);
}

async function persistOrderPatch(
  order: Pick<OperationalRawOrder, "id" | "orderNumber">,
  buildDbPatch: (existingRow: Record<string, unknown>) => {
    fullPatch: Record<string, unknown>;
    corePatch: Record<string, unknown>;
  },
  applyFallback: (fb: ReturnType<typeof getStoredFallbackOrders>[number]) => void,
  errorMessage: string,
): Promise<void> {
  if (isDatabaseConfigured()) {
    try {
      const db = getDatabaseClient() as any;
      const clean = (order.orderNumber || order.id).trim();
      const { data: row, error: readErr } = await applyOrEquals(
        db.from("orders").select("id, status, remarks, metadata, subtotal, delivery_fee, total"),
        buildOrderLookupPairs(clean, order.id),
      ).maybeSingle();
      if (readErr) {
        throwUnlessDevDbConnectionError(readErr, errorMessage);
      } else if (row) {
        const { fullPatch, corePatch } = buildDbPatch(row as Record<string, unknown>);
        let { error: updErr } = await db.from("orders").update(fullPatch).eq("id", row.id);
        if (
          updErr &&
          (updErr.code === "PGRST204" ||
            updErr.code === "42703" ||
            updErr.message?.includes("Unknown column") ||
            updErr.message?.includes("does not exist"))
        ) {
          const retryRes = await db.from("orders").update(corePatch).eq("id", row.id);
          updErr = retryRes.error;
        }
        if (updErr) {
          throwUnlessDevDbConnectionError(updErr, errorMessage);
        }
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevDbConnectionError(err, errorMessage);
    }
  }

  const all = getStoredFallbackOrders();
  if (all.length === 0 && process.env.NODE_ENV === "development") {
    seedDevFallbackOrdersFromMocks(all);
  }
  let changed = false;
  for (const fb of all) {
    if (fb.id === order.id || fb.orderNumber === order.orderNumber) {
      applyFallback(fb);
      changed = true;
    }
  }
  if (changed && process.env.NODE_ENV !== "production") {
    saveAllFallbackOrders(all);
  }
}

export async function getOrderDiscountCap(orderId: string): Promise<number> {
  const cleanOrder = String(orderId || "").trim();
  if (!cleanOrder) return 10;
  if (memState.orderDiscountCaps[cleanOrder] !== undefined) {
    return normalizeMaxDiscountPercent(memState.orderDiscountCaps[cleanOrder]);
  }
  const all = await loadAllRawOrders();
  const match = all.find((o) => o.id === cleanOrder || o.orderNumber === cleanOrder);
  if (match?.staffDiscountMaxPercent !== undefined) {
    return normalizeMaxDiscountPercent(match.staffDiscountMaxPercent);
  }
  return 10;
}

export async function setOrderDiscountCap(
  orderId: string,
  maxPercent: number,
): Promise<{ orderId: string; maxPercent: number }> {
  const cleanOrder = String(orderId || "").trim();
  if (!cleanOrder) {
    throw new TeamValidationError("معرّف الطلبية مطلوب.", 400);
  }
  const cap = normalizeMaxDiscountPercent(maxPercent);
  memState.orderDiscountCaps[cleanOrder] = cap;

  const all = await loadAllRawOrders();
  const match = all.find((o) => o.id === cleanOrder || o.orderNumber === cleanOrder);
  if (match) {
    for (const key of canonicalOrderKeys(match, cleanOrder)) {
      memState.orderDiscountCaps[key] = cap;
    }
    const now = new Date().toISOString();
    await persistOrderPatch(
      match,
      (row) => {
        const prevMeta =
          row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
            ? (row.metadata as Record<string, unknown>)
            : {};
        const nextMeta = { ...prevMeta, staffDiscountMaxPercent: cap };
        return {
          fullPatch: { metadata: nextMeta, updated_at: now },
          corePatch: { metadata: nextMeta },
        };
      },
      (fb) => {
        const fbAny = fb as any;
        const prevMeta =
          fbAny.metadata && typeof fbAny.metadata === "object" && !Array.isArray(fbAny.metadata)
            ? (fbAny.metadata as Record<string, unknown>)
            : {};
        fbAny.metadata = { ...prevMeta, staffDiscountMaxPercent: cap };
        fbAny.staffDiscountMaxPercent = cap;
      },
      "تعذر حفظ سقف الخصم للطلبية.",
    );
  }

  return { orderId: match?.orderNumber || cleanOrder, maxPercent: cap };
}

export async function resolveStaffDiscountPolicy(memberId: string, orderId?: string): Promise<StaffDiscountPolicy> {
  const memberCap = resolveEffectiveMemberMaxDiscount(memberId);
  const orderCap = orderId ? await getOrderDiscountCap(orderId) : 10;
  const maxPercent = Math.min(memberCap, orderCap);

  let baseDzd = STAFF_DISCOUNT_BASE_DZD;
  if (orderId) {
    const cleanOrder = String(orderId).trim();
    const all = await loadAllRawOrders();
    const match = all.find((o) => o.id === cleanOrder || o.orderNumber === cleanOrder);
    if (match?.staffDiscountBaseDzd && match.staffDiscountBaseDzd > 0) {
      baseDzd = match.staffDiscountBaseDzd;
    }
  }

  return {
    maxPercent,
    baseDzd,
    allowedPercents: allowedStaffDiscountPercents(maxPercent),
    options: staffDiscountOptions(maxPercent, baseDzd),
  };
}

export async function applyStaffMemberDiscount(
  memberId: string,
  orderId: string,
  discountInput: unknown,
): Promise<{
  orderId: string;
  discountPercent: number;
  discountDzd: number;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  finalTotalDzd: number;
}> {
  const cleanMember = String(memberId || "").trim();
  const cleanOrder = String(orderId || "").trim();
  if (!cleanMember || !cleanOrder) {
    throw new TeamValidationError("معرّف العضو والطلبية مطلوبان.", 400);
  }

  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (NON_EDITABLE_STAFF_STATUSES.has(activeOrder.status)) {
    throw new TeamValidationError("لا يمكن تعديل خصم طلبية مشحونة أو منتهية.", 409);
  }
  await assertStaffOrderOwnership(cleanMember, activeOrder, cleanOrder);

  const policy = await resolveStaffDiscountPolicy(cleanMember, activeOrder.orderNumber || cleanOrder);
  const rawNum = Number(discountInput);
  const normalizedPercentInput =
    rawNum === discountDzdFromPercent(5, policy.baseDzd) || rawNum === discountDzdFromPercent(10, policy.baseDzd)
      ? percentFromDiscountDzd(rawNum, policy.baseDzd)
      : discountInput;

  let choice: { percent: number; dzd: number };
  try {
    choice = resolveStaffDiscountChoice(normalizedPercentInput, policy.maxPercent, policy.baseDzd);
  } catch (err) {
    throw new TeamValidationError(err instanceof Error ? err.message : "نسبة الخصم غير مسموحة.", 400);
  }

  const totals = recalculateOrderTotalsWithItems({
    subtotalDzd: activeOrder.productPrice,
    shippingFeeDzd: activeOrder.shippingFee,
    discountDzd: choice.dzd,
  });

  const now = new Date().toISOString();
  const note = {
    event: "STAFF_ORDER_DISCOUNT",
    memberId: cleanMember,
    discountPercent: choice.percent,
    discountDzd: totals.discountDzd,
    finalTotalDzd: totals.finalTotalDzd,
    timestamp_utc: now,
  };

  await persistOrderPatch(
    activeOrder,
    (row) => {
      const prevMeta =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {};
      const nextMeta = {
        ...prevMeta,
        discountPercent: choice.percent,
        discountDzd: totals.discountDzd,
      };
      const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
      return {
        fullPatch: { total: totals.finalTotalDzd, metadata: nextMeta, remarks, updated_at: now },
        corePatch: { total: totals.finalTotalDzd, metadata: nextMeta },
      };
    },
    (fb) => {
      const fbAny = fb as any;
      const prevMeta =
        fbAny.metadata && typeof fbAny.metadata === "object" && !Array.isArray(fbAny.metadata)
          ? (fbAny.metadata as Record<string, unknown>)
          : {};
      fbAny.metadata = {
        ...prevMeta,
        discountPercent: choice.percent,
        discountDzd: totals.discountDzd,
      };
      fb.totalPayable = totals.finalTotalDzd;
      fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
    },
    "تعذر حفظ الخصم على الطلبية.",
  );

  recordTeamAudit({
    memberId: cleanMember,
    orderId: activeOrder.orderNumber || cleanOrder,
    action: "discount",
    detail: choice.percent > 0 ? `تطبيق خصم ${choice.percent}% (${totals.discountDzd} د.ج)` : "إلغاء الخصم",
    createdAt: now,
  });

  return {
    orderId: activeOrder.orderNumber || activeOrder.id,
    discountPercent: choice.percent,
    discountDzd: totals.discountDzd,
    productPrice: totals.subtotalDzd,
    shippingFee: totals.shippingFeeDzd,
    totalPayable: totals.finalTotalDzd,
    finalTotalDzd: totals.finalTotalDzd,
  };
}

export async function listConfirmationMemberReports(): Promise<ConfirmationMemberReport[]> {
  const [members, kpis, rawOrders] = await Promise.all([
    listConfirmationMembers(),
    confirmationKpi(),
    loadOperationalRawOrders(),
  ]);

  let outcomes: ConfirmationOutcome[] = memState.outcomes;
  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const { data, error } = await db
        .from("confirmation_outcomes")
        .select("order_id, member_id, outcome, recorded_at");
      if (!error && Array.isArray(data)) {
        outcomes = data.map((o: any) => ({
          orderId: String(o.order_id),
          memberId: String(o.member_id),
          outcome: o.outcome as ConfirmationOutcomeValue,
          at: String(o.recorded_at),
        }));
      }
    } catch {
      // Fall back to in-memory outcomes
    }
  }

  const orderByKey = new Map<string, OperationalRawOrder>();
  for (const order of rawOrders) {
    orderByKey.set(order.id, order);
    orderByKey.set(order.orderNumber, order);
  }

  const results: ConfirmationMemberReport[] = [];
  for (const member of members) {
    const memberKpi = kpis.find((k) => k.memberId === member.id);
    const rateDzd = await getMemberPayoutRate(member.id);
    const maxDiscountPercent = resolveEffectiveMemberMaxDiscount(member.id);

    const handledOrders: OperationalRawOrder[] = [];
    const seenOrderIds = new Set<string>();
    for (const o of outcomes) {
      if (o.memberId !== member.id) continue;
      const matched = orderByKey.get(o.orderId);
      if (matched && !seenOrderIds.has(matched.id)) {
        seenOrderIds.add(matched.id);
        handledOrders.push(matched);
      }
    }
    const payout = confirmationPayout(rateDzd, handledOrders);

    results.push({
      memberId: member.id,
      name: member.name,
      username: member.username,
      active: member.active,
      revealed: memberKpi?.revealed ?? 0,
      confirmed: memberKpi?.confirmed ?? 0,
      rejected: memberKpi?.rejected ?? 0,
      noAnswer: memberKpi?.noAnswer ?? 0,
      confirmationRate: memberKpi?.confirmationRate ?? 0,
      deliveredCount: payout.deliveredCount,
      openCount: payout.openCount,
      payoutDzd: payout.payoutDzd,
      payoutRateDzd: payout.rateDzd,
      maxDiscountPercent,
    });
  }

  return results;
}

export async function listTeamAudit(memberId?: string): Promise<TeamAuditEntry[]> {
  const cleanMember = memberId?.trim();
  const members = await listConfirmationMembers();
  const nameById = new Map(members.map((m) => [m.id, m.name]));

  const entries: TeamAuditEntry[] = memState.audit
    .filter((entry) => !cleanMember || entry.memberId === cleanMember)
    .map((entry) => ({
      ...entry,
      memberName: entry.memberName || nameById.get(entry.memberId),
    }));

  if (isDbReady()) {
    try {
      const db = getDatabaseClient();
      const [rRes, oRes] = await Promise.all([
        db.from("confirmation_phone_reveals").select("order_id, member_id, revealed_at"),
        db.from("confirmation_outcomes").select("order_id, member_id, outcome, recorded_at"),
      ]);
      const existingKeys = new Set(entries.map((e) => `${e.memberId}:${e.orderId}:${e.action}`));
      for (const r of rRes.data ?? []) {
        const mId = String(r.member_id);
        const oId = String(r.order_id);
        if (cleanMember && mId !== cleanMember) continue;
        if (existingKeys.has(`${mId}:${oId}:reveal`)) continue;
        entries.push({
          id: `rev:${mId}:${oId}`,
          memberId: mId,
          memberName: nameById.get(mId),
          orderId: oId,
          action: "reveal",
          detail: "كشف رقم هاتف الزبون",
          createdAt: String(r.revealed_at || ""),
        });
      }
      for (const o of oRes.data ?? []) {
        const mId = String(o.member_id);
        const oId = String(o.order_id);
        const action = String(o.outcome);
        if (cleanMember && mId !== cleanMember) continue;
        if (existingKeys.has(`${mId}:${oId}:${action}`)) continue;
        entries.push({
          id: `out:${mId}:${oId}:${action}`,
          memberId: mId,
          memberName: nameById.get(mId),
          orderId: oId,
          action,
          detail: `تحديث نتيجة التأكيد: ${action}`,
          createdAt: String(o.recorded_at || ""),
        });
      }
    } catch {
      // Non-fatal DB audit read
    }
  }

  entries.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return entries.slice(0, 100);
}

export async function updateStaffCustomerName(
  orderId: string,
  customerName: unknown,
  operatorLabel: string,
  memberId?: string,
): Promise<{ orderId: string; customerName: string }> {
  const cleanOrder = String(orderId || "").trim();
  const cleanName = String(customerName ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanOrder) {
    throw new TeamValidationError("معرّف الطلبية مطلوب.", 400);
  }
  if (cleanName.length < 2 || cleanName.length > 120) {
    throw new TeamValidationError("اسم الزبون يجب أن يكون بين حرفين و120 حرفاً.", 400);
  }

  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (NON_EDITABLE_STAFF_STATUSES.has(activeOrder.status)) {
    throw new TeamValidationError("لا يمكن تعديل اسم الزبون لطلبية مشحونة أو منتهية.", 409);
  }
  await assertStaffOrderOwnership(memberId, activeOrder, cleanOrder);

  const now = new Date().toISOString();
  const note = {
    event: "STAFF_UPDATE_CUSTOMER_NAME",
    operator: operatorLabel,
    previousName: activeOrder.customerName,
    customerName: cleanName,
    timestamp_utc: now,
  };

  await persistOrderPatch(
    activeOrder,
    (row) => {
      const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
      return {
        fullPatch: { customer_name: cleanName, remarks, updated_at: now },
        corePatch: { customer_name: cleanName },
      };
    },
    (fb) => {
      fb.customerName = cleanName;
      fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
    },
    "تعذر تحديث اسم الزبون في قاعدة البيانات.",
  );

  return { orderId: activeOrder.orderNumber || activeOrder.id, customerName: cleanName };
}

export async function updateStaffOrderItems(
  orderId: string,
  rawItems: unknown,
  memberId?: string,
): Promise<{
  orderId: string;
  productName: string;
  quantity: number;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  finalTotalDzd: number;
  items: ReturnType<typeof normalizeOrderItemsPayload>["items"];
}> {
  const cleanOrder = String(orderId || "").trim();
  if (!cleanOrder) {
    throw new TeamValidationError("معرّف الطلبية مطلوب.", 400);
  }

  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (NON_EDITABLE_STAFF_STATUSES.has(activeOrder.status)) {
    throw new TeamValidationError("لا يمكن تعديل منتجات طلبية مشحونة أو منتهية.", 409);
  }
  await assertStaffOrderOwnership(memberId, activeOrder, cleanOrder);

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new TeamValidationError("بيانات المنتجات غير صالحة.", 400);
  }

  const candidateItems = rawItems.map((entry) => {
    const rec = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const productName = String(rec.productName ?? rec.name ?? "").trim();
    const quantity = Math.floor(Number(rec.quantity ?? 0));
    const productId = typeof rec.productId === "string" && rec.productId.trim() ? rec.productId.trim() : null;
    if (!productName || !Number.isFinite(quantity) || quantity < 1 || quantity > 100) {
      throw new TeamValidationError("اسم المنتج والكمية الصالحة مطلوبان.", 400);
    }
    return {
      productId,
      productName,
      quantity,
      unitPrice: Number(rec.unitPrice ?? 0),
    };
  });

  let authoritativeItems: Awaited<ReturnType<typeof resolveStaffAuthoritativeItems>>;
  try {
    authoritativeItems = await resolveStaffAuthoritativeItems(candidateItems, {
      productName: activeOrder.productName,
      productPrice: activeOrder.productPrice,
    });
  } catch (err) {
    throw new TeamValidationError(err instanceof Error ? err.message : "بيانات المنتجات غير صالحة.", 400);
  }

  let summary: ReturnType<typeof normalizeOrderItemsPayload>;
  try {
    summary = normalizeOrderItemsPayload(authoritativeItems);
  } catch (err) {
    throw new TeamValidationError(err instanceof Error ? err.message : "بيانات المنتجات غير صالحة.", 400);
  }

  const existingMetaDiscount = Number(activeOrder.metadata?.discountDzd ?? 0);
  const existingDiscount =
    Number.isFinite(existingMetaDiscount) && existingMetaDiscount > 0
      ? Math.round(existingMetaDiscount)
      : Math.max(0, activeOrder.productPrice + activeOrder.shippingFee - activeOrder.totalPayable);

  const totals = recalculateOrderTotalsWithItems({
    subtotalDzd: summary.subtotalDzd,
    shippingFeeDzd: activeOrder.shippingFee,
    discountDzd: existingDiscount,
  });

  const now = new Date().toISOString();
  await persistOrderPatch(
    activeOrder,
    (row) => {
      const prevMeta =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {};
      const nextMeta = {
        ...prevMeta,
        productName: summary.productName,
        quantity: summary.totalQuantity,
        orderItems: summary.items,
        discountDzd: totals.discountDzd,
      };
      return {
        fullPatch: {
          subtotal: totals.subtotalDzd,
          total: totals.finalTotalDzd,
          metadata: nextMeta,
          updated_at: now,
        },
        corePatch: {
          subtotal: totals.subtotalDzd,
          total: totals.finalTotalDzd,
          metadata: nextMeta,
        },
      };
    },
    (fb) => {
      const fbAny = fb as any;
      const prevMeta =
        fbAny.metadata && typeof fbAny.metadata === "object" && !Array.isArray(fbAny.metadata)
          ? (fbAny.metadata as Record<string, unknown>)
          : {};
      fb.productName = summary.productName;
      fb.productPrice = totals.subtotalDzd;
      fb.totalPayable = totals.finalTotalDzd;
      fbAny.quantity = summary.totalQuantity;
      fbAny.metadata = {
        ...prevMeta,
        productName: summary.productName,
        quantity: summary.totalQuantity,
        orderItems: summary.items,
        discountDzd: totals.discountDzd,
      };
    },
    "تعذر تحديث منتجات الطلبية في قاعدة البيانات.",
  );

  return {
    orderId: activeOrder.orderNumber || activeOrder.id,
    productName: summary.productName,
    quantity: summary.totalQuantity,
    productPrice: totals.subtotalDzd,
    shippingFee: totals.shippingFeeDzd,
    totalPayable: totals.finalTotalDzd,
    finalTotalDzd: totals.finalTotalDzd,
    items: summary.items,
  };
}

const VALID_STAFF_ORDER_STATUSES = new Set(["PENDING", "CONFIRMED", "CANCELLED"]);

export async function updateStaffOrderStatus(
  orderId: string,
  status: string,
  operatorLabel: string,
  memberId?: string,
): Promise<{ orderId: string; status: string }> {
  const cleanOrder = String(orderId || "").trim();
  const nextStatus = String(status || "")
    .trim()
    .toUpperCase();
  if (!cleanOrder) {
    throw new TeamValidationError("معرّف الطلبية مطلوب.", 400);
  }
  if (!VALID_STAFF_ORDER_STATUSES.has(nextStatus)) {
    throw new TeamValidationError("حالة الطلبية غير مسموحة لفريق التأكيد.", 400);
  }

  const activeOrder = await assertOrderInActiveStaffQueue(cleanOrder);
  if (NON_EDITABLE_STAFF_STATUSES.has(activeOrder.status) || activeOrder.trackingCode) {
    throw new TeamValidationError("لا يمكن تعديل حالة طلبية مشحونة أو منتهية.", 409);
  }
  await assertStaffOrderOwnership(memberId, activeOrder, cleanOrder);

  const now = new Date().toISOString();
  const note = {
    event: "STAFF_UPDATE_STATUS",
    operator: operatorLabel,
    previousStatus: activeOrder.status,
    status: nextStatus,
    timestamp_utc: now,
  };

  await persistOrderPatch(
    activeOrder,
    (row) => {
      const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
      return {
        fullPatch: { status: nextStatus, remarks, updated_at: now },
        corePatch: { status: nextStatus },
      };
    },
    (fb) => {
      fb.status = normalizeFallbackStatus(nextStatus);
      fb.remarks = [...(Array.isArray(fb.remarks) ? fb.remarks : []), note];
    },
    "تعذر تحديث حالة الطلبية في قاعدة البيانات.",
  );

  await emitStaffLifecycleSignal(activeOrder.orderNumber || cleanOrder, activeOrder.status, nextStatus, undefined, {
    occurredAt: now,
    statusSource: "confirmation_staff",
    ...(nextStatus === "CONFIRMED" ? { orderSnapshot: { confirmed_at: now } } : {}),
  });

  return { orderId: activeOrder.orderNumber || activeOrder.id, status: nextStatus };
}

export async function bulkUpdateStaffOrderStatus(
  orderIds: string[],
  status: string,
  operatorLabel: string,
  memberId?: string,
): Promise<{
  updatedCount: number;
  failedCount: number;
  status: string;
  results: Array<{ orderId: string; status: string }>;
}> {
  const cleanIds = Array.from(new Set(orderIds.map((id) => String(id || "").trim()).filter(Boolean)));
  if (cleanIds.length === 0) {
    throw new TeamValidationError("يجب اختيار طلبية واحدة على الأقل.", 400);
  }
  const nextStatus = String(status || "")
    .trim()
    .toUpperCase();
  if (!VALID_STAFF_ORDER_STATUSES.has(nextStatus)) {
    throw new TeamValidationError("حالة الطلبية غير مسموحة لفريق التأكيد.", 400);
  }

  const results: Array<{ orderId: string; status: string }> = [];
  let firstError: Error | null = null;

  for (const id of cleanIds) {
    try {
      const updated = await updateStaffOrderStatus(id, nextStatus, operatorLabel, memberId);
      results.push(updated);
    } catch (err) {
      if (!firstError && err instanceof Error) firstError = err;
    }
  }

  if (results.length === 0 && firstError) {
    throw firstError;
  }

  return {
    updatedCount: results.length,
    failedCount: cleanIds.length - results.length,
    status: nextStatus,
    results,
  };
}

export async function trackStaffOrder(orderIdOrTracking: string): Promise<{
  id: string;
  orderNumber: string;
  status: string;
  trackingCode: string | null;
  courierId: string | null;
  courierName: string | null;
  carrierStatus: string | null;
  carrierStatusAr: string | null;
}> {
  const cleanQuery = String(orderIdOrTracking || "").trim();
  if (!cleanQuery) {
    throw new TeamValidationError("رقم الطلبية أو التتبع مطلوب.", 400);
  }

  const qLower = cleanQuery.toLowerCase();
  const orders = (await loadAllRawOrders()).filter((o) => !o.archived);
  const match = orders.find(
    (o) =>
      o.id.toLowerCase() === qLower ||
      o.orderNumber.toLowerCase() === qLower ||
      (o.trackingCode ? o.trackingCode.toLowerCase() === qLower : false),
  );
  if (!match) {
    throw new TeamValidationError("لم يتم العثور على الطلبية أو رقم التتبع.", 404);
  }

  let carrierStatus = match.carrierStatus;
  let carrierStatusAr = match.carrierStatusAr;

  if (match.trackingCode && !match.trackingCode.startsWith("DEV-")) {
    try {
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(
        match.courierId || "redex",
      );
      const hasCreds = Boolean(credentials.token || credentials.apiToken || credentials.apiKey);
      if (hasCreds) {
        const live = await provider.getTrackingStatus(match.trackingCode, credentials);
        if (live?.status) {
          const mapped = mapCourierStatusRich(live.status);
          carrierStatus = mapped.rawStatus;
          carrierStatusAr = mapped.labelAr;
        }
      }
    } catch {
      // Keep stored status if live courier lookup fails
    }
  }

  return {
    id: match.id,
    orderNumber: match.orderNumber,
    status: match.status,
    trackingCode: match.trackingCode,
    courierId: match.courierId,
    courierName: match.courierName,
    carrierStatus,
    carrierStatusAr,
  };
}

export async function syncStaffAllActiveTracking(
  memberId: string,
): Promise<{ checkedCount: number; updatedCount: number }> {
  const queue = await listStaffOrderQueue(memberId, "all");
  const activeTracked = queue
    .filter(
      (o) =>
        Boolean(o.trackingCode) &&
        !["DELIVERED", "RETURNED", "CANCELLED", "RECONCILED"].includes(String(o.status || "").toUpperCase()),
    )
    .slice(0, 40);

  let checkedCount = 0;
  let updatedCount = 0;

  for (const order of activeTracked) {
    checkedCount += 1;
    try {
      const synced = await syncStaffOrderTracking({ memberId, orderId: order.id });
      if (synced.carrierStatus !== order.carrierStatus || synced.carrierStatusAr !== order.carrierStatusAr) {
        updatedCount += 1;
      }
    } catch {
      // Continue syncing remaining shipments
    }
  }

  return { checkedCount, updatedCount };
}

export async function listStaffCouriersPublic() {
  try {
    const couriers = await listCourierConfigsPublic();
    return couriers
      .filter((c) => !c.isExternalExcelOnly)
      .map((c) => ({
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
      const { data: row, error: readErr } = await applyOrEquals(
        db.from("orders").select("id, remarks"),
        buildOrderLookupPairs(clean, activeOrder.id),
      ).maybeSingle();
      if (readErr) {
        throwUnlessDevDbConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
      } else if (row) {
        const remarks = Array.isArray(row.remarks) ? [...row.remarks, note] : [note];
        const { error: updErr } = await db.from("orders").update({ remarks }).eq("id", row.id);
        if (updErr) {
          throwUnlessDevDbConnectionError(updErr, "تعذر حفظ الملاحظة في قاعدة البيانات.");
        } else {
          return;
        }
      }
    } catch (err) {
      if (err instanceof TeamValidationError) throw err;
      throwUnlessDevDbConnectionError(err, "تعذر حفظ الملاحظة في قاعدة البيانات.");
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
    await assertStaffOrderOwnership(params.memberId, item, cleanOrder);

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
      if (config && !config.isActive) {
        throw new TeamValidationError("شركة التوصيل المحددة غير مفعّلة حالياً.", 400);
      }
      if (config?.isExternalExcelOnly) {
        throw new TeamValidationError("شركة التوصيل المحددة لا تدعم الإرسال المباشر عبر API.", 400);
      }
      if (provider.id === "mock" && process.env.NODE_ENV === "production") {
        throw new TeamValidationError("لا يمكن استخدام مزوّد التوصيل التجريبي في بيئة الإنتاج.", 400);
      }
      courierName =
        (config?.nameAr?.trim() ? config.nameAr : null) ??
        (config?.name?.trim() ? config.name : null) ??
        (provider.name?.trim() ? provider.name : null) ??
        targetCourierId;
      const hasCreds = Boolean(
        credentials.token ||
          credentials.apiToken ||
          credentials.apiKey ||
          (provider.id === "mock" && process.env.NODE_ENV !== "production"),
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
      if (isDbReady()) {
        const db = getDatabaseClient();
        const { data: confRows } = await db
          .from("confirmation_outcomes")
          .select("recorded_at")
          .in("order_id", shipKeys)
          .eq("outcome", "confirmed")
          .limit(1);
        if (confRows?.[0]?.recorded_at) qualifyingConfirmedAt = String(confRows[0].recorded_at);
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
        const { data: row, error: readErr } = await applyOrEquals(
          db.from("orders").select("id, status, remarks"),
          buildOrderLookupPairs(clean, item.id),
        ).maybeSingle();
        if (readErr) {
          throwUnlessDevDbConnectionError(readErr, "تعذر قراءة بيانات الطلبية من قاعدة البيانات.");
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
              updErr.message?.includes("Unknown column") ||
              updErr.message?.includes("does not exist"))
          ) {
            const retryRes = await db.from("orders").update(corePatch).eq("id", row.id);
            updErr = retryRes.error;
          }
          if (updErr) {
            console.error("[confirmation-team] pushStaffOrderToCourier orders update error:", updErr);
            throwUnlessDevDbConnectionError(updErr, "تعذر حفظ بيانات الشحن في قاعدة البيانات.");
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
                    delivRes.error.message?.includes("Unknown column") ||
                    delivRes.error.message?.includes("does not exist"))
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
        throwUnlessDevDbConnectionError(err, "تعذر حفظ بيانات الشحن في قاعدة البيانات.");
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
      await emitStaffLifecycleSignal(item.orderNumber || cleanOrder, item.status, "SHIPPED", params.signalOptions, {
        occurredAt: qualifyingConfirmedAt ?? now,
        orderSnapshot: {
          ...(qualifyingConfirmedAt ? { confirmed_at: qualifyingConfirmedAt } : {}),
          shipped_at: now,
        },
      });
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
      const { error: orderSyncErr } = await applyOrEquals(
        db.from("orders").update(orderPatch),
        buildOrderLookupPairs(item.orderNumber, item.id),
      );
      if (orderSyncErr) {
        console.error("[confirmation-team] syncStaffOrderTracking orders update error:", orderSyncErr);
        throwUnlessDevDbConnectionError(orderSyncErr, "تعذر حفظ حالة التتبع في قاعدة البيانات.");
      } else {
        if (bridgePatch.storeStatusChanged && bridgePatch.status) {
          await emitStaffLifecycleSignal(
            item.orderNumber,
            item.status,
            bridgePatch.status.toUpperCase(),
            params.signalOptions,
            { statusSource: "courier_api" },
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
      throwUnlessDevDbConnectionError(err, "تعذر حفظ حالة التتبع في قاعدة البيانات.");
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
      { statusSource: "courier_api" },
    );
  }

  return { trackingCode: item.trackingCode, carrierStatus: rawStatus, carrierStatusAr: statusAr };
}
