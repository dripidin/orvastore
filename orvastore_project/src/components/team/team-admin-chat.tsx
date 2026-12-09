"use client";

import * as React from "react";

import { Search, UsersRound } from "lucide-react";

import { type TeamChatMessageItem, TeamChatThread } from "@/components/team/team-chat-thread";
import { Avatar, AvatarBadge, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ChatOrderMentionSummary } from "@/lib/team/order-mentions";
import { cn, getInitials } from "@/lib/utils";

export interface TeamChatMemberItem {
  id: string;
  name: string;
  username: string;
  active: boolean;
  confirmationRate?: number;
}

interface TeamAdminBlockChatProps {
  members: TeamChatMemberItem[];
  messages: TeamChatMessageItem[];
  selectedMemberId: string;
  unreadByMember?: Record<string, number>;
  onSelectMember: (memberId: string) => void;
  onSendMessage: (memberId: string, body: string) => Promise<void>;
  onToggleActive: (memberId: string, active: boolean) => Promise<void>;
  onSelectOrderMention?: (order: ChatOrderMentionSummary) => void;
}

const ADMIN_QUICK_REPLIES = [
  "يرجى إعطاء الأولوية للطلبيات المعلقة منذ الصباح.",
  "تأكد من عنوان البلدية ونوع التوصيل (مكتب/منزل) قبل التأكيد.",
  "أعد الاتصال بالطلبيات التي لم ترد بعد ساعتين.",
];

