"use client";

import * as React from "react";

import { toast } from "@/components/ui/toast";
import { orvaFetch } from "@/lib/orva-api";
import {
  emitTeamChatUnread,
  findNewInbound,
  getTeamChatUnreadSnapshot,
  getTeamChatViewing,
  isAdminInboxSeeded,
  isStaffInboxSeeded,
  latestCreatedAt,
  markAdminInboxSeeded,
  markAdminMemberRead,
  markStaffInboxSeeded,
  markStaffThreadRead,
  playTeamChatNotificationSound,
  previewTeamChatBody,
  publishAdminUnread,
  publishStaffUnread,
  readAdminChatReadAt,
  readStaffChatReadAt,
  showTeamChatBrowserNotification,
  subscribeTeamChatViewing,
  TEAM_CHAT_UNREAD_EVENT,
  type TeamChatNotifyMessage,
  type TeamChatUnreadDetail,
  type TeamChatViewer,
  unlockTeamChatAudio,
  writeAdminChatReadAt,
  writeStaffChatReadAt,
} from "@/lib/team/team-chat-notify";

type InboxMember = { id: string; name: string; username?: string };

function memberName(members: InboxMember[], memberId?: string): string {
  const match = members.find((item) => item.id === memberId);
  return match?.name || "موظف التأكيد";
}

export function useTeamChatUnread(): TeamChatUnreadDetail {
  const [state, setState] = React.useState<TeamChatUnreadDetail>({ count: 0, byMember: {} });

  React.useEffect(() => {
    setState(getTeamChatUnreadSnapshot());
    const onUnread = (event: Event) => {
      const detail = (event as CustomEvent<TeamChatUnreadDetail>).detail;
      setState(detail || { count: 0, byMember: {} });
    };
    window.addEventListener(TEAM_CHAT_UNREAD_EVENT, onUnread);
    return () => window.removeEventListener(TEAM_CHAT_UNREAD_EVENT, onUnread);
  }, []);

  return state;
}

export function useTeamChatUnreadCount(): number {
  return useTeamChatUnread().count;
}

export function useTeamChatInbox({
  role,
  enabled,
  onUnauthorized,
}: {
  role: TeamChatViewer;
  enabled: boolean;
  onUnauthorized?: () => void;
}) {
  const [messages, setMessages] = React.useState<TeamChatNotifyMessage[]>([]);
  const [members, setMembers] = React.useState<InboxMember[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [unreadByMember, setUnreadByMember] = React.useState<Record<string, number>>({});
  const knownIdsRef = React.useRef<Set<string>>(new Set());
  const seedStateRef = React.useRef<{ done: boolean }>({ done: false });
  const membersRef = React.useRef<InboxMember[]>([]);
  const onUnauthorizedRef = React.useRef(onUnauthorized);
  membersRef.current = members;
  onUnauthorizedRef.current = onUnauthorized;

  const applyUnread = React.useCallback((detail: TeamChatUnreadDetail) => {
    setUnreadCount(detail.count);
    setUnreadByMember(detail.byMember);
  }, []);

  const markRead = React.useCallback(
    (memberId?: string) => {
      const detail =
        role === "admin" && memberId ? markAdminMemberRead(messages, memberId) : markStaffThreadRead(messages);
      applyUnread(detail);
    },
    [applyUnread, messages, role],
  );

  const load = React.useCallback(async () => {
    if (!enabled) return;
    try {
      const res =
        role === "admin"
          ? await orvaFetch("/api/team/confirmation/?actor=admin&view=chat_inbox")
          : await fetch("/api/team/confirmation/?actor=staff", { cache: "no-store", credentials: "same-origin" });
      if (res.status === 401) {
        onUnauthorizedRef.current?.();
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        messages?: TeamChatNotifyMessage[];
        members?: InboxMember[];
      };
      const nextMessages = Array.isArray(json.messages) ? json.messages : [];
      const nextMembers = Array.isArray(json.members) ? json.members : membersRef.current;
      setMessages(nextMessages);
      if (Array.isArray(json.members)) {
        membersRef.current = json.members;
        setMembers(json.members);
      }

      if (!seedStateRef.current.done) {
        knownIdsRef.current = new Set(nextMessages.map((item) => item.id));
        if (role === "admin") {
          if (!isAdminInboxSeeded()) {
            const stored = readAdminChatReadAt();
            const hasCursors = Object.keys(stored).some((key) => key !== "__seeded");
            if (!hasCursors) {
              const stamp = latestCreatedAt(nextMessages);
              const seed: Record<string, string> = { ...stored };
              for (const message of nextMessages) {
                if (message.memberId) seed[message.memberId] = stamp;
              }
              writeAdminChatReadAt(seed);
            }
            markAdminInboxSeeded();
          }
        } else if (!isStaffInboxSeeded()) {
          if (!readStaffChatReadAt()) writeStaffChatReadAt(latestCreatedAt(nextMessages));
          markStaffInboxSeeded();
        }
        seedStateRef.current.done = true;
        applyUnread(role === "admin" ? publishAdminUnread(nextMessages) : publishStaffUnread(nextMessages));
        return;
      }

      const fresh = findNewInbound(nextMessages, role, knownIdsRef.current);
      const viewing = getTeamChatViewing();
      const toAnnounce = fresh.filter((message) => {
        if (!viewing.open) return true;
        if (role === "member") return false;
        return message.memberId !== viewing.memberId;
      });

      if (viewing.open) {
        if (role === "member") markStaffThreadRead(nextMessages);
        else if (viewing.memberId) markAdminMemberRead(nextMessages, viewing.memberId);
      }

      if (toAnnounce.length > 0) {
        playTeamChatNotificationSound();
        const newest = toAnnounce[toAnnounce.length - 1];
        const title =
          role === "admin" ? `رسالة جديدة من ${memberName(nextMembers, newest.memberId)}` : "رسالة جديدة من الإدارة";
        const description = previewTeamChatBody(newest.body);
        toast.add({ title, description, type: "info" });
        showTeamChatBrowserNotification(title, description, `orva-team-chat-${newest.memberId || "staff"}`);
      }

      applyUnread(role === "admin" ? publishAdminUnread(nextMessages) : publishStaffUnread(nextMessages));
    } catch {
      // Ignore transient inbox errors.
    }
  }, [applyUnread, enabled, role]);

  React.useEffect(() => {
    if (!enabled) {
      emitTeamChatUnread({ count: 0, byMember: {} });
      return;
    }
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    let timer = window.setInterval(tick, document.hidden ? 12_000 : 5_000);
    const onVisible = () => {
      window.clearInterval(timer);
      timer = window.setInterval(tick, document.hidden ? 12_000 : 5_000);
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    const unsubscribe = subscribeTeamChatViewing(tick);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe();
    };
  }, [enabled, load]);

  React.useEffect(() => {
    const unlock = () => unlockTeamChatAudio();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  return { messages, members, unreadCount, unreadByMember, markRead, refresh: load };
}
