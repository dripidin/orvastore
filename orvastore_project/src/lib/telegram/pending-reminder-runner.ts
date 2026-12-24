import { getDatabaseClient, isDatabaseConfigured, queryRows } from "@/lib/db";
import { loadOperationalOrders } from "@/lib/reports/load-order-money";
import { getAdminSettingsInternal } from "@/lib/settings/server";

import {
  buildPendingReminderMessage,
  type ConfirmationOutcome,
  evaluateReminderGate,
  type PendingReminderCandidate,
  parseEpochIso,
  resolvePublicSiteOrigin,
  selectReminderOrders,
} from "./pending-reminder";
import crypto from "node:crypto";

const STATE_KEY = "telegram_pending_reminders";
const LOCK_MS = 90_000;

type ReminderState = {
  epoch: string | null;
  sends: string[];
  lockUntil: string | null;
  lockId: string | null;
};

export type ReminderRunResult = {
  sent: boolean;
  reason: string;
};

type SettingsTable = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: unknown,
      ) => {
        maybeSingle: () => Promise<{ data: { integrations?: unknown } | null }>;
      };
    };
    update: (patch: Record<string, unknown>) => {
      eq: (column: string, value: unknown) => Promise<unknown>;
    };
  };
};

const emptyState = (): ReminderState => ({ epoch: null, sends: [], lockUntil: null, lockId: null });

let memoryState: ReminderState = emptyState();
let missingCredsLogged = false;
let tail: Promise<void> = Promise.resolve();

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

function parseState(value: unknown): ReminderState {
  const raw = asRecord(value);
  const sends = Array.isArray(raw.sends)
    ? raw.sends
        .map((item) => String(item))
        .filter(Boolean)
        .slice(-10)
    : [];
  return {
    epoch: typeof raw.epoch === "string" && raw.epoch.trim() ? raw.epoch : null,
    sends,
    lockUntil: typeof raw.lockUntil === "string" ? raw.lockUntil : null,
    lockId: typeof raw.lockId === "string" ? raw.lockId : null,
  };
}

async function readState(): Promise<ReminderState> {
  if (!isDatabaseConfigured()) return memoryState;
  try {
    const db = getDatabaseClient() as unknown as SettingsTable;
    const { data } = await db.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
    const integrations = asRecord(data?.integrations);
    const parsed = parseState(integrations[STATE_KEY]);
    memoryState = parsed;
    return parsed;
  } catch {
    return memoryState;
  }
}

