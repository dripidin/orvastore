"use client";

import * as React from "react";

import { useRouter } from "next/navigation";

import { MessageSquareText } from "lucide-react";

import { type TeamChatMessageItem, TeamChatThread } from "@/components/team/team-chat-thread";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useTeamChatInbox } from "@/hooks/use-team-chat-inbox";
import { requestTeamChatBrowserPermission, setTeamChatViewing, unlockTeamChatAudio } from "@/lib/team/team-chat-notify";

import { useConfirmDeskSession } from "./confirm-desk-session";

export function ConfirmDeskChatDrawer() {
  const router = useRouter();
  const { member, state, handleUnauthorized } = useConfirmDeskSession();
  const [open, setOpen] = React.useState(false);
  const { messages, unreadCount, markRead, refresh } = useTeamChatInbox({
    role: "member",
    enabled: state === "signed-in",
    onUnauthorized: handleUnauthorized,
  });
  const markReadRef = React.useRef(markRead);
  markReadRef.current = markRead;

  React.useEffect(() => {
    setTeamChatViewing({ open });
    if (open) markReadRef.current();
  }, [open]);

  React.useEffect(() => {
    return () => setTeamChatViewing({ open: false });
  }, []);

  const handleSendChat = async (body: string) => {
    const res = await fetch("/api/team/confirmation/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        actor: "staff",
        action: "message",
        body,
      }),
    });
    const json = (await res.json()) as { success?: boolean; error?: string };
    if (res.status === 401) {
      handleUnauthorized();
      toast.add({ title: json.error ?? "تم إنهاء جلسة الحساب.", type: "error" });
      throw new Error("unauthorized");
    }
    if (!res.ok || !json.success) {
      toast.add({ title: json.error ?? "تعذر إرسال الرسالة.", type: "error" });
      throw new Error(json.error ?? "failed");
    }
    await refresh();
  };

  if (state !== "signed-in" || !member) return null;

  return (
    <>
      <div className="fixed end-4 bottom-20 z-40 md:bottom-4">
        <Button
          type="button"
          size="icon-lg"
          className="relative size-12 shadow-lg md:size-11"
          aria-label={unreadCount > 0 ? `فتح محادثة الفريق، ${unreadCount} رسائل جديدة` : "فتح محادثة الفريق"}
          onClick={() => {
            unlockTeamChatAudio();
            requestTeamChatBrowserPermission();
            setOpen(true);
          }}
        >
          <MessageSquareText />
          {unreadCount > 0 ? (
            <Badge className="absolute -end-1.5 -top-1.5 min-w-5 border-transparent bg-red-700 px-1 text-white tabular-nums">
              {unreadCount > 99 ? "99+" : unreadCount}
            </Badge>
          ) : null}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="xl"
          className="h-[min(620px,80dvh)] grid-rows-[auto_1fr] overflow-hidden p-0 sm:p-0"
          dir="rtl"
        >
          <DialogHeader className="border-b px-4 py-3">
            <DialogTitle>محادثة الفريق</DialogTitle>
            <DialogDescription>تواصل مباشر مع إدارة المتجر</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-hidden">
            <TeamChatThread
              viewerRole="member"
              selfName={member.name}
              contactName="إدارة المتجر"
              contactSubtitle="تواصل مباشر · اكتب @ للطلبية"
              messages={messages as TeamChatMessageItem[]}
              onSendMessage={handleSendChat}
              onSelectOrderMention={(order) => {
                setOpen(false);
                const target = order.id || order.orderNumber;
                router.push(target ? `/confirm-desk/orders/${encodeURIComponent(target)}` : "/confirm-desk/orders");
              }}
              quickReplies={[
                "يرجى مراجعة الطلب وتحويله",
                "الزبون أكد الاستلام في الموعد",
                "لم يرد الزبون بعد عدة محاولات",
              ]}
              emptyText="لا توجد رسائل بعد. تواصل مع إدارة المتجر مباشرة أو اكتب @ لاستدعاء طلبية."
              className="h-full border-0 shadow-none"
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
