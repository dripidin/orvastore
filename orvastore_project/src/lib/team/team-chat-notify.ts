export type TeamChatViewer = "admin" | "member";

export interface TeamChatNotifyMessage {
  id: string;
  memberId?: string;
  from: "member" | "admin";
  body: string;
  createdAt: string;
}

export const TEAM_CHAT_UNREAD_EVENT = "orva:team-chat-unread";
export const STAFF_READ_STORAGE_KEY = "orva_team_chat_read_staff_v1";
export const ADMIN_READ_STORAGE_KEY = "orva_team_chat_read_admin_v1";
export const ADMIN_SEEDED_STORAGE_KEY = "orva_team_chat_admin_seeded_v1";
export const STAFF_SEEDED_STORAGE_KEY = "orva_team_chat_staff_seeded_v1";

export type TeamChatUnreadDetail = {
  count: number;
  byMember: Record<string, number>;
};

let unreadSnapshot: TeamChatUnreadDetail = { count: 0, byMember: {} };
let viewingState: { open: boolean; memberId?: string } = { open: false };
const viewingListeners = new Set<() => void>();

export function getTeamChatUnreadSnapshot(): TeamChatUnreadDetail {
  return unreadSnapshot;
}

export function emitTeamChatUnread(detail: TeamChatUnreadDetail): void {
  unreadSnapshot = detail;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TEAM_CHAT_UNREAD_EVENT, { detail }));
}

export function getTeamChatViewing(): { open: boolean; memberId?: string } {
  return viewingState;
}

export function setTeamChatViewing(next: { open: boolean; memberId?: string }): void {
  if (viewingState.open === next.open && viewingState.memberId === next.memberId) return;
  viewingState = next;
  for (const listener of viewingListeners) listener();
}

export function subscribeTeamChatViewing(listener: () => void): () => void {
  viewingListeners.add(listener);
  return () => {
    viewingListeners.delete(listener);
  };
}

export function inboundFrom(viewer: TeamChatViewer): "member" | "admin" {
  return viewer === "admin" ? "member" : "admin";
}

export function previewTeamChatBody(body: string, max = 80): string {
  const clean = String(body || "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

export function latestCreatedAt(messages: TeamChatNotifyMessage[]): string {
  let latest = "";
  for (const message of messages) {
    if (!latest || message.createdAt > latest) latest = message.createdAt;
  }
  return latest || new Date().toISOString();
}

export function countUnreadByMember(
  messages: TeamChatNotifyMessage[],
  readAtByMember: Record<string, string>,
): Record<string, number> {
  const inbound = inboundFrom("admin");
  const counts: Record<string, number> = {};
  for (const message of messages) {
    if (message.from !== inbound) continue;
    const memberId = String(message.memberId ?? "").trim();
    if (!memberId) continue;
    const readAt = readAtByMember[memberId];
    if (readAt && message.createdAt <= readAt) continue;
    counts[memberId] = (counts[memberId] || 0) + 1;
  }
  return counts;
}

export function totalUnread(byMember: Record<string, number>): number {
  return Object.values(byMember).reduce((sum, value) => sum + value, 0);
}

export function countUnreadMessages(
  messages: TeamChatNotifyMessage[],
  viewer: TeamChatViewer,
  readState: { staffReadAt?: string; readAtByMember?: Record<string, string> },
): number {
  if (viewer === "admin") {
    return totalUnread(countUnreadByMember(messages, readState.readAtByMember ?? {}));
  }
  const inbound = inboundFrom(viewer);
  const readAt = readState.staffReadAt;
  return messages.filter((message) => {
    if (message.from !== inbound) return false;
    if (readAt && message.createdAt <= readAt) return false;
    return true;
  }).length;
}

export function publishAdminUnread(messages: TeamChatNotifyMessage[]): TeamChatUnreadDetail {
  const byMember = countUnreadByMember(messages, readAdminChatReadAt());
  const detail = { count: totalUnread(byMember), byMember };
  emitTeamChatUnread(detail);
  return detail;
}

export function publishStaffUnread(messages: TeamChatNotifyMessage[]): TeamChatUnreadDetail {
  const count = countUnreadMessages(messages, "member", { staffReadAt: readStaffChatReadAt() });
  const detail = { count, byMember: {} };
  emitTeamChatUnread(detail);
  return detail;
}

export function markAdminMemberRead(messages: TeamChatNotifyMessage[], memberId: string): TeamChatUnreadDetail {
  const stamp =
    latestCreatedAt(messages.filter((message) => message.memberId === memberId)) || new Date().toISOString();
  writeAdminChatReadAt({ ...readAdminChatReadAt(), [memberId]: stamp });
  return publishAdminUnread(messages);
}

export function markStaffThreadRead(messages: TeamChatNotifyMessage[]): TeamChatUnreadDetail {
  writeStaffChatReadAt(latestCreatedAt(messages) || new Date().toISOString());
  return publishStaffUnread(messages);
}

export function findNewInbound(
  messages: TeamChatNotifyMessage[],
  viewer: TeamChatViewer,
  knownIds: Set<string>,
): TeamChatNotifyMessage[] {
  const inbound = inboundFrom(viewer);
  const fresh: TeamChatNotifyMessage[] = [];
  for (const message of messages) {
    if (knownIds.has(message.id)) continue;
    knownIds.add(message.id);
    if (message.from === inbound) fresh.push(message);
  }
  return fresh;
}

export function readStaffChatReadAt(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(STAFF_READ_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function writeStaffChatReadAt(iso: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STAFF_READ_STORAGE_KEY, iso);
  } catch {
    // Ignore quota errors.
  }
}

export function readAdminChatReadAt(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ADMIN_READ_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value) next[key] = value;
    }
    return next;
  } catch {
    return {};
  }
}

export function writeAdminChatReadAt(map: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ADMIN_READ_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors.
  }
}

function readFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // Ignore quota errors.
  }
}

export function isAdminInboxSeeded(): boolean {
  return readFlag(ADMIN_SEEDED_STORAGE_KEY);
}

export function markAdminInboxSeeded(): void {
  writeFlag(ADMIN_SEEDED_STORAGE_KEY);
}

export function isStaffInboxSeeded(): boolean {
  return readFlag(STAFF_SEEDED_STORAGE_KEY);
}

export function markStaffInboxSeeded(): void {
  writeFlag(STAFF_SEEDED_STORAGE_KEY);
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
  return sharedAudioCtx;
}

export function unlockTeamChatAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") void ctx.resume();
  } catch {
    // Ignore autoplay restrictions.
  }
}

export function playTeamChatNotificationSound(): void {
  if (typeof window === "undefined") return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const trigger = () => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1046.5, now);
      osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.12);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    };
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(trigger)
        .catch(() => undefined);
    } else {
      trigger();
    }
  } catch {
    // Audio blocked.
  }
}

export function requestTeamChatBrowserPermission(): void {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (Notification.permission === "default") {
    void Notification.requestPermission().catch(() => undefined);
  }
}

export function showTeamChatBrowserNotification(title: string, body: string, tag: string): void {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  if (!document.hidden) return;
  try {
    const notification = new Notification(title, {
      body,
      tag,
      silent: false,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Notification constructor can fail in some browsers.
  }
}