export function TeamAdminBlockChat({
  members,
  messages,
  selectedMemberId,
  unreadByMember = {},
  onSelectMember,
  onSendMessage,
  onToggleActive,
  onSelectOrderMention,
}: TeamAdminBlockChatProps) {
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<"all" | "active" | "paused">("all");
  const [mobileShowThread, setMobileShowThread] = React.useState(false);

  const filteredMembers = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return members
      .filter((member) => {
        if (filter === "active" && !member.active) return false;
        if (filter === "paused" && member.active) return false;
        if (!q) return true;
        return member.name.toLowerCase().includes(q) || member.username.toLowerCase().includes(q);
      })
      .sort((a, b) => (unreadByMember[b.id] || 0) - (unreadByMember[a.id] || 0));
  }, [filter, members, query, unreadByMember]);

  const activeMember = members.find((m) => m.id === selectedMemberId) ?? members[0] ?? null;
  const activeThreadMessages = React.useMemo(
    () => (activeMember ? messages.filter((m) => m.memberId === activeMember.id) : []),
    [messages, activeMember],
  );

  const activeCount = members.filter((m) => m.active).length;
  const pausedCount = members.length - activeCount;

  return (
    <div className="grid h-[min(34rem,70dvh)] min-h-0 min-w-0 grid-cols-1 overflow-hidden rounded-xl border bg-card shadow-xs md:grid-cols-[18.5rem_minmax(0,1fr)]">
      {/* Conversation Sidebar (BaseUI Block Chat List) */}
      <div
        className={cn(
          "flex h-full min-h-0 flex-col gap-2.5 border-border pt-3 md:border-e",
          mobileShowThread && "max-md:hidden",
        )}
      >
        <div className="space-y-2 px-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">صندوق محادثات الفريق</h2>
            <Badge variant="secondary" className="font-mono text-[11px]">
              {members.length}
            </Badge>
          </div>
          <InputGroup className="h-8">
            <InputGroupInput
              aria-label="بحث عن موظف تأكيد"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث بالاسم أو الحساب..."
              className="h-8 text-xs"
            />
            <InputGroupAddon>
              <Search className="size-3.5" />
            </InputGroupAddon>
          </InputGroup>
        </div>

        <Tabs value={filter} onValueChange={(val) => setFilter(val as "all" | "active" | "paused")}>
          <TabsList
            variant="line"
            className="w-full border-b px-1.5 **:data-[slot=tabs-trigger]:border-x-0 **:data-[slot=tabs-trigger]:px-2"
          >
            <TabsTrigger value="all" className="text-xs">
              الكل <span className="text-[11px] text-muted-foreground">({members.length})</span>
            </TabsTrigger>
            <TabsTrigger value="active" className="text-xs">
              نشط <span className="text-[11px] text-muted-foreground">({activeCount})</span>
            </TabsTrigger>
            <TabsTrigger value="paused" className="text-xs">
              موقوف <span className="text-[11px] text-muted-foreground">({pausedCount})</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <ScrollArea className="h-full min-h-0 flex-1 overflow-hidden">
          {filteredMembers.length === 0 ? (
            <div role="status" className="flex flex-col items-center gap-2 px-4 py-12 text-center">
              <UsersRound className="size-6 text-muted-foreground" />
              <p className="text-muted-foreground text-xs">
                {members.length === 0 ? "أضف أول موظف تأكيد أعلاه لتظهر محادثته هنا." : "لا يوجد عضو مطابق للبحث."}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1 px-2 pb-3">
              {filteredMembers.map((member) => {
                const isSelected = activeMember?.id === member.id;
                const memberMsgs = messages.filter((m) => m.memberId === member.id);
                const lastMsg = memberMsgs[memberMsgs.length - 1];
                const lastTime = lastMsg
                  ? new Date(lastMsg.createdAt).toLocaleTimeString("ar-DZ", { hour: "2-digit", minute: "2-digit" })
                  : "";
                const unread = unreadByMember[member.id] || 0;

                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => {
                      onSelectMember(member.id);
                      setMobileShowThread(true);
                    }}
                    className={cn(
                      "w-full overflow-hidden rounded-lg px-2.5 py-2.5 text-start ring-inset transition-colors",
                      isSelected ? "bg-muted ring-1 ring-border" : "hover:bg-muted/70",
                    )}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Avatar className="shrink-0">
                        <AvatarFallback className="text-foreground text-xs">{getInitials(member.name)}</AvatarFallback>
                        <AvatarBadge
                          className={member.active ? "bg-emerald-600 dark:bg-emerald-500" : "bg-muted-foreground/50"}
                        />
                      </Avatar>

                      <div className="w-0 flex-1 overflow-hidden">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-xs">{member.name}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            {unread > 0 ? (
                              <Badge variant="destructive" className="font-mono text-[10px]">
                                {unread > 99 ? "99+" : unread}
                              </Badge>
                            ) : null}
                            {lastTime ? <span className="text-[10px] text-muted-foreground">{lastTime}</span> : null}
                          </div>
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                          @{member.username}
                        </div>
                        <div
                          className={cn(
                            "mt-0.5 truncate text-xs",
                            unread > 0 ? "font-medium text-foreground" : "text-muted-foreground",
                          )}
                        >
                          {lastMsg ? lastMsg.body : "لا توجد رسائل بعد"}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </div>

      {/* Active Conversation Thread */}
      <TeamChatThread
        className={cn(!mobileShowThread && "max-md:hidden")}
        viewerRole="admin"
        selfName="الإدارة"
        contactName={activeMember ? activeMember.name : "لا يوجد عضو محدد"}
        contactSubtitle={
          activeMember
            ? `@${activeMember.username} • نسبة التأكيد ${activeMember.confirmationRate ?? 0}%`
            : "أضف موظف تأكيد للبدء بالتواصل الفوري"
        }
        isOnline={Boolean(activeMember?.active)}
        messages={activeThreadMessages}
        disabled={!activeMember}
        showBackButton
        onBack={() => setMobileShowThread(false)}
        quickReplies={ADMIN_QUICK_REPLIES}
        onSelectOrderMention={onSelectOrderMention}
        onSendMessage={async (body) => {
          if (!activeMember) return;
          await onSendMessage(activeMember.id, body);
        }}
        headerActions={
          activeMember ? (
            <div className="flex items-center gap-2">
              <Switch
                aria-label="تفعيل أو إيقاف حساب الموظف"
                checked={activeMember.active}
                onCheckedChange={(checked) => void onToggleActive(activeMember.id, checked)}
              />
              <Badge variant={activeMember.active ? "secondary" : "outline"} className="text-[11px]">
                {activeMember.active ? "نشط" : "موقوف"}
              </Badge>
            </div>
          ) : null
        }
      />
    </div>
  );
}
