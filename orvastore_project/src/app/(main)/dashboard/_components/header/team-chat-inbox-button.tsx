"use client";

import Link from "next/link";

import { MessageSquareText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTeamChatUnreadCount } from "@/hooks/use-team-chat-inbox";
import { requestTeamChatBrowserPermission } from "@/lib/team/team-chat-notify";

export function TeamChatInboxButton() {
  const unread = useTeamChatUnreadCount();

  return (
    <Button
      size="icon"
      className="relative h-9 w-9 shrink-0"
      variant="outline"
      render={<Link prefetch={false} href="/dashboard/confirm?chat=1" />}
      title="محادثات فريق التأكيد"
      onClick={() => requestTeamChatBrowserPermission()}
    >
      <MessageSquareText />
      {unread > 0 ? (
        <span className="absolute -end-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 font-bold text-[10px] text-white tabular-nums">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
      <span className="sr-only">محادثات الفريق ({unread} جديدة)</span>
    </Button>
  );
}
