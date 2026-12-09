"use client";

import { useTeamChatInbox } from "@/hooks/use-team-chat-inbox";

export function TeamChatWatcher() {
  useTeamChatInbox({ role: "admin", enabled: true });
  return null;
}