async function writeState(next: ReminderState): Promise<void> {
  memoryState = next;
  if (!isDatabaseConfigured()) return;
  try {
    const db = getDatabaseClient() as unknown as SettingsTable;
    const { data } = await db.from("site_settings").select("integrations").eq("id", 1).maybeSingle();
    const integrations = asRecord(data?.integrations);
    await db
      .from("site_settings")
      .update({
        integrations: { ...integrations, [STATE_KEY]: next },
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
  } catch {
    console.warn("[telegram-pending] could not persist reminder schedule in site_settings");
  }
}

function noteMissingCreds(): void {
  if (missingCredsLogged) return;
  missingCredsLogged = true;
  console.warn("[telegram-pending] TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is empty; reminder send skipped.");
}

async function readTelegramCreds(): Promise<{ token: string; chatId: string } | null> {
  let token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  let chatId = (process.env.TELEGRAM_CHAT_ID || "").trim();
  let enabled = true;
  if (!token || !chatId) {
    try {
      const settings = await getAdminSettingsInternal();
      if (!token) token = settings.telegram.botToken.trim();
      if (!chatId) chatId = settings.telegram.chatId.trim();
      enabled = settings.telegram.enabled;
    } catch {
      // Env remains the only source when settings cannot be read.
    }
  }
  if (!enabled || !token || !chatId) return null;
  if (/^\d{10,14}$/.test(chatId)) chatId = `-100${chatId}`;
  return { token, chatId };
}

function normalizeOutcome(value: string): ConfirmationOutcome | null {
  if (value === "confirmed" || value === "rejected" || value === "no_answer") return value;
  return null;
}

async function loadOutcomes(): Promise<Map<string, ConfirmationOutcome>> {
  const map = new Map<string, ConfirmationOutcome>();
  if (!isDatabaseConfigured()) return map;
  try {
    const rows = await queryRows<{ order_id: string; outcome: string }>(
      "SELECT order_id, outcome FROM confirmation_outcomes",
    );
    for (const row of rows) {
      const outcome = normalizeOutcome(String(row.outcome || ""));
      const orderId = String(row.order_id || "").trim();
      if (outcome && orderId) map.set(orderId, outcome);
    }
  } catch {
    // Table is created with the confirmation desk. Missing table means no outcomes yet.
  }
  return map;
}

async function loadCandidates(): Promise<PendingReminderCandidate[]> {
  const [orders, outcomes] = await Promise.all([loadOperationalOrders(), loadOutcomes()]);
  return orders.map((order) => ({
    orderId: order.orderId,
    wilaya: order.wilayaLabel || "",
    tracking: order.trackingCode,
    status: order.status,
    carrierStatus: order.carrierStatus,
    inRedex: order.inRedex,
    isSpam: order.isSpam,
    conversionArchived: order.conversionArchived,
    pendingSince: order.createdAt,
    confirmationOutcome: outcomes.get(order.orderId) ?? null,
  }));
}

async function sendTelegram(token: string, chatId: string, text: string): Promise<boolean> {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    console.warn(`[telegram-pending] send failed with HTTP ${response.status}`);
    return false;
  }
  const data = (await response.json().catch(() => null)) as { ok?: boolean } | null;
  return Boolean(data?.ok);
}

/**
 * Guarded sender. Epoch is TELEGRAM_PENDING_EPOCH_ISO when that override parses,
 * otherwise the server time of the first successful run after this code is
 * deployed, stored once on site_settings.integrations.telegram_pending_reminders.
 * Page views and cron share that row, so two loads cannot double-send.
 */
async function executeReminder(): Promise<ReminderRunResult> {
  const now = new Date();
  const state = await readState();
  const envEpoch = parseEpochIso(process.env.TELEGRAM_PENDING_EPOCH_ISO);
  let epoch = envEpoch ?? parseEpochIso(state.epoch);
  if (!epoch) {
    epoch = now;
    await writeState({ ...state, epoch: epoch.toISOString() });
  }

  const gate = evaluateReminderGate({ now, epoch, sentAt: state.sends });
  if (!gate.allow) return { sent: false, reason: gate.reason };

  if (state.lockUntil && Date.parse(state.lockUntil) > now.getTime()) {
    return { sent: false, reason: "locked" };
  }

  const fresh = await readState();
  if (fresh.lockUntil && Date.parse(fresh.lockUntil) > now.getTime()) {
    return { sent: false, reason: "locked" };
  }
  const activeEpoch = envEpoch ?? parseEpochIso(fresh.epoch) ?? epoch;
  const candidates = await loadCandidates();
  const selection = selectReminderOrders(candidates, activeEpoch);
  if (selection.pending.length === 0 && selection.oldUnclear.length === 0) {
    return { sent: false, reason: "empty" };
  }

  const creds = await readTelegramCreds();
  if (!creds) {
    noteMissingCreds();
    return { sent: false, reason: "missing-credentials" };
  }

  const lockId = crypto.randomUUID();
  const locked: ReminderState = {
    ...fresh,
    epoch: fresh.epoch ?? activeEpoch.toISOString(),
    lockUntil: new Date(now.getTime() + LOCK_MS).toISOString(),
    lockId,
  };
  await writeState(locked);
  const confirmed = await readState();
  if (confirmed.lockId !== lockId) return { sent: false, reason: "locked" };

  const origin = resolvePublicSiteOrigin({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    APP_URL: process.env.APP_URL,
  });
  const text = buildPendingReminderMessage({ ...selection, origin });
  const delivered = await sendTelegram(creds.token, creds.chatId, text).catch(() => false);
  if (!delivered) {
    await writeState({ ...confirmed, lockUntil: null, lockId: null });
    return { sent: false, reason: "send-failed" };
  }

  await writeState({
    ...confirmed,
    epoch: confirmed.epoch ?? activeEpoch.toISOString(),
    sends: [...confirmed.sends, now.toISOString()].slice(-10),
    lockUntil: null,
    lockId: null,
  });
  return { sent: true, reason: "sent" };
}

export function runPendingTelegramReminder(): Promise<ReminderRunResult> {
  const run = tail.then(() => executeReminder());
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
