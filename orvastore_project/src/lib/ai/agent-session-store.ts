export interface MatchedOrderItem {
  id: string;
  customer: string;
  phone: string;
  wilaya: string;
  commune: string;
  deliveryType: string;
  productName: string;
  totalDzd: number;
  status: string;
  redexTrackingId: string;
}

export interface OrvaAgentChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  matchedOrders?: MatchedOrderItem[];
}

export interface OrvaAgentSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  draftInput: string;
  messages: OrvaAgentChatMessage[];
}

export interface OrvaAgentPersistedState {
  version: 1;
  activeSessionId: string;
  sessions: OrvaAgentSession[];
}

export const ORVA_AGENT_STORAGE_KEY = "orva_agent_sessions_v1";
const MAX_SESSIONS = 20;
const MAX_MESSAGES_PER_SESSION = 60;

export function formatAgentTimestamp(now = new Date()): string {
  try {
    return now.toLocaleTimeString("ar-DZ", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return now.toISOString().slice(11, 16);
  }
}

export function createWelcomeMessage(now = new Date()): OrvaAgentChatMessage {
  return {
    id: "welcome-msg",
    role: "assistant",
    content:
      "مرحباً بك في Orva Agent AI! جلستك محفوظة تلقائياً حتى بعد إغلاق النافذة أو التنقل بين الصفحات. اسألني عن ربحية الإعلانات (Cost Per Delivered)، الطلبيات، المخزون، أو ارفع ملف Excel للتحليل.",
    timestamp: formatAgentTimestamp(now),
  };
}

export function createAgentSession(now = new Date(), customId?: string): OrvaAgentSession {
  const iso = now.toISOString();
  const id =
    customId ??
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `sess_${crypto.randomUUID().slice(0, 12)}`
      : `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`);

  return {
    id,
    title: "محادثة جديدة",
    createdAt: iso,
    updatedAt: iso,
    draftInput: "",
    messages: [createWelcomeMessage(now)],
  };
}

export function deriveSessionTitle(firstUserMessage: string): string {
  const clean = firstUserMessage.replace(/\s+/g, " ").trim();
  if (!clean) return "محادثة جديدة";
  return clean.length > 38 ? `${clean.slice(0, 38)}…` : clean;
}

export function createDefaultAgentState(now = new Date()): OrvaAgentPersistedState {
  const initial = createAgentSession(now);
  return {
    version: 1,
    activeSessionId: initial.id,
    sessions: [initial],
  };
}

export function sanitizePersistedAgentState(raw: unknown, now = new Date()): OrvaAgentPersistedState {
  if (!raw || typeof raw !== "object") {
    return createDefaultAgentState(now);
  }
  const candidate = raw as Partial<OrvaAgentPersistedState>;
  if (!Array.isArray(candidate.sessions) || candidate.sessions.length === 0) {
    return createDefaultAgentState(now);
  }

  const validSessions: OrvaAgentSession[] = [];
  for (const s of candidate.sessions.slice(0, MAX_SESSIONS)) {
    if (!s || typeof s !== "object" || typeof s.id !== "string" || !s.id.trim()) continue;
    const msgs = Array.isArray(s.messages)
      ? s.messages
          .filter(
            (m): m is OrvaAgentChatMessage =>
              Boolean(m) &&
              typeof m === "object" &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string" &&
              m.content.trim().length > 0,
          )
          .slice(-MAX_MESSAGES_PER_SESSION)
      : [];

    validSessions.push({
      id: s.id.trim(),
      title: typeof s.title === "string" && s.title.trim() ? s.title.trim().slice(0, 80) : "محادثة محفوظة",
      createdAt: typeof s.createdAt === "string" ? s.createdAt : now.toISOString(),
      updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : now.toISOString(),
      draftInput: typeof s.draftInput === "string" ? s.draftInput.slice(0, 4000) : "",
      messages: msgs.length > 0 ? msgs : [createWelcomeMessage(now)],
    });
  }

  if (validSessions.length === 0) {
    return createDefaultAgentState(now);
  }

  const requestedActive = typeof candidate.activeSessionId === "string" ? candidate.activeSessionId : "";
  const activeExists = validSessions.some((s) => s.id === requestedActive);

  return {
    version: 1,
    activeSessionId: activeExists ? requestedActive : validSessions[0].id,
    sessions: validSessions,
  };
}

export function loadPersistedAgentState(storage?: Pick<Storage, "getItem"> | null): OrvaAgentPersistedState {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return createDefaultAgentState();
  try {
    const raw = target.getItem(ORVA_AGENT_STORAGE_KEY);
    if (!raw) return createDefaultAgentState();
    return sanitizePersistedAgentState(JSON.parse(raw));
  } catch {
    return createDefaultAgentState();
  }
}

export function savePersistedAgentState(
  state: OrvaAgentPersistedState,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    const trimmed: OrvaAgentPersistedState = {
      version: 1,
      activeSessionId: state.activeSessionId,
      sessions: state.sessions.slice(0, MAX_SESSIONS).map((s) => ({
        ...s,
        messages: s.messages.slice(-MAX_MESSAGES_PER_SESSION),
      })),
    };
    target.setItem(ORVA_AGENT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function countUserTurns(session: OrvaAgentSession | null | undefined): number {
  if (!session) return 0;
  return session.messages.filter((m) => m.role === "user").length;
}
